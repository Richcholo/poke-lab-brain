import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readdir, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {connect, call} from './client.mjs';
import {cases} from '../benchmarks/event-reference.mjs';

test('status separates pinned installed formats from V4 certification and unavailable Champions profiles', async t => {
  const root = await mkdtemp(join(tmpdir(), 'poke-engine-profiles-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const client = await connect(t, {root, profile: 'full'});
  const first = (await call(client, 'status')).data.engineProfiles;
  assert.deepEqual(first.profiles.map(profile => profile.id),
    ['gen9ou', 'gen9nationaldex', 'gen9championsou', 'gen9championsnationaldex']);
  assert.deepEqual(first.profiles.map(profile => profile.available), [true, true, false, false]);
  assert.equal(first.releaseReady, false);
  assert.match(first.contract.legacy, /Omitted context/);
  assert.deepEqual(first.contract.claimStatuses, ['exact', 'proved_failure', 'unresolved', 'unavailable']);
  for (const profile of first.profiles) {
    assert.equal(profile.certified, false);
    assert.deepEqual(profile.certifiedScopes.map(scope => scope.caseId), cases.filter(row => row.format === profile.id).map(row => row.id));
    assert.match(profile.identity, /^[a-f0-9]{64}$/);
  }
  const pins = JSON.parse(await readFile(new URL('../benchmarks/engine-pins.json', import.meta.url), 'utf8'));
  for (const profile of first.profiles.slice(0, 2)) {
    assert.equal(profile.mod.id, 'gen9');
    for (const key of ['format', 'rules', 'mod', 'data']) {
      assert.match(profile[key].identity, /^[a-f0-9]{64}$/);
      assert.equal(profile[key].identity, pins.profiles[profile.id][key]);
    }
    assert.deepEqual(profile.training, {unit: 'EV', perStat: 252, total: 510});
  }
  for (const profile of first.profiles.slice(2)) {
    assert.equal(profile.mod.id, 'champions');
    assert.equal(profile.mod.identity, null);
    assert.deepEqual(profile.training, {unit: 'stat point', perStat: 32, total: 66});
    assert.ok(profile.unresolved.some(reason => reason.code === 'FORMAT_UNAVAILABLE'));
    assert.ok(profile.unresolved.some(reason => reason.code === 'ARTIFACT_UNVERIFIED'));
    assert.equal(profile.numericCompatibility.calcLevelAssumption, 50);
    assert.equal(profile.numericCompatibility.verified, false);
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
