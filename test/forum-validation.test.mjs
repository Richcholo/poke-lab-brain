import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile, readdir, symlink, writeFile} from 'node:fs/promises';
import {join, relative} from 'node:path';
import {setupWorkspace, forumCli, knowledgeCli, copyKnowledgeFixture, loadFixtureCapture, writeCapture} from './forum-helpers.mjs';

async function tree(dir) {
  const files = {};
  const walk = async current => {
    for (const entry of await readdir(current, {withFileTypes: true})) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) await walk(path);
      else files[relative(dir, path).split(/[\\/]/).join('/')] = createHash('sha256').update(await readFile(path)).digest('hex');
    }
  };
  await walk(dir);
  return files;
}

test('sources reports identified thread references and pending-review fields without touching state', async t => {
  const root = await setupWorkspace(t, {capture: false});
  const output = forumCli(root, ['sources'], {offline: true});
  assert.equal(output.status, 0, output.stderr);
  const report = JSON.parse(output.stdout);
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.status, 'pending_source_review');
  assert.equal(report.slots.length, 4);
  assert.deepEqual(report.slots.map(slot => [slot.format, slot.kind, slot.threadUrl, slot.threadId]), [
    ['gen9ou', 'core', 'https://www.smogon.com/forums/threads/sv-ou-good-cores.3732908/', '3732908'],
    ['gen9ou', 'role_compendium', 'https://www.smogon.com/forums/threads/sv-ou-role-compendium.3713852/', '3713852'],
    ['gen9nationaldex', 'core', 'https://www.smogon.com/forums/threads/national-dex-good-cores-updated-5-14-23.3716581/', '3716581'],
    ['gen9nationaldex', 'role_compendium',
      'https://www.smogon.com/forums/threads/national-dex-role-compendium-newly-updated-6-21-25.3716506/', '3716506'],
  ]);
  for (const slot of report.slots) {
    assert.equal(slot.status, 'pending_source_review');
    assert.equal(slot.threadUrl.endsWith(`.${slot.threadId}/`), true);
    assert.deepEqual(slot.resourcePostIds, []);
    assert.equal(slot.access, 'pending review');
    assert.deepEqual(slot.headings, {});
    assert.deepEqual(slot.aliases, {});
  }
  assert.deepEqual(await readdir(root), ['sources.json']);
});

test('complete fixture validates reproducibly offline without changing captures or indexes', async t => {
  const root = await setupWorkspace(t);
  await copyKnowledgeFixture(root);
  const v2 = knowledgeCli(root, ['--input', 'manifest.json']);
  assert.equal(v2.status, 0, v2.stderr);
  const built = forumCli(root, ['build', '--sources', 'sources.json', '--capture', 'capture'], {offline: true});
  assert.equal(built.status, 0, built.stderr);
  const captureBefore = await tree(join(root, 'capture'));
  const indexes = {
    forum: await readFile(join(root, '.poke-lab', 'forum.sqlite')),
    knowledge: await readFile(join(root, '.poke-lab', 'knowledge.sqlite')),
  };
  const first = forumCli(root, ['validate', '--sources', 'sources.json', '--capture', 'capture'], {offline: true});
  assert.equal(first.status, 0, first.stderr);
  const report = JSON.parse(first.stdout);
  assert.deepEqual(report, JSON.parse(built.stdout).report);
  assert.deepEqual(report.versions, {parser: 'forum-parser@1', dex: '@pkmn/dex@0.11.3', mapping: 'fixture-mapping@1'});
  assert.match(report.capture.manifestHash, /^sha256:[a-f0-9]{64}$/);
  assert.equal(report.records, 20);
  assert.deepEqual(report.totals, {accepted: 20, ignored: 12, duplicate: 3, unresolved: 12});
  const fixture = await loadFixtureCapture();
  const page = file => fixture.manifest.threads.flatMap(thread => thread.pages).find(entry => entry.file === file);
  const unresolved = report.threads[0].unresolved;
  const conflicting = unresolved.find(entry => entry.reason === 'conflicting_style');
  assert.deepEqual({page: conflicting.page, postId: conflicting.postId, author: conflicting.author, pageHash: conflicting.pageHash,
    block: conflicting.block, missing: conflicting.missing},
  {page: 1, postId: '100', author: 'FixtureMaintainer', pageHash: page('pages/gen9ou-core-1.html').sha256,
    block: 'page-1/post-100/block-3', missing: ['style']});
  for (const entry of report.threads.flatMap(thread => thread.unresolved)) {
    assert.equal(typeof entry.pageHash, 'string');
    assert.match(entry.pageHash, /^sha256:[a-f0-9]{64}$/);
    assert.equal(typeof entry.block, 'string');
    assert.equal(typeof entry.reason, 'string');
    assert.ok(Array.isArray(entry.missing));
  }
  await new Promise(resolve => setTimeout(resolve, 25));
  const second = forumCli(root, ['validate', '--sources', 'sources.json', '--capture', 'capture'], {offline: true});
  assert.equal(second.stdout, first.stdout);
  const {manifest, pages} = await loadFixtureCapture();
  manifest.threads.reverse();
  for (const thread of manifest.threads) thread.pages.reverse();
  await writeCapture(root, 'capture-reordered', manifest, pages);
  const reordered = forumCli(root, ['validate', '--sources', 'sources.json', '--capture', 'capture-reordered'], {offline: true});
  assert.equal(reordered.status, 0, reordered.stderr);
  assert.deepEqual(JSON.parse(reordered.stdout), report);
  assert.deepEqual(await tree(join(root, 'capture')), captureBefore);
  assert.deepEqual(await readFile(join(root, '.poke-lab', 'forum.sqlite')), indexes.forum);
  assert.deepEqual(await readFile(join(root, '.poke-lab', 'knowledge.sqlite')), indexes.knowledge);
});

