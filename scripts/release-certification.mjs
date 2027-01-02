import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {cp, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, writeFile} from 'node:fs/promises';
import {spawn, spawnSync} from 'node:child_process';
import {dirname, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {normalizeEvidence} from './benchmark-evidence.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const formats = ['gen9ou', 'gen9nationaldex'];
const families = ['berry', 'entry', 'recovery', 'immunity', 'resource'];
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const hash = value => digest(JSON.stringify(value));
export const reviewFiles = ['scripts/check-events.mjs', 'scripts/controlled-oracle.mjs', 'scripts/v4-baseline.mjs',
  'scripts/pokebench.mjs', 'scripts/pokebench-cli.mjs', 'scripts/benchmark-evidence.mjs', 'scripts/release-certification.mjs',
  'package.json', 'test/pokebench.test.mjs', 'benchmarks/calculation-reference.json',
  'benchmarks/workbench-reference.json', 'benchmarks/event-reference.mjs', 'benchmarks/champions-reference.mjs',
  'test/battle-events.test.mjs', 'test/release-certification.test.mjs', 'src/battle-events.ts'];

export async function reviewedInputs(directory = root) {
  return Object.fromEntries(await Promise.all(reviewFiles.map(async file =>
    [file, digest(await readFile(resolve(directory, file)))])));
}
export async function releaseReview(directory = root) {
  const review = await readFile(resolve(directory, 'benchmarks/release-review.json'), 'utf8').then(JSON.parse).catch(() => null);
  const approved = review?.status === 'approved' && review.reviewers?.length > 0 &&
    JSON.stringify(review.files) === JSON.stringify(await reviewedInputs(directory));
  return {approved, status: approved ? 'approved' : 'unresolved', identity: review && hash(review),
    reviewers: review?.reviewers ?? [], reason: approved ? null : 'Independent review is missing or its reviewed files changed.'};
}

export async function releaseCompatibility() {
  const files = ['test/profile.test.mjs', 'test/calculation-context.test.mjs', 'test/verify.test.mjs',
    'test/sandbox.test.mjs', 'test/slots.test.mjs', 'test/forum-publish.test.mjs', 'test/engine-profiles.test.mjs',
    'test/mcp-skills.test.mjs', 'test/routing.test.mjs', 'test/skills.test.mjs', 'test/release-certification.test.mjs'];
  const env = {...process.env};
  for (const key of ['NODE_TEST_CONTEXT', 'POKEBENCH_CAPTURE', 'TEST_UPSTREAM', 'POKE_LAB_INDEX']) delete env[key];
  const execution = spawnSync(process.execPath, ['--test', '--test-reporter=tap', '--test-concurrency=1', ...files],
    {cwd: root, env, encoding: 'utf8', timeout: 240_000, maxBuffer: 8_000_000});
  const skills = [];
  const baseline = JSON.parse(await readFile(resolve(root, 'benchmarks/derived-corpus.json'), 'utf8')).baselineRevision;
  for (const name of (await readdir(resolve(root, '.agents/skills'))).sort()) {
    const file = '.agents/skills/' + name;
    const before = spawnSync('git', ['show', baseline + ':' + file], {cwd: root});
    const bytes = await readFile(resolve(root, file));
    skills.push({file, sha256: digest(bytes), unchanged: before.status === 0 && bytes.equals(before.stdout)});
  }
  const output = execution.stdout + execution.stderr;
  const tests = Number(output.match(/(?:# |ℹ )tests ([0-9]+)/)?.[1] ?? 0);
  return {passed: execution.status === 0 && tests > 0 && skills.length === 8 && skills.every(row => row.unchanged),
    exitCode: execution.status, tests, files, evidenceIdentity: digest(output), skills,
    checks: ['6 core / 14 full tools', 'legacy and compact contexts', 'gateway parity',
      'sandbox evidence and promotion', 'forum refresh isolation', 'claim gate negative controls'],
    output: execution.status === 0 ? undefined : output};
}

export function releaseCertification(report, {review, compatibility, prior, rows, corpus, referenceOutcomes, rawVerified}) {
  const derived = report.derivedCorpus;
  const rowIntegrity = corpus?.matchups?.length === rows.length && rows.every((row, index) => {
    const expected = corpus.matchups[index];
    return row.id === expected.id && row.format === expected.format && row.certified === (row.status === 'passed') &&
      JSON.stringify(row.requiredClaims.map(claim => claim.id)) === JSON.stringify(expected.requiredClaims.map(claim => claim.claim)) &&
      (!row.certified || row.requiredClaims.every(claim => claim.status === 'passed' && claim.proof?.inputIdentity === claim.id));
  });
  const certifiedMatchups = rows.filter(row => row.certified && row.status === 'passed').map(row =>
    ({id: row.id, format: row.format, verdict: row.verdict, requiredClaims: row.requiredClaims.map(claim => claim.id)}));
  const regressions = [];
  for (const format of formats) {
    const before = prior?.receipt.referenceOutcomes?.[format];
    const after = referenceOutcomes[format];
    if (!before || !Object.keys(before).length) regressions.push({format, scope: 'mandatory', reason: 'missing_prior_evidence'});
    else for (const [id, outcome] of Object.entries(before)) {
      if (after?.[id] !== outcome) regressions.push({format, id, reason: 'mandatory_outcome_changed'});
    }
  }
  for (const before of prior?.receipt.certifiedMatchups ?? []) {
    const after = certifiedMatchups.find(row => row.id === before.id);
    if (JSON.stringify(after) !== JSON.stringify(before)) regressions.push({format: before.format, id: before.id, reason: 'certified_matchup_changed'});
  }
  const profiles = report.profiles.map(profile => {
    const corpus = derived?.formats?.find(row => row.format === profile.id);
    const mandatory = families.every(family => profile.certifiedScopes.some(scope => scope.family === family));
    const coverage = corpus?.candidate;
    const selected = rows.filter(row => row.format === profile.id);
    const rowCountsMatch = coverage && ['passed', 'failed', 'unresolved'].every(status =>
      selected.filter(row => row.status === status).length === coverage[status]) && selected.length === coverage.attempted;
    const accounted = coverage && coverage.complete === corpus.matchups && coverage.incomplete === 0 &&
      coverage.attempted === corpus.matchups && coverage.passed + coverage.failed + coverage.unresolved === corpus.matchups &&
      coverage.certified === coverage.passed && coverage.passed > 0 && coverage.failed === 0;
    const blockers = [];
    if (!profile.available || !profile.verified || !mandatory) blockers.push('missing_mandatory_mechanics_evidence');
    if (!corpus || !accounted || !rowIntegrity || !rowCountsMatch || !derived.closureReady || !derived.deterministic || derived.repeatsPerRuntime !== 2 || !rawVerified) blockers.push('missing_verified_controlled_corpus');
    if (corpus && (corpus.regressions.known || coverage.failed || coverage.unresolvedReasons.oracle_mismatch)) blockers.push('known_oracle_mismatch');
    if (!prior || regressions.some(row => row.format === profile.id)) blockers.push('prior_snapshot_differential_failed');
    if (!review.approved) blockers.push('independent_review_unresolved');
    if (!compatibility.passed) blockers.push('compatibility_unresolved');
    if (!report.gen9DeterministicPassed) blockers.push('mandatory_regressions_failed');
    const releaseReady = formats.includes(profile.id) && blockers.length === 0;
    return {...profile, releaseReady, status: !profile.available ? 'unavailable' : releaseReady ? 'ready' : 'unresolved',
      sourceCorpus: profile.corpus, corpus: coverage ?? null, coverageStatus: coverage?.unresolved ? 'partial' : coverage ? 'complete' : 'unresolved',
      gain: corpus?.gain ?? null, blockers,
      unresolved: [...profile.unresolved, ...(coverage?.unresolved ? [{code: 'controlled_matchups_unresolved', count: coverage.unresolved, reasons: coverage.unresolvedReasons}] : [])]};
  });
  const receipt = {schemaVersion: 1, scope: 'Listed independently certified claims and authored controlled matchups only.',
    releaseReady: formats.every(id => profiles.some(profile => profile.id === id && profile.releaseReady)),
    priorSnapshot: prior?.id ?? null, priorDifferential: {passed: Boolean(prior) && regressions.length === 0,
      mandatoryAssessed: Object.values(prior?.receipt.referenceOutcomes ?? {}).reduce((sum, scopes) => sum + Object.keys(scopes).length, 0),
      matchupsAssessed: prior?.receipt.certifiedMatchups?.length ?? 0, regressions},
    review, compatibility, profiles, referenceOutcomes, certifiedMatchups,
    sourceCorpus: report.baseline, corpusIdentity: derived?.corpusIdentity ?? null, oracle: derived?.oracle ?? null,
    evidenceIdentity: derived?.evidenceIdentity ?? null, pinsIdentity: report.pinsIdentity,
    adapterIdentity: report.adapterIdentity, fixtureIdentity: report.fixtureIdentity, inputDigest: report.inputDigest,
    runtime: derived?.runtimes?.find(row => row.kind === 'candidate') && Object.fromEntries(
      ['node', 'platform', 'arch'].map(key => [key, derived.runtimes.find(row => row.kind === 'candidate')[key]])),
    routing: {status: 'historical', passed: 8, total: 8, record: 'docs/skill-scenarios.md', freshLiveChecks: false},
    evaluation: {network: 'denied', forumDatabaseIncluded: false}};
  return {...receipt, identity: hash(receipt)};
}

export async function verifyCorpusCaptures(report) {
  const {executeControlledCorpus, corpusComparison} = await import('./v4-baseline.mjs');
  const corpus = JSON.parse(await readFile(resolve(root, report.corpusFile), 'utf8'));
  const {identity, ...authored} = corpus;
  assert.equal(hash(authored), identity, 'Changed authored corpus');
  assert.equal(identity, report.corpusIdentity);
  const contract = JSON.parse(await readFile(resolve(root, 'benchmarks/controlled-corpus.json'), 'utf8'));
  assert.equal(identity, contract.identity, 'Unpinned controlled corpus');
  const runs = {baseline: [], candidate: []};
  assert.equal(report.repeatsPerRuntime, 2);
  assert.equal(report.deterministic, true);
  for (const kind of ['baseline', 'candidate']) {
    const runtime = report.runtimes.find(row => row.kind === kind);
    const directory = resolve(root, '.local/replay/v4-corpus/runtimes', runtime.sourceIdentity);
    const runtimePins = kind === 'candidate' ? await snapshotProfiles(directory) : undefined;
    assert.equal(runtime.captures.length, 2);
    let previous;
    for (const capture of runtime.captures) {
      const data = JSON.parse(await readFile(resolve(capture.workspace, 'attempts.json'), 'utf8'));
      assert.equal(data.corpusIdentity, report.corpusIdentity);
      assert.equal(data.evidence.length, report.claims);
      assert.equal(new Set(data.evidence.map(row => row.id)).size, report.claims);
      assert.equal(hash(data.evidence), capture.evidenceIdentity);
      if (previous) assert.deepEqual(data, previous, 'Repeated raw evidence or verdicts changed');
      previous = data;
      const raw = new Map();
      for (const entry of data.evidence) {
        assert.match(entry.id, /^[a-f0-9]{64}$/);
        raw.set(entry.id, entry);
      }
      const rows = await executeControlledCorpus(corpus, {runtimePins, callTool: async (tool, input) => {
        assert.equal(tool, 'damage');
        const id = hash(input);
        assert.ok(raw.has(id), 'Missing raw input claim');
        const entry = raw.get(id);
        const bytes = gunzipSync(await readFile(resolve(capture.workspace, 'evidence', id + '.json.gz')));
        assert.equal(bytes.length, entry.bytes);
        assert.equal(digest(bytes), entry.sha256);
        raw.delete(id);
        return JSON.parse(bytes);
      }});
      assert.equal(raw.size, 0, 'Foreign raw claims');
      assert.deepEqual(normalizeEvidence(rows), normalizeEvidence(data.rows), 'Raw captures disagree with certified verdicts');
      runs[kind].push(normalizeEvidence(rows));
    }
  }
  assert.equal(hash(runs), report.evidenceIdentity, 'Changed paired execution identity');
  const comparison = corpusComparison(corpus, runs.baseline[0], runs.candidate[0]);
  for (const [key, value] of Object.entries(comparison)) {
    if (key !== 'limitations' && key !== 'closureReady') assert.deepEqual(report[key], value, 'Changed corpus summary: ' + key);
  }
  return {runs, corpus};
}

export async function snapshotProfiles(runtime) {
  const probe = spawnSync(process.execPath, ['--preserve-symlinks', '--import', pathToFileURL(resolve(root, 'test/offline.mjs')).href,
    '--input-type=module', '-e', "import {engineProfiles} from './dist/engine-profiles.js'; console.log(JSON.stringify(await engineProfiles()))"],
    {cwd: runtime, encoding: 'utf8', maxBuffer: 8_000_000});
  assert.equal(probe.status, 0, probe.stderr);
  return JSON.parse(probe.stdout);
}

export async function verifyRuntimeCopy(directory, expected) {
  for (const {file, sha256} of expected.implementation) {
    assert.equal(digest(await readFile(resolve(directory, 'dist', file))), sha256, 'Changed tested implementation: ' + file);
  }
  assert.deepEqual((await readdir(resolve(directory, 'dist'))).filter(file => file.endsWith('.js')).sort(),
    expected.implementation.map(row => row.file), 'Changed implementation inventory');
  assert.equal(digest(await readFile(resolve(directory, 'package-lock.json'))), expected.lockfileIdentity, 'Changed tested lockfile');
  if (expected.packages) {
    const pins = await snapshotProfiles(directory);
    for (const before of expected.packages) assert.deepEqual(pins.packages.find(row => row.name === before.name), before, 'Changed tested runtime package: ' + before.name);
    for (const before of expected.profiles ?? []) assert.equal(pins.profiles.find(row => row.id === before.id)?.identity,
      before.profileIdentity, 'Changed tested rules, data, adapter or fixture profile: ' + before.id);
  }
}

async function verifyEvidenceCopy(directory, {report, runs}) {
  assert.equal(digest(await readFile(resolve(directory, 'offline.mjs'))), report.offlineGuardIdentity, 'Changed tested offline guard');
  const paired = JSON.parse(await readFile(resolve(directory, 'paired-results.json'), 'utf8'));
  assert.deepEqual(paired.report, report, 'Changed copied paired report');
  assert.deepEqual(paired.runs, runs, 'Changed copied certified rows');
  const corpus = JSON.parse(await readFile(resolve(directory, 'controlled-corpus.json'), 'utf8'));
  const {identity, ...authored} = corpus;
  assert.equal(hash(authored), report.corpusIdentity, 'Changed copied controlled definitions');
  assert.equal(identity, report.corpusIdentity);
  for (const runtime of report.runtimes) for (const [repeat, capture] of runtime.captures.entries()) {
    const workspace = resolve(directory, runtime.kind + '-' + repeat);
    const data = JSON.parse(await readFile(resolve(workspace, 'attempts.json'), 'utf8'));
    assert.equal(hash(data.evidence), capture.evidenceIdentity, 'Changed copied evidence manifest');
    assert.deepEqual(data.rows, runs[runtime.kind][repeat], 'Changed copied capture rows');
    for (const entry of data.evidence) {
      const bytes = gunzipSync(await readFile(resolve(workspace, 'evidence', entry.id + '.json.gz')));
      assert.equal(bytes.length, entry.bytes);
      assert.equal(digest(bytes), entry.sha256, 'Changed copied raw evidence');
    }
  }
}

async function filesIn(directory, prefix = '') {
  const files = [];
  for (const entry of await readdir(resolve(directory, prefix), {withFileTypes: true})) {
    const file = prefix ? prefix + '/' + entry.name : entry.name;
    assert.ok(!entry.isSymbolicLink(), 'Mutable symbolic link in snapshot: ' + file);
    if (entry.isDirectory()) files.push(...await filesIn(directory, file));
    else if (file !== 'snapshot.json') files.push({file, sha256: digest(await readFile(resolve(directory, file)))});
  }
  return files.sort((a, b) => a.file.localeCompare(b.file));
}
export async function readSnapshot(store, id) {
  assert.match(id, /^[a-f0-9]{64}$/);
  const directory = resolve(store, id);
  assert.equal((await lstat(directory)).isSymbolicLink(), false);
  const snapshot = JSON.parse(await readFile(resolve(directory, 'snapshot.json'), 'utf8'));
  assert.equal(snapshot.id, id);
  assert.equal(hash(snapshot.files), id, 'Changed snapshot manifest');
  assert.deepEqual(await filesIn(directory), snapshot.files, 'Changed immutable snapshot bytes');
  const receipt = JSON.parse(await readFile(resolve(directory, 'receipt.json'), 'utf8'));
  return {id, directory, receipt};
}
export async function priorSnapshot(store) {
  for (const name of ['latest', 'anchor']) {
    const pointer = await readFile(resolve(store, name + '.json'), 'utf8').catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (pointer) return readSnapshot(store, JSON.parse(pointer).id);
  }
  return null;
}

export async function archiveSnapshot(store, {receipt, runtime, expectedRuntime, expectedEvidence, artifacts = []}) {
  await mkdir(store, {recursive: true});
  const temporary = await mkdtemp(resolve(store, '.pending-'));
  try {
    if (runtime) {
      const dependencies = resolve(runtime, 'node_modules');
      await cp(runtime, resolve(temporary, 'runtime'), {recursive: true, dereference: true,
        filter: source => resolve(source) !== dependencies});
      await cp(await realpath(dependencies), resolve(temporary, 'runtime/node_modules'), {recursive: true, dereference: true});
      if (expectedRuntime) await verifyRuntimeCopy(resolve(temporary, 'runtime'), expectedRuntime);
    }
    for (const {file, source} of artifacts) {
      assert.ok(/^[a-zA-Z0-9/_.-]+$/.test(file) && !file.split('/').includes('..') && !file.startsWith('/'));
      await mkdir(dirname(resolve(temporary, 'evidence', file)), {recursive: true});
      await cp(source, resolve(temporary, 'evidence', file), {recursive: true, dereference: true});
    }
    if (expectedEvidence) await verifyEvidenceCopy(resolve(temporary, 'evidence'), expectedEvidence);
    await writeFile(resolve(temporary, 'receipt.json'), JSON.stringify(receipt, null, 2) + '\n');
    const files = await filesIn(temporary);
    const id = hash(files);
    await writeFile(resolve(temporary, 'snapshot.json'), JSON.stringify({schemaVersion: 1, id, files}, null, 2) + '\n');
    try { await rename(temporary, resolve(store, id)); }
    catch (error) { if (!['EEXIST', 'ENOTEMPTY', 'EPERM'].includes(error.code)) throw error; await readSnapshot(store, id); }
    return await readSnapshot(store, id);
  } finally { await rm(temporary, {recursive: true, force: true}); }
}
export async function admitSnapshot(store, candidate) {
  assert.equal(candidate.receipt.releaseReady, true, 'Unverified candidate cannot replace the verified snapshot');
  assert.equal(candidate.receipt.priorDifferential.passed, true, 'Prior snapshot differential failed');
  await mkdir(store, {recursive: true});
  const lock = resolve(store, '.admission-lock');
  await mkdir(lock);
  try {
  const previous = await priorSnapshot(store);
  assert.equal(candidate.receipt.priorSnapshot, previous?.id ?? null, 'Latest verified snapshot changed during validation');
  const snapshot = await archiveSnapshot(store, candidate);
  const current = await priorSnapshot(store);
  assert.equal(current?.id ?? null, previous?.id ?? null, 'Concurrent snapshot admission');
  const temporary = resolve(store, '.latest-' + process.pid + '.json');
  await writeFile(temporary, JSON.stringify({id: snapshot.id}) + '\n');
  await rename(temporary, resolve(store, 'latest.json'));
  return {id: snapshot.id, previous: previous?.id ?? null, status: 'admitted', directory: snapshot.directory};
  } finally { await rm(lock, {recursive: true}); }
}

export async function probeReferences(runtime) {
  const {Client} = await import('@modelcontextprotocol/sdk/client/index.js');
  const {StdioClientTransport} = await import('@modelcontextprotocol/sdk/client/stdio.js');
  const {checkCase, verifyReferences} = await import('./check-events.mjs');
  const {cases} = await import('../benchmarks/event-reference.mjs');
  verifyReferences();
  const transport = new StdioClientTransport({command: process.execPath, args: ['--preserve-symlinks',
    '--import', pathToFileURL(resolve(root, 'test/offline.mjs')).href, resolve(runtime, 'dist/server.js')],
    cwd: runtime, env: {...process.env, POKE_LAB_TOOL_PROFILE: 'full'}, stderr: 'pipe'});
  const client = new Client({name: 'release-prior-snapshot-probe', version: '1'});
  const outputs = {};
  try {
    await client.connect(transport);
    const status = (await client.callTool({name: 'status', arguments: {}})).structuredContent.data.engineProfiles;
    for (const row of cases) {
      const result = await client.callTool({name: row.tool, arguments: row.input});
      assert.ok(!result.isError);
      const outcome = checkCase(row, result.structuredContent);
      const claim = result.structuredContent.data.claims[0];
      const profile = status.profiles.find(profile => profile.id === row.format);
      assert.equal(claim.evidence.profileIdentity, profile.identity);
      (outputs[row.format] ??= {})[row.id] = hash({claim: claim.claim, state: claim.state, status: claim.status, outcome});
    }
    return {outputs, profiles: status.profiles};
  } finally { await client.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const store = resolve(root, '.local/releases');
    const args = process.argv.slice(2);
    if (args[0] === '--anchor' && args.length === 3) {
      assert.equal(await priorSnapshot(store), null, 'A verified prior snapshot already exists');
      const report = JSON.parse(await readFile(resolve(args[1]), 'utf8'));
      const results = JSON.parse(await readFile(resolve(args[2]), 'utf8'));
      assert.equal(report.gen9DeterministicPassed, true);
      assert.equal(report.derivedCorpus.closureReady, true);
      assert.equal(report.derivedCorpus.candidate.failed, 0);
      assert.deepEqual(report.derivedCorpus, results.report);
      const verified = await verifyCorpusCaptures(report.derivedCorpus);
      assert.deepEqual(verified.runs, results.runs);
      const candidate = report.derivedCorpus.runtimes.find(row => row.kind === 'candidate');
      const runtime = resolve(root, '.local/replay/v4-corpus/runtimes', candidate.sourceIdentity);
      const probe = await probeReferences(runtime);
      for (const profile of report.profiles.filter(row => formats.includes(row.id))) {
        assert.equal(profile.verified, true);
        assert.equal(probe.profiles.find(row => row.id === profile.id).identity, profile.profileIdentity);
      }
      const receipt = {schemaVersion: 1, kind: 'mechanics-anchor', releaseReady: false, referenceOutcomes: probe.outputs,
        certifiedMatchups: results.runs.candidate[0].filter(row => row.certified).map(row =>
          ({id: row.id, format: row.format, verdict: row.verdict, requiredClaims: row.requiredClaims.map(claim => claim.id)}))};
      const snapshot = await archiveSnapshot(store, {receipt, runtime, expectedRuntime: candidate, artifacts: [
        {file: 'prior-report.json', source: resolve(args[1])}, {file: 'prior-results.json', source: resolve(args[2])}]});
      await writeFile(resolve(store, 'anchor.json'), JSON.stringify({id: snapshot.id}) + '\n', {flag: 'wx'});
      console.log(JSON.stringify({id: snapshot.id, status: 'verified-mechanics-anchor', releaseReady: false}));
    } else {
      assert.ok(args[0] === '--start' && args.length <= 2, 'Use --start [snapshot-id] or --anchor <verified-report> <paired-results>');
      const snapshot = args[1] ? await readSnapshot(store, args[1]) : await priorSnapshot(store);
      assert.equal(snapshot?.receipt.releaseReady, true, 'No verified release snapshot. Run the release gate first.');
      for (const key of ['node', 'platform', 'arch']) assert.equal(
        {node: process.version, platform: process.platform, arch: process.arch}[key], snapshot.receipt.runtime[key], 'Unverified execution runtime: ' + key);
      const child = spawn(process.execPath, ['--preserve-symlinks', '--import', pathToFileURL(resolve(snapshot.directory, 'evidence/offline.mjs')).href,
        resolve(snapshot.directory, 'runtime/dist/server.js')], {stdio: 'inherit'});
      child.on('error', error => { console.error(error.message); process.exitCode = 1; });
      child.on('exit', (code, signal) => { if (signal) process.kill(process.pid, signal); else process.exitCode = code ?? 1; });
    }
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
