import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readFile, writeFile, mkdir, rm, cp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {releaseCertification, archiveSnapshot, admitSnapshot, priorSnapshot, readSnapshot,
  reviewedInputs, releaseReview, reviewFiles} from '../scripts/release-certification.mjs';

const formats = ['gen9ou', 'gen9nationaldex'];
function fixture() {
  const scopes = ['berry', 'entry', 'recovery', 'immunity', 'resource'].map(family => ({family, caseId: family, digest: family}));
  const rows = formats.flatMap(format => [
    {id: format + '/matchup', format, certified: true, status: 'passed', verdict: 'covered',
      requiredClaims: [{id: format + '-claim', status: 'passed', proof: {inputIdentity: format + '-claim'}}]},
    {id: format + '/unknown', format, certified: false, status: 'unresolved', verdict: 'unknown', requiredClaims: [{id: format + '-unknown'}]},
  ]);
  const corpus = {matchups: rows.map(row => ({id: row.id, format: row.format, requiredClaims: row.requiredClaims.map(claim => ({claim: claim.id}))}))};
  const referenceOutcomes = Object.fromEntries(formats.map(format => [format, {literal: 'independent-outcome'}]));
  const prior = {id: 'a'.repeat(64), receipt: {referenceOutcomes,
    certifiedMatchups: rows.filter(row => row.certified).map(({id, format, verdict, requiredClaims}) => ({id, format, verdict, requiredClaims: requiredClaims.map(row => row.id)}))}};
  return {report: {gen9DeterministicPassed: true, baseline: {audited: {total: 560, complete: 0, incomplete: 560}},
    profiles: [...formats.map(id => ({id, available: true, verified: true, certifiedScopes: scopes, unresolved: [], corpus: {complete: 0, incomplete: 280}})),
      {id: 'gen9championsou', available: false, verified: false, certifiedScopes: [], unresolved: []},
      {id: 'gen9championsnationaldex', available: true, verified: true, certifiedScopes: scopes, unresolved: []}],
    derivedCorpus: {closureReady: true, deterministic: true, repeatsPerRuntime: 2, formats: formats.map(format => ({format, matchups: 2,
      candidate: {attempted: 2, complete: 2, incomplete: 0, passed: 1, failed: 0, certified: 1, unresolved: 1,
        unresolvedReasons: {unsupported_mechanics: 1, oracle_mismatch: 0}}, gain: {numerator: 1, denominator: 2}, regressions: {known: 0}}))}},
    options: {review: {approved: true}, compatibility: {passed: true}, prior, rows, corpus, referenceOutcomes, rawVerified: true}};
}

test('release readiness certifies listed scopes while retaining incomplete sources, unknowns and separate Champions readiness', () => {
  const {report, options} = fixture();
  const release = releaseCertification(report, options);
  assert.equal(release.releaseReady, true);
  assert.deepEqual(release.profiles.map(row => row.releaseReady), [true, true, false, false]);
  assert.deepEqual(release.profiles.map(row => row.status), ['ready', 'ready', 'unavailable', 'unresolved']);
  assert.equal(release.sourceCorpus.audited.incomplete, 560);
  assert.equal(release.profiles[0].coverageStatus, 'partial');
  assert.equal(release.profiles[0].corpus.unresolved, 1);
  assert.equal(release.priorDifferential.matchupsAssessed, 2);
  assert.equal(release.routing.freshLiveChecks, false);
});

test('missing evidence, known mismatches and prior-snapshot regressions prevent affected release certification', () => {
  for (const alter of [
    ({options}) => { options.rawVerified = false; },
    ({options}) => { options.review.approved = false; },
    ({options}) => { options.compatibility.passed = false; },
    ({options}) => { options.prior = null; },
    ({report}) => { report.gen9DeterministicPassed = false; },
    ({report}) => { report.derivedCorpus.repeatsPerRuntime = 1; },
    ({report}) => { report.profiles[0].verified = false; },
    ({report}) => { report.profiles[0].certifiedScopes = []; },
    ({report}) => { report.derivedCorpus.formats[0].candidate.unresolvedReasons.oracle_mismatch = 1; },
    ({report}) => { report.derivedCorpus.formats[0].candidate.failed = 1; },
    ({options}) => { options.referenceOutcomes = {...options.referenceOutcomes, gen9ou: {literal: 'altered-multiplicity'}}; },
    ({options}) => { options.rows[0].certified = false; },
    ({options}) => { options.rows.push({...options.rows[0], id: 'invented'}); },
    ({options}) => { options.rows[0].requiredClaims[0].proof = null; },
  ]) {
    const context = fixture();
    alter(context);
    const result = releaseCertification(context.report, context.options);
    assert.equal(result.releaseReady, false, alter.toString());
    assert.equal(result.profiles[0].releaseReady, false, alter.toString());
  }
});

