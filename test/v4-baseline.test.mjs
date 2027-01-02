import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {attemptCorpus, authorControlledCorpus, checkControlledOutcome, executeControlledCorpus, corpusBaseline, corpusComparison, deriveCorpus} from '../scripts/v4-baseline.mjs';
import {adaptPokepaste} from '../scripts/pokebench.mjs';
import {roster as rosterSchema} from '../dist/contracts.js';
import {scenarioSchema} from '../dist/workbench-contracts.js';
import {call, connect} from './client.mjs';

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

function derivedFixture() {
  const member = {species: 'Mew', level: 100, nature: 'Serious', item: '', ability: 'Synchronize', moves: ['Tackle'],
    evs: {def: 4}, ivs: {atk: 20, spe: 0}};
  const samples = ['gen9ou', 'gen9nationaldex'].flatMap(format => [1, 2, 3].map(index => ({id: format + '-' + index, format,
    sha256: 'source-' + index, assumptions: [], sourceOnly: [], roster: Array.from({length: 6}, () => structuredClone(member))})));
  const manifest = {records: samples.flatMap(sample => sample.roster.map((threat, index) => ({id: sample.id + '-slot-' + (index + 1),
    format: sample.format, data: {scenarios: [{id: 'hit', label: 'Declared Tackle', threat: structuredClone(threat), move: 'Tackle', field: {}, entry: 'switch', chip: 0}]}})))};
  return {samples, manifest};
}

test('derived corpus expands only omitted stats, preserves explicit 0/20 values and source bytes, and freezes the same-format cross-product', () => {
  const {samples, manifest} = derivedFixture();
  const original = JSON.stringify({samples, manifest});
  const corpus = deriveCorpus(manifest, samples, {manifest: 'original'});
  assert.equal(JSON.stringify({samples, manifest}), original);
  assert.equal(corpus.scenarios.length, 36);
  assert.equal(corpus.matchups.length, 108);
  assert.equal(corpus.matchups.filter(row => row.format === 'gen9ou').length, 54);
  for (const sample of corpus.rosters) for (const member of sample.roster) {
    assert.deepEqual(member.evs, {def: 4, hp: 0, atk: 0, spa: 0, spd: 0, spe: 0});
    assert.deepEqual(member.ivs, {atk: 20, spe: 0, hp: 31, def: 31, spa: 31, spd: 31});
    assert.equal(member.health, undefined);
    assert.equal(member.gender, undefined);
  }
  assert.equal(corpus.expansions.length, 72 * 9);
  assert.ok(corpus.expansions.every(row => row.sourceMember && row.basis.includes('ADR 0003')));
  assert.equal(corpus.scenarios[0].scenario.context, undefined);
  assert.deepEqual(deriveCorpus(manifest, samples, {manifest: 'original'}), corpus);
  assert.notEqual(deriveCorpus(manifest, samples, {manifest: 'changed'}).identity, corpus.identity);
});

test('derived attempts stop at missing history and reject certification invented from successful stat normalization', () => {
  const {samples, manifest} = derivedFixture();
  const corpus = deriveCorpus(manifest, samples, {});
  const attempts = attemptCorpus(corpus, {rosterSchema, scenarioSchema});
  assert.equal(attempts.length, 108);
  assert.ok(attempts.every(row => row.complete && row.reasons[0].code === 'missing_history' && !row.mechanicsExecuted));
  const report = corpusComparison(corpus, attempts, attempts);
  assert.equal(report.closureReady, false);
  assert.equal(report.releaseReady, false);
  assert.equal(report.candidate.unresolved, 108);
  assert.equal(report.candidate.certified, 0);
  assert.equal(report.formats[0].regressions.assessed, 0);
  const forged = structuredClone(attempts);
  forged[0].certified = true;
  forged[0].status = 'ok';
  assert.throws(() => corpusComparison(corpus, attempts, forged), /cannot certify/);
  assert.throws(() => corpusComparison(corpus, attempts.slice(1), attempts), /corpus attempts/);
});

