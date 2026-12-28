import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {connect, call, fixture} from './client.mjs';
import {setupWorkspace, forumCli, loadFixtureCapture, writeCapture, recordId, roleText, fixtureThreads}
  from './forum-helpers.mjs';

const names = {greattusk: 'Great Tusk', rotomwash: 'Rotom-Wash', kingambit: 'Kingambit', ironvaliant: 'Iron Valiant',
  glimmora: 'Glimmora', slowkinggalar: 'Slowking-Galar', garganacl: 'Garganacl'};

function roleRecord(page, spec) {
  const thread = fixtureThreads[`${spec.format}/role_compendium`];
  const fetchedAt = page(spec.file).fetchedAt;
  return {kind: 'role_compendium',
    id: recordId(spec.format, 'role_compendium', thread.threadId, spec.postId, [spec.speciesId, spec.roleId]),
    format: spec.format, text: roleText(spec.format, spec.speciesId, spec.roleId, spec.roleLabel, names),
    source: {url: `${thread.threadUrl}post-${spec.postId}`, retrievedAt: fetchedAt, snapshot: page(spec.file).sha256,
      generation: 9, format: spec.format},
    data: {evidence: 'forum_claim', origin: spec.origin, threadUrl: thread.threadUrl, threadId: thread.threadId,
      postId: spec.postId, author: spec.author, fetchedAt, speciesId: spec.speciesId, roleId: spec.roleId,
      roleLabel: spec.roleLabel}};
}

