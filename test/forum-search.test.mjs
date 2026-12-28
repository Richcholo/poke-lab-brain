import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdir, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {connect, call, fixture} from './client.mjs';
import {setupWorkspace, forumCli, knowledgeCli, copyKnowledgeFixture, loadFixtureCapture, writeCapture, recordId,
  coreText, roleText, fixtureThreads} from './forum-helpers.mjs';

const names = {greattusk: 'Great Tusk', rotomwash: 'Rotom-Wash', kingambit: 'Kingambit', ironvaliant: 'Iron Valiant',
  glimmora: 'Glimmora', slowkinggalar: 'Slowking-Galar', garganacl: 'Garganacl'};

async function fixtureData() {
  const {manifest} = await loadFixtureCapture();
  const page = file => manifest.threads.flatMap(thread => thread.pages).find(entry => entry.file === file);
  return {page};
}

function expectedCore(page, spec) {
  const thread = fixtureThreads[`${spec.format}/core`];
  const fetchedAt = page(spec.file).fetchedAt;
  const source = {url: `${thread.threadUrl}post-${spec.postId}`, retrievedAt: fetchedAt, snapshot: page(spec.file).sha256,
    generation: 9, format: spec.format};
  return {kind: 'core', id: recordId(spec.format, 'core', thread.threadId, spec.postId, spec.ids), format: spec.format,
    text: coreText(spec.format, spec.ids, spec.style, names), source,
    data: {evidence: 'forum_claim', origin: spec.origin, threadUrl: thread.threadUrl, threadId: thread.threadId,
      postId: spec.postId, author: spec.author, fetchedAt, memberIds: spec.ids, ...(spec.style ? {style: spec.style} : {})}};
}

function expectedRole(page, spec) {
  const thread = fixtureThreads[`${spec.format}/role_compendium`];
  const fetchedAt = page(spec.file).fetchedAt;
  const source = {url: `${thread.threadUrl}post-${spec.postId}`, retrievedAt: fetchedAt, snapshot: page(spec.file).sha256,
    generation: 9, format: spec.format};
  return {kind: 'role_compendium',
    id: recordId(spec.format, 'role_compendium', thread.threadId, spec.postId, [spec.speciesId, spec.roleId]),
    format: spec.format, text: roleText(spec.format, spec.speciesId, spec.roleId, spec.roleLabel, names), source,
    data: {evidence: 'forum_claim', origin: spec.origin, threadUrl: thread.threadUrl, threadId: thread.threadId,
      postId: spec.postId, author: spec.author, fetchedAt, speciesId: spec.speciesId, roleId: spec.roleId,
      roleLabel: spec.roleLabel}};
}

