import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir, readFile, readdir, stat, writeFile} from 'node:fs/promises';
import {join, relative} from 'node:path';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {fixture, connect, call} from './client.mjs';
import {setupWorkspace, forumCli, fixtureThreads, pageUrl} from './forum-helpers.mjs';

const rootDir = fileURLToPath(new URL('../', import.meta.url));
const upstreamImport = new URL('./upstream.mjs', import.meta.url).href;

function forumCliAsync(root, args, {upstream} = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--import', upstreamImport, 'dist/forum.js', ...args], {
      cwd: rootDir, env: {...process.env, POKE_LAB_ROOT: root, POKE_LAB_INDEX: '', TEST_UPSTREAM: upstream},
    });
    let stdout = '', stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', status => resolve({status, stdout, stderr}));
  });
}

const slot = (format, kind) => fixtureThreads[`${format}/${kind}`];
const hashBytes = bytes => `sha256:${createHash('sha256').update(bytes).digest('hex')}`;

function pageHtml({threadId, page, postId, author = 'FixtureMaintainer', body, next}) {
  return `<!doctype html>\n<html><body>\n<div class="forum-thread" data-thread-id="${threadId}" data-page="${page}">\n` +
    `  <article class="forum-post" data-post-id="${postId}" data-author="${author}"><div class="post-body">${body}</div></article>\n` +
    (next ? `  <nav class="pagination"><a rel="next" href="${next}">next</a></nav>\n` : '') +
    '</div>\n</body></html>\n';
}

async function miniPages() {
  const ouCore = slot('gen9ou', 'core');
  const ouRole = slot('gen9ou', 'role_compendium');
  const ndCore = slot('gen9nationaldex', 'core');
  const ndRole = slot('gen9nationaldex', 'role_compendium');
  const pages = new Map([
    [pageUrl(ouCore.threadUrl, 1), pageHtml({threadId: ouCore.threadId, page: 1, postId: '100',
      body: '<h2>Offensive Cores</h2><ul class="cores"><li>Great Tusk + Rotom-Wash</li></ul>' +
        '<a href="https://evil.example/embedded">embedded link</a>', next: pageUrl(ouCore.threadUrl, 2)})],
    [pageUrl(ouCore.threadUrl, 2), pageHtml({threadId: ouCore.threadId, page: 2, postId: '101',
      body: '<h2>Offensive Cores</h2><div class="core">Great Tusk + Kingambit</div>'})],
    [ouRole.threadUrl, pageHtml({threadId: ouRole.threadId, page: 1, postId: '200',
      body: '<h2>Pivot</h2><ul><li>Great Tusk</li></ul>'})],
    [ndCore.threadUrl, pageHtml({threadId: ndCore.threadId, page: 1, postId: '300',
      body: '<h2>Offensive Cores</h2><ul class="cores"><li>Slowking-Galar + Glimmora</li></ul>'})],
    [ndRole.threadUrl, pageHtml({threadId: ndRole.threadId, page: 1, postId: '400',
      body: '<h2>Physical Wall</h2><ul><li>Garganacl</li></ul>'})],
  ]);
  for (const [url, html] of pages) pages.set(url, Buffer.from(html));
  return pages;
}

async function listFiles(dir) {
  const files = [];
  const walk = async current => {
    for (const entry of await readdir(current, {withFileTypes: true})) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) await walk(path);
      else files.push(relative(dir, path).split(/[\\/]/).join('/'));
    }
  };
  await walk(dir);
  return files.sort();
}

