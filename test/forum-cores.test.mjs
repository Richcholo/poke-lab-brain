import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {connect, call, fixture} from './client.mjs';
import {setupWorkspace, forumCli, loadFixtureCapture, writeCapture, recordId, coreText, fixtureThreads}
  from './forum-helpers.mjs';

const names = {greattusk: 'Great Tusk', rotomwash: 'Rotom-Wash', kingambit: 'Kingambit', ironvaliant: 'Iron Valiant',
  glimmora: 'Glimmora', slowkinggalar: 'Slowking-Galar', garganacl: 'Garganacl'};

const byOriginId = (a, b) => (a.data.origin === 'resource' ? 0 : 1) - (b.data.origin === 'resource' ? 0 : 1) ||
  (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function coreRecord(page, spec) {
  const thread = fixtureThreads[`${spec.format}/core`];
  const fetchedAt = page(spec.file).fetchedAt;
  return {kind: 'core', id: recordId(spec.format, 'core', thread.threadId, spec.postId, spec.ids), format: spec.format,
    text: coreText(spec.format, spec.ids, spec.style, names),
    source: {url: `${thread.threadUrl}post-${spec.postId}`, retrievedAt: fetchedAt, snapshot: page(spec.file).sha256,
      generation: 9, format: spec.format},
    data: {evidence: 'forum_claim', origin: spec.origin, threadUrl: thread.threadUrl, threadId: thread.threadId,
      postId: spec.postId, author: spec.author, fetchedAt, memberIds: spec.ids, ...(spec.style ? {style: spec.style} : {})}};
}

async function editGen9OuCore(root, name, edit) {
  const {manifest, pages} = await loadFixtureCapture();
  const thread = manifest.threads.find(entry => entry.format === 'gen9ou' && entry.kind === 'core');
  edit({thread, pages});
  return writeCapture(root, name, manifest, pages);
}

test('Good Cores extraction accepts explicit pairs and trios while quarantining ambiguity and ignoring discussion', async t => {
  const root = await setupWorkspace(t);
  const built = forumCli(root, ['build', '--sources', 'sources.json', '--capture', 'capture'], {offline: true});
  assert.equal(built.status, 0, built.stderr);
  const manifest = JSON.parse(built.stdout);
  const {manifest: capture} = await loadFixtureCapture();
  const page = file => capture.threads.flatMap(thread => thread.pages).find(entry => entry.file === file);
  const report = manifest.report.threads.find(thread => thread.format === 'gen9ou' && thread.kind === 'core');
  assert.deepEqual(report.counts, {accepted: 7, ignored: 7, duplicate: 1, unresolved: 6});
  assert.deepEqual(report.unresolved.map(entry => [entry.page, entry.postId, entry.block, entry.reason, entry.missing]), [
    [1, '100', 'page-1/post-100/block-3', 'conflicting_style', ['style']],
    [1, '100', 'page-1/post-100/block-6', 'ambiguous_alternative', ['memberIds']],
    [1, '100', 'page-1/post-100/block-7', 'unknown_species', ['memberIds']],
    [1, '100', 'page-1/post-100/block-8', 'duplicate_member', ['memberIds']],
    [1, '100', 'page-1/post-100/block-9', 'missing_label', ['label']],
    [2, '104', 'page-2/post-104/block-1', 'missing_attribution', ['author']],
  ]);
  for (const entry of report.unresolved) {
    assert.equal(entry.pageHash, page(entry.page === 1 ? 'pages/gen9ou-core-1.html' : 'pages/gen9ou-core-2.html').sha256);
    assert.equal(entry.threadId, '900001');
  }

  const requests = [];
  const upstream = await fixture(t, (url, response) => { requests.push(url); response.writeHead(503).end(); });
  const client = await connect(t, {root, upstream});
  const search = args => call(client, 'search_knowledge', args);
  const all = await search({kind: 'core', format: 'gen9ou', limit: 20});
  assert.equal(all.status, 'ok');
  const expected = [
    coreRecord(page, {format: 'gen9ou', postId: '100', ids: ['greattusk', 'rotomwash'], style: 'offensive',
      origin: 'resource', author: 'FixtureMaintainer', file: 'pages/gen9ou-core-1.html'}),
    coreRecord(page, {format: 'gen9ou', postId: '100', ids: ['greattusk', 'ironvaliant', 'kingambit'], style: 'offensive',
      origin: 'resource', author: 'FixtureMaintainer', file: 'pages/gen9ou-core-1.html'}),
    coreRecord(page, {format: 'gen9ou', postId: '100', ids: ['kingambit', 'rotomwash'], style: 'offensive',
      origin: 'resource', author: 'FixtureMaintainer', file: 'pages/gen9ou-core-1.html'}),
    coreRecord(page, {format: 'gen9ou', postId: '101', ids: ['kingambit', 'rotomwash'], style: 'balanced',
      origin: 'submission', author: 'OUPlayer', file: 'pages/gen9ou-core-1.html'}),
    coreRecord(page, {format: 'gen9ou', postId: '101', ids: ['greattusk', 'rotomwash'],
      origin: 'submission', author: 'OUPlayer', file: 'pages/gen9ou-core-1.html'}),
    coreRecord(page, {format: 'gen9ou', postId: '101', ids: ['glimmora', 'kingambit'], style: 'offensive',
      origin: 'submission', author: 'OUPlayer', file: 'pages/gen9ou-core-1.html'}),
    coreRecord(page, {format: 'gen9ou', postId: '103', ids: ['greattusk', 'slowkinggalar'], style: 'defensive',
      origin: 'submission', author: 'LateResponder', file: 'pages/gen9ou-core-2.html'}),
  ].sort(byOriginId);
  assert.deepEqual(all.data.records, expected);
  const ids = new Set(all.data.records.map(record => record.id));
  assert.equal(ids.size, 7);
  assert.ok(all.data.records.every(record => record.data.memberIds.length >= 2 && record.data.memberIds.length <= 3));
  assert.ok(all.data.records.every(record => new Set(record.data.memberIds).size === record.data.memberIds.length));
  assert.ok(all.data.records.every(record => record.data.memberIds.every((id, index, array) =>
    index === 0 || array[index - 1] < id)));
  assert.ok(all.data.records.every(record => record.source.snapshot === page(
    `pages/gen9ou-core-${record.data.postId === '103' ? 2 : 1}.html`).sha256));
  assert.ok(all.data.records.every(record => record.source.retrievedAt === record.data.fetchedAt));
  assert.ok(!all.data.records.some(record => record.data.postId === '999' || record.data.postId === '104'));
  assert.ok(!all.data.records.some(record => record.data.memberIds.length > 3));
  assert.ok(!all.data.records.some(record => record.data.memberIds.join(',') === 'greattusk,ironvaliant,rotomwash'));
  assert.ok(!all.data.records.some(record => record.data.memberIds.join(',') === 'greattusk,kingambit,rotomwash'));
  const resourcePost = all.data.records.find(record => record.data.postId === '100' && record.data.memberIds.length === 2);
  const submissionPost = all.data.records.find(record => record.data.postId === '101' && record.data.memberIds.length === 2);
  assert.equal(resourcePost.data.origin, 'resource');
  assert.equal(submissionPost.data.origin, 'submission');
  assert.notEqual(resourcePost.id, submissionPost.id);
  assert.equal((await search({kind: 'core', id: expected[0].id})).data.records.length, 1);
  assert.equal((await search({kind: 'core', id: expected[0].id, format: 'gen9nationaldex'})).status, 'empty');

  const rotom = await search({kind: 'core', query: 'Rotom-Wash', format: 'gen9ou'});
  assert.deepEqual(rotom.data.records.map(record => record.data.origin), ['resource', 'resource', 'submission', 'submission']);
  assert.deepEqual(new Set(rotom.data.records.map(record => record.id)),
    new Set(expected.filter(record => record.data.memberIds.includes('rotomwash') && record.format === 'gen9ou').map(record => record.id)));
  const gateway = await call(client, 'poke_module', {action: 'call', name: 'search_knowledge',
    args: {kind: 'core', query: 'Rotom-Wash', format: 'gen9ou'}});
  assert.deepEqual(gateway, rotom);
  const both = await search({kind: 'core', query: 'Rotom-Wash', limit: 20});
  assert.deepEqual(new Set(both.data.records.map(record => record.format)), new Set(['gen9ou', 'gen9nationaldex']));
  assert.deepEqual(both.data.records.slice(0, 1).map(record => record.data.origin), ['resource']);
  assert.deepEqual(requests, []);
});

test('Good Cores replay collapses reordered same-post groups, keeps cross-post attributions and replays a corrected mapping', async t => {
  const root = await setupWorkspace(t);
  const {pages: basePages} = await loadFixtureCapture();

  const variant = await editGen9OuCore(root, 'capture-variant', ({thread, pages}) => {
    const pageRecord = thread.pages[0];
    pageRecord.postIds.push('102');
    const file = pageRecord.file;
    const html = pages[file].toString('utf8')
      .replace('        <li><a href="https://www.smogon.com/forums/threads/fixture-ou-cores.900001/">Great Tusk + Rotom-Wash</a></li>\n      </ul>',
        '        <li><a href="https://www.smogon.com/forums/threads/fixture-ou-cores.900001/">Great Tusk + Rotom-Wash</a></li>\n' +
        '        <li>Rotom-Wash + Great Tusk</li>\n' +
        '        <li>Great Tusk + Rotom-Wash + Kingambit + Iron Valiant + Glimmora + Slowking-Galar</li>\n      </ul>')
      .replace('  <article class="forum-post" data-post-id="101" data-author="OUPlayer">',
        '  <article class="forum-post" data-post-id="102" data-author="FixtureMaintainer">\n' +
        '    <div class="post-body"><h2>Offensive Cores</h2><div class="core">Great Tusk + Iron Valiant</div></div>\n' +
        '  </article>\n  <article class="forum-post" data-post-id="101" data-author="OUPlayer">');
    pages[file] = Buffer.from(html);
  });
  const built = forumCli(root, ['build', '--sources', 'sources.json', '--capture', variant.dir], {offline: true});
  assert.equal(built.status, 0, built.stderr);
  const output = JSON.parse(built.stdout);
  const thread = output.report.threads.find(entry => entry.format === 'gen9ou' && entry.kind === 'core');
  assert.deepEqual(thread.counts, {accepted: 8, ignored: 8, duplicate: 2, unresolved: 6});
  const client = await connect(t, {root});
  const records = (await call(client, 'search_knowledge', {kind: 'core', format: 'gen9ou', limit: 20})).data.records;
  assert.equal(records.length, 8);
  const replyByResourceAuthor = records.find(record => record.data.postId === '102');
  assert.deepEqual({origin: replyByResourceAuthor.data.origin, author: replyByResourceAuthor.data.author,
    ids: replyByResourceAuthor.data.memberIds, style: replyByResourceAuthor.data.style,
    url: replyByResourceAuthor.source.url},
  {origin: 'submission', author: 'FixtureMaintainer', ids: ['greattusk', 'ironvaliant'], style: 'offensive',
    url: 'https://www.smogon.com/forums/threads/fixture-ou-cores.900001/post-102'});
  assert.ok(records.every(record => record.data.memberIds.length <= 3));
  assert.ok(!records.some(record => record.data.memberIds.length === 6));
  const pairRecords = records.filter(record => record.data.memberIds.join(',') === 'greattusk,rotomwash');
  assert.deepEqual(new Set(pairRecords.map(record => record.data.postId)), new Set(['100', '101']));
  assert.equal(records.filter(record => record.data.postId === '100').length, 3);

  const mappedObjects = JSON.parse(await readFile(join(root, 'sources.json'), 'utf8'));
  const ouCore = mappedObjects.threads.find(entry => entry.format === 'gen9ou' && entry.kind === 'core');
  ouCore.headings['Unrecognized Heading'] = 'offensive';
  mappedObjects.mappingVersion = 'fixture-mapping@2';
  await writeFile(join(root, 'sources-mapped.json'), JSON.stringify(mappedObjects));
  const mapped = forumCli(root, ['build', '--sources', 'sources-mapped.json', '--capture', 'capture'], {offline: true});
  assert.equal(mapped.status, 0, mapped.stderr);
  const mappedOutput = JSON.parse(mapped.stdout);
  assert.equal(mappedOutput.versions.mapping, 'fixture-mapping@2');
  assert.notEqual(mappedOutput.snapshot, output.snapshot);
  const mappedThread = mappedOutput.report.threads.find(entry => entry.format === 'gen9ou' && entry.kind === 'core');
  assert.deepEqual(mappedThread.counts, {accepted: 8, ignored: 6, duplicate: 1, unresolved: 6});
  const mappedRecords = (await call(client, 'search_knowledge', {kind: 'core', format: 'gen9ou', limit: 20})).data.records;
  const resolved = mappedRecords.find(record => record.data.memberIds.join(',') === 'glimmora,greattusk');
  assert.deepEqual({postId: resolved.data.postId, origin: resolved.data.origin, style: resolved.data.style,
    author: resolved.data.author},
  {postId: '100', origin: 'resource', style: 'offensive', author: 'FixtureMaintainer'});
  assert.equal(mappedRecords.length, 8);
  assert.deepEqual(await readFile(join(root, 'capture', 'pages', 'gen9ou-core-1.html')), basePages['pages/gen9ou-core-1.html']);
  const replayed = forumCli(root, ['validate', '--sources', 'sources-mapped.json', '--capture', 'capture'], {offline: true});
  assert.equal(replayed.status, 0, replayed.stderr);
  assert.deepEqual(JSON.parse(replayed.stdout), mappedOutput.report);
});