const ordered = (records, origin) => [...records].sort((a, b) =>
  (a.data.origin === origin ? 0 : 1) - (b.data.origin === origin ? 0 : 1) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

test('forum CLI publishes an isolated deterministic index and MCP search ranks and filters claims', async t => {
  const root = await setupWorkspace(t);
  const {page} = await fixtureData();
  const first = forumCli(root, ['build', '--sources', 'sources.json', '--capture', 'capture'], {offline: true});
  assert.equal(first.status, 0, first.stderr);
  const manifest = JSON.parse(first.stdout);
  assert.equal(manifest.schemaVersion, 1);
  assert.equal(manifest.forum, true);
  assert.match(manifest.snapshot, /^sha256:[a-f0-9]{64}$/);
  assert.equal(manifest.records, 20);
  assert.deepEqual(manifest.versions, {parser: 'forum-parser@1', dex: '@pkmn/dex@0.11.3', mapping: 'fixture-mapping@1'});
  assert.equal(manifest.capture.path, 'capture');
  assert.match(manifest.capture.manifestHash, /^sha256:[a-f0-9]{64}$/);
  assert.deepEqual(manifest.totals, {accepted: 20, ignored: 12, duplicate: 3, unresolved: 12});
  assert.deepEqual(manifest.threads.map(thread => [thread.format, thread.kind, thread.pages, thread.counts]), [
    ['gen9ou', 'core', 2, {accepted: 7, ignored: 7, duplicate: 1, unresolved: 6}],
    ['gen9ou', 'role_compendium', 1, {accepted: 6, ignored: 5, duplicate: 2, unresolved: 6}],
    ['gen9nationaldex', 'core', 1, {accepted: 3, ignored: 0, duplicate: 0, unresolved: 0}],
    ['gen9nationaldex', 'role_compendium', 2, {accepted: 4, ignored: 0, duplicate: 0, unresolved: 0}],
  ]);
  assert.deepEqual(manifest.report.records, 20);
  assert.deepEqual(await readdir(join(root, '.poke-lab')), ['forum.sqlite']);
  const index = join(root, '.poke-lab', 'forum.sqlite');
  const bytes = await readFile(index);
  const {manifest: capture, pages} = await loadFixtureCapture();
  capture.threads.reverse();
  for (const thread of capture.threads) thread.pages.reverse();
  await writeCapture(root, 'capture', capture, pages);
  const replayed = forumCli(root, ['build', '--sources', 'sources.json', '--capture', 'capture'], {offline: true});
  assert.equal(replayed.status, 0, replayed.stderr);
  assert.deepEqual(JSON.parse(replayed.stdout), manifest);
  assert.deepEqual(await readFile(index), bytes);

  const requests = [];
  const upstream = await fixture(t, (url, response) => { requests.push(url); response.writeHead(503).end(); });
  const client = await connect(t, {root, upstream});
  const search = args => call(client, 'search_knowledge', args);

  const coreRecords = [
    expectedCore(page, {format: 'gen9ou', postId: '100', ids: ['greattusk', 'rotomwash'], style: 'offensive',
      origin: 'resource', author: 'FixtureMaintainer', file: 'pages/gen9ou-core-1.html'}),
    expectedCore(page, {format: 'gen9ou', postId: '100', ids: ['greattusk', 'ironvaliant', 'kingambit'], style: 'offensive',
      origin: 'resource', author: 'FixtureMaintainer', file: 'pages/gen9ou-core-1.html'}),
    expectedCore(page, {format: 'gen9ou', postId: '100', ids: ['kingambit', 'rotomwash'], style: 'offensive',
      origin: 'resource', author: 'FixtureMaintainer', file: 'pages/gen9ou-core-1.html'}),
    expectedCore(page, {format: 'gen9ou', postId: '101', ids: ['kingambit', 'rotomwash'], style: 'balanced',
      origin: 'submission', author: 'OUPlayer', file: 'pages/gen9ou-core-1.html'}),
    expectedCore(page, {format: 'gen9ou', postId: '101', ids: ['greattusk', 'rotomwash'],
      origin: 'submission', author: 'OUPlayer', file: 'pages/gen9ou-core-1.html'}),
    expectedCore(page, {format: 'gen9ou', postId: '101', ids: ['glimmora', 'kingambit'], style: 'offensive',
      origin: 'submission', author: 'OUPlayer', file: 'pages/gen9ou-core-1.html'}),
    expectedCore(page, {format: 'gen9ou', postId: '103', ids: ['greattusk', 'slowkinggalar'], style: 'defensive',
      origin: 'submission', author: 'LateResponder', file: 'pages/gen9ou-core-2.html'}),
    expectedCore(page, {format: 'gen9nationaldex', postId: '300', ids: ['kingambit', 'rotomwash'], style: 'offensive',
      origin: 'resource', author: 'FixtureMaintainer', file: 'pages/gen9nationaldex-core-1.html'}),
    expectedCore(page, {format: 'gen9nationaldex', postId: '300', ids: ['greattusk', 'ironvaliant'], style: 'offensive',
      origin: 'resource', author: 'FixtureMaintainer', file: 'pages/gen9nationaldex-core-1.html'}),
    expectedCore(page, {format: 'gen9nationaldex', postId: '301', ids: ['glimmora', 'slowkinggalar'], style: 'balanced',
      origin: 'submission', author: 'NDPlayer', file: 'pages/gen9nationaldex-core-1.html'}),
  ];
  const coreOrdered = ordered(coreRecords, 'resource');
  assert.deepEqual(coreOrdered.slice(0, 5).map(record => record.data.origin),
    ['resource', 'resource', 'resource', 'resource', 'resource']);
  assert.deepEqual(coreOrdered.slice(5).map(record => record.data.origin),
    ['submission', 'submission', 'submission', 'submission', 'submission']);

  const allCore = await search({kind: 'core', limit: 20});
  assert.equal(allCore.status, 'ok');
  assert.deepEqual(allCore.data.records, coreOrdered);
  assert.equal(allCore.data.snapshot, manifest.snapshot);
  assert.match(allCore.limitations[0], /unverified/i);
  assert.match(allCore.limitations[0], /unresolved/i);
  assert.deepEqual(new Set(allCore.sources.map(source => source.url)), new Set([
    'https://www.smogon.com/forums/threads/fixture-ou-cores.900001/post-100',
    'https://www.smogon.com/forums/threads/fixture-ou-cores.900001/post-101',
    'https://www.smogon.com/forums/threads/fixture-ou-cores.900001/post-103',
    'https://www.smogon.com/forums/threads/fixture-nd-cores.900003/post-300',
    'https://www.smogon.com/forums/threads/fixture-nd-cores.900003/post-301',
  ]));

  const sortIds = records => records.map(record => record.id).sort();
  const ouRotom = await search({kind: 'core', query: 'Rotom-Wash', format: 'gen9ou'});
  assert.deepEqual(ouRotom.data.records.map(record => record.id),
    [...sortIds([coreRecords[0], coreRecords[2]]), ...sortIds([coreRecords[3], coreRecords[4]])]);
  assert.ok(ouRotom.data.records.every(record => record.format === 'gen9ou'));
  const bothRotom = await search({kind: 'core', query: 'Rotom-Wash', limit: 20});
  assert.deepEqual(new Set(bothRotom.data.records.map(record => record.format)), new Set(['gen9ou', 'gen9nationaldex']));
  assert.deepEqual(bothRotom.data.records.map(record => record.id),
    [...sortIds([coreRecords[0], coreRecords[2], coreRecords[7]]), ...sortIds([coreRecords[3], coreRecords[4]])]);
  const gateway = await call(client, 'poke_module', {action: 'call', name: 'search_knowledge',
    args: {kind: 'core', query: 'Rotom-Wash', format: 'gen9ou'}});
  assert.deepEqual(gateway, ouRotom);
  assert.deepEqual((await search({kind: 'core', id: coreRecords[0].id})).data.records, [coreRecords[0]]);
  assert.equal((await search({kind: 'core', id: coreRecords[0].id, format: 'gen9nationaldex'})).status, 'empty');

  const roleRecords = [
    expectedRole(page, {format: 'gen9ou', postId: '200', speciesId: 'greattusk', roleId: 'physical-wall',
      roleLabel: 'Physical Wall', origin: 'resource', author: 'FixtureMaintainer', file: 'pages/gen9ou-role_compendium-1.html'}),
    expectedRole(page, {format: 'gen9ou', postId: '200', speciesId: 'slowkinggalar', roleId: 'physical-wall',
      roleLabel: 'Physical Wall', origin: 'resource', author: 'FixtureMaintainer', file: 'pages/gen9ou-role_compendium-1.html'}),
    expectedRole(page, {format: 'gen9ou', postId: '200', speciesId: 'slowkinggalar', roleId: 'special-wall',
      roleLabel: 'Special Wall', origin: 'resource', author: 'FixtureMaintainer', file: 'pages/gen9ou-role_compendium-1.html'}),
    expectedRole(page, {format: 'gen9ou', postId: '200', speciesId: 'rotomwash', roleId: 'special-wall',
      roleLabel: 'Special Wall', origin: 'resource', author: 'FixtureMaintainer', file: 'pages/gen9ou-role_compendium-1.html'}),
    expectedRole(page, {format: 'gen9ou', postId: '201', speciesId: 'ironvaliant', roleId: 'pivot',
      roleLabel: 'Pivot', origin: 'submission', author: 'OUPlayer', file: 'pages/gen9ou-role_compendium-1.html'}),
    expectedRole(page, {format: 'gen9ou', postId: '201', speciesId: 'rotomwash', roleId: 'pivot',
      roleLabel: 'Pivot', origin: 'submission', author: 'OUPlayer', file: 'pages/gen9ou-role_compendium-1.html'}),
    expectedRole(page, {format: 'gen9nationaldex', postId: '400', speciesId: 'greattusk', roleId: 'physical-wall',
      roleLabel: 'Physical Wall', origin: 'resource', author: 'FixtureMaintainer', file: 'pages/gen9nationaldex-role_compendium-1.html'}),
    expectedRole(page, {format: 'gen9nationaldex', postId: '400', speciesId: 'garganacl', roleId: 'physical-wall',
      roleLabel: 'Physical Wall', origin: 'resource', author: 'FixtureMaintainer', file: 'pages/gen9nationaldex-role_compendium-1.html'}),
    expectedRole(page, {format: 'gen9nationaldex', postId: '401', speciesId: 'greattusk', roleId: 'pivot',
      roleLabel: 'Pivot', origin: 'submission', author: 'NDPlayer', file: 'pages/gen9nationaldex-role_compendium-2.html'}),
    expectedRole(page, {format: 'gen9nationaldex', postId: '401', speciesId: 'slowkinggalar', roleId: 'special-wall',
      roleLabel: 'Special Wall', origin: 'submission', author: 'NDPlayer', file: 'pages/gen9nationaldex-role_compendium-2.html'}),
  ];
  const roleOrdered = ordered(roleRecords, 'resource');
  const allRoles = await search({kind: 'role_compendium', limit: 20});
  assert.equal(allRoles.status, 'ok');
  assert.deepEqual(allRoles.data.records, roleOrdered);
  const pivotRoles = await search({kind: 'role_compendium', query: 'Pivot'});
  assert.deepEqual(pivotRoles.data.records.map(record => record.id),
    [roleRecords[4].id, roleRecords[5].id, roleRecords[8].id].sort());
  assert.ok(pivotRoles.data.records.every(record => record.data.origin === 'submission'));
  const specialWallOu = await search({kind: 'role_compendium', query: 'special-wall', format: 'gen9ou'});
  assert.deepEqual(specialWallOu.data.records.map(record => record.id), sortIds([roleRecords[2], roleRecords[3]]));
  const ndTusk = await search({kind: 'role_compendium', query: 'Great Tusk', format: 'gen9nationaldex'});
  assert.deepEqual(ndTusk.data.records.map(record => record.id), [roleRecords[6].id, roleRecords[8].id]);
  assert.deepEqual(await call(client, 'poke_module', {action: 'call', name: 'search_knowledge',
    args: {kind: 'role_compendium', query: 'special-wall', format: 'gen9ou'}}), specialWallOu);

  const defaults = await search({kind: 'core'});
  assert.deepEqual(defaults.data.records, coreOrdered.slice(0, 10));
  assert.deepEqual((await search({kind: 'core', limit: 1})).data.records, [coreOrdered[0]]);
  assert.deepEqual((await search({kind: 'role_compendium', limit: 1})).data.records, [roleOrdered[0]]);
  await assert.rejects(search({kind: 'core', limit: 21}));
  await assert.rejects(search({kind: 'core', limit: 0}));
  await assert.rejects(search({kind: 'core', extra: true}));
  const miss = await search({kind: 'core', query: 'NoSuchMon'});
  assert.equal(miss.status, 'empty');
  assert.deepEqual(miss.data.records, []);
  assert.equal(miss.data.snapshot, manifest.snapshot);
  assert.match(miss.limitations[0], /unverified/i);
  assert.deepEqual(requests, []);

  await copyKnowledgeFixture(root);
  const v2 = knowledgeCli(root);
  assert.equal(v2.status, 0, v2.stderr);
  const v2Index = join(root, '.poke-lab', 'knowledge.sqlite');
  const v2Bytes = await readFile(v2Index);
  const v2Snapshot = JSON.parse(v2.stdout).snapshot;
  assert.deepEqual((await call(client, 'status')).data.knowledgeIndex, {available: true, snapshot: v2Snapshot});
  const spawn = await search({kind: 'spawn', id: 'conditional'});
  assert.equal(spawn.status, 'ok');
  const coreTools = (await client.listTools()).tools;
  assert.equal(coreTools.length, 6);
  const full = await connect(t, {root, profile: 'full'});
  assert.equal((await full.listTools()).tools.length, 14);
  const statusBefore = await call(client, 'status');
  const afterV2 = forumCli(root, ['build', '--sources', 'sources.json', '--capture', 'capture'], {offline: true});
  assert.equal(afterV2.status, 0, afterV2.stderr);
  assert.deepEqual(await readFile(v2Index), v2Bytes);
  assert.deepEqual(await call(client, 'status'), statusBefore);
  assert.deepEqual((await client.listTools()).tools, coreTools);
  assert.deepEqual(await search({kind: 'spawn', id: 'conditional'}), spawn);
  assert.deepEqual(await search({kind: 'core', id: coreRecords[0].id}), {status: 'ok',
    data: {kind: 'core', available: true, records: [coreRecords[0]], snapshot: manifest.snapshot,
      sources: [coreRecords[0].source]},
    sources: [coreRecords[0].source], limitations: allCore.limitations});
  await rm(v2Index);
  assert.deepEqual((await call(client, 'status')).data.knowledgeIndex, {available: false, snapshot: null});
  assert.equal((await search({kind: 'spawn', id: 'conditional'})).status, 'unavailable');
  assert.equal((await search({kind: 'pokemon', query: 'Pikachu', limit: 1})).status, 'ok');
  assert.deepEqual((await search({kind: 'core', limit: 1})).data.records, [coreOrdered[0]]);
  assert.equal((await client.listTools()).tools.length, 6);
  assert.equal((await full.listTools()).tools.length, 14);
  assert.deepEqual(requests, []);
});

test('forum CLI rejects index overlap with the primary knowledge index in either direction', async t => {
  const root = await setupWorkspace(t);
  await copyKnowledgeFixture(root);
  const forum = forumCli(root, ['build', '--sources', 'sources.json', '--capture', 'capture'], {offline: true});
  assert.equal(forum.status, 0, forum.stderr);
  const index = join(root, '.poke-lab', 'forum.sqlite');
  const forumBytes = await readFile(index);
  const overlapV2 = knowledgeCli(root, ['--input', 'manifest.json'], {POKE_LAB_INDEX: '.poke-lab/forum.sqlite'});
  assert.notEqual(overlapV2.status, 0);
  assert.match(overlapV2.stderr, /overlap|forum index/i);
  assert.deepEqual(await readFile(index), forumBytes);
  assert.deepEqual(await readdir(join(root, '.poke-lab')), ['forum.sqlite']);
  const overlapForum = forumCli(root, ['build', '--sources', 'sources.json', '--capture', 'capture'],
    {offline: true, env: {POKE_LAB_INDEX: '.poke-lab/forum.sqlite'}});
  assert.notEqual(overlapForum.status, 0);
  assert.match(overlapForum.stderr, /overlap|forum index/i);
  assert.deepEqual(await readFile(index), forumBytes);
  const normalV2 = knowledgeCli(root, ['--input', 'manifest.json']);
  assert.equal(normalV2.status, 0, normalV2.stderr);
  assert.deepEqual(await readFile(index), forumBytes);
  assert.deepEqual((await readdir(join(root, '.poke-lab'))).sort(), ['forum.sqlite', 'knowledge.sqlite']);
});

test('missing, malformed and non-forum indexes stay unavailable without state changes or fetch', async t => {
  const root = await setupWorkspace(t);
  const requests = [];
  const upstream = await fixture(t, (url, response) => { requests.push(url); response.writeHead(503).end(); });
  const client = await connect(t, {root, upstream});
  const search = args => call(client, 'search_knowledge', args);
  assert.equal((await search({kind: 'core'})).status, 'unavailable');
  assert.equal((await search({kind: 'role_compendium', query: 'Pivot'})).status, 'unavailable');
  assert.deepEqual(await readdir(root), ['capture', 'sources.json']);
  await mkdir(join(root, '.poke-lab'));
  const index = join(root, '.poke-lab', 'forum.sqlite');
  await writeFile(index, 'not sqlite');
  assert.equal((await search({kind: 'core'})).status, 'unavailable');
  assert.equal(await readFile(index, 'utf8'), 'not sqlite');
  assert.deepEqual(await readdir(join(root, '.poke-lab')), ['forum.sqlite']);

  const other = await setupWorkspace(t);
  await copyKnowledgeFixture(other);
  const v2 = knowledgeCli(other, ['--input', 'manifest.json'], {POKE_LAB_INDEX: 'v2.sqlite'});
  assert.equal(v2.status, 0, v2.stderr);
  const v2Bytes = await readFile(join(other, 'v2.sqlite'));
  await writeFile(index, v2Bytes);
  assert.equal((await search({kind: 'core'})).status, 'unavailable');
  assert.deepEqual(await readFile(index), v2Bytes);
  assert.deepEqual(await readdir(join(root, '.poke-lab')), ['forum.sqlite']);

  await rm(index);
  const db = new DatabaseSync(index);
  db.exec(`PRAGMA journal_mode=DELETE;
    CREATE TABLE metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE records (kind TEXT NOT NULL, id TEXT NOT NULL, format TEXT, month TEXT, rating INTEGER, payload TEXT NOT NULL);
    CREATE VIRTUAL TABLE discovery USING fts5(id,text);
    BEGIN;`);
  db.prepare('INSERT INTO metadata VALUES (?,?)').run('manifest',
    JSON.stringify({schemaVersion: 1, forum: true, snapshot: `sha256:${'a'.repeat(64)}`}));
  const payload = JSON.stringify({kind: 'core', id: 'broken', format: 'gen9ou', text: 'Broken core',
    source: {url: 'https://www.smogon.com/forums/threads/fixture.1/post-1', retrievedAt: '2026-01-10T10:00:00.000Z',
      snapshot: `sha256:${'b'.repeat(64)}`, generation: 9, format: 'gen9ou'},
    data: {evidence: 'forum_claim', origin: 'resource', threadUrl: 'https://www.smogon.com/forums/threads/fixture.1/',
      threadId: '1', postId: '1', author: 'A', fetchedAt: '2026-01-10T10:00:00.000Z', memberIds: ['greattusk']}});
  const inserted = db.prepare('INSERT INTO records VALUES (?,?,?,?,?,?)')
    .run('core', 'broken', 'gen9ou', null, null, payload);
  db.prepare('INSERT INTO discovery(rowid,id,text) VALUES (?,?,?)').run(inserted.lastInsertRowid, 'broken', 'Broken core');
  db.exec('COMMIT;');
  db.close();
  const saved = await readFile(index);
  assert.equal((await search({kind: 'core'})).status, 'unavailable');
  assert.equal((await search({kind: 'core', id: 'broken'})).status, 'unavailable');
  assert.deepEqual(await readFile(index), saved);
  saved[18] = 2;
  saved[19] = 2;
  await writeFile(index, saved);
  assert.equal((await search({kind: 'core'})).status, 'unavailable');
  assert.deepEqual(await readFile(index), saved);
  assert.deepEqual(await readdir(join(root, '.poke-lab')), ['forum.sqlite']);
  assert.deepEqual(requests, []);
});