test('invalid explicit values, missing non-stat fields and source conflicts stay unresolved without defaulting', () => {
  const {samples, manifest} = derivedFixture();
  samples[0].roster[0].ivs.atk = null;
  manifest.records[0].data.scenarios[0].threat.ivs.atk = null;
  delete samples[1].roster[0].nature;
  delete manifest.records[6].data.scenarios[0].threat.nature;
  manifest.records[12].data.scenarios[0].threat.evs.def = 8;
  const corpus = deriveCorpus(manifest, samples, {});
  assert.equal(corpus.rosters[0].roster[0].ivs.atk, null);
  assert.equal(corpus.rosters[1].roster[0].nature, undefined);
  assert.ok(corpus.scenarios[12].issues.some(issue => issue.includes('conflicts')));
  const attempts = attemptCorpus(corpus, {rosterSchema, scenarioSchema});
  assert.ok(attempts.filter(row => row.id.endsWith('/gen9ou-1') || row.scenario === corpus.scenarios[0].id)
    .every(row => row.reasons[0].code === 'missing_evidence'));
  assert.ok(attempts.every(row => !row.certified));
});

test('an explicit horizon without independent corpus expectations cannot borrow mechanics fixture certification', async () => {
  const {cases} = await import('../benchmarks/event-reference.mjs');
  const {samples, manifest} = derivedFixture();
  const corpus = deriveCorpus(manifest, samples, {});
  corpus.scenarios[0].scenario.context = structuredClone(cases.find(row => row.id === 'gen9ou-tackle').input.context);
  const attempts = attemptCorpus(corpus, {rosterSchema, scenarioSchema});
  assert.equal(attempts[0].reasons[0].code, 'missing_evidence');
  assert.match(attempts[0].reasons[0].message, /independent literal/);
  assert.equal(attempts[0].certified, false);
});

test('the locally available frozen corpus derives exactly 822 OU and 858 National Dex matchups under its separate pin', async t => {
  const baseline = await corpusBaseline();
  if (!baseline.current) return t.skip('Authorized local source corpus is unavailable; audited accounting remains covered.');
  const original = await readFile('.local/replay/default-profiles.json');
  const manifest = JSON.parse(original);
  const replay = JSON.parse(await readFile('benchmarks/replay.json', 'utf8'));
  const samples = [];
  for (const sample of replay.samples) samples.push({...sample,
    ...adaptPokepaste(sample.pasteUrl, await readFile('.local/replay/' + sample.localFile, 'utf8'))});
  const contract = JSON.parse(await readFile('benchmarks/derived-corpus.json', 'utf8'));
  const corpus = deriveCorpus(manifest, samples, baseline.pins);
  assert.equal(corpus.identity, contract.identity);
  assert.equal(corpus.scenarios.length, 560);
  assert.equal(corpus.matchups.length, 1680);
  assert.deepEqual(contract.formats.map(row => corpus.matchups.filter(matchup => matchup.format === row.format).length), [822, 858]);
  assert.ok(corpus.scenarios.every(row => row.issues.length === 0));
  const attempts = attemptCorpus(corpus, {rosterSchema, scenarioSchema});
  assert.ok(attempts.every(row => row.complete && row.reasons[0].code === 'missing_history' && !row.certified));
  assert.deepEqual(await readFile('.local/replay/default-profiles.json'), original);
});

function controlledFixture() {
  const member = {species: 'Mew', level: 100, nature: 'Serious', ability: 'Synchronize', item: '', moves: ['Tackle'],
    evs: {hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0}, ivs: {hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31}};
  return {identity: 'derived', sourcePins: {}, bounds: {maxEvents: 16, maxBranches: 4096},
    rosters: [{id: 'team', format: 'gen9ou', roster: Array(6).fill(member)}],
    scenarios: [{id: 'threat', format: 'gen9ou', scenario: {threat: member, move: 'Tackle', entry: 'switch', field: {weather: 'Rain'}, chip: 25}}],
    matchups: [{id: 'gen9ou/threat/team', format: 'gen9ou', scenario: 'threat', roster: 'team'}]};
}