test('explicit CLI capture stores immutable multi-page bytes and replays offline without touching indexes', async t => {
  const root = await setupWorkspace(t);
  const built = forumCli(root, ['build', '--sources', 'sources.json', '--capture', 'capture'], {offline: true});
  assert.equal(built.status, 0, built.stderr);
  const index = join(root, '.poke-lab', 'forum.sqlite');
  const indexBefore = await readFile(index);
  const prior = join(root, '.local', 'knowledge-build', 'forum', 'prior');
  await mkdir(join(prior, 'pages'), {recursive: true});
  await writeFile(join(prior, 'pages', 'old.html'), 'prior capture bytes');
  await writeFile(join(prior, 'manifest.json'), '{"prior":true}\n');

  const pages = await miniPages();
  const arrivals = [];
  const upstream = await fixture(t, (url, response) => {
    arrivals.push({url, at: Date.now()});
    const body = pages.get(url);
    if (!body) { response.writeHead(404).end(); return; }
    response.writeHead(200, {'content-type': 'text/html; charset=utf-8', 'content-length': String(body.length)});
    response.end(body);
  });
  const run = '.local/knowledge-build/forum/run-a';
  const captured = await forumCliAsync(root, ['capture', '--sources', 'sources.json', '--out', run], {upstream});
  assert.equal(captured.status, 0, captured.stderr);
  const summary = JSON.parse(captured.stdout);
  assert.equal(summary.capture, run);
  assert.match(summary.manifestHash, /^sha256:[a-f0-9]{64}$/);
  assert.deepEqual(summary.threads, [
    {format: 'gen9ou', kind: 'core', threadId: '900001', lastPage: 2, pages: 2},
    {format: 'gen9ou', kind: 'role_compendium', threadId: '900002', lastPage: 1, pages: 1},
    {format: 'gen9nationaldex', kind: 'core', threadId: '900003', lastPage: 1, pages: 1},
    {format: 'gen9nationaldex', kind: 'role_compendium', threadId: '900004', lastPage: 1, pages: 1},
  ]);
  assert.deepEqual(arrivals.map(entry => entry.url), [...pages.keys()]);
  for (let index = 1; index < arrivals.length; index++) {
    assert.ok(arrivals[index].at - arrivals[index - 1].at >= 4900,
      `requests ${index - 1} and ${index} were only ${arrivals[index].at - arrivals[index - 1].at} ms apart`);
  }

  const captureDir = join(root, run);
  const manifest = JSON.parse(await readFile(join(captureDir, 'manifest.json'), 'utf8'));
  assert.equal(manifest.schemaVersion, 1);
  assert.equal(manifest.threads.length, 4);
  let pageCount = 0;
  for (const thread of manifest.threads) {
    const source = slot(thread.format, thread.kind);
    assert.equal(thread.threadUrl, source.threadUrl);
    assert.equal(thread.threadId, source.threadId);
    assert.equal(thread.lastPage, thread.pages.length);
    assert.equal(thread.pages.length, thread.format === 'gen9ou' && thread.kind === 'core' ? 2 : 1);
    for (const [index, page] of thread.pages.entries()) {
      pageCount++;
      const url = pageUrl(source.threadUrl, index + 1);
      assert.equal(page.page, index + 1);
      assert.equal(page.url, url);
      assert.match(page.file, /^pages\/[a-z0-9._-]+\.html$/);
      assert.match(page.sha256, /^sha256:[a-f0-9]{64}$/);
      assert.match(page.fetchedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      const bytes = await readFile(join(captureDir, page.file));
      assert.deepEqual(bytes, pages.get(url));
      assert.equal(page.bytes, bytes.length);
      assert.equal(page.sha256, hashBytes(bytes));
    }
  }
  assert.equal(pageCount, 5);
  assert.deepEqual(manifest.threads[0].pages.map(page => page.postIds), [['100'], ['101']]);
  assert.ok(manifest.threads[0].pages[1].fetchedAt > manifest.threads[0].pages[0].fetchedAt);

  const validated = forumCli(root, ['validate', '--sources', 'sources.json', '--capture', run], {offline: true});
  assert.equal(validated.status, 0, validated.stderr);
  const report = JSON.parse(validated.stdout);
  assert.equal(report.capture.manifestHash, summary.manifestHash);
  assert.equal(report.records, 5);
  assert.deepEqual(report.threads.map(thread => [thread.format, thread.kind, thread.counts.accepted]), [
    ['gen9ou', 'core', 2], ['gen9ou', 'role_compendium', 1],
    ['gen9nationaldex', 'core', 1], ['gen9nationaldex', 'role_compendium', 1],
  ]);
  assert.ok(report.threads.every(thread => thread.counts.unresolved === 0 && thread.counts.duplicate === 0));
  assert.ok(pages.has('https://evil.example/embedded') === false && !arrivals.some(entry => entry.url.includes('evil.example')));

  assert.deepEqual(await readFile(join(prior, 'pages', 'old.html'), 'utf8'), 'prior capture bytes');
  assert.equal(await readFile(join(prior, 'manifest.json'), 'utf8'), '{"prior":true}\n');
  assert.deepEqual(await readFile(index), indexBefore);
  assert.deepEqual(await readdir(join(root, '.poke-lab')), ['forum.sqlite']);
  const treeBefore = await listFiles(captureDir);

  const repeated = await forumCliAsync(root, ['capture', '--sources', 'sources.json', '--out', run], {upstream});
  assert.notEqual(repeated.status, 0);
  assert.match(repeated.stderr, /already exists/i);
  assert.equal(arrivals.length, 5);
  assert.deepEqual(await listFiles(captureDir), treeBefore);
  assert.deepEqual(await readFile(index), indexBefore);

  const outside = await forumCliAsync(root, ['capture', '--sources', 'sources.json', '--out', 'elsewhere'], {upstream});
  assert.notEqual(outside.status, 0);
  assert.match(outside.stderr, /must stay under/i);
  assert.equal(arrivals.length, 5);
  await assert.rejects(stat(join(root, 'elsewhere')));

  const manifestBytes = await readFile(join(captureDir, 'manifest.json'));
  await writeFile(join(captureDir, 'manifest.json'), 'tampered');
  const tampered = forumCli(root, ['validate', '--sources', 'sources.json', '--capture', run], {offline: true});
  assert.notEqual(tampered.status, 0);
  await writeFile(join(captureDir, 'manifest.json'), manifestBytes);
  assert.deepEqual(await readFile(join(captureDir, 'manifest.json')), manifestBytes);

  const published = forumCli(root, ['build', '--sources', 'sources.json', '--capture', run], {offline: true});
  assert.equal(published.status, 0, published.stderr);
  assert.equal(JSON.parse(published.stdout).capture.manifestHash, summary.manifestHash);
  const client = await connect(t, {root});
  const coreSearch = await call(client, 'search_knowledge', {kind: 'core', format: 'gen9ou', limit: 20});
  assert.equal(coreSearch.status, 'ok');
  assert.deepEqual(coreSearch.data.records.map(record => [record.data.postId, record.data.origin]), [
    ['100', 'resource'], ['101', 'submission'],
  ]);
  const pageByPost = new Map(manifest.threads[0].pages.flatMap(page => page.postIds.map(postId => [postId, page])));
  for (const record of coreSearch.data.records) {
    const page = pageByPost.get(record.data.postId);
    assert.equal(record.source.snapshot, page.sha256);
    assert.equal(record.source.retrievedAt, page.fetchedAt);
    assert.equal(record.data.fetchedAt, page.fetchedAt);
  }
  const roleSearch = await call(client, 'search_knowledge', {kind: 'role_compendium', format: 'gen9ou'});
  assert.equal(roleSearch.data.records.length, 1);
  assert.equal(roleSearch.data.records[0].data.speciesId, 'greattusk');
});

test('capture failures clean partial state and preserve prior captures and indexes', async t => {
  const root = await setupWorkspace(t);
  assert.equal(forumCli(root, ['build', '--sources', 'sources.json', '--capture', 'capture'], {offline: true}).status, 0);
  const index = join(root, '.poke-lab', 'forum.sqlite');
  const indexBefore = await readFile(index);
  const prior = join(root, '.local', 'knowledge-build', 'forum', 'prior');
  await mkdir(join(prior, 'pages'), {recursive: true});
  await writeFile(join(prior, 'pages', 'old.html'), 'prior capture bytes');
  const pages = await miniPages();
  const firstUrl = slot('gen9ou', 'core').threadUrl;

  const runFailure = async (name, responder, {expectRequests, pattern, run = true}) => {
    const arrivals = [];
    const upstream = await fixture(t, (url, response) => {
      arrivals.push({url, at: Date.now()});
      responder(url, response, arrivals);
    });
    const out = `.local/knowledge-build/forum/${name}`;
    const result = await forumCliAsync(root, ['capture', '--sources', 'sources.json', '--out', out], {upstream});
    if (run) {
      assert.notEqual(result.status, 0, `${name} was accepted`);
      assert.match(result.stderr, pattern, `${name}: ${result.stderr}`);
    }
    if (expectRequests !== undefined) assert.equal(arrivals.length, expectRequests, `${name} request count`);
    return {result, arrivals, out: join(root, out)};
  };

  await runFailure('denied', (_url, response) => response.writeHead(403).end(), {expectRequests: 1, pattern: /access denied \(403\)/i});
  await runFailure('server-error', (_url, response) => response.writeHead(500).end(), {expectRequests: 1, pattern: /request failed \(500\)/i});
  await runFailure('unavailable', (_url, response) => response.writeHead(503).end(), {expectRequests: 1, pattern: /request failed \(503\)/i});
  await runFailure('retry-after-too-long', (_url, response) => response.writeHead(429, {'retry-after': '999'}).end(),
    {expectRequests: 1, pattern: /retry-after exceeds bounded wait/i});
  await runFailure('oversize', (_url, response) => {
    response.on('error', () => undefined);
    response.writeHead(200, {'content-type': 'text/html'});
    for (let index = 0; index < 20; index++) {
      if (!response.destroyed) response.write(Buffer.alloc(64 * 1024, 0x61));
    }
    if (!response.destroyed) response.end();
  }, {expectRequests: 1, pattern: /exceeds 1048576 bytes/i});
  const brokenNext = pageUrl(slot('gen9ou', 'core').threadUrl, 3);
  await runFailure('broken-pagination', (_url, response) => {
    response.writeHead(200, {'content-type': 'text/html'});
    response.end(pageHtml({threadId: '900001', page: 1, postId: '100',
      body: '<h2>Offensive Cores</h2><ul class="cores"><li>Great Tusk + Rotom-Wash</li></ul>', next: brokenNext}));
  }, {expectRequests: 1, pattern: /Broken forum pagination: expected page 2, found 3/i});
  await runFailure('off-thread-redirect', (_url, response) => {
    response.writeHead(302, {location: 'https://www.smogon.com/forums/threads/other-thread.999999/'}).end();
  }, {expectRequests: 1, pattern: /rejected outside reviewed thread/i});
  await runFailure('off-site-redirect', (_url, response) => {
    response.writeHead(302, {location: 'https://evil.example/forums/threads/fixture.900001/'}).end();
  }, {expectRequests: 1, pattern: /rejected outside reviewed thread/i});

  const interrupted = await runFailure('interrupted', (url, response) => {
    if (url === firstUrl) {
      response.writeHead(200, {'content-type': 'text/html'});
      response.end(pages.get(firstUrl));
    } else {
      response.writeHead(500).end();
    }
  }, {expectRequests: 2, pattern: /request failed \(500\)/i});
  assert.ok(interrupted.arrivals[1].at - interrupted.arrivals[0].at >= 4900);
  await assert.rejects(stat(interrupted.out));

  const timedOut = await runFailure('timeout', (_url, response) => { void response; }, {expectRequests: 1,
    pattern: /Forum request failed/i});
  assert.ok(timedOut.arrivals.length === 1);
  await assert.rejects(stat(timedOut.out));

  const forumDir = join(root, '.local', 'knowledge-build', 'forum');
  const entries = await readdir(forumDir);
  assert.deepEqual(entries, ['prior']);
  assert.ok(!entries.some(entry => entry.includes('.partial-')), `partial captures remained: ${entries.join(', ')}`);
  assert.deepEqual(await readdir(prior), ['pages']);
  assert.equal(await readFile(join(prior, 'pages', 'old.html'), 'utf8'), 'prior capture bytes');
  assert.deepEqual(await readFile(index), indexBefore);
  assert.deepEqual(await readdir(join(root, '.poke-lab')), ['forum.sqlite']);
});

test('capture pauses for Retry-After throttling before retrying the same thread page', async t => {
  const root = await setupWorkspace(t, {capture: false});
  const pages = await miniPages();
  const firstUrl = slot('gen9ou', 'core').threadUrl;
  const arrivals = [];
  const upstream = await fixture(t, (url, response) => {
    arrivals.push({url, at: Date.now()});
    if (arrivals.length === 1) {
      response.writeHead(429, {'retry-after': '6'}).end();
    } else {
      response.writeHead(403).end();
    }
  });
  const result = await forumCliAsync(root, ['capture', '--sources', 'sources.json', '--out', '.local/knowledge-build/forum/throttled'], {upstream});
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /access denied \(403\)/i);
  assert.equal(arrivals.length, 2);
  assert.equal(arrivals[0].url, firstUrl);
  assert.equal(arrivals[1].url, firstUrl);
  assert.ok(arrivals[1].at - arrivals[0].at >= 5900, `retry arrived after ${arrivals[1].at - arrivals[0].at} ms`);
  const forumDir = join(root, '.local', 'knowledge-build', 'forum');
  await assert.rejects(stat(join(forumDir, 'throttled')));
  assert.deepEqual(await readdir(forumDir), []);
  assert.ok(pages.has(firstUrl));
});
