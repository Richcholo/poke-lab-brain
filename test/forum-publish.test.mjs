import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {watch} from 'node:fs';
import {chmod, readFile, readdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath} from 'node:url';
import {connect, call} from './client.mjs';
import {setupWorkspace, forumCli, knowledgeCli, copyKnowledgeFixture, loadFixtureCapture, writeCapture, pageUrl} from './forum-helpers.mjs';

const rootDir = fileURLToPath(new URL('../', import.meta.url));

async function editedCapture(root, name) {
  const {manifest, pages} = await loadFixtureCapture();
  const ouCore = manifest.threads.find(thread => thread.format === 'gen9ou' && thread.kind === 'core');
  const page1 = ouCore.pages[0];
  const page2 = ouCore.pages[1];
  pages[page1.file] = Buffer.from(pages[page1.file].toString('utf8')
    .replace('      <div class="core">Glimmora + Kingambit</div>\n', ''));
  pages[page2.file] = Buffer.from(pages[page2.file].toString('utf8')
    .replace('<li>Great Tusk + Slowking-Galar</li>', '<li>Great Tusk + Glimmora</li>'));
  page1.fetchedAt = '2026-02-01T08:00:00.000Z';
  page2.fetchedAt = '2026-02-01T08:00:05.000Z';
  return writeCapture(root, name, manifest, pages);
}

test('offline replay survives file order changes and later captures reflect edits and removals', async t => {
  const root = await setupWorkspace(t);
  const first = forumCli(root, ['build', '--sources', 'sources.json', '--capture', 'capture'], {offline: true});
  assert.equal(first.status, 0, first.stderr);
  const manifest1 = JSON.parse(first.stdout);
  const index = join(root, '.poke-lab', 'forum.sqlite');
  const bytes1 = await readFile(index);
  const client = await connect(t, {root});
  const query = async args => call(client, 'search_knowledge', args);
  const coreQuery = {kind: 'core', format: 'gen9ou', limit: 20};
  const roleQuery = {kind: 'role_compendium', format: 'gen9nationaldex', limit: 20};
  const before = {
    core: await query(coreQuery),
    role: await query(roleQuery),
    gateway: await call(client, 'poke_module', {action: 'call', name: 'search_knowledge', args: coreQuery}),
  };
  assert.equal(before.core.status, 'ok');
  assert.equal(before.core.data.records.length, 7);
  assert.equal(before.gateway.data.records.length, 7);
  assert.ok(before.core.data.records.every(record => record.data.fetchedAt.startsWith('2026-01-10T')));
  const oldGlimmoraKingambit = before.core.data.records.find(record => record.data.memberIds.join(',') === 'glimmora,kingambit');
  const oldSlowkingCore = before.core.data.records.find(record => record.data.memberIds.join(',') === 'greattusk,slowkinggalar');

  const reordered = await loadFixtureCapture();
  reordered.manifest.threads.reverse();
  for (const thread of reordered.manifest.threads) thread.pages.reverse();
  await writeCapture(root, 'capture', reordered.manifest, reordered.pages);
  const replay = forumCli(root, ['build', '--sources', 'sources.json', '--capture', 'capture'], {offline: true});
  assert.equal(replay.status, 0, replay.stderr);
  assert.deepEqual(JSON.parse(replay.stdout), manifest1);
  assert.deepEqual(await readFile(index), bytes1);
  assert.deepEqual({
    core: await query(coreQuery), role: await query(roleQuery),
    gateway: await call(client, 'poke_module', {action: 'call', name: 'search_knowledge', args: coreQuery}),
  }, before);

  const capture2 = await editedCapture(root, 'capture-2');
  const second = forumCli(root, ['build', '--sources', 'sources.json', '--capture', capture2.dir], {offline: true});
  assert.equal(second.status, 0, second.stderr);
  const manifest2 = JSON.parse(second.stdout);
  assert.notEqual(manifest2.snapshot, manifest1.snapshot);
  assert.equal(manifest2.capture.path, 'capture-2');
  assert.notEqual(manifest2.capture.manifestHash, manifest1.capture.manifestHash);
  assert.equal(manifest2.records, 19);
  assert.equal(manifest2.report.records, 19);
  const bytes2 = await readFile(index);
  assert.notDeepEqual(bytes2, bytes1);
  const afterCore = await query(coreQuery);
  assert.equal(afterCore.data.snapshot, manifest2.snapshot);
  assert.equal(afterCore.data.records.length, 6);
  assert.equal((await query({kind: 'core', id: oldGlimmoraKingambit.id})).status, 'empty');
  assert.equal((await query({kind: 'core', id: oldSlowkingCore.id})).status, 'empty');
  assert.ok(!afterCore.data.records.some(record => record.id === oldGlimmoraKingambit.id || record.id === oldSlowkingCore.id));
  const edited = afterCore.data.records.find(record => record.data.postId === '103');
  assert.deepEqual({ids: edited.data.memberIds, style: edited.data.style, origin: edited.data.origin,
    author: edited.data.author, fetchedAt: edited.data.fetchedAt, retrievedAt: edited.source.retrievedAt},
  {ids: ['glimmora', 'greattusk'], style: 'defensive', origin: 'submission', author: 'LateResponder',
    fetchedAt: '2026-02-01T08:00:05.000Z', retrievedAt: '2026-02-01T08:00:05.000Z'});
  const page2 = capture2.manifest.threads.find(thread => thread.format === 'gen9ou' && thread.kind === 'core').pages[1];
  assert.equal(edited.source.snapshot, page2.sha256);
  assert.deepEqual(await call(client, 'poke_module', {action: 'call', name: 'search_knowledge', args: coreQuery}),
    await query(coreQuery));

  const restored = forumCli(root, ['build', '--sources', 'sources.json', '--capture', 'capture'], {offline: true});
  assert.equal(restored.status, 0, restored.stderr);
  assert.deepEqual(JSON.parse(restored.stdout), manifest1);
  assert.deepEqual(await readFile(index), bytes1);
  assert.deepEqual({
    core: await query(coreQuery), role: await query(roleQuery),
    gateway: await call(client, 'poke_module', {action: 'call', name: 'search_knowledge', args: coreQuery}),
  }, before);
  assert.ok((await readFile(join(root, 'capture-2', 'pages', 'gen9ou-core-2.html'))).length > 0);
});

