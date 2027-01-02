import assert from 'node:assert/strict';
import {readFile, readdir, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {gunzipSync} from 'node:zlib';
import {verifyCorpusCaptures} from '../scripts/release-certification.mjs';

const report = JSON.parse(await readFile('reports/v4-corpus.json'));
const paired = JSON.parse(await readFile('.local/replay/v4-corpus/results.json'));
assert.deepEqual(paired.report, report);
const equality = {};
for (const runtime of report.runtimes) {
  const [first, second] = runtime.captures.map(row => resolve(row.workspace));
  const a = await readFile(resolve(first, 'attempts.json'));
  const b = await readFile(resolve(second, 'attempts.json'));
  const files = (await readdir(resolve(first, 'evidence'))).sort();
  assert.deepEqual(files, (await readdir(resolve(second, 'evidence'))).sort());
  let byteMismatches = 0;
  let structuralMismatches = 0;
  for (const name of files) {
    const left = await readFile(resolve(first, 'evidence', name));
    const right = await readFile(resolve(second, 'evidence', name));
    if (!left.equals(right)) byteMismatches++;
    if (!isDeepStrictEqual(JSON.parse(gunzipSync(left)), JSON.parse(gunzipSync(right)))) structuralMismatches++;
  }
  equality[runtime.kind] = {attemptsBytesEqual: a.equals(b), attemptsStructurallyEqual: isDeepStrictEqual(JSON.parse(a), JSON.parse(b)),
    evidenceFiles: files.length, evidenceByteMismatches: byteMismatches, evidenceStructuralMismatches: structuralMismatches};
  assert.equal(a.equals(b), true, runtime.kind + ' attempts changed bytes');
  assert.deepEqual(JSON.parse(a), JSON.parse(b), runtime.kind + ' attempts changed structure');
  assert.equal(files.length, report.claims, 'Missing raw claim files');
  assert.equal(byteMismatches, 0, runtime.kind + ' compressed evidence changed bytes');
  assert.equal(structuralMismatches, 0, runtime.kind + ' evidence changed structure');
}
const counts = Object.fromEntries(Object.entries(paired.runs).map(([kind, runs]) => [kind, runs.map(rows =>
  Object.fromEntries(['gen9ou', 'gen9nationaldex'].map(format => [format, Object.fromEntries(['passed', 'failed', 'unresolved'].map(status =>
    [status, rows.filter(row => row.format === format && row.status === status).length]))])))]));
const reconstructed = await verifyCorpusCaptures(report);
assert.deepEqual(reconstructed.runs, paired.runs);
const pokebench = JSON.parse(await readFile('reports/pokebench.json'));
const result = {releaseReady: pokebench.releaseReady, deterministic: report.deterministic, counts, equality, rawReconstruction: true,
  formats: report.formats.map(row => ({format: row.format, gain: row.gain, unresolvedReasons: row.candidate.unresolvedReasons}))};
await writeFile('.audit/final-repeat-validation.json', JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
