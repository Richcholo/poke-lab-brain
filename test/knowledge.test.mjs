import {test} from 'node:test';
import assert from 'node:assert/strict';
import {watch} from 'node:fs';
import {mkdtemp, copyFile, readFile, readdir, rm, writeFile, mkdir, symlink, stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn, spawnSync} from 'node:child_process';
import {crc32, deflateRawSync} from 'node:zlib';
import {connect, call, fixture} from './client.mjs';

async function workspace(t) {
  const root = await mkdtemp(join(tmpdir(), 'poke-knowledge-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  await copyFile(new URL('./fixtures/knowledge/manifest.json', import.meta.url), join(root, 'manifest.json'));
  return root;
}

function build(root, args = ['--input', 'manifest.json'], env = {}) {
  return spawnSync(process.execPath, ['dist/knowledge.js', ...args], {
    env: {...process.env, POKE_LAB_ROOT: root, POKE_LAB_INDEX: '', ...env}, encoding: 'utf8',
  });
}

test('explicit offline CLI publishes a reproducible attributed index', async t => {
  const root = await workspace(t);
  assert.deepEqual(await readdir(root), ['manifest.json']);
  const first = build(root);
  assert.equal(first.status, 0, first.stderr);
  const manifest = JSON.parse(first.stdout);
  assert.match(manifest.snapshot, /^sha256:[a-f0-9]{64}$/);
  assert.equal(manifest.records, 5);
  assert.equal(manifest.attribution, 'Controlled local test evidence; not production game data.');
  assert.deepEqual(manifest.inputs, [{path: 'manifest.json', snapshot: manifest.snapshot, records: 5}]);
  assert.deepEqual(manifest.snapshots, ['fixture-spawns-v1', 'fixture-species-v1', 'fixture-usage-v1', 'fixture-usage-v2']);
  const before = await readFile(join(root, '.poke-lab', 'knowledge.sqlite'));
  const second = build(root);
  assert.equal(second.status, 0, second.stderr);
  assert.deepEqual(JSON.parse(second.stdout), manifest);
  assert.deepEqual(await readFile(join(root, '.poke-lab', 'knowledge.sqlite')), before);
  const reordered = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
  reordered.records.reverse();
  await writeFile(join(root, 'manifest.json'), JSON.stringify(reordered));
  assert.deepEqual(JSON.parse(build(root).stdout), manifest);
  assert.deepEqual(await readFile(join(root, '.poke-lab', 'knowledge.sqlite')), before);
});

test('invalid source data and ambiguous CLI inputs never replace the last valid index', async t => {
  const root = await workspace(t);
  assert.equal(build(root).status, 0);
  const target = join(root, '.poke-lab', 'knowledge.sqlite');
  const before = await readFile(target);
  const good = await readFile(join(root, 'manifest.json'), 'utf8');
  const source = JSON.parse(good);
  const invalid = [
    '{',
    good.replace('"schemaVersion": 1', '"schemaVersion": 2'),
    good.replace('https://example.invalid/spawns', 'file:///etc/passwd'),
    good.replace('https://example.invalid/spawns', 'https://user:password@example.invalid/spawns'),
    JSON.stringify({...source, records: [{...source.records[0], source: {url: 'https://example.invalid'}}]}),
    JSON.stringify({...source, records: [{...source.records[0], data: {absent: 1}}]}).replace('"absent":1', '"absent":1e400'),
    JSON.stringify({...source, records: [{...source.records[0], data: {value: 'x'.repeat(32001)}}]}),
    ' '.repeat(8 * 1024 * 1024 + 1),
  ];
  for (const text of invalid) {
    await writeFile(join(root, 'invalid.json'), text);
    const output = build(root, ['--input', 'invalid.json']);
    assert.notEqual(output.status, 0, `Accepted invalid input: ${text.slice(0, 100)}`);
    assert.deepEqual(await readFile(target), before);
  }
  const archive = build(root, ['--input', 'manifest.json', '--archive', 'source.zip']);
  assert.notEqual(archive.status, 0);
  assert.match(archive.stderr, /usage/i);
  assert.deepEqual(await readFile(target), before);
  assert.deepEqual(await readdir(join(root, '.poke-lab')), ['knowledge.sqlite']);
});

test('CLI rejects traversal and symlink sources and allows an explicit local index path', async t => {
  const root = await workspace(t);
  for (const args of [[], ['--input', '../manifest.json'], ['--input', 'manifest.json', '--unknown']]) {
    assert.notEqual(build(root, args).status, 0);
  }
  assert.notEqual(build(root, undefined, {POKE_LAB_INDEX: '../escaped.sqlite'}).status, 0);
  const outside = await workspace(t);
  const linked = join(root, 'linked');
  await symlink(outside, linked, process.platform === 'win32' ? 'junction' : 'dir');
  assert.notEqual(build(root, ['--input', 'linked/manifest.json']).status, 0);
  assert.notEqual(build(root, undefined, {POKE_LAB_INDEX: 'linked/knowledge.sqlite'}).status, 0);
  await assert.rejects(readFile(join(outside, 'knowledge.sqlite')));
  const custom = build(root, undefined, {POKE_LAB_INDEX: 'custom/index.sqlite'});
  assert.equal(custom.status, 0, custom.stderr);
  assert.ok((await stat(join(root, 'custom', 'index.sqlite'))).size > 0);
  await assert.rejects(readFile(join(root, '.poke-lab', 'knowledge.sqlite')));
});

test('an interrupted offline refresh leaves the published index byte-for-byte intact', async t => {
  const root = await workspace(t);
  assert.equal(build(root).status, 0);
  const directory = join(root, '.poke-lab');
  const target = join(directory, 'knowledge.sqlite');
  const before = await readFile(target);
  const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
  manifest.records = Array.from({length: 10000}, (_, index) => ({...manifest.records[0], id: `record-${index}`}));
  await writeFile(join(root, 'manifest.json'), JSON.stringify(manifest));
  let interrupted = false;
  let child;
  const watcher = watch(directory, (_event, filename) => {
    if (filename?.endsWith('.tmp')) { interrupted = true; child.kill('SIGKILL'); }
  });
  t.after(() => watcher.close());
  child = spawn(process.execPath, ['dist/knowledge.js', '--input', 'manifest.json'], {
    env: {...process.env, POKE_LAB_ROOT: root, POKE_LAB_INDEX: ''}, stdio: 'ignore',
  });
  const [code] = await new Promise((resolve, reject) => {
    child.once('exit', (...args) => resolve(args));
    child.once('error', reject);
  });
  watcher.close();
  assert.equal(interrupted, true, 'Refresh must be interrupted during staging, not before it starts');
  assert.notEqual(code, 0);
  assert.deepEqual(await readFile(target), before);
  const client = await connect(t, {root});
  assert.equal((await call(client, 'search_knowledge', {kind: 'spawn', id: 'conditional'})).data.records[0].id, 'conditional');
});

test('MCP indexed discovery combines exact filters and preserves conditional and absent evidence', async t => {
  const root = await workspace(t);
  const built = build(root);
  assert.equal(built.status, 0, built.stderr);
  const {snapshot} = JSON.parse(built.stdout);
  const target = join(root, '.poke-lab', 'knowledge.sqlite');
  const before = await readFile(target);
  const beforeStat = await stat(target);
  const requests = [];
  const upstream = await fixture(t, (url, response) => { requests.push(url); response.writeHead(503).end(); });
  const client = await connect(t, {root, upstream});
  assert.deepEqual((await call(client, 'status')).data.knowledgeIndex, {available: true, snapshot});
  const search = args => call(client, 'search_knowledge', args);
  const found = await search({kind: 'pokemon', query: 'electric meadow', limit: 20});
  assert.equal(found.status, 'ok');
  assert.equal(found.data.snapshot, snapshot);
  assert.deepEqual(found.data.records.map(record => record.id), ['alpha', 'beta']);
  assert.deepEqual((await search({kind: 'pokemon', query: 'electric', id: 'beta'})).data.records.map(record => record.id), ['beta']);
  assert.equal((await search({kind: 'pokemon', query: 'electric', id: 'missing'})).data.records.length, 0);
  assert.equal((await search({kind: 'pokemon', id: "' OR 1=1 --"})).data.records.length, 0);
  const usage = await search({kind: 'usage', id: 'fixturemon', query: 'monthly', format: 'gen9ou', month: '2026-02', rating: 1500});
  assert.equal(usage.data.records.length, 1);
  assert.equal(usage.data.records[0].data.usage, null);
  assert.equal(usage.data.records[0].source.snapshot, 'fixture-usage-v2');
  assert.equal((await search({kind: 'usage', id: 'fixturemon', rating: 1695})).data.records.length, 0);
  const spawn = await search({kind: 'spawn', id: 'conditional'});
  assert.deepEqual(spawn.data.records[0].data, {conditions: ['twilight'], alternatives: [{bucket: 'meadow'}, {bucket: 'forest'}]});
  assert.equal(Object.hasOwn(spawn.data.records[0].data, 'eligible'), false);
  assert.equal(Object.hasOwn(spawn.data.records[0], 'format'), false);
  assert.equal(spawn.sources[0].snapshot, 'fixture-spawns-v1');
  const absent = await search({kind: 'spawn', id: 'absent'});
  assert.equal(absent.data.records.length, 0);
  assert.equal(absent.status, 'empty');
  for (const kind of ['moves', 'abilities', 'items', 'learnsets', 'sets', 'research', 'trainers', 'profiles']) {
    assert.deepEqual((await search({kind, id: 'absent'})).data.records, []);
  }
  await assert.rejects(search({kind: 'spawn', limit: 21}));
  await assert.rejects(search({kind: 'spawn', extra: true}));
  await assert.rejects(search({kind: 'spawn', month: '2026-13'}));
  await assert.rejects(search({kind: 'spawn', rating: -1}));
  assert.deepEqual(await readFile(target), before);
  assert.equal((await stat(target)).mtimeMs, beforeStat.mtimeMs);
  assert.deepEqual(await readdir(join(root, '.poke-lab')), ['knowledge.sqlite']);
  assert.deepEqual(requests, []);
});

test('MCP public indexed search still defaults to ten records and caps explicit results at twenty', async t => {
  const root = await workspace(t);
  const manifest = JSON.parse(await readFile(join(root, 'manifest.json'), 'utf8'));
  manifest.records = Array.from({length: 25}, (_, index) => ({...manifest.records[0], id: `spawn-${String(index).padStart(2, '0')}`}));
  await writeFile(join(root, 'manifest.json'), JSON.stringify(manifest));
  const built = build(root);
  assert.equal(built.status, 0, built.stderr);
  const client = await connect(t, {root});
  const search = args => call(client, 'search_knowledge', {kind: 'spawn', ...args});
  const defaults = await search({});
  assert.equal(defaults.data.records.length, 10);
  assert.deepEqual(defaults.data.records.map(record => record.id), [
    'spawn-00', 'spawn-01', 'spawn-02', 'spawn-03', 'spawn-04', 'spawn-05', 'spawn-06', 'spawn-07', 'spawn-08', 'spawn-09',
  ]);
  assert.equal((await search({limit: 20})).data.records.length, 20);
  assert.equal((await search({limit: 1})).data.records.length, 1);
  await assert.rejects(search({limit: 21}));
});

// Deterministic fixture writer only; production ZIP parsing belongs to yauzl.
function bundle(entries) {
  const files = [];
  const directory = [];
  let offset = 0;
  for (const {name = 'manifest.json', text = '{}', method = 0, flags = 0, mode = 0o100644,
    declaredSize, localName = name, checksum = crc32(Buffer.from(text))} of entries) {
    const filename = Buffer.from(name);
    const localFilename = Buffer.from(localName);
    const content = Buffer.from(text);
    const compressed = method === 8 ? deflateRawSync(content) : content;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(declaredSize ?? content.length, 22);
    local.writeUInt16LE(localFilename.length, 26);
    files.push(local, localFilename, compressed);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(0x0314, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(declaredSize ?? content.length, 24);
    central.writeUInt16LE(filename.length, 28);
    central.writeUInt32LE((mode * 65536) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    directory.push(central, filename);
    offset += local.length + localFilename.length + compressed.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.reduce((size, item) => size + item.length, 0), 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...files, ...directory, end]);
}

test('offline ZIP bundles share manifest validation and publish deterministic searchable records', async t => {
  const root = await workspace(t);
  const text = await readFile(join(root, 'manifest.json'), 'utf8');
  const plain = build(root);
  assert.equal(plain.status, 0, plain.stderr);
  const {snapshot} = JSON.parse(plain.stdout);
  let previous;
  for (const method of [0, 8]) {
    await writeFile(join(root, 'bundle.zip'), bundle([{text, method}]));
    const archived = build(root, ['--archive', 'bundle.zip']);
    assert.equal(archived.status, 0, archived.stderr);
    const manifest = JSON.parse(archived.stdout);
    assert.equal(manifest.snapshot, snapshot);
    assert.equal(manifest.records, 5);
    assert.deepEqual(manifest.inputs, [{path: 'bundle.zip', snapshot, records: 5}]);
    const bytes = await readFile(join(root, '.poke-lab', 'knowledge.sqlite'));
    if (previous) assert.deepEqual(bytes, previous);
    previous = bytes;
  }
  const client = await connect(t, {root});
  const result = await call(client, 'search_knowledge', {kind: 'spawn', id: 'conditional'});
  assert.equal(result.data.records[0].source.snapshot, 'fixture-spawns-v1');
  assert.deepEqual((await readdir(root)).sort(), ['.poke-lab', 'bundle.zip', 'manifest.json']);
});

test('unsafe, malformed, and oversized ZIP bundles preserve the previous usable index', async t => {
  const root = await workspace(t);
  assert.equal(build(root).status, 0);
  const target = join(root, '.poke-lab', 'knowledge.sqlite');
  const before = await readFile(target);
  const text = await readFile(join(root, 'manifest.json'), 'utf8');
  const invalid = [
    ...['../manifest.json', '/manifest.json', 'C:/manifest.json', 'C:manifest.json', '\\manifest.json',
      'nested\\manifest.json', 'nested/../manifest.json', 'manifest.json\0', 'unexpected.json', 'directory/']
      .map(name => [name, bundle([{name, text}])]),
    ['duplicate', bundle([{text}, {text}])],
    ['unexpected extra file', bundle([{text}, {name: 'README', text: 'not allowed'}])],
    ['no entries', bundle([])],
    ['symlink', bundle([{text, mode: 0o120777}])],
    ['directory attributes', bundle([{text, mode: 0o040755}])],
    ['encrypted', bundle([{text, flags: 1}])],
    ['strong encryption', bundle([{text, flags: 0x40}])],
    ['unsupported compression', bundle([{text, method: 99}])],
    ['local traversal hidden by central path', bundle([{text, localName: '../manifest.json'}])],
    ['truncated', bundle([{text}]).subarray(0, -8)],
    ['bad checksum', bundle([{text, checksum: 0}])],
    ['invalid JSON', bundle([{text: '{'}])],
    ['invalid manifest', bundle([{text: '{}'}])],
    ['invalid UTF-8', bundle([{text: Buffer.from([0xff])}])],
    ['input size', bundle([{text: ' '.repeat(8 * 1024 * 1024)}])],
    ['declared decompressed size', bundle([{text, method: 8, declaredSize: 8 * 1024 * 1024 + 1}])],
    ['streamed decompressed size', bundle([{text: ' '.repeat(8 * 1024 * 1024 + 1), method: 8, declaredSize: 8 * 1024 * 1024}])],
  ];
  const client = await connect(t, {root});
  for (const [label, bytes] of invalid) {
    await writeFile(join(root, 'invalid.zip'), bytes);
    const result = build(root, ['--archive', 'invalid.zip']);
    assert.notEqual(result.status, 0, `Accepted ${label}`);
    assert.deepEqual(await readFile(target), before, `Replaced index after ${label}`);
    const evidence = await call(client, 'search_knowledge', {kind: 'spawn', id: 'conditional'});
    assert.equal(evidence.data.records[0].id, 'conditional', `Lost index usability after ${label}`);
  }
  assert.deepEqual(await readdir(join(root, '.poke-lab')), ['knowledge.sqlite']);
});

test('MCP missing and malformed indexes stay unavailable without creating state or making live requests', async t => {
  const root = await workspace(t);
  const requests = [];
  const upstream = await fixture(t, (url, response) => { requests.push(url); response.writeHead(503).end(); });
  const client = await connect(t, {root, upstream});
  assert.deepEqual((await call(client, 'status')).data.knowledgeIndex, {available: false, snapshot: null});
  const missing = await call(client, 'search_knowledge', {kind: 'spawn', id: 'absent'});
  assert.equal(missing.status, 'unavailable');
  assert.deepEqual(missing.data.records, []);
  assert.deepEqual(await readdir(root), ['manifest.json']);
  await mkdir(join(root, '.poke-lab'));
  await writeFile(join(root, '.poke-lab', 'knowledge.sqlite'), 'not sqlite');
  const malformed = await call(client, 'search_knowledge', {kind: 'spawn', id: 'absent'});
  assert.equal(malformed.status, 'unavailable');
  assert.equal(await readFile(join(root, '.poke-lab', 'knowledge.sqlite'), 'utf8'), 'not sqlite');
  assert.deepEqual(await readdir(join(root, '.poke-lab')), ['knowledge.sqlite']);
  assert.deepEqual(requests, []);
});

test('MCP refuses a WAL-mode index without creating SQLite sidecar state', async t => {
  const root = await workspace(t);
  assert.equal(build(root).status, 0);
  const target = join(root, '.poke-lab', 'knowledge.sqlite');
  const bytes = await readFile(target);
  bytes[18] = 2;
  bytes[19] = 2;
  await writeFile(target, bytes);
  const client = await connect(t, {root});
  assert.deepEqual((await call(client, 'status')).data.knowledgeIndex, {available: false, snapshot: null});
  assert.equal((await call(client, 'search_knowledge', {kind: 'spawn', id: 'conditional'})).status, 'unavailable');
  assert.deepEqual(await readdir(join(root, '.poke-lab')), ['knowledge.sqlite']);
  assert.deepEqual(await readFile(target), bytes);
});