test('failed builds leave the last good forum index and the V2 index byte-identical', async t => {
  const root = await setupWorkspace(t);
  await copyKnowledgeFixture(root);
  assert.equal(knowledgeCli(root, ['--input', 'manifest.json']).status, 0);
  const built = forumCli(root, ['build', '--sources', 'sources.json', '--capture', 'capture'], {offline: true});
  assert.equal(built.status, 0, built.stderr);
  const forumIndex = join(root, '.poke-lab', 'forum.sqlite');
  const v2Index = join(root, '.poke-lab', 'knowledge.sqlite');
  const forumBytes = await readFile(forumIndex);
  const v2Bytes = await readFile(v2Index);
  const listing = (await readdir(join(root, '.poke-lab'))).sort();
  assert.deepEqual(listing, ['forum.sqlite', 'knowledge.sqlite']);

  const expectFailure = (label, args, pattern) => {
    const output = forumCli(root, ['build', ...args], {offline: true});
    assert.notEqual(output.status, 0, `Accepted ${label}`);
    assert.match(output.stderr, pattern, `${label}: ${output.stderr}`);
  };
  const verifyUnchanged = async label => {
    assert.deepEqual(await readFile(forumIndex), forumBytes, `${label} changed forum index`);
    assert.deepEqual(await readFile(v2Index), v2Bytes, `${label} changed V2 index`);
    assert.deepEqual((await readdir(join(root, '.poke-lab'))).sort(), listing, `${label} left temp files`);
  };

  {
    const {manifest, pages} = await loadFixtureCapture();
    const thread = manifest.threads.find(entry => entry.format === 'gen9ou' && entry.kind === 'role_compendium');
    const file = thread.pages[0].file;
    const title = 'Fixture Role Compendium OU - page 1';
    pages[file] = Buffer.from(`<!doctype html>\n<html><head><title>${title}</title></head><body>` +
      '<div class="forum-thread" data-thread-id="900002" data-page="1">' +
      '<article class="forum-post" data-post-id="200" data-author="FixtureMaintainer"><div class="post-body">' +
      '<h2>Unknown Heading</h2><ul><li>Great Tusk</li></ul></div></article></div></body></html>');
    thread.pages = [thread.pages[0]];
    thread.lastPage = 1;
    thread.pages[0].postIds = ['200'];
    const capture = await writeCapture(root, 'capture-empty', manifest, pages);
    expectFailure('zero accepted claims', ['--sources', 'sources.json', '--capture', capture.dir],
      /at least one accepted role_compendium claim for gen9ou/i);
    await verifyUnchanged('zero accepted claims');
  }
  {
    const {manifest, pages} = await loadFixtureCapture();
    pages['pages/gen9ou-core-1.html'] = Buffer.from('<html><body><p>Different layout</p></body></html>');
    const capture = await writeCapture(root, 'capture-layout', manifest, pages);
    expectFailure('unknown page layout', ['--sources', 'sources.json', '--capture', capture.dir],
      /Unrecognized forum page layout/i);
    await verifyUnchanged('unknown page layout');
  }
  {
    const sources = JSON.parse(await readFile(join(root, 'sources.json'), 'utf8'));
    const ouCore = sources.threads.find(entry => entry.format === 'gen9ou' && entry.kind === 'core');
    ouCore.threadUrl = 'https://www.smogon.com/forums/threads/fixture-ou-cores.988888/';
    ouCore.threadId = '988888';
    await writeFile(join(root, 'sources-wrong.json'), JSON.stringify(sources));
    expectFailure('invalid provenance', ['--sources', 'sources-wrong.json', '--capture', 'capture'],
      /identity does not match reviewed source/i);
    await verifyUnchanged('invalid provenance');
  }
  {
    const {manifest, pages} = await loadFixtureCapture();
    const capture = await writeCapture(root, 'capture-tamper', manifest, pages);
    const target = join(root, capture.dir, 'pages', 'gen9ou-core-1.html');
    await writeFile(target, (await readFile(target, 'utf8')).replace('FixtureMaintainer', 'FixtureMaintenanr'));
    expectFailure('hash mismatch', ['--sources', 'sources.json', '--capture', capture.dir], /hash mismatch/i);
    await verifyUnchanged('hash mismatch');
  }
  {
    const {manifest, pages} = await loadFixtureCapture();
    const thread = manifest.threads.find(entry => entry.format === 'gen9ou' && entry.kind === 'core');
    thread.pages.pop();
    const capture = await writeCapture(root, 'capture-missing', manifest, pages);
    expectFailure('missing page', ['--sources', 'sources.json', '--capture', capture.dir], /has 1 pages, expected 2/i);
    await verifyUnchanged('missing page');
  }
  {
    const {manifest, pages} = await loadFixtureCapture();
    const thread = manifest.threads.find(entry => entry.format === 'gen9ou' && entry.kind === 'core');
    for (let page = 3; page <= 12; page++) {
      const postId = String(1000 + page);
      const file = `pages/gen9ou-core-${page}.html`;
      const padding = 'x'.repeat(900 * 1024);
      pages[file] = Buffer.from('<!doctype html><html><body>' +
        `<div class="forum-thread" data-thread-id="900001" data-page="${page}">` +
        `<article class="forum-post" data-post-id="${postId}" data-author="FixtureMaintainer">` +
        `<div class="post-body"><!--${padding}--></div></article></div></body></html>`);
      thread.pages.push({page, url: pageUrl(thread.threadUrl, page), file, bytes: 0, sha256: `sha256:${'0'.repeat(64)}`,
        fetchedAt: `2026-01-10T10:${String(page).padStart(2, '0')}:00.000Z`, postIds: [postId]});
    }
    thread.lastPage = thread.pages.length;
    assert.equal(thread.lastPage, 12);
    const capture = await writeCapture(root, 'capture-huge', manifest, pages);
    expectFailure('excessive input', ['--sources', 'sources.json', '--capture', capture.dir], /exceeds 8 MiB/i);
    await verifyUnchanged('excessive input');
  }
  expectFailure('sources path collision', ['--sources', '.poke-lab/forum.sqlite', '--capture', 'capture'],
    /cannot overwrite .*build inputs/i);
  await verifyUnchanged('sources path collision');
  expectFailure('capture path collision', ['--sources', 'sources.json', '--capture', '.poke-lab/forum.sqlite'],
    /cannot overwrite .*build inputs/i);
  await verifyUnchanged('capture path collision');

  if (process.platform === 'win32') await chmod(forumIndex, 0o444);
  else await chmod(join(root, '.poke-lab'), 0o555);
  try {
    const failed = forumCli(root, ['build', '--sources', 'sources.json', '--capture', 'capture'], {offline: true});
    assert.notEqual(failed.status, 0, 'read-only replacement succeeded');
  } finally {
    if (process.platform === 'win32') await chmod(forumIndex, 0o600);
    else await chmod(join(root, '.poke-lab'), 0o755);
  }
  await verifyUnchanged('failed replacement');

  const client = await connect(t, {root});
  const core = await call(client, 'search_knowledge', {kind: 'core', format: 'gen9ou', limit: 20});
  assert.equal(core.status, 'ok');
  assert.equal(core.data.records.length, 7);
  const status = await call(client, 'status');
  assert.equal(status.data.knowledgeIndex.available, true);
  assert.equal(await readFile(v2Index).then(bytes => bytes.equals(v2Bytes)), true);
  assert.equal(await readFile(forumIndex).then(bytes => bytes.equals(forumBytes)), true);
});