test('immutable admission retains the prior runtime after failed, stale or tampered candidate updates', async t => {
  const store = await mkdtemp(join(tmpdir(), 'release-snapshot-'));
  t.after(() => rm(store, {recursive: true, force: true}));
  const first = await admitSnapshot(store, {receipt: {releaseReady: true, priorSnapshot: null, priorDifferential: {passed: true}}});
  assert.equal((await priorSnapshot(store)).id, first.id);
  const pointer = await readFile(join(store, 'latest.json'));
  for (const receipt of [
    {releaseReady: false, priorSnapshot: first.id, priorDifferential: {passed: true}},
    {releaseReady: true, priorSnapshot: first.id, priorDifferential: {passed: false}},
    {releaseReady: true, priorSnapshot: 'b'.repeat(64), priorDifferential: {passed: true}},
  ]) {
    await assert.rejects(admitSnapshot(store, {receipt}));
    assert.deepEqual(await readFile(join(store, 'latest.json')), pointer);
    assert.equal((await priorSnapshot(store)).id, first.id);
  }
  const second = await admitSnapshot(store, {receipt: {releaseReady: true, priorSnapshot: first.id, priorDifferential: {passed: true}}});
  assert.notEqual(first.id, second.id);
  assert.equal((await readSnapshot(store, first.id)).receipt.priorSnapshot, null);
  await writeFile(join(store, second.id, 'receipt.json'), '{}');
  await assert.rejects(priorSnapshot(store), /Changed immutable snapshot/);
  assert.equal((await readSnapshot(store, first.id)).id, first.id);
});

test('archived runtime and dependency bytes survive changes to the installed candidate', async t => {
  const store = await mkdtemp(join(tmpdir(), 'release-copy-'));
  t.after(() => rm(store, {recursive: true, force: true}));
  const runtime = join(store, 'candidate');
  await mkdir(join(runtime, 'node_modules', 'engine'), {recursive: true});
  await writeFile(join(runtime, 'node_modules/engine/index.js'), 'prior engine');
  await writeFile(join(runtime, 'server.js'), 'prior adapter');
  const snapshot = await archiveSnapshot(join(store, 'registry'), {runtime, receipt: {releaseReady: false}});
  await writeFile(join(runtime, 'node_modules/engine/index.js'), 'unverified update');
  await writeFile(join(runtime, 'server.js'), 'unverified adapter');
  assert.equal(await readFile(join(snapshot.directory, 'runtime/node_modules/engine/index.js'), 'utf8'), 'prior engine');
  assert.equal((await readSnapshot(join(store, 'registry'), snapshot.id)).id, snapshot.id);
});

test('independent review is bound to the reviewed fixture, checker and runner bytes', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'release-review-'));
  t.after(() => rm(directory, {recursive: true, force: true}));
  for (const file of reviewFiles) {
    await mkdir(join(directory, file, '..'), {recursive: true});
    await cp(file, join(directory, file));
  }
  const files = await reviewedInputs(directory);
  await writeFile(join(directory, 'benchmarks/release-review.json'), JSON.stringify({status: 'approved', reviewers: ['independent-reviewer'], files}));
  assert.equal((await releaseReview(directory)).approved, true);
  await writeFile(join(directory, 'scripts/check-events.mjs'), 'broken independence');
  assert.equal((await releaseReview(directory)).approved, false);
});

test('admission rejects runtime bytes changed after paired validation and keeps the prior snapshot', async t => {
  const store = await mkdtemp(join(tmpdir(), 'release-copy-check-'));
  t.after(() => rm(store, {recursive: true, force: true}));
  const runtime = join(store, 'candidate');
  await mkdir(join(runtime, 'dist'), {recursive: true});
  await mkdir(join(runtime, 'node_modules'), {recursive: true});
  await writeFile(join(runtime, 'dist/server.js'), 'tested implementation');
  await writeFile(join(runtime, 'package-lock.json'), '{}');
  const sha = bytes => createHash('sha256').update(bytes).digest('hex');
  const expectedRuntime = {implementation: [{file: 'server.js', sha256: sha('tested implementation')}], lockfileIdentity: sha('{}')};
  const registry = join(store, 'registry');
  const first = await admitSnapshot(registry, {runtime, expectedRuntime,
    receipt: {releaseReady: true, priorSnapshot: null, priorDifferential: {passed: true}}});
  await writeFile(join(runtime, 'dist/server.js'), 'untested change');
  await assert.rejects(admitSnapshot(registry, {runtime, expectedRuntime,
    receipt: {releaseReady: true, priorSnapshot: first.id, priorDifferential: {passed: true}}}), /Changed tested implementation/);
  assert.equal((await priorSnapshot(registry)).id, first.id);
});

test('admission rejects changed offline guard bytes and preserves the prior snapshot', async t => {
  const store = await mkdtemp(join(tmpdir(), 'release-guard-check-'));
  t.after(() => rm(store, {recursive: true, force: true}));
  const sha = bytes => createHash('sha256').update(bytes).digest('hex');
  const authored = {matchups: []};
  const report = {corpusIdentity: sha(JSON.stringify(authored)), offlineGuardIdentity: sha('tested guard'), runtimes: []};
  const runs = {baseline: [], candidate: []};
  const sources = {
    'offline.mjs': 'tested guard',
    'controlled-corpus.json': JSON.stringify({...authored, identity: report.corpusIdentity}),
    'paired-results.json': JSON.stringify({report, runs}),
  };
  const artifacts = [];
  for (const [file, bytes] of Object.entries(sources)) {
    const source = join(store, file);
    await writeFile(source, bytes);
    artifacts.push({file, source});
  }
  const registry = join(store, 'registry');
  const first = await admitSnapshot(registry, {artifacts, expectedEvidence: {report, runs},
    receipt: {releaseReady: true, priorSnapshot: null, priorDifferential: {passed: true}}});
  await writeFile(join(store, 'offline.mjs'), 'untested guard');
  await assert.rejects(admitSnapshot(registry, {artifacts, expectedEvidence: {report, runs},
    receipt: {releaseReady: true, priorSnapshot: first.id, priorDifferential: {passed: true}}}), /Changed tested offline guard/);
  assert.equal((await priorSnapshot(registry)).id, first.id);
});
