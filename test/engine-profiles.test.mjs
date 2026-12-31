import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cp, mkdtemp, readdir, readFile, rm, symlink, writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {connect, call} from './client.mjs';
import {cases} from '../benchmarks/event-reference.mjs';
import {cases as champions} from '../benchmarks/champions-reference.mjs';

test('stale Champions evidence or mod pins cannot invalidate the other admitted profiles', async t => {
  const root = await mkdtemp(join(tmpdir(), 'poke-admission-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  for (const file of ['package.json', 'package-lock.json', 'dist', 'benchmarks', 'scripts/check-events.mjs',
    'test/battle-events.test.mjs', 'test/champions.test.mjs', 'test/audit.test.mjs', 'test/scoped-validation.test.mjs']) {
    await cp(file, join(root, file), {recursive: true});
  }
  await symlink(join(process.cwd(), 'node_modules'), join(root, 'node_modules'), 'junction');
  const profiles = () => JSON.parse(execFileSync(process.execPath, ['--preserve-symlinks', '--input-type=module', '-e',
    "import {engineProfiles} from './dist/engine-profiles.js'; console.log(JSON.stringify((await engineProfiles()).profiles))"], {cwd: root}));
  const baseline = profiles();
  assert.ok(baseline.every(row => row.available));
  const evidence = JSON.parse(await readFile('benchmarks/event-evidence.json', 'utf8'));
  delete evidence.gen9championsou.scopes['gen9championsou-speed'];
  await writeFile(join(root, 'benchmarks/event-evidence.json'), JSON.stringify(evidence));
  const stale = profiles();
  assert.equal(stale[2].available, true);
  assert.equal(stale[2].numericCompatibility.verified, false);
  assert.equal(stale[2].unresolved[0].code, 'MISSING_EVIDENCE');
  assert.deepEqual(stale[2].certifiedScopes, []);
  assert.deepEqual(stale[3], baseline[3]);
  const pins = JSON.parse(await readFile('benchmarks/engine-pins.json', 'utf8'));
  delete pins.packages['@pkmn/mods'];
  await writeFile(join(root, 'benchmarks/engine-pins.json'), JSON.stringify(pins));
  const missing = profiles();
  assert.deepEqual(missing.slice(0, 2), baseline.slice(0, 2));
  assert.ok(missing.slice(2).every(row => !row.available && !row.certifiedScopes.length));
});

test('status separates pinned formats from certification and checks both Champions rulesets', async t => {
  const root = await mkdtemp(join(tmpdir(), 'poke-engine-profiles-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const client = await connect(t, {root, profile: 'full'});
  const first = (await call(client, 'status')).data.engineProfiles;
  assert.deepEqual(first.profiles.map(profile => profile.id),
    ['gen9ou', 'gen9nationaldex', 'gen9championsou', 'gen9championsnationaldex']);
  assert.deepEqual(first.profiles.map(profile => profile.available), [true, true, true, true]);
  assert.equal(first.releaseReady, false);
  assert.match(first.contract.legacy, /Omitted context/);
  assert.deepEqual(first.contract.claimStatuses, ['exact', 'proved_failure', 'unresolved', 'unavailable']);
  for (const profile of first.profiles) {
    assert.equal(profile.certified, false);
    assert.deepEqual(profile.certifiedScopes.map(scope => scope.caseId), cases.concat(champions).filter(row => row.format === profile.id).map(row => row.id));
    assert.match(profile.identity, /^[a-f0-9]{64}$/);
  }
  const pins = JSON.parse(await readFile(new URL('../benchmarks/engine-pins.json', import.meta.url), 'utf8'));
  for (const profile of first.profiles) {
    for (const key of ['format', 'rules', 'mod', 'data']) {
      assert.match(profile[key].identity, /^[a-f0-9]{64}$/);
      assert.equal(profile[key].identity, pins.profiles[profile.id][key]);
    }
  }
  for (const profile of first.profiles.slice(0, 2)) {
    assert.equal(profile.mod.id, 'gen9');
    assert.deepEqual(profile.training, {unit: 'EV', perStat: 252, total: 510});
  }
  for (const profile of first.profiles.slice(2)) {
    assert.equal(profile.mod.id, 'champions');
    assert.match(profile.mod.identity, /^[a-f0-9]{64}$/);
    assert.deepEqual(profile.training, {unit: 'stat point', perStat: 32, total: 66});
    assert.equal(profile.rules.ruleTable.some(([key]) => key === 'levelclausemod'), profile.numericCompatibility.levelClauseMod);
    assert.equal(profile.numericCompatibility.calcLevelAssumption, 50);
    assert.equal(profile.numericCompatibility.verified, true);
  }
  assert.equal(first.profiles[3].numericCompatibility.levelClauseMod, true);
  for (const entry of first.packages) {
    assert.equal(entry.available, true);
    assert.equal(entry.installedVersion, entry.version);
    assert.match(entry.integrity, /^sha512-/);
    assert.match(entry.runtimeIdentity, /^[a-f0-9]{64}$/);
    assert.match(entry.upstreamRevision, /^[a-f0-9]{40}$/);
    assert.equal(entry.runtimeIdentity, pins.packages[entry.name].runtimeIdentity);
  }
  assert.match(first.adapter.identity, /^[a-f0-9]{64}$/);
  assert.match(first.fixtures.identity, /^[a-f0-9]{64}$/);
  assert.equal(first.bounds.maxEventActions, 16);
  assert.equal(first.bounds.maxEventBranches, 4096);
  assert.deepEqual(await readdir(root), []);
  await writeFile(join(root, 'forum.sqlite'), 'a research refresh is not an engine update');
  assert.deepEqual((await call(client, 'status')).data.engineProfiles, first);
  const core = await connect(t, {root});
  const gateway = await call(core, 'poke_module', {action: 'call', name: 'status'});
  assert.deepEqual(gateway.data.engineProfiles, first);
  assert.notEqual(first.profiles[0].identity, first.profiles[1].identity);
});