test('forum-only refresh leaves V2 data, context, pending verification and engine outputs unchanged', async t => {
  const root = await setupWorkspace(t);
  await copyKnowledgeFixture(root);
  const v2 = knowledgeCli(root, ['--input', 'manifest.json']);
  assert.equal(v2.status, 0, v2.stderr);
  const v2Snapshot = JSON.parse(v2.stdout).snapshot;
  const firstForum = forumCli(root, ['build', '--sources', 'sources.json', '--capture', 'capture'], {offline: true});
  assert.equal(firstForum.status, 0, firstForum.stderr);
  const forumSnapshot1 = JSON.parse(firstForum.stdout).snapshot;
  const v2Index = join(root, '.poke-lab', 'knowledge.sqlite');
  const forumIndex = join(root, '.poke-lab', 'forum.sqlite');
  const v2Bytes = await readFile(v2Index);
  const forumBytes = await readFile(forumIndex);

  const client = await connect(t, {root, profile: 'full'});
  const coreClient = await connect(t, {root});
  assert.equal((await client.listTools()).tools.length, 14);
  assert.equal((await coreClient.listTools()).tools.length, 6);

  const zeros = {hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0};
  const ivs = {hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31};
  const fish = {species: 'Magikarp', ability: 'Swift Swim', item: '', moves: ['Tackle'], level: 15, nature: 'Hardy',
    evs: {...zeros, spe: 28}, ivs};
  const electric = {species: 'Pikachu', ability: 'Static', item: 'Light Ball', moves: ['Thunderbolt'], level: 100,
    nature: 'Hardy', evs: zeros, ivs};
  const base = Array.from({length: 6}, () => structuredClone(fish));
  const proposed = [electric, ...base.slice(1)];
  const scope = {opponent: Array.from({length: 6}, () => ({...structuredClone(fish), evs: zeros}))};
  const main = (await call(client, 'slots', {action: 'init', slot: 'main', roster: base})).data.head;
  const candidate = (await call(client, 'slots', {action: 'stage', roster: proposed, expectedMain: main,
    expectedCandidate: null})).data.head;
  const contextId = (await call(client, 'validate_team', {roster: base, scope})).data.contextId;
  const verifyArgs = {base: {slot: 'main', head: main}, proposed: {slot: 'candidate', head: candidate}, scope, contextId,
    goal: {metric: 'covered', direction: 'up'}};
  const battle = {attacker: fish, defender: {...fish, health: 60}, move: 'Tackle', field: {}};
  const speedInput = {attacker: fish, defender: fish, attackerMove: 'Tackle', defenderMove: 'Tackle', field: {}};
  const auditArgs = {roster: [{species: 'Charizard', moves: ['Flamethrower', 'Roost']},
    {species: 'Rotom-Wash', ability: 'Levitate', moves: ['Hydro Pump']}]};
  const forumCoreArgs = {kind: 'core', format: 'gen9ou', limit: 20};

  const state = async () => ({
    status: await call(client, 'status'),
    tools: (await client.listTools()).tools,
    coreTools: (await coreClient.listTools()).tools,
    v2Spawn: await call(client, 'search_knowledge', {kind: 'spawn', id: 'conditional'}),
    v2Usage: await call(client, 'search_knowledge', {kind: 'usage', format: 'gen9ou', month: '2026-01'}),
    validate: await call(client, 'validate_team', {roster: base, scope}),
    audit: await call(client, 'audit_team', auditArgs),
    damage: await call(client, 'damage', battle),
    speed: await call(client, 'speed', speedInput),
    verify: await call(client, 'verify', verifyArgs),
    contextId,
    forumCore: await call(client, 'search_knowledge', forumCoreArgs),
  });
  const before = await state();
  assert.equal(before.verify.data.applied, false);
  assert.equal(before.validate.data.contextId, contextId);
  assert.equal(before.status.data.knowledgeIndex.snapshot, v2Snapshot);

  const capture2 = await editedCapture(root, 'capture-2');
  const secondForum = forumCli(root, ['build', '--sources', 'sources.json', '--capture', capture2.dir], {offline: true});
  assert.equal(secondForum.status, 0, secondForum.stderr);
  const forumSnapshot2 = JSON.parse(secondForum.stdout).snapshot;
  assert.notEqual(forumSnapshot2, forumSnapshot1);
  const after = await state();

  assert.deepEqual(await readFile(v2Index), v2Bytes);
  assert.notDeepEqual(await readFile(forumIndex), forumBytes);
  assert.equal(after.forumCore.data.snapshot, forumSnapshot2);
  assert.notDeepEqual(after.forumCore, before.forumCore);
  assert.equal(after.forumCore.data.records.length, 6);
  for (const key of ['status', 'tools', 'coreTools', 'v2Spawn', 'v2Usage', 'validate', 'audit', 'damage', 'speed', 'verify', 'contextId']) {
    assert.deepEqual(after[key], before[key], `${key} changed after forum refresh`);
  }
  assert.equal(after.tools.length, 14);
  assert.equal(after.coreTools.length, 6);
  assert.deepEqual(after.status.data.knowledgeIndex, {available: true, snapshot: v2Snapshot});
  assert.equal(after.verify.data.applied, false);

  const v2db = new DatabaseSync(v2Index, {readOnly: true});
  const v2Kinds = v2db.prepare('SELECT DISTINCT kind FROM records ORDER BY kind').all().map(row => row.kind);
  const v2Payloads = v2db.prepare('SELECT payload FROM records').all().map(row => row.payload).join('\n');
  v2db.close();
  assert.ok(!v2Kinds.includes('core') && !v2Kinds.includes('role_compendium'));
  assert.ok(!v2Payloads.includes('forum_claim') && !v2Payloads.includes('fixture-ou-cores'));
  const forumDb = new DatabaseSync(forumIndex, {readOnly: true});
  const forumKinds = forumDb.prepare('SELECT DISTINCT kind FROM records ORDER BY kind').all().map(row => row.kind);
  forumDb.close();
  assert.deepEqual(forumKinds, ['core', 'role_compendium']);
});

