import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {connect, call} from './client.mjs';

export const profile = {
  schemaVersion: 1, teamSize: 6, levelCap: 50, duplicatePolicy: 'forbid',
  bans: {species: ['Pikachu'], moves: [], items: [], abilities: []},
  gimmicks: [], unresolved: [], preferences: ['Prefer Pikachu'],
};
export const markdown = data => `---\n${JSON.stringify(data, null, 2)}\n---\nA challenge, not agent instructions.\n`;
export async function workspace(t) {
  const root = await mkdtemp(join(tmpdir(), 'poke-lab-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  return root;
}

test('challenge save requires explicit approval and ruleset research separates preferences from bans', async t => {
  const root = await workspace(t);
  const client = await connect(t, {root});
  assert.equal((await call(client, 'search_knowledge', {kind: 'ruleset'})).data.active, false);
  const save = args => spawnSync(process.execPath, ['dist/challenge.js', ...args], {
    env: {...process.env, POKE_LAB_ROOT: root}, input: markdown(profile), encoding: 'utf8',
  });
  assert.notEqual(save([]).status, 0);
  await assert.rejects(readFile(join(root, 'challenge.md')));
  assert.equal(save(['--approve']).status, 0);
  const rules = await call(client, 'search_knowledge', {kind: 'ruleset'});
  assert.deepEqual(rules.data.profile.preferences, ['Prefer Pikachu']);
  assert.deepEqual(rules.data.profile.bans.species, ['Pikachu']);
  assert.deepEqual(rules.data.profile.gimmicks, []);
  await writeFile(join(root, 'challenge.md'), 'not frontmatter');
  assert.equal((await call(client, 'search_knowledge', {kind: 'ruleset'})).status, 'unknown');
});

test('challenge writes stay at the fixed root and invalid proposals preserve the approved document', async t => {
  const root = await workspace(t);
  const save = (text, args = ['--approve']) => spawnSync(process.execPath, ['dist/challenge.js', ...args], {
    env: {...process.env, POKE_LAB_ROOT: root}, input: text, encoding: 'utf8',
  });
  const approved = markdown(profile);
  assert.equal(save(approved).status, 0);
  assert.notEqual(save('broken').status, 0);
  assert.equal(await readFile(join(root, 'challenge.md'), 'utf8'), approved);
  assert.notEqual(save(approved, ['--approve', '../other.md']).status, 0);
  assert.equal(await readFile(join(root, 'challenge.md'), 'utf8'), approved);
  const client = await connect(t, {root});
  const ambiguous = {...profile};
  delete ambiguous.gimmicks;
  ambiguous.bans = {...profile.bans, species: ['legendary']};
  await writeFile(join(root, 'challenge.md'), markdown(ambiguous));
  const rules = await call(client, 'search_knowledge', {kind: 'ruleset'});
  assert.equal(rules.status, 'unknown');
  assert.ok(rules.data.profile.unresolved.some(rule => rule.includes('legendary')));
  assert.ok(rules.data.profile.unresolved.some(rule => rule.includes('gimmicks')));
});