test('controlled authoring records explicit defaults separately and deduplicates equivalent required claims', () => {
  const derived = controlledFixture(), original = JSON.stringify(derived);
  const corpus = authorControlledCorpus(derived, {version: 'pinned'});
  assert.equal(JSON.stringify(derived), original);
  assert.equal(corpus.matchups.length, 1);
  assert.equal(corpus.matchups[0].requiredClaims.length, 6);
  assert.equal(Object.keys(corpus.claims).length, 1);
  const {input, expected} = Object.values(corpus.claims)[0];
  assert.deepEqual(input.field, {});
  assert.equal(input.attacker.health, 'full');
  assert.deepEqual(input.context.attacker.resources, {tera: 'available', z: 'forbidden', mega: 'forbidden'});
  assert.equal(input.context.attacker.ability, 'active');
  assert.equal(input.context.horizon.length, 2);
  assert.equal(expected.status, 'exact');
  assert.deepEqual(authorControlledCorpus(derived, {version: 'pinned'}), corpus);
});

test('controlled PokeBench execution checks real public tool evidence and rejects planted oracle/state/pin failures', async t => {
  const corpus = authorControlledCorpus(controlledFixture(), {version: 'pinned'});
  const client = await connect(t, {profile: 'full'});
  const runtimePins = (await call(client, 'status')).data.engineProfiles;
  let calls = 0;
  const attempts = await executeControlledCorpus(corpus, {runtimePins, callTool: async (name, input) => {calls++; return call(client, name, input);}});
  assert.equal(calls, 1);
  assert.equal(attempts[0].status, 'passed');
  assert.equal(attempts[0].verdict, 'conditional');
  assert.equal(attempts[0].certified, true);
  assert.equal(attempts[0].requiredClaims[0].proof.toolCertified, false);
  const report = corpusComparison(corpus, attempts, attempts);
  assert.equal(report.releaseReady, false);
  assert.equal(report.closureReady, false);
  assert.equal(report.candidate.passed, 1);
  assert.equal(report.formats[0].gain.numerator, 0);
  const {input, expected} = Object.values(corpus.claims)[0];
  const output = await call(client, 'damage', input);
  checkControlledOutcome(expected, output, input, runtimePins);
  assert.throws(() => checkControlledOutcome(expected, output, input), /Missing runtime pins/);
  const unpinned = await executeControlledCorpus(corpus, {callTool: async () => output});
  assert.equal(unpinned[0].status, 'unresolved');
  assert.equal(unpinned[0].certified, false);
  for (const mutate of [
    value => value.data.branches[0].probability.numerator++,
    value => value.data.branches[0].state.defender.hp++,
    value => value.data.branches.pop(),
    value => value.data.claims[0].horizon.pop(),
    value => value.data.claims[0].state.isCrit = true,
    value => value.data.claims[0].state.field.weather = 'Rain',
    value => value.data.claims[0].evidence.profileIdentity = '0'.repeat(64),
  ]) {
    const changed = structuredClone(output);
    mutate(changed);
    assert.throws(() => checkControlledOutcome(expected, changed, input, runtimePins), assert.AssertionError);
  }
  const failed = await executeControlledCorpus(corpus, {runtimePins, callTool: async () => {
    const changed = structuredClone(output); changed.data.branches[0].probability.numerator++; return changed;
  }});
  assert.equal(failed[0].status, 'failed');
  assert.equal(failed[0].certified, false);
  assert.equal(corpusComparison(corpus, attempts, failed).candidate.failed, 1);
  const missing = structuredClone(corpus);
  delete Object.values(missing.claims)[0].expected.outcome;
  const absent = await executeControlledCorpus(missing, {callTool: async () => output});
  assert.equal(absent[0].certified, false);
});
