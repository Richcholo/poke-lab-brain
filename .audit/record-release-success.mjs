import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {reviewedInputs, releaseReview} from '../scripts/release-certification.mjs';
const read = async file => JSON.parse(await readFile(file, 'utf8'));
const execution = await read('.audit/verify-final-exit.json');
assert.equal(execution.exitCode, 0);
const log = await readFile('.audit/verify-final.log', 'utf8');
const tests = Object.fromEntries(['tests', 'pass', 'fail', 'cancelled', 'skipped', 'todo'].map(key => {
  const match = log.match(new RegExp('ℹ ' + key + ' ([0-9]+)'));
  assert.ok(match, 'Missing final test counter: ' + key);
  return [key, Number(match[1])];
}));
assert.ok(tests.tests > 0);
assert.equal(tests.pass, tests.tests);
for (const key of ['fail', 'cancelled', 'skipped', 'todo']) assert.equal(tests[key], 0);
const pokebench = await read('reports/pokebench.json');
const release = await read('reports/release.json');
assert.equal(pokebench.releaseReady, true);
assert.deepEqual(release.release, pokebench.release);
assert.deepEqual(release.admission, pokebench.admission);
assert.equal(release.admission.status, 'admitted');
assert.equal(release.release.compatibility.passed, true);
assert.equal(release.release.compatibility.exitCode, 0);
const compatibilityExact = await read('.audit/compatibility-exact.json');
assert.equal(compatibilityExact.exitCode, 0);
assert.deepEqual(compatibilityExact.files, release.release.compatibility.files);
assert.equal(compatibilityExact.counts.tests, release.release.compatibility.tests);
assert.equal(compatibilityExact.counts.pass, compatibilityExact.counts.tests);
for (const key of ['fail', 'cancelled', 'skipped', 'todo']) assert.equal(compatibilityExact.counts[key], 0);
const review = await releaseReview();
assert.equal(review.approved, true);
assert.deepEqual(await reviewedInputs(), (await read('.audit/cli-independent-review.json')).files);
const repeats = await read('.audit/final-repeat-validation.json');
assert.equal(repeats.releaseReady, true);
assert.equal(repeats.rawReconstruction, true);
for (const row of Object.values(repeats.equality)) {
  assert.equal(row.attemptsBytesEqual, true);
  assert.equal(row.attemptsStructurallyEqual, true);
  assert.equal(row.evidenceByteMismatches, 0);
  assert.equal(row.evidenceStructuralMismatches, 0);
}
const launcher = await read('.audit/launcher-final.json');
assert.equal(launcher.releaseReady, true);
assert.equal(launcher.snapshot, release.admission.id);
assert.equal(launcher.observations.length, 4);
assert.equal(launcher.rejectedCandidatePreservedLatest, true);
assert.equal(launcher.archivedGuardDeniedNetwork, true);
assert.equal(launcher.copiedRuntimeVerified, true);
const paired = await read('.local/replay/v4-corpus/results.json');
const unresolved = paired.runs.candidate[0].filter(row => row.status === 'unresolved').map(row =>
  ({id: row.id, format: row.format, reasons: row.reasons}));
await writeFile('.audit/unresolved-matchups-final.json', JSON.stringify(unresolved, null, 2));
const result = {releaseReady: true, verification: {...execution, tests, log: '.audit/verify-final.log'},
  compatibility: {...release.release.compatibility, exactCounters: compatibilityExact.counts, rawCounterLog: '.audit/compatibility-exact.tap'}, repeats, review, admission: release.admission, launcher,
  mandatoryBenchmarks: pokebench.cases.map(({id, passed, deterministic}) => ({id, passed, deterministic})),
  profiles: pokebench.profiles.map(({id, releaseReady, coverageStatus, blockers}) => ({id, releaseReady, coverageStatus, blockers})),
  sourceCorpus: pokebench.baseline.audited, unresolvedMatchups: {count: unresolved.length, file: '.audit/unresolved-matchups-final.json'},
  skips: ['Fresh live routing not run. Historical 8/8 OpenCode provenance only.', 'Cross-family review unavailable. Independent same-family review completed.']};
assert.equal(result.sourceCorpus.total.scenarios, 560);
assert.equal(result.sourceCorpus.total.complete, 0);
assert.equal(result.sourceCorpus.total.incomplete, 560);
assert.equal(result.sourceCorpus.total.unresolved, 560);
assert.ok(result.mandatoryBenchmarks.every(row => row.passed && row.deterministic));
await writeFile('.audit/final-result.json', JSON.stringify(result, null, 2));
console.log(JSON.stringify({releaseReady: true, exitCode: execution.exitCode, tests,
  compatibilityTests: result.compatibility.tests, counts: repeats.counts,
  snapshot: release.admission.id, unresolvedMatchups: unresolved.length}, null, 2));
