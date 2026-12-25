import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {connect, call} from './client.mjs';

const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const index = join(packageRoot, '.poke-lab', 'knowledge.sqlite');
const formats = ['gen9ou', 'gen9nationaldex'];
const member = {species: 'Pikachu', ability: 'Static', item: '', level: 100, nature: 'Timid',
  evs: {hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0}, ivs: {hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31}, moves: ['Thunderbolt']};

function packageIndex() {
  try {
    const db = new DatabaseSync(index, {readOnly: true});
    try {
      const available = new Set(db.prepare("SELECT DISTINCT format FROM records WHERE kind = 'profiles'").all().map(row => row.format));
      const pikachuSpawns = db.prepare("SELECT COUNT(*) AS count FROM records WHERE kind = 'spawn' AND id = 'pikachu'").get().count;
      return {available: true, formats: formats.filter(format => available.has(format)), pikachuSpawns: Number(pikachuSpawns)};
    } finally { db.close(); }
  } catch { return {available: false, formats: [], pikachuSpawns: 0}; }
}

test('unset POKE_LAB_ROOT resolves the package root for status, search, audit and Cobbleverse validation from another directory', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'poke-portable-'));
  await writeFile(join(cwd, 'challenge.md'), 'malformed cwd decoy');
  await mkdir(join(cwd, '.poke-lab'));
  await writeFile(join(cwd, '.poke-lab', 'knowledge.sqlite'), 'cwd index decoy');
  const expected = packageIndex();
  const client = await connect(t, {root: null, cwd});
  // Registered after connect so the client closes before Windows unlocks the child's cwd.
  t.after(() => rm(cwd, {recursive: true, force: true}));

  const status = await call(client, 'status');
  // The malformed cwd decoy would set active true; the package root has no challenge.md by default.
  assert.equal(status.data.challenge.active, existsSync(join(packageRoot, 'challenge.md')));
  assert.equal(status.data.knowledgeIndex.available, expected.available);
  assert.deepEqual(status.data.profiles.activeProfiles, expected.formats);

  const search = await call(client, 'search_knowledge', {kind: 'spawn', id: 'pikachu'});
  assert.equal(search.data.available, expected.available);
  assert.equal(search.data.records.length, expected.pikachuSpawns);

  const audit = await call(client, 'audit_team', {roster: []});
  assert.deepEqual(audit.data.profiles.map(profile => profile.id), formats);
  assert.deepEqual(audit.data.profiles.map(profile => profile.rowCount > 0),
    formats.map(format => expected.formats.includes(format)));

  const validation = await call(client, 'validate_team', {roster: Array(6).fill(member),
    scope: {cobbleverse: {buckets: ['uncommon'], conditions: []}}});
  assert.equal(validation.data.availability.length, 6 * expected.pikachuSpawns);
  if (expected.pikachuSpawns) {
    assert.ok(validation.data.availability.every(entry => entry.snapshot === status.data.knowledgeIndex.snapshot));
  }
});
