import assert from 'node:assert/strict';
import {readFile, readdir, mkdir, writeFile, unlink, mkdtemp, rm, realpath} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {tmpdir} from 'node:os';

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
export function parseImportable(text) {
  assert.ok(typeof text === 'string' && Buffer.byteLength(text) <= 65536 && text.trim(), 'Invalid importable size or empty input');
  const blocks = text.trim().split(/\r?\n\s*\r?\n/);
  assert.ok(blocks.length <= 6, 'Importable contains more than six members');
  const sourceOnly = [];
  const statNames = {HP: 'hp', Atk: 'atk', Def: 'def', SpA: 'spa', SpD: 'spd', Spe: 'spe'};
  const roster = blocks.map((block, memberIndex) => {
    const [header, ...lines] = block.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const match = /^(.+?)(?: \(([MF])\))?(?: @ (.+))?$/.exec(header);
    assert.ok(match && !/[()]/.test(match[1]), 'Unsupported importable member header');
    const member = {species: match[1]};
    if (match[2]) sourceOnly.push({memberIndex, field: 'gender', value: match[2]});
    if (match[3]) member.item = match[3];
    for (const line of lines) {
      if (line.startsWith('- ')) {
        (member.moves ??= []).push(line.slice(2));
        assert.ok(member.moves.length <= 4 && line.length > 2, 'Invalid importable move list');
        continue;
      }
      const field = /^(Ability|Level|Tera Type|EVs|IVs): (.+)$/.exec(line);
      const nature = /^(.+) Nature$/.exec(line);
      assert.ok(field || nature, `Unsupported importable line: ${line}`);
      const key = nature ? 'nature' : {Ability: 'ability', Level: 'level', 'Tera Type': 'teraType', EVs: 'evs', IVs: 'ivs'}[field[1]];
      assert.ok(!Object.hasOwn(member, key), `Duplicate importable field: ${key}`);
      if (key === 'evs' || key === 'ivs') {
        member[key] = {};
        for (const investment of field[2].split(' / ')) {
          const stat = /^(\d+) (HP|Atk|Def|SpA|SpD|Spe)$/.exec(investment);
          assert.ok(stat && !Object.hasOwn(member[key], statNames[stat[2]]), 'Invalid importable stat investment');
          member[key][statNames[stat[2]]] = Number(stat[1]);
          assert.ok(Number.isSafeInteger(Number(stat[1])), 'Invalid importable stat value');
        }
      } else if (key === 'level') {
        assert.match(field[2], /^\d{1,3}$/, 'Invalid importable level');
        member.level = Number(field[2]);
      } else member[key] = nature ? nature[1] : field[2];
    }
    return member;
  });
  return {roster, sourceOnly};
}
export function adaptPokepaste(pasteUrl, text) {
  assert.match(pasteUrl, /^https:\/\/pokepast\.es\/[a-f0-9]{16}$/, 'Invalid PokePaste URL');
  const parsed = parseImportable(text), assumptions = [];
  for (const [memberIndex, member] of parsed.roster.entries()) {
    if (member.level !== undefined) continue;
    member.level = 100;
    assumptions.push({memberIndex, field: 'level', value: 100, basis: 'user-approved-pokepaste-max-level'});
  }
  return {...parsed, assumptions};
}
export function replayManifestHash(text) {
  return createHash('sha256').update(JSON.stringify(JSON.parse(text))).digest('hex');
}
export async function installedReplayDependencies(directory) {
  const lock = JSON.parse(await readFile(resolve(directory, 'package-lock.json'), 'utf8'));
  const direct = {...lock.packages[''].dependencies, ...lock.packages[''].devDependencies};
  const installed = {};
  for (const lockPath of Object.keys(lock.packages).filter(path => path.startsWith('node_modules/')).sort()) {
    const name = lockPath.slice('node_modules/'.length);
    let metadata;
    try { metadata = JSON.parse(await readFile(resolve(directory, lockPath, 'package.json'), 'utf8')); }
    catch (error) { if (error.code === 'ENOENT' && lock.packages[lockPath].optional) continue; throw error; }
    assert.equal(metadata.version, lock.packages[lockPath].version, `Installed replay dependency differs: ${name}`);
    if (!name.includes('node_modules/')) installed[name] = metadata.version;
  }
  return installed;
}
export async function replay({localRoot = resolve(root, '.local/replay'), v1Root} = {}) {
  const manifestBytes = await readFile(resolve(root, 'benchmarks/replay.json'));
  const manifest = JSON.parse(manifestBytes);
  assert.ok(v1Root, 'Local replay requires --v1-root containing the pinned git archive');
  assert.notEqual(await realpath(v1Root), await realpath(root), 'V1 must be isolated from the current checkout');
  const metadata = JSON.parse(await readFile(resolve(localRoot, 'metadata.json'), 'utf8'));
  const digest = bytes => createHash('sha256').update(bytes).digest('hex');
  const samples = [];
  for (const sample of manifest.samples) {
    assert.ok(/^imports\/[a-z0-9-]+\.txt$/.test(sample.localFile), 'Invalid local importable path');
    const bytes = await readFile(resolve(localRoot, sample.localFile));
    assert.equal(digest(bytes), sample.sha256, sample.id);
    assert.equal(bytes.length, sample.bytes, sample.id);
    const local = metadata.samples.find(entry => entry.id === sample.id);
    for (const [key, value] of Object.entries(sample)) assert.deepEqual(local?.[key], value, `${sample.id}.${key}`);
    const parsed = adaptPokepaste(sample.pasteUrl, new TextDecoder('utf-8', {fatal: true}).decode(bytes));
    assert.equal(parsed.roster.length, 6, sample.id);
    samples.push({...sample, ...parsed});
  }
  assert.ok(v1Root, 'Local replay requires --v1-root containing the pinned git archive');
  assert.notEqual(await realpath(v1Root), await realpath(root), 'V1 must be isolated from the current checkout');
  const ab = JSON.parse(await readFile(resolve(root, 'benchmarks/v1-v2.json'), 'utf8'));
  const git = args => {
    const child = spawnSync('git', args, {cwd: root, maxBuffer: 8_000_000});
    assert.equal(child.status, 0, child.stderr?.toString());
    return child.stdout;
  };
  const legacyFiles = git(['ls-tree', '-r', '--name-only', ab.v1Commit, 'src', 'package.json', 'package-lock.json', 'tsconfig.json'])
    .toString().trim().split(/\r?\n/);
  assert.deepEqual((await readdir(resolve(v1Root, 'src'))).sort(), legacyFiles.filter(file => file.startsWith('src/'))
    .map(file => file.slice(4)).sort(), 'Unexpected files in isolated V1 source directory');
  const legacyDigest = createHash('sha256');
  for (const file of legacyFiles) {
    const expected = git(['show', `${ab.v1Commit}:${file}`]);
    assert.deepEqual(await readFile(resolve(v1Root, file)), expected, `V1 archive mismatch: ${file}`);
    legacyDigest.update(file).update('\0').update(expected).update('\0');
  }
  const lock = JSON.parse(await readFile(resolve(root, 'package-lock.json'), 'utf8'));
  const legacyLock = JSON.parse(await readFile(resolve(v1Root, 'package-lock.json'), 'utf8'));
  for (const [name, entry] of Object.entries(legacyLock.packages)) {
    if (name) assert.deepEqual(lock.packages[name], entry, `Reused V1 dependency differs: ${name}`);
  }
  const installedReplayDependenciesResult = {v1: await installedReplayDependencies(v1Root), v2: await installedReplayDependencies(root)};
  await import('../test/offline.mjs');
  const offline = resolve(root, 'test/offline.mjs');
  const env = {...process.env, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --import=${pathToFileURL(offline).href}`.trim()};
  delete env.NODE_TEST_CONTEXT;
  delete env.POKE_LAB_INDEX;
  delete env.TEST_UPSTREAM;
  const build = spawnSync(process.execPath, [resolve(root, 'node_modules/typescript/bin/tsc'), '--project', resolve(v1Root, 'tsconfig.json')],
    {cwd: v1Root, env, encoding: 'utf8', timeout: 120_000});
  assert.equal(build.status, 0, build.stdout + build.stderr);
  const {Client} = await import('@modelcontextprotocol/sdk/client/index.js');
  const {StdioClientTransport} = await import('@modelcontextprotocol/sdk/client/stdio.js');
  const compiledImplementation = async directory => {
    const files = (await readdir(resolve(directory, 'dist'))).filter(file => file.endsWith('.js')).sort();
    const hashes = [];
    for (const file of files) hashes.push({file, sha256: digest(await readFile(resolve(directory, 'dist', file)))});
    return {files: hashes, sha256: digest(JSON.stringify(hashes))};
  };
  const versions = {node: process.version, v1Commit: ab.v1Commit, v1SourceDigest: legacyDigest.digest('hex'),
    v2Commit: git(['rev-parse', 'HEAD']).toString().trim(),
    v2TrackedChanges: git(['diff', '--name-only', 'HEAD']).toString().trim().split(/\r?\n/).filter(Boolean),
    v1Implementation: await compiledImplementation(v1Root), v2Implementation: await compiledImplementation(root),
    dependencies: digest(await readFile(resolve(root, 'package-lock.json'))), installedDependencies: installedReplayDependenciesResult,
    installedDependenciesDigest: createHash('sha256').update(JSON.stringify(installedReplayDependenciesResult)).digest('hex')};
  const work = await mkdtemp(resolve(tmpdir(), 'poke-replay-'));
  const runs = [];
  try {
    for (let repeat = 0; repeat < 2; repeat++) {
      const captures = {};
      for (const [version, directory] of [['v1', v1Root], ['v2', root]]) {
        const workspace = resolve(work, `${version}-${repeat}`);
        await mkdir(workspace);
        const transport = new StdioClientTransport({command: process.execPath, args: ['--import', pathToFileURL(offline).href, resolve(directory, 'dist/server.js')],
          cwd: directory, env: {...env, POKE_LAB_ROOT: workspace, POKE_LAB_TOOL_PROFILE: 'core'}, stderr: 'pipe'});
        let diagnostics = '';
        transport.stderr.on('data', chunk => { diagnostics = (diagnostics + chunk).slice(-4000); });
        const client = new Client({name: 'pokebench-replay', version: '1'});
        try {
          await client.connect(transport);
          const {tools} = await client.listTools();
          const calls = [];
          const call = async (operation, sample, name, args) => {
            const output = await client.callTool({name, arguments: args});
            assert.ok(!output.isError, `${version}.${operation}.${sample}: ${JSON.stringify(output)}`);
            const result = output.structuredContent ?? JSON.parse(output.content.find(entry => entry.type === 'text').text);
            calls.push({operation, sample, name, result: normalizeEvidence(result)});
          };
          for (const sample of samples) {
            await call('lookup', sample.id, version === 'v1' ? 'lookup_pokemon' : 'search_knowledge',
              {query: sample.roster[0].species, ...(version === 'v2' ? {kind: 'pokemon'} : {})});
            await call('baseline-validation', sample.id, 'validate_team', {roster: sample.roster});
            await call('coverage', sample.id, version === 'v1' ? 'check_type_coverage' : 'audit_team', {roster: sample.roster});
            const sameFormat = samples.filter(entry => entry.format === sample.format);
            const opponent = sameFormat[(sameFormat.indexOf(sample) + 1) % sameFormat.length];
            await call('matchup', sample.id, version === 'v1' ? 'evaluate_matchup' : 'audit_team', version === 'v1' ?
              {player: sample.roster, opponent: opponent.roster} : {roster: sample.roster, scope: {opponent: opponent.roster}});
            if (version === 'v2') await call('named-validation', sample.id, 'validate_team', {roster: sample.roster, scope: {format: sample.format}});
          }
          captures[version] = {tools: tools.map(tool => tool.name).sort(), calls};
        } catch (error) { throw new Error(`${version} replay failed: ${error.message}\n${diagnostics}`); }
        finally { await client.close(); }
      }
      runs.push(captures);
    }
  } finally { await rm(work, {recursive: true, force: true}); }
  assert.deepEqual(await compiledImplementation(root), versions.v2Implementation, 'V2 runtime changed during replay');
  assert.deepEqual(await compiledImplementation(v1Root), versions.v1Implementation, 'V1 runtime changed during replay');
  assert.deepEqual(runs[0], runs[1], 'Replay outputs changed across two isolated runs');
  const comparisons = samples.map(sample => {
    const get = (version, operation) => runs[0][version].calls.find(call => call.sample === sample.id && call.operation === operation).result;
    const coverageEqual = JSON.stringify(get('v1', 'coverage').data) === JSON.stringify(get('v2', 'coverage').data.structural);
    const matchupEqual = JSON.stringify(get('v1', 'matchup').data) === JSON.stringify(get('v2', 'matchup').data.structural);
    const lookupEqual = JSON.stringify(get('v1', 'lookup').data) === JSON.stringify(get('v2', 'lookup').data);
    assert.ok(coverageEqual && matchupEqual && lookupEqual, `Canonical V1 compatibility differs: ${sample.id}`);
    return {sample: sample.id, format: sample.format, lookupEqual, coverageEqual, matchupEqual,
      v1BaselineValidation: get('v1', 'baseline-validation').data.status,
      v2BaselineValidation: get('v2', 'baseline-validation').data.status,
      v2NamedValidation: get('v2', 'named-validation').data.status,
      v2AuditStatus: get('v2', 'matchup').status};
  });
  const report = {schemaVersion: 1, status: 'recorded', deterministic: true, network: 'denied', versions,
    manifestSha256: replayManifestHash(manifestBytes), harnessSha256: digest(await readFile(fileURLToPath(import.meta.url))),
    offlineGuardSha256: digest(await readFile(offline)), evidenceHash: digest(JSON.stringify(runs[0])),
    callsPerRun: {v1: runs[0].v1.calls.length, v2: runs[0].v2.calls.length}, comparisons,
    sourceAssumptions: samples.map(({id, assumptions, sourceOnly}) => ({sample: id, assumptions, sourceOnly})),
    unsupportedV1: ab.cases.filter(entry => entry.v1 === 'unsupported'),
    limitations: [...manifest.limitations, 'Baseline validation verdicts are reported, not asserted equal across changed legality semantics.',
      'Named-validation fail outputs include event/GO diagnostics with incomplete source state; these are observed engine outputs, not independently established illegality or certified gains.',
      'No exact numeric improvement or matchup certification is inferred from omitted source fields.',
      'Replay verifies every lockfile package version in the installed trees; package content beyond package.json versions and generated dist remains unverified.',
      'This corpus replay supplements PB01-PB12; it does not replay challenge opt-in, prove performance gains or complete release certification.']};
  report.pinnedBaselineMatches = Boolean(ab.replay &&
    ['manifestSha256', 'harnessSha256', 'offlineGuardSha256', 'evidenceHash'].every(key => ab.replay[key] === report[key]) &&
    ab.replay.node === versions.node && ab.replay.v1SourceDigest === versions.v1SourceDigest &&
    ab.replay.v1ImplementationDigest === versions.v1Implementation.sha256 &&
    ab.replay.v2ImplementationDigest === versions.v2Implementation.sha256 &&
    ab.replay.dependencies === versions.dependencies &&
    ab.replay.installedDependenciesDigest === versions.installedDependenciesDigest);
  await writeFile(resolve(localRoot, 'results.json'), `${JSON.stringify({report, runs}, null, 2)}\n`, {mode: 0o600});
  await mkdir(resolve(root, 'reports'), {recursive: true});
  await writeFile(resolve(root, 'reports/v1-v2.json'), `${JSON.stringify(report, null, 2)}\n`, {mode: 0o600});
  return report;
}
export async function eventEvidence(outputs, format) {
  const reference = format ? await import('../benchmarks/champions-reference.mjs') : await import('../benchmarks/event-reference.mjs');
  const cases = reference.cases.filter(row => !format || row.format === format);
  const {checkCase, verifyReferences} = await import('./check-events.mjs');
  const {engineProfiles, claimIdentity} = await import('../dist/engine-profiles.js');
  const pins = await engineProfiles();
  verifyReferences(format ? reference : undefined);
  assert.ok(cases.length, 'Empty event references');
  if (format) {
    assert.ok(outputs.some(row => row.name === 'validate_team' && row.data.data.rulesChecked?.format === format), 'Missing legality evidence');
    assert.ok(outputs.some(row => row.name === 'audit_team' && row.data.data.profiles?.[0]?.format === format), 'Missing audit evidence');
    outputs = outputs.filter(row => row.name !== 'validate_team' && row.name !== 'audit_team');
  }
  assert.equal(outputs.length, cases.length, 'Missing mandatory event cases');
  const verified = {};
  for (const [index, row] of cases.entries()) {
    const {data: output, name, isError} = outputs[index];
    assert.ok(name === row.tool && !isError, row.id);
    const outcome = checkCase(row, output);
    const {claim, state, status, evidence} = output.data.claims[0];
    const profile = pins.profiles.find(entry => entry.id === row.format);
    assert.ok(profile?.available && profile.identity === evidence.profileIdentity &&
      evidence.adapterIdentity === pins.adapter.identity && evidence.fixtureIdentity === profile.fixtureIdentity, 'Stale pins: ' + row.id);
    const record = verified[row.format] ??= {profileIdentity: profile.identity, scopes: {}};
    record.scopes[row.id] = claimIdentity(profile.identity, claim, state, status, outcome);
  }
  return verified;
}

export function certification(profile, proof, baseline, references) {
  const corpus = (baseline.current ?? baseline.audited).formats.find(row => row.format === profile.id);
  const required = references.filter(row => row.format === profile.id);
  const matched = profile.certifiedScopes.filter(({caseId, digest}) => proof?.profileIdentity === profile.identity && proof.scopes[caseId] === digest);
  const verified = profile.available && required.length > 0 && matched.length === required.length &&
    required.every(row => matched.some(proof => proof.caseId === row.id)) && matched.length === Object.keys(proof.scopes).length;
  const ready = verified && baseline.status === 'recorded' && corpus?.complete > 0 && corpus.certified === corpus.complete;
  return {id: profile.id, profileIdentity: profile.identity, fixtureIdentity: profile.fixtureIdentity, benchmark: profile.benchmark, available: profile.available, releaseReady: ready,
    status: !profile.available ? 'unavailable' : ready ? 'ready' : 'unresolved',
    corpus: corpus ?? null, verified, certifiedScopes: matched,
    unresolved: [...profile.unresolved, ...(profile.available && !verified ? [{code: 'missing_evidence', message: 'Unverified or changed event evidence.'}] : []),
      ...(profile.available && corpus ? baseline.unresolved : []),
      ...(verified && !corpus ? [{code: 'missing_evidence', message: 'Verified event cases only. No competitive release corpus for this format.'}] : [])]};
}

export function gen9Readiness(review, cases, profiles) {
  const required = cases.filter(entry => !['PB14', 'PB15'].includes(entry.id));
  const gen9 = profiles.filter(profile => profile.id === 'gen9ou' || profile.id === 'gen9nationaldex');
  const ids = Array.from({length: 13}, (_, index) => `PB${String(index + 1).padStart(2, '0')}`);
  const gen9DeterministicPassed = required.length === ids.length && ids.every(id => required.some(entry => entry.id === id && entry.passed === true)) &&
    gen9.length === 2 && new Set(gen9.map(entry => entry.id)).size === 2 && gen9.every(entry => entry.available === true && entry.verified === true);
  return {gen9DeterministicPassed, releaseReady: review === 'approved' && gen9DeterministicPassed && gen9.every(entry => entry.releaseReady)};
}

export async function benchmark() {
  const manifest = JSON.parse(await readFile(new URL('../benchmarks/pokebench.json', import.meta.url), 'utf8'));
  assert.deepEqual(manifest.cases.map(entry => entry.id), Array.from({length: 15}, (_, index) => `PB${String(index + 1).padStart(2, '0')}`));
  const lock = JSON.parse(await readFile(new URL('../package-lock.json', import.meta.url), 'utf8'));
  for (const [name, version] of Object.entries(manifest.versions)) {
    if (name !== '@pkmn/mods') assert.equal(lock.packages['node_modules/' + name].version, version);
  }
  await mkdir(resolve(root, 'reports'), {recursive: true});
  const inputFiles = [...await inputs('test'), ...await inputs('src'), ...await inputs('benchmarks'), 'scripts/pokebench.mjs',
    'scripts/benchmark-reporter.mjs', 'scripts/check-events.mjs', 'scripts/v4-baseline.mjs', 'package-lock.json'].sort();
  const inputDigest = createHash('sha256');
  for (const file of inputFiles) inputDigest.update(file).update('\0').update(await readFile(resolve(root, file))).update('\0');
  const cases = [];
  const candidate = {};
  for (const entry of manifest.cases) {
    if (!entry.format) cases.push(await runCase(entry));
    else {
      try {
        assert.equal(lock.packages['node_modules/@pkmn/mods']?.version, manifest.versions['@pkmn/mods'], 'Champions mod pin unavailable');
        cases.push(await runCase(entry));
      } catch (error) {
        cases.push({id: entry.id, file: entry.file, passed: false, deterministic: false, calls: 0, error: error.message});
      }
    }
  }
  async function runCase(entry) {
    const files = entry.format ? [entry.file, 'test/scoped-validation.test.mjs', 'test/audit.test.mjs'] : [entry.file];
    const digest = createHash('sha256');
    for (const file of files) digest.update(await readFile(resolve(root, file)));
    const inputHash = digest.digest('hex');
    const runs = [];
    for (let repeat = 0; repeat < 2; repeat++) {
      const capture = resolve(root, `reports/${entry.id}-${repeat}.capture.jsonl`);
      await writeFile(capture, '', {mode: 0o600});
      const child = spawnSync(process.execPath, ['--import', './test/offline.mjs', '--test',
        '--test-concurrency=1', '--test-reporter=./scripts/benchmark-reporter.mjs', `--test-name-pattern=^${entry.id}(?:[: ]|$)`, ...files],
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
      if ((entry.id === 'PB13' || entry.format) && child.status === 0) Object.assign(candidate, await eventEvidence(engineResults, entry.format));
      runs.push({passed: child.status === 0 && engineResults.length > 0 && results.some(row => row.type === 'test:pass' && !row.skipped && row.name.startsWith(entry.id)) &&
        !results.some(row => row.type === 'test:fail' || row.todo), results, calls: engineResults.length,
        evidenceHash: createHash('sha256').update(JSON.stringify(engineResults)).digest('hex')});
    }
    const deterministic = JSON.stringify(runs[0]) === JSON.stringify(runs[1]);
    return {id: entry.id, file: entry.file, inputHash, reference: entry.reference,
      passed: runs.every(run => run.passed) && deterministic, deterministic, calls: runs[0].calls,
      evidenceHash: runs[0].evidenceHash, results: runs[0].results};
  }
  const {corpusBaseline} = await import('./v4-baseline.mjs');
  const {engineProfiles} = await import('../dist/engine-profiles.js');
  const baseline = await corpusBaseline();
  const pins = await engineProfiles();
  const {cases: standard} = await import('../benchmarks/event-reference.mjs');
  const references = Object.keys(candidate).some(id => id.startsWith('gen9champions'))
    ? standard.concat((await import('../benchmarks/champions-reference.mjs')).cases) : standard;
  const profiles = pins.profiles.map(profile => certification(profile,
    cases.find(row => row.id === profile.benchmark)?.passed ? candidate[profile.id] : undefined, baseline, references));
  for (const profile of profiles) {
    profile.certifiedScopes = profile.certifiedScopes.map(proof => {
      const row = references.find(entry => entry.id === proof.caseId);
      return {...proof, claim: row.tool === 'ev_benchmark' ? 'training' : row.tool, family: row.family, horizon: row.input.context.horizon};
    });
  }
  const report = {schemaVersion: 2, versions: manifest.versions, inputDigest: inputDigest.digest('hex'), profile: manifest.profile, network: 'denied',
    baseline, profiles, adapterIdentity: pins.adapter.identity, fixtureIdentity: pins.fixtures.identity, pinsIdentity: pins.pinsIdentity,
    review: manifest.review, deterministicPassed: cases.every(entry => entry.passed) && profiles.every(entry => entry.verified),
    ...gen9Readiness(manifest.review, cases, profiles),
    blockers: ['Independent review of the benchmark expected-result references is pending.',
      'Independent review of the clean-tree v1/v2 compatibility replay adapter is pending.',
      'Complete threat-state evidence for certified numeric coverage is required; approved local profiles keep all scenario verdicts unknown because source fields are missing.'], cases};
  await writeFile(resolve(root, 'reports/pokebench.json'), `${JSON.stringify(report, null, 2)}\n`, {mode: 0o600});
  return report;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const args = process.argv.slice(2);
    assert.ok(args.length === 0 || (args.length === 3 && args[0] === '--replay' && args[1] === '--v1-root'),
      'Usage: node scripts/pokebench.mjs [--replay --v1-root <isolated-v1-archive>]');
    const report = args.length ? await replay({v1Root: resolve(args[2])}) : await benchmark();
    console.log(JSON.stringify(report, null, 2));
    if (!(report.gen9DeterministicPassed ?? (report.deterministic && report.pinnedBaselineMatches))) process.exitCode = 1;
  } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
}
