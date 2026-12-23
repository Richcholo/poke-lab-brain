import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {normalizedResults, normalizeEvidence} from '../scripts/pokebench.mjs';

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

test('benchmark evidence normalizes only local provenance paths and local modification dates', () => {
  assert.deepEqual(normalizeEvidence({sources: [{url: 'file:///private/team/challenge.md', retrievedAt: '2026-01-01', snapshot: 'abc'},
    {url: 'https://example.org/source', retrievedAt: '2026-02-01', snapshot: 'def'}], contextId: 'pinned', verdict: 'exposed'}),
  {sources: [{url: 'file:///<workspace>/challenge.md', retrievedAt: '<local-file-mtime>', snapshot: 'abc'},
    {url: 'https://example.org/source', retrievedAt: '2026-02-01', snapshot: 'def'}], contextId: 'pinned', verdict: 'exposed'});
  assert.notDeepEqual(normalizeEvidence({verdict: 'exposed'}), normalizeEvidence({verdict: 'covered'}));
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
  for (const directory of ['scripts', 'test', 'src', 'benchmarks']) await mkdir(join(root, directory));
  for (const file of ['scripts/pokebench.mjs', 'scripts/benchmark-reporter.mjs', 'test/offline.mjs']) {
    await copyFile(new URL(`../${file}`, import.meta.url), join(root, file));
  }
  await writeFile(join(root, 'package-lock.json'), JSON.stringify({packages: {}}));
  await writeFile(join(root, 'benchmarks/pokebench.json'), JSON.stringify({versions: {}, profile: 'core',
    cases: Array.from({length: 12}, (_, i) => ({id: `PB${String(i + 1).padStart(2, '0')}`, file: 'test/case.mjs'}))}));
  await writeFile(join(root, 'test/case.mjs'), `import {test} from 'node:test';
    import {appendFileSync} from 'node:fs';
    test('PB01: malformed capture', () => appendFileSync(process.env.POKEBENCH_CAPTURE, 'not json\\n'));`);
  const env = {...process.env};
  delete env.NODE_TEST_CONTEXT;
  const child = spawnSync(process.execPath, ['scripts/pokebench.mjs'], {cwd: root, env, encoding: 'utf8', timeout: 30_000});
  assert.equal(child.status, 1, child.stderr);
  assert.match(child.stderr, /JSON/);
  assert.deepEqual(await readdir(join(root, 'reports')), []);
});