const byOriginId = (a, b) => (a.data.origin === 'resource' ? 0 : 1) - (b.data.origin === 'resource' ? 0 : 1) ||
  (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

test('Role Compendium extraction quarantines unknown headings and conflicts while keeping clear neighbors', async t => {
  const root = await setupWorkspace(t);
  const built = forumCli(root, ['build', '--sources', 'sources.json', '--capture', 'capture'], {offline: true});
  assert.equal(built.status, 0, built.stderr);
  const output = JSON.parse(built.stdout);
  const {manifest: capture} = await loadFixtureCapture();
  const page = file => capture.threads.flatMap(thread => thread.pages).find(entry => entry.file === file);
  const report = output.report.threads.find(thread => thread.format === 'gen9ou' && thread.kind === 'role_compendium');
  assert.deepEqual(report.counts, {accepted: 6, ignored: 5, duplicate: 2, unresolved: 6});
  assert.deepEqual(report.unresolved.map(entry => [entry.page, entry.postId, entry.block, entry.reason, entry.missing]), [
    [1, '200', 'page-1/post-200/block-4', 'conflicting_role_label', ['roleLabel']],
    [1, '200', 'page-1/post-200/block-6', 'unknown_species', ['speciesId']],
    [1, '200', 'page-1/post-200/block-11', 'ambiguous_alternative', ['speciesId']],
    [1, '200', 'page-1/post-200/block-12', 'unknown_heading', ['roleId']],
    [1, '200', 'page-1/post-200/block-13', 'conflicting_role_label', ['roleLabel']],
    [1, '202', 'page-1/post-202/block-1', 'missing_attribution', ['author']],
  ]);
  assert.ok(report.unresolved.every(entry => entry.pageHash === page('pages/gen9ou-role_compendium-1.html').sha256));

  const requests = [];
  const upstream = await fixture(t, (url, response) => { requests.push(url); response.writeHead(503).end(); });
  const client = await connect(t, {root, upstream});
  const search = args => call(client, 'search_knowledge', args);
  const all = await search({kind: 'role_compendium', format: 'gen9ou', limit: 20});
  assert.equal(all.status, 'ok');
  const expected = [
    roleRecord(page, {format: 'gen9ou', postId: '200', speciesId: 'greattusk', roleId: 'physical-wall',
      roleLabel: 'Physical Wall', origin: 'resource', author: 'FixtureMaintainer', file: 'pages/gen9ou-role_compendium-1.html'}),
    roleRecord(page, {format: 'gen9ou', postId: '200', speciesId: 'slowkinggalar', roleId: 'physical-wall',
      roleLabel: 'Physical Wall', origin: 'resource', author: 'FixtureMaintainer', file: 'pages/gen9ou-role_compendium-1.html'}),
    roleRecord(page, {format: 'gen9ou', postId: '200', speciesId: 'slowkinggalar', roleId: 'special-wall',
      roleLabel: 'Special Wall', origin: 'resource', author: 'FixtureMaintainer', file: 'pages/gen9ou-role_compendium-1.html'}),
    roleRecord(page, {format: 'gen9ou', postId: '200', speciesId: 'rotomwash', roleId: 'special-wall',
      roleLabel: 'Special Wall', origin: 'resource', author: 'FixtureMaintainer', file: 'pages/gen9ou-role_compendium-1.html'}),
    roleRecord(page, {format: 'gen9ou', postId: '201', speciesId: 'ironvaliant', roleId: 'pivot',
      roleLabel: 'Pivot', origin: 'submission', author: 'OUPlayer', file: 'pages/gen9ou-role_compendium-1.html'}),
    roleRecord(page, {format: 'gen9ou', postId: '201', speciesId: 'rotomwash', roleId: 'pivot',
      roleLabel: 'Pivot', origin: 'submission', author: 'OUPlayer', file: 'pages/gen9ou-role_compendium-1.html'}),
  ].sort(byOriginId);
  assert.deepEqual(all.data.records, expected);
  assert.ok(all.data.records.every(record => record.data.evidence === 'forum_claim'));
  assert.ok(all.data.records.every(record => record.source.retrievedAt === record.data.fetchedAt));
  assert.ok(all.data.records.every(record => record.source.snapshot === page('pages/gen9ou-role_compendium-1.html').sha256));
  assert.ok(!all.data.records.some(record => record.data.speciesId === 'glimmora'));
  assert.ok(!all.data.records.some(record => record.data.postId === '202'));
  assert.ok(!all.data.records.some(record => record.data.roleLabel === 'Old Heading' || record.data.roleLabel === 'Phys. Wall'));
  const clearPhysicalWall = all.data.records.filter(record => record.data.roleId === 'physical-wall');
  assert.deepEqual(new Set(clearPhysicalWall.map(record => record.data.speciesId)), new Set(['greattusk', 'slowkinggalar']));
  assert.deepEqual(new Set(all.data.records.filter(record => record.data.roleId === 'pivot').map(record => record.data.speciesId)),
    new Set(['ironvaliant', 'rotomwash']));

  const pivot = await search({kind: 'role_compendium', query: 'Pivot'});
  assert.deepEqual(new Set(pivot.data.records.map(record => record.id)), new Set([
    expected.find(record => record.data.speciesId === 'ironvaliant' && record.data.roleId === 'pivot').id,
    expected.find(record => record.data.speciesId === 'rotomwash' && record.data.roleId === 'pivot').id,
    roleRecord(page, {format: 'gen9nationaldex', postId: '401', speciesId: 'greattusk', roleId: 'pivot',
      roleLabel: 'Pivot', origin: 'submission', author: 'NDPlayer', file: 'pages/gen9nationaldex-role_compendium-2.html'}).id,
  ]));
  const ouPivot = await search({kind: 'role_compendium', query: 'Pivot', format: 'gen9ou'});
  assert.equal(ouPivot.data.records.length, 2);
  assert.deepEqual(await call(client, 'poke_module', {action: 'call', name: 'search_knowledge',
    args: {kind: 'role_compendium', query: 'Pivot', format: 'gen9ou'}}), ouPivot);
  const physicalWall = await search({kind: 'role_compendium', query: 'physical-wall', limit: 20});
  assert.equal(physicalWall.data.records.length, 4);
  assert.ok(physicalWall.data.records.every(record => record.data.origin === 'resource' && record.data.roleId === 'physical-wall'));
  const slowking = await search({kind: 'role_compendium', query: 'Slowking-Galar', format: 'gen9ou'});
  assert.deepEqual(new Set(slowking.data.records.map(record => record.data.roleId)), new Set(['physical-wall', 'special-wall']));
  const label = await search({kind: 'role_compendium', query: 'Special Wall', format: 'gen9ou'});
  assert.deepEqual(new Set(label.data.records.map(record => record.data.speciesId)), new Set(['slowkinggalar', 'rotomwash']));
  assert.deepEqual((await search({kind: 'role_compendium', id: expected[0].id})).data.records, [expected[0]]);
  assert.deepEqual(requests, []);
});

test('Role assignments collapse same-post repeats, keep independent posts and replay a corrected heading map', async t => {
  const root = await setupWorkspace(t);
  const {manifest, pages} = await loadFixtureCapture();
  const roleThread = manifest.threads.find(entry => entry.format === 'gen9ou' && entry.kind === 'role_compendium');
  const file = roleThread.pages[0].file;
  const html = pages[file].toString('utf8')
    .replace('      <h2>Pivot</h2>\n      <ul>\n        <li>Great Tusk / Iron Valiant</li>\n      </ul>\n      <h2>Old Heading</h2>',
      '      <h2>Pivot</h2>\n      <ul>\n        <li>Great Tusk / Iron Valiant</li>\n        <li>Great Tusk</li>\n      </ul>\n      <h2>Old Heading</h2>')
    .replace('      <h2>Pivot</h2>\n      <ul>\n        <li>Iron Valiant</li>\n        <li>Rotom-Wash</li>\n      </ul>',
      '      <h2>Pivot</h2>\n      <ul>\n        <li>Iron Valiant</li>\n        <li>Rotom-Wash</li>\n        <li>Great Tusk</li>\n        <li>Rotom-Wash</li>\n      </ul>');
  pages[file] = Buffer.from(html);
  const variant = await writeCapture(root, 'capture-variant', manifest, pages);
  const built = forumCli(root, ['build', '--sources', 'sources.json', '--capture', variant.dir], {offline: true});
  assert.equal(built.status, 0, built.stderr);
  const output = JSON.parse(built.stdout);
  const report = output.report.threads.find(entry => entry.format === 'gen9ou' && entry.kind === 'role_compendium');
  assert.deepEqual(report.counts, {accepted: 8, ignored: 5, duplicate: 3, unresolved: 6});
  assert.deepEqual(report.unresolved.map(entry => [entry.postId, entry.reason]), [
    ['200', 'conflicting_role_label'], ['200', 'unknown_species'], ['200', 'ambiguous_alternative'],
    ['200', 'unknown_heading'], ['200', 'conflicting_role_label'], ['202', 'missing_attribution'],
  ]);
  const client = await connect(t, {root});
  const records = (await call(client, 'search_knowledge', {kind: 'role_compendium', format: 'gen9ou', limit: 20})).data.records;
  assert.equal(records.length, 8);
  const pivots = records.filter(record => record.data.speciesId === 'greattusk' && record.data.roleId === 'pivot');
  assert.deepEqual(pivots.map(record => [record.data.postId, record.data.origin, record.data.author]).sort(), [
    ['200', 'resource', 'FixtureMaintainer'], ['201', 'submission', 'OUPlayer'],
  ]);
  assert.equal(new Set(pivots.map(record => record.id)).size, 2);
  assert.equal(records.filter(record => record.data.postId === '201' && record.data.roleId === 'pivot').length, 3);
  assert.equal(records.filter(record => record.data.postId === '201' && record.data.speciesId === 'rotomwash').length, 1);

  const sources = JSON.parse(await readFile(join(root, 'sources.json'), 'utf8'));
  const ouRoles = sources.threads.find(entry => entry.format === 'gen9ou' && entry.kind === 'role_compendium');
  delete ouRoles.headings['Phys. Wall'];
  ouRoles.headings['Old Heading'] = 'pivot';
  sources.mappingVersion = 'fixture-mapping@2';
  await writeFile(join(root, 'sources-mapped.json'), JSON.stringify(sources));
  const mapped = forumCli(root, ['build', '--sources', 'sources-mapped.json', '--capture', 'capture'], {offline: true});
  assert.equal(mapped.status, 0, mapped.stderr);
  const mappedOutput = JSON.parse(mapped.stdout);
  assert.equal(mappedOutput.versions.mapping, 'fixture-mapping@2');
  const mappedReport = mappedOutput.report.threads.find(entry => entry.format === 'gen9ou' && entry.kind === 'role_compendium');
  assert.deepEqual(mappedReport.counts, {accepted: 8, ignored: 5, duplicate: 2, unresolved: 4});
  assert.deepEqual(mappedReport.unresolved.map(entry => [entry.postId, entry.block, entry.reason]), [
    ['200', 'page-1/post-200/block-6', 'unknown_species'],
    ['200', 'page-1/post-200/block-11', 'ambiguous_alternative'],
    ['200', 'page-1/post-200/block-13', 'unknown_heading'],
    ['202', 'page-1/post-202/block-1', 'missing_attribution'],
  ]);
  const mappedRecords = (await call(client, 'search_knowledge', {kind: 'role_compendium', format: 'gen9ou', limit: 20})).data.records;
  const glimmora = mappedRecords.filter(record => record.data.speciesId === 'glimmora')
    .sort((a, b) => a.data.roleId.localeCompare(b.data.roleId));
  assert.deepEqual(glimmora.map(record => [record.data.roleId, record.data.roleLabel, record.data.postId]), [
    ['physical-wall', 'Physical Wall', '200'], ['pivot', 'Old Heading', '200'],
  ]);
  assert.equal(mappedRecords.length, 8);
  assert.equal((await call(client, 'search_knowledge', {kind: 'role_compendium', query: 'Old Heading'})).data.records.length, 1);
  const validated = forumCli(root, ['validate', '--sources', 'sources-mapped.json', '--capture', 'capture'], {offline: true});
  assert.equal(validated.status, 0, validated.stderr);
  assert.deepEqual(JSON.parse(validated.stdout), mappedOutput.report);
});