test('an interrupted forum build leaves the last good forum index byte-identical', async t => {
  const root = await setupWorkspace(t);
  assert.equal(forumCli(root, ['build', '--sources', 'sources.json', '--capture', 'capture'], {offline: true}).status, 0);
  const index = join(root, '.poke-lab', 'forum.sqlite');
  const before = await readFile(index);

  const {manifest, pages} = await loadFixtureCapture();
  const thread = manifest.threads.find(entry => entry.format === 'gen9ou' && entry.kind === 'core');
  const totalPages = 6;
  const postsPerPage = 1000;
  const generated = [];
  for (let page = 1; page <= totalPages; page++) {
    const file = `pages/gen9ou-core-${page}.html`;
    const postIds = page === 1 ? ['100'] : [];
    const articles = page === 1
      ? [`<article class="forum-post" data-post-id="100" data-author="FixtureMaintainer">` +
        '<div class="post-body"><h2>Offensive Cores</h2><div class="core">Great Tusk + Rotom-Wash</div></div></article>']
      : [];
    for (let offset = 0; offset < (page === 1 ? postsPerPage - 1 : postsPerPage); offset++) {
      const postId = String(500000 + (page - 1) * postsPerPage + offset);
      postIds.push(postId);
      articles.push(`<article class="forum-post" data-post-id="${postId}" data-author="FixtureMaintainer">` +
        '<div class="post-body"><h2>Offensive Cores</h2><div class="core">Great Tusk + Rotom-Wash</div></div></article>');
    }
    pages[file] = Buffer.from(`<!doctype html>\n<html><body>\n<div class="forum-thread" data-thread-id="${thread.threadId}" data-page="${page}">\n` +
      `${articles.join('\n')}\n</div>\n</body></html>\n`);
    generated.push({page, url: pageUrl(thread.threadUrl, page), file, bytes: 0, sha256: `sha256:${'0'.repeat(64)}`,
      fetchedAt: `2026-01-10T10:${String(page).padStart(2, '0')}:00.000Z`, postIds});
  }
  thread.pages = generated;
  thread.lastPage = totalPages;
  const capture = await writeCapture(root, 'capture-interrupted', manifest, pages);

  const labDir = join(root, '.poke-lab');
  let interrupted = false;
  let child;
  let stderr = '';
  const watcher = watch(labDir, (_event, filename) => {
    if (filename?.endsWith('.tmp')) { interrupted = true; child.kill('SIGKILL'); }
  });
  child = spawn(process.execPath, ['dist/forum.js', 'build', '--sources', 'sources.json', '--capture', capture.dir], {
    cwd: rootDir, env: {...process.env, POKE_LAB_ROOT: root, POKE_LAB_INDEX: ''}, stdio: ['ignore', 'ignore', 'pipe'],
  });
  child.stderr.on('data', chunk => { stderr += chunk; });
  const [code] = await new Promise((resolve, reject) => {
    child.once('exit', (...args) => resolve(args));
    child.once('error', reject);
  });
  watcher.close();
  assert.equal(interrupted, true, `Forum build must be interrupted during staging, not before it starts (exit ${code}: ${stderr})`);
  assert.notEqual(code, 0);
  assert.deepEqual(await readFile(index), before);
  const client = await connect(t, {root});
  const search = await call(client, 'search_knowledge', {kind: 'core', format: 'gen9ou', limit: 20});
  assert.equal(search.status, 'ok');
  assert.equal(search.data.records.length, 7);
});
