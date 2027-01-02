import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {copyFile, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {gen9Readiness, normalizedResults, parseImportable, adaptPokepaste, replay, replayManifestHash, installedReplayDependencies} from '../scripts/pokebench.mjs';
import {normalizeEvidence} from '../scripts/benchmark-evidence.mjs';

test('benchmark library import completes without command dispatch or process output', () => {
  const child = spawnSync(process.execPath, ['--input-type=module', '--eval',
    `import {fileURLToPath} from 'node:url';
    process.argv = [process.execPath, fileURLToPath(new URL('./scripts/pokebench.mjs', import.meta.url)), '--unexpected'];
    const library = await import('./scripts/pokebench.mjs');
    if (typeof library.benchmark !== 'function' || typeof library.runCorpusWorker !== 'function') process.exitCode = 1;`],
  {encoding: 'utf8', timeout: 10_000});
  assert.equal(child.status, 0, child.stderr);
  assert.equal(child.stdout, '');
  assert.equal(child.stderr, '');
});

test('benchmark CLI dispatches commands after library evaluation and preserves readiness exits', async t => {
  const root = await mkdtemp(join(tmpdir(), 'pokebench-dispatch-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  await copyFile(new URL('../scripts/pokebench-cli.mjs', import.meta.url), join(root, 'pokebench-cli.mjs'));
  await writeFile(join(root, 'v4-baseline.mjs'), `export async function corpusBaseline() { return {baseline: 'pinned'}; }`);
  await writeFile(join(root, 'pokebench.mjs'), `
    import {writeFile} from 'node:fs/promises';
    import {resolve} from 'node:path';
    export async function benchmark() {
      const library = await import('./pokebench.mjs');
      if (library.benchmark !== benchmark) throw new Error('Library evaluation did not complete');
      if (process.env.POKEBENCH_FIXTURE === 'throw') throw new Error('fixture failure');
      return {releaseReady: process.env.POKEBENCH_FIXTURE !== 'unready',
        derivedCorpus: {candidate: {failed: process.env.POKEBENCH_FIXTURE === 'mismatch' ? 1 : 0},
          formats: [{regressions: {known: process.env.POKEBENCH_FIXTURE === 'regression' ? 1 : 0}}]}};
    }
    export async function replay({v1Root}) { return {deterministic: true, pinnedBaselineMatches: true, v1Root}; }
    export async function competitiveCorpus(baseline, options) { return {baseline, options}; }
    export async function runCorpusWorker(...args) { await writeFile(resolve('worker.json'), JSON.stringify(args)); }
  `);
  const invoke = (args = [], mode = '') => spawnSync(process.execPath, ['pokebench-cli.mjs', ...args],
    {cwd: root, env: {...process.env, POKEBENCH_FIXTURE: mode}, encoding: 'utf8', timeout: 10_000});
  const ready = invoke();
  assert.equal(ready.status, 0, ready.stderr);
  assert.equal(JSON.parse(ready.stdout).releaseReady, true);
  for (const mode of ['unready', 'mismatch', 'regression']) {
    const child = invoke([], mode);
    assert.equal(child.status, 1, child.stderr);
    assert.doesNotMatch(child.stderr, /unsettled top-level await/);
    assert.ok(JSON.parse(child.stdout));
  }
  const failed = invoke([], 'throw');
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /fixture failure/);
  const replayed = invoke(['--replay', '--v1-root', 'archive']);
  assert.equal(replayed.status, 0, replayed.stderr);
  assert.equal(JSON.parse(replayed.stdout).v1Root, join(root, 'archive'));
  const authored = invoke(['--author-controlled']);
  assert.equal(authored.status, 0, authored.stderr);
  assert.deepEqual(JSON.parse(authored.stdout), {baseline: {baseline: 'pinned'}, options: {authorOnly: true}});
  const worker = invoke(['--corpus-worker', 'runtime', 'corpus.json', 'attempts.json']);
  assert.equal(worker.status, 0, worker.stderr);
  assert.equal(worker.stdout, '');
  assert.deepEqual(JSON.parse(await readFile(join(root, 'worker.json'))), ['runtime', 'corpus.json', 'attempts.json']);
  for (const args of [['--unknown'], ['--author-controlled', 'extra'], ['--corpus-worker', 'runtime'], ['--replay', '--unexpected']]) {
    const invalid = invoke(args);
    assert.equal(invalid.status, 1);
    assert.equal(invalid.stdout, '');
    assert.match(invalid.stderr, /Usage:/);
  }
});

test('approved PokePaste adaptation defaults only omitted levels and records each assumption', () => {
  const input = 'Mew\nEVs: 4 Def\n- Tackle\n\nPikachu (F)\nLevel: 50\nIVs: 0 Atk\n- Thunderbolt';
  const adapted = adaptPokepaste('https://pokepast.es/db72851a1da24048', input);
  assert.deepEqual(adapted.roster, [
    {species: 'Mew', evs: {def: 4}, moves: ['Tackle'], level: 100},
    {species: 'Pikachu', level: 50, ivs: {atk: 0}, moves: ['Thunderbolt']},
  ]);
  assert.deepEqual(adapted.assumptions, [{memberIndex: 0, field: 'level', value: 100, basis: 'user-approved-pokepaste-max-level'}]);
  assert.deepEqual(adapted.sourceOnly, [{memberIndex: 1, field: 'gender', value: 'F'}]);
  assert.equal(parseImportable(input).roster[0].level, undefined);
  for (const url of ['https://example.org/team', 'http://pokepast.es/db72851a1da24048',
    'https://pokepast.es.evil.test/db72851a1da24048', 'https://pokepast.es/db72851a1da24048?override=1']) {
    assert.throws(() => adaptPokepaste(url, input), /PokePaste URL/);
  }
});

test('replay manifest identity ignores checkout line endings but retains changed source pins', () => {
  const lf = '{\n  "samples": [{"sha256": "original"}]\n}\n';
  assert.equal(replayManifestHash(lf), replayManifestHash(lf.replaceAll('\n', '\r\n')));
  assert.notEqual(replayManifestHash(lf), replayManifestHash(lf.replace('original', 'changed')));
});

test('replay checks installed lockfile package versions rather than trusting lockfile pins alone', async t => {
  const root = await mkdtemp(join(tmpdir(), 'pokebench-dependencies-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const directory = join(root, 'node_modules', 'fixture');
  const nested = join(directory, 'node_modules', 'nested');
  await mkdir(nested, {recursive: true});
  await writeFile(join(root, 'package-lock.json'), JSON.stringify({packages: {
    '': {dependencies: {fixture: '1.0.0'}}, 'node_modules/fixture': {version: '1.0.0'},
    'node_modules/fixture/node_modules/nested': {version: '1.0.0'},
  }}));
  await writeFile(join(directory, 'package.json'), JSON.stringify({name: 'fixture', version: '2.0.0'}));
  await writeFile(join(nested, 'package.json'), JSON.stringify({name: 'nested', version: '1.0.0'}));
  await assert.rejects(installedReplayDependencies(root), /Installed replay dependency differs: fixture/);
  await writeFile(join(directory, 'package.json'), JSON.stringify({name: 'fixture', version: '1.0.0'}));
  await writeFile(join(nested, 'package.json'), JSON.stringify({name: 'nested', version: '2.0.0'}));
  await assert.rejects(installedReplayDependencies(root), /Installed replay dependency differs: fixture\/node_modules\/nested/);
  await writeFile(join(nested, 'package.json'), JSON.stringify({name: 'nested', version: '1.0.0'}));
  assert.deepEqual(await installedReplayDependencies(root), {fixture: '1.0.0'});
});

test('replay imports preserve omitted fields and distinguish source-only gender from the roster contract', () => {
  assert.deepEqual(parseImportable('Pikachu (F) @ Light Ball\nAbility: Static\nEVs: 4 Def / 252 SpA\nIVs: 0 Atk\nTimid Nature\n- Thunderbolt\n'),
    {roster: [{species: 'Pikachu', item: 'Light Ball', ability: 'Static', evs: {def: 4, spa: 252}, ivs: {atk: 0}, nature: 'Timid', moves: ['Thunderbolt']}],
      sourceOnly: [{memberIndex: 0, field: 'gender', value: 'F'}]});
  assert.deepEqual(parseImportable('Mew\nLevel: 50\nTera Type: Water\n- Tackle').roster,
    [{species: 'Mew', level: 50, teraType: 'Water', moves: ['Tackle']}]);
  for (const input of ['Mew\nEVs: 4 Hat', 'Mew\nEVs: 4 HP / 8 HP', 'Mew\nLevel: 50\nLevel: 100',
    'Mew\nShiny: Yes', 'Nickname (Mew)\n- Tackle', '', 'Mew\n- A\n- B\n- C\n- D\n- E']) {
    assert.throws(() => parseImportable(input), /importable/i, input);
  }
});

test('replay rejects missing or non-isolated v1 roots and missing local evidence without producing a baseline', async t => {
  const root = await mkdtemp(join(tmpdir(), 'pokebench-missing-'));
  const v1Root = await mkdtemp(join(tmpdir(), 'pokebench-isolated-'));
  t.after(() => { rm(root, {recursive: true, force: true}); rm(v1Root, {recursive: true, force: true}); });
  await assert.rejects(replay({localRoot: root}), /requires --v1-root/);
  await assert.rejects(replay({localRoot: root, v1Root: process.cwd()}), /isolated from the current checkout/);
  await assert.rejects(replay({localRoot: root, v1Root}), /metadata\.json|ENOENT|local|manifest/i);
  const child = spawnSync(process.execPath, ['scripts/pokebench-cli.mjs', '--replay', '--unexpected'], {encoding: 'utf8'});
  assert.equal(child.status, 1, child.stderr);
  assert.match(child.stderr, /Usage:/);
});

test('replay manifest pins six attributed local importables without defaulting creation dates', async () => {
  const manifest = JSON.parse(await readFile(new URL('../benchmarks/replay.json', import.meta.url), 'utf8'));
  assert.deepEqual(manifest.samples.map(sample => sample.id), ['ou-ho', 'ou-bo', 'ou-balance', 'nd-ho', 'nd-bo', 'nd-balance']);
  for (const format of ['gen9ou', 'gen9nationaldex']) {
    assert.equal(manifest.samples.filter(sample => sample.format === format).length, 3);
    const source = manifest.sources.find(source => source.format === format);
    assert.ok(source.postAuthor && source.postedAt && source.editedAt);
    assert.match(source.savedHtmlSha256, /^[a-f0-9]{64}$/);
  }
  for (const sample of manifest.samples) {
    assert.match(sample.sha256, /^[a-f0-9]{64}$/);
    assert.match(sample.localFile, /^imports\/[a-z0-9-]+\.txt$/);
    assert.match(sample.pasteUrl, /^https:\/\/pokepast\.es\/[a-f0-9]{16}$/);
    assert.ok(sample.creator && sample.creatorUrl && sample.sectionLabel && sample.creditLine && sample.retrievedAt);
    assert.equal(sample.teamCreatedAt, null);
    assert.equal(Object.hasOwn(sample, 'roster'), false);
  }
});

test('calculation references retain PB04–PB06 derivations and all nine pinned source files', async () => {
  const reference = JSON.parse(await readFile(new URL('../benchmarks/calculation-reference.json', import.meta.url), 'utf8'));
  assert.equal(reference.sources.length, 9);
  assert.equal(new Set(reference.sources.map(source => source.file)).size, 9);
  for (const source of reference.sources) {
    const bytes = await readFile(new URL(`../${reference.sourceRoot}${source.file}`, import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), source.sha256, source.file);
  }
  assert.ok(typeof reference.basis === 'string' && reference.basis.trim());
  for (const id of ['PB04', 'PB05', 'PB06']) {
    assert.ok(Array.isArray(reference[id]?.derivation) && reference[id].derivation.length > 0, id);
    assert.ok(reference[id].derivation.every(step => typeof step === 'string' && step.trim()), id);
  }
});

test('workbench references retain PB07/PB08/PB11/PB12 derivations and all ten pinned source files', async () => {
  const reference = JSON.parse(await readFile(new URL('../benchmarks/workbench-reference.json', import.meta.url), 'utf8'));
  assert.equal(reference.sources.length, 10);
  assert.equal(new Set(reference.sources.map(source => source.file)).size, 10);
  for (const source of reference.sources) {
    const bytes = await readFile(new URL(`../${reference.sourceRoot}${source.file}`, import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), source.sha256, source.file);
  }
  assert.ok(typeof reference.basis === 'string' && reference.basis.trim());
  for (const id of ['PB07', 'PB08', 'PB11', 'PB12']) {
    assert.ok(Array.isArray(reference[id]?.derivation) && reference[id].derivation.length > 0, id);
    assert.ok(reference[id].derivation.every(step => typeof step === 'string' && step.trim()), id);
  }
});

test('benchmark evidence normalizes only local provenance paths and local modification dates', () => {
  assert.deepEqual(normalizeEvidence({sources: [{url: 'file:///private/team/challenge.md', retrievedAt: '2026-01-01', snapshot: 'abc'},
    {url: 'https://example.org/source', retrievedAt: '2026-02-01', snapshot: 'def'}], contextId: 'pinned', verdict: 'exposed'}),
  {sources: [{url: 'file:///<workspace>/challenge.md', retrievedAt: '<local-file-mtime>', snapshot: 'abc'},
    {url: 'https://example.org/source', retrievedAt: '2026-02-01', snapshot: 'def'}], contextId: 'pinned', verdict: 'exposed'});
  assert.notDeepEqual(normalizeEvidence({verdict: 'exposed'}), normalizeEvidence({verdict: 'covered'}));
});

test('Gen 9 release evaluation ignores missing Champions evidence and requires both Gen 9 proofs', async () => {
  const manifest = JSON.parse(await readFile(new URL('../benchmarks/pokebench.json', import.meta.url)));
  const cases = manifest.cases.map(({id, format}) => ({id, passed: !format}));
  const profiles = ['gen9ou', 'gen9nationaldex'].map(id => ({id, available: true, verified: true, releaseReady: true}));
  profiles.push({id: 'gen9championsou', available: false}, {id: 'gen9championsnationaldex', verified: false});
  assert.deepEqual(gen9Readiness('approved', cases, profiles), {gen9DeterministicPassed: true, releaseReady: true});
  assert.equal(gen9Readiness('pending', cases, profiles).releaseReady, false);
  for (const changed of [cases.map(row => row.id === 'PB13' ? {...row, id: 'PB12'} : row),
    cases.map(row => row.id === 'PB13' ? {...row, passed: undefined} : row)]) {
    assert.equal(gen9Readiness('approved', changed, profiles).releaseReady, false);
  }
  assert.equal(gen9Readiness('approved', cases, [profiles[0], profiles[0]]).releaseReady, false);
  profiles[1].available = false;
  assert.equal(gen9Readiness('approved', cases, profiles).releaseReady, false);
  profiles[1].available = true;
  profiles[1].verified = false;
  assert.equal(gen9Readiness('approved', cases, profiles).releaseReady, false);
  profiles[1].verified = true;
  cases.find(row => row.id === 'PB13').passed = false;
  assert.equal(gen9Readiness('approved', cases, profiles).releaseReady, false);
});

test('per-format release reports reject missing mandatory cases and stale profile evidence', async () => {
  const {certification} = await import('../scripts/pokebench.mjs');
  const profile = {id: 'gen9ou', available: true, identity: 'profile', fixtureIdentity: 'fixtures', benchmark: 'PB13',
    certifiedScopes: [{caseId: 'first', digest: 'one'}, {caseId: 'second', digest: 'two'}], unresolved: []};
  const proof = {profileIdentity: 'profile', scopes: {first: 'one', second: 'two'}};
  const references = [{id: 'first', format: 'gen9ou'}, {id: 'second', format: 'gen9ou'}];
  const baseline = {status: 'recorded', unresolved: [], current: {formats: [{format: 'gen9ou', complete: 2, certified: 2}]}};
  assert.equal(certification(profile, proof, baseline, references).releaseReady, true);
  for (const changed of [{...proof, profileIdentity: 'stale'}, {...proof, scopes: {first: 'one'}},
    {...proof, scopes: {...proof.scopes, second: 'altered'}}, undefined]) {
    const report = certification(profile, changed, baseline, references);
    assert.equal(report.verified, false);
    assert.equal(report.releaseReady, false);
    assert.equal(report.status, 'unresolved');
  }
  assert.equal(certification(profile, proof, {...baseline, status: 'unresolved'}, references).releaseReady, false);
  assert.equal(certification(profile, proof, baseline, []).releaseReady, false);
});

test('benchmark comparison keeps failures and ignores event arrival order', () => {
  const pass = JSON.stringify({type: 'test:pass', name: 'PB01: example', skipped: false, todo: false});
  const fail = JSON.stringify({type: 'test:fail', name: 'PB02: example', skipped: false, todo: false});
  assert.deepEqual(normalizedResults(`${pass}\n${fail}\n`), normalizedResults(`${fail}\n${pass}\n`));
  assert.notDeepEqual(normalizedResults(pass), normalizedResults(fail));
  assert.deepEqual(normalizedResults(''), []);
  assert.throws(() => normalizedResults('not json'));
});

test('offline benchmark rejects fetch and native TCP connections before opening a socket', () => {
  const child = spawnSync(process.execPath, ['--import', './test/offline.mjs', '--input-type=module', '--eval',
    `import assert from 'node:assert/strict'; import {connect} from 'node:net';
    import {createSocket} from 'node:dgram'; import {resolve} from 'node:dns/promises';
    assert.throws(() => fetch('https://example.org'), /forbidden/);
    assert.throws(() => connect(443, 'example.org'), /forbidden/);
    assert.throws(() => createSocket('udp4'), /forbidden/);
    assert.throws(() => resolve('example.org'), /forbidden/);`], {encoding: 'utf8'});
  assert.equal(child.status, 0, child.stderr);
});

test('benchmark CLI removes raw captures when captured evidence is malformed', async t => {
  const root = await mkdtemp(join(tmpdir(), 'pokebench-cli-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  await symlink(new URL('../node_modules', import.meta.url), join(root, 'node_modules'), 'junction');
  for (const directory of ['scripts', 'test', 'src', 'benchmarks']) await mkdir(join(root, directory));
  for (const file of ['scripts/pokebench.mjs', 'scripts/pokebench-cli.mjs', 'scripts/benchmark-evidence.mjs',
    'scripts/benchmark-reporter.mjs', 'scripts/check-events.mjs', 'scripts/v4-baseline.mjs',
    'scripts/controlled-oracle.mjs', 'scripts/release-certification.mjs', 'test/offline.mjs']) {
    await copyFile(new URL(`../${file}`, import.meta.url), join(root, file));
  }
  await writeFile(join(root, 'package-lock.json'), JSON.stringify({packages: {}}));
  await writeFile(join(root, 'package.json'), JSON.stringify({type: 'module'}));
  await writeFile(join(root, 'benchmarks/pokebench.json'), JSON.stringify({versions: {}, profile: 'core',
    cases: Array.from({length: 15}, (_, i) => ({id: `PB${String(i + 1).padStart(2, '0')}`, file: 'test/case.mjs'}))}));
  await writeFile(join(root, 'test/case.mjs'), `import {test} from 'node:test';
    import {appendFileSync} from 'node:fs';
    test('PB01: malformed capture', () => appendFileSync(process.env.POKEBENCH_CAPTURE, 'not json\\n'));`);
  const env = {...process.env};
  delete env.NODE_TEST_CONTEXT;
  const child = spawnSync(process.execPath, ['scripts/pokebench-cli.mjs'], {cwd: root, env, encoding: 'utf8', timeout: 30_000});
  assert.equal(child.status, 1, child.stderr);
  assert.match(child.stderr, /JSON/);
  assert.deepEqual(await readdir(join(root, 'reports')), []);
});