test('validation reports actionable capture failures and never touches captures or indexes', async t => {
  const root = await setupWorkspace(t);
  await copyKnowledgeFixture(root);
  assert.equal(knowledgeCli(root).status, 0);
  const good = forumCli(root, ['build', '--sources', 'sources.json', '--capture', 'capture'], {offline: true});
  assert.equal(good.status, 0, good.stderr);
  const indexes = {
    forum: await readFile(join(root, '.poke-lab', 'forum.sqlite')),
    knowledge: await readFile(join(root, '.poke-lab', 'knowledge.sqlite')),
  };
  const listing = (await readdir(join(root, '.poke-lab'))).sort();
  const badSources = async (name, mutate) => {
    const text = JSON.parse(await readFile(join(root, 'sources.json'), 'utf8'));
    mutate(text);
    await writeFile(join(root, name), JSON.stringify(text));
    return name;
  };

  const failures = [];
  {
    const {manifest, pages} = await loadFixtureCapture();
    const [first, second] = manifest.threads;
    [first.threadUrl, second.threadUrl] = [second.threadUrl, first.threadUrl];
    [first.threadId, second.threadId] = [second.threadId, first.threadId];
    await writeCapture(root, 'bad-identity', manifest, pages);
    failures.push(['wrong source identity', ['validate', '--sources', 'sources.json', '--capture', 'bad-identity'],
      /identity does not match reviewed source/i]);
  }
  {
    const {manifest, pages} = await loadFixtureCapture();
    pages['pages/gen9ou-core-1.html'] = Buffer.from(pages['pages/gen9ou-core-1.html'].toString('utf8')
      .replace('data-thread-id="900001"', 'data-thread-id="900002"'));
    await writeCapture(root, 'bad-thread-id', manifest, pages);
    failures.push(['swapped thread ID', ['validate', '--sources', 'sources.json', '--capture', 'bad-thread-id'],
      /thread identity mismatch/i]);
  }
  {
    const {manifest, pages} = await loadFixtureCapture();
    manifest.threads[0].pages.pop();
    await writeCapture(root, 'bad-missing-page', manifest, pages);
    failures.push(['missing page', ['validate', '--sources', 'sources.json', '--capture', 'bad-missing-page'],
      /has 1 pages, expected 2/i]);
  }
  {
    const {manifest, pages} = await loadFixtureCapture();
    manifest.threads[0].pages[1].page = 3;
    await writeCapture(root, 'bad-page-number', manifest, pages);
    failures.push(['page gap', ['validate', '--sources', 'sources.json', '--capture', 'bad-page-number'],
      /contiguous from 1/i]);
  }
  {
    const {manifest, pages} = await loadFixtureCapture();
    await writeCapture(root, 'bad-tamper', manifest, pages);
    const target = join(root, 'bad-tamper', 'pages/gen9ou-core-1.html');
    await writeFile(target, (await readFile(target, 'utf8')).replace('FixtureMaintainer', 'FixtureMaintenanr'));
    failures.push(['tampered page', ['validate', '--sources', 'sources.json', '--capture', 'bad-tamper'],
      /hash mismatch/i]);
  }
  {
    const {manifest, pages} = await loadFixtureCapture();
    pages['pages/gen9ou-core-1.html'] = Buffer.from('<html><body><div>Unexpected layout</div></body></html>');
    await writeCapture(root, 'bad-layout', manifest, pages);
    failures.push(['unknown layout', ['validate', '--sources', 'sources.json', '--capture', 'bad-layout'],
      /Unrecognized forum page layout/i]);
  }
  {
    const {manifest, pages} = await loadFixtureCapture();
    manifest.threads[0].pages[0].postIds = ['100'];
    await writeCapture(root, 'bad-post-ids', manifest, pages);
    failures.push(['post ID mismatch', ['validate', '--sources', 'sources.json', '--capture', 'bad-post-ids'],
      /post IDs do not match/i]);
  }
  {
    const sources = await badSources('sources-missing-resource.json', value => {
      value.threads.find(thread => thread.format === 'gen9ou' && thread.kind === 'core').resourcePostIds = ['777'];
    });
    failures.push(['missing designated resource post', ['validate', '--sources', sources, '--capture', 'capture'],
      /missing designated resource post\(s\): 777/i]);
  }
  {
    const sources = await badSources('sources-wrong-thread.json', value => {
      const thread = value.threads.find(entry => entry.format === 'gen9ou' && entry.kind === 'core');
      thread.threadUrl = 'https://www.smogon.com/forums/threads/fixture-ou-cores.988888/';
      thread.threadId = '988888';
    });
    failures.push(['wrong reviewed source', ['validate', '--sources', sources, '--capture', 'capture'],
      /identity does not match reviewed source/i]);
  }
  {
    const sources = await badSources('sources-unapproved.json', value => {
      value.threads[0].access.approved = false;
    });
    failures.push(['unapproved access', ['validate', '--sources', sources, '--capture', 'capture'], /./]);
  }
  {
    const sources = await badSources('sources-missing-slot.json', value => {
      value.threads.pop();
    });
    failures.push(['incomplete source slots', ['validate', '--sources', sources, '--capture', 'capture'], /Missing forum source slot/i]);
  }
  {
    const sources = await badSources('sources-bad-alias.json', value => {
      value.threads.find(thread => thread.kind === 'core').aliases.Wrong = 'Not A Real Pokemon';
    });
    failures.push(['invalid alias', ['validate', '--sources', sources, '--capture', 'capture'], /invalid alias/i]);
  }
  failures.push(['missing capture', ['validate', '--sources', 'sources.json', '--capture', 'missing-capture'], /ENOENT|no such file/i]);
  failures.push(['traversal', ['validate', '--sources', 'sources.json', '--capture', '../outside'], /traversal/i]);

  for (const [label, args, pattern] of failures) {
    const output = forumCli(root, args, {offline: true});
    assert.notEqual(output.status, 0, `Accepted ${label}`);
    assert.match(output.stderr, pattern, `${label}: ${output.stderr}`);
    assert.deepEqual(await readFile(join(root, '.poke-lab', 'forum.sqlite')), indexes.forum, `${label} changed forum index`);
    assert.deepEqual(await readFile(join(root, '.poke-lab', 'knowledge.sqlite')), indexes.knowledge, `${label} changed V2 index`);
    assert.deepEqual((await readdir(join(root, '.poke-lab'))).sort(), listing, `${label} created state`);
  }

  const other = await setupWorkspace(t);
  const linked = join(root, 'linked-capture');
  await symlink(join(other, 'capture'), linked, process.platform === 'win32' ? 'junction' : 'dir');
  const symlinked = forumCli(root, ['validate', '--sources', 'sources.json', '--capture', 'linked-capture'], {offline: true});
  assert.notEqual(symlinked.status, 0);
  assert.match(symlinked.stderr, /symlink/i);
  assert.deepEqual(await readFile(join(root, '.poke-lab', 'forum.sqlite')), indexes.forum);
});
