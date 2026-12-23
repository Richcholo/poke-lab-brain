import assert from 'node:assert/strict';
import {readFile, readdir, mkdir, writeFile, unlink} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
async function inputs(directory) {
  const files = [];
  for (const entry of await readdir(resolve(root, directory), {withFileTypes: true})) {
    const path = `${directory}/${entry.name}`;
    if (entry.isDirectory()) files.push(...await inputs(path));
    else if (entry.isFile()) files.push(path);
  }
  return files.sort();
}
export function normalizedResults(output) {
  return output.trim().split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line))
    .sort((a, b) => a.name.localeCompare(b.name) || a.type.localeCompare(b.type));
}
export function normalizeEvidence(value) {
  if (Array.isArray(value)) return value.map(normalizeEvidence);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key,
      typeof value.url === 'string' && value.url.startsWith('file:') && key === 'retrievedAt' ? '<local-file-mtime>' :
        normalizeEvidence(child)]));
  }
  if (typeof value === 'string' && value.startsWith('file:')) {
    const url = new URL(value);
    return `file:///<workspace>/${url.pathname.split('/').at(-1)}`;
  }
  return value;
}
export async function benchmark() {
  const manifest = JSON.parse(await readFile(new URL('../benchmarks/pokebench.json', import.meta.url), 'utf8'));
  assert.deepEqual(manifest.cases.map(entry => entry.id), Array.from({length: 12}, (_, index) => `PB${String(index + 1).padStart(2, '0')}`));
  const lock = JSON.parse(await readFile(new URL('../package-lock.json', import.meta.url), 'utf8'));
  for (const [name, version] of Object.entries(manifest.versions)) assert.equal(lock.packages[`node_modules/${name}`].version, version);
  await mkdir(resolve(root, 'reports'), {recursive: true});
  const inputFiles = [...await inputs('test'), ...await inputs('src'), ...await inputs('benchmarks'), 'scripts/pokebench.mjs',
    'scripts/benchmark-reporter.mjs', 'package-lock.json'].sort();
  const inputDigest = createHash('sha256');
  for (const file of inputFiles) inputDigest.update(file).update('\0').update(await readFile(resolve(root, file))).update('\0');
  const cases = [];
  for (const entry of manifest.cases) {
    const inputHash = createHash('sha256').update(await readFile(resolve(root, entry.file))).digest('hex');
    const runs = [];
    for (let repeat = 0; repeat < 2; repeat++) {
      const capture = resolve(root, `reports/${entry.id}-${repeat}.capture.jsonl`);
      await writeFile(capture, '', {mode: 0o600});
      const child = spawnSync(process.execPath, ['--import', './test/offline.mjs', '--test',
        '--test-reporter=./scripts/benchmark-reporter.mjs', `--test-name-pattern=^${entry.id}(?:[: ]|$)`, entry.file],
      {cwd: root, env: {...process.env, POKE_LAB_TOOL_PROFILE: manifest.profile, POKEBENCH_CAPTURE: capture,
        NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --import=${pathToFileURL(resolve(root, 'test/offline.mjs')).href}`.trim()}, encoding: 'utf8', timeout: 120_000});
      let captured;
      try { captured = await readFile(capture, 'utf8'); } finally { await unlink(capture); }
      const results = normalizedResults(child.stdout ?? '');
      const engineResults = captured.trim().split(/\r?\n/).filter(Boolean)
        .map(line => {
          const {name, result} = JSON.parse(line);
          return normalizeEvidence({name, isError: Boolean(result.isError), data: result.structuredContent ?? result.content});
        });
      runs.push({passed: child.status === 0 && engineResults.length > 0 && results.some(row => row.type === 'test:pass' && !row.skipped && row.name.startsWith(entry.id)) &&
        !results.some(row => row.type === 'test:fail' || row.todo), results, calls: engineResults.length,
        evidenceHash: createHash('sha256').update(JSON.stringify(engineResults)).digest('hex')});
    }
    const deterministic = JSON.stringify(runs[0]) === JSON.stringify(runs[1]);
    cases.push({id: entry.id, file: entry.file, inputHash, reference: entry.reference,
      passed: runs.every(run => run.passed) && deterministic, deterministic, calls: runs[0].calls,
      evidenceHash: runs[0].evidenceHash, results: runs[0].results});
  }
  // shortcut: release certification awaits reviewed profiles, A/B replay and live routing; wire their attestations before release.
  const report = {schemaVersion: 1, versions: manifest.versions, inputDigest: inputDigest.digest('hex'), profile: manifest.profile, network: 'denied',
    review: manifest.review, deterministicPassed: cases.every(entry => entry.passed), releaseReady: false,
    blockers: ['Independent review of expected results is pending.', 'A pinned isolated v1/v2 replay with reviewed canonical adapters is required.',
      'Reviewed production OU/National Dex snapshots and separate live routing evidence are required.'], cases};
  await writeFile(resolve(root, 'reports/pokebench.json'), `${JSON.stringify(report, null, 2)}\n`, {mode: 0o600});
  return report;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const report = await benchmark();
    console.log(JSON.stringify(report, null, 2));
    if (!report.deterministicPassed) process.exitCode = 1;
  } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
}
