import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {corpusBaseline} from '../scripts/v4-baseline.mjs';

const digest = value => createHash('sha256').update(value).digest('hex');
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'poke-v4-baseline-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  await mkdir(join(root, 'benchmarks'));
  await mkdir(join(root, '.local/replay/imports'), {recursive: true});
  const corpus = Buffer.from(JSON.stringify({records: [{id: 'sample', format: 'gen9ou', data: {scenarios: [
    {id: 'hit', field: {}, move: 'Tackle', threat: {species: 'Mew', level: 100, nature: 'Serious', ability: 'Synchronize', item: '', moves: ['Tackle'],
      evs: {hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0}, ivs: {hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31}}},
    {id: 'incomplete', field: {}, move: 'Tackle', threat: {species: 'Mew'}},
  ]}}]}));
  const importable = Buffer.from('Mew\n- Tackle\n');
  await writeFile(join(root, '.local/replay/default-profiles.json'), corpus);
  await writeFile(join(root, '.local/replay/imports/sample.txt'), importable);
  const sample = {id: 'sample', format: 'gen9ou', localFile: 'imports/sample.txt', sha256: digest(importable), bytes: importable.length};
  await writeFile(join(root, 'benchmarks/replay.json'), JSON.stringify({samples: [sample]}));
  await writeFile(join(root, 'benchmarks/default-profiles.json'), JSON.stringify({localManifest: '.local/replay/default-profiles.json',
    sha256: digest(corpus), bytes: corpus.length, records: 1, scenarios: 2, profiles: [{format: 'gen9ou', records: 1, scenarios: 2}],
    samples: [{id: 'sample', format: 'gen9ou', sourceSha256: sample.sha256, records: 1, scenarios: 2}]}));
  return root;
}

test('V4 corpus accounting retains incomplete rows and never certifies complete source fields alone', async t => {
  const root = await fixture(t);
  const report = await corpusBaseline(root);
  assert.equal(report.status, 'recorded');
  assert.equal(report.releaseReady, false);
  assert.deepEqual(report.current.total, {records: 1, scenarios: 2, complete: 1, evaluable: 0, incomplete: 1, certified: 0, unresolved: 2});
  assert.equal(report.current.formats[0].missingFields['ivs.hp'], 1);
  assert.equal(report.current.formats[0].missingFields.moves, 1);
  assert.deepEqual(report.current.formats[0].unresolvedReasons, {missing_evidence: 2, missing_history: 0, unsupported_mechanics: 0, unavailable_format: 0, execution_limit: 0});
  assert.deepEqual(await corpusBaseline(root), report);
});

test('the audited 560 rows have no complete source sets and cannot establish a coverage gain', async () => {
  const report = await corpusBaseline();
  assert.equal(report.status, 'unresolved');
  assert.equal(report.releaseReady, false);
  assert.deepEqual(report.audited.formats.map(row => [row.format, row.incomplete, row.unresolved]),
    [['gen9ou', 274, 274], ['gen9nationaldex', 286, 286]]);
  assert.ok(report.unresolved.some(entry => entry.reason === 'missing_evidence'));
  if (report.current) assert.deepEqual(report.current.total, report.audited.total);
});

test('missing or altered importables cannot change the frozen denominators', async t => {
  const root = await fixture(t);
  const before = await corpusBaseline(root);
  const path = join(root, 'benchmarks/replay.json');
  const replay = JSON.parse(await readFile(path, 'utf8'));
  for (const samples of [[], [...replay.samples, ...replay.samples], [{...replay.samples[0], format: 'gen9nationaldex'}]]) {
    await writeFile(path, JSON.stringify({samples}));
    const after = await corpusBaseline(root);
    assert.equal(after.status, 'unresolved');
    assert.equal(after.current, null);
    assert.deepEqual(after.audited, before.audited);
  }
});
