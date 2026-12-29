import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseForumPage, parsePaginationLinks, textContent} from '../dist/forum-html.js';
import {extractThread} from '../dist/forum-extract.js';

const sha = `sha256:${'a'.repeat(64)}`;
const captured = html => ({page: 1, url: '', sha256: sha, fetchedAt: '2026-12-29T00:00:00Z', html});
const canonical = (threadId, page) =>
  `<link rel="canonical" href="https://www.smogon.com/forums/threads/real-layout.${threadId}/${page === 1 ? '' : `page-${page}`}">`;

function page(threadId, body, pageNumber = 1) {
  return `<!doctype html><html><head>${canonical(threadId, pageNumber)}</head><body>${body}</body></html>`;
}

function article(postId, author, inner, extra = '') {
  return `<article class="message js-post" id="js-post-${postId}"><h4 class="message-name">${author}</h4>` +
    `<div class="message-body"><div class="bbWrapper">${inner}</div></div>${extra}</article>`;
}

test('XenForo pages verify canonical identity, read article bodies, ignore signatures/quotes and expose pageNav links', () => {
  const html = page('123456', `
    <nav class="pageNavWrapper"><div class="pageNav"><ul class="pageNav-main">
      <li><a href="/forums/threads/real-layout.123456/">1</a></li>
      <li><a href="/forums/threads/real-layout.123456/page-2">2</a></li>
      <li><a href="/forums/threads/real-layout.123456/page-3">3</a></li>
    </ul></div></nav>
    ${article('1001', 'OPAuthor', '<p>Main body</p>',
      '<aside class="message-signature"><div class="bbWrapper">Signature</div></aside>' +
      '<blockquote class="quote"><div class="bbWrapper">Quoted</div></blockquote>')}
    ${article('1002', 'Responder', '<p>Reply body</p>')}
  `, 2);
  const parsed = parseForumPage(html, {threadId: '123456', page: 2});
  assert.deepEqual({threadId: parsed.threadId, page: parsed.page, layout: parsed.layout}, {threadId: '123456', page: 2, layout: 'xenforo'});
  assert.deepEqual(parsed.posts.map(post => [post.postId, post.author]), [['1001', 'OPAuthor'], ['1002', 'Responder']]);
  assert.equal(textContent(parsed.posts[0].body), 'Main body');
  assert.throws(() => parseForumPage(html, {threadId: '654321', page: 2}), /thread identity mismatch/i);
  assert.throws(() => parseForumPage(html, {threadId: '123456', page: 1}), /page number mismatch/i);
  const links = parsePaginationLinks(html).map(link => link.href);
  assert.ok(links.includes('/forums/threads/real-layout.123456/page-2'));
  assert.ok(links.includes('/forums/threads/real-layout.123456/page-3'));
});

test('real Good Cores layout parses OU details, granular styles, ignores non-core prose and scopes posts', () => {
  const source = {
    format: 'gen9ou', kind: 'core', threadUrl: 'https://www.smogon.com/forums/threads/real-layout.123456/',
    threadId: '123456', resourcePostIds: ['1001'], access: {approved: true, notes: 'test'},
    headings: {'Hyper Offense': 'hyper-offense', Archive: null}, aliases: {},
  };
  const resourceBody = [
    '<mini-sprite>Decorative</mini-sprite><br><b>Hyper Offense</b><br>',
    '<details><summary>Hyper Offense</summary><div>',
    '<a href="https://pokepast.es/one">Screens HO</a><br>',
    '<mini-sprite>Deoxys-Speed</mini-sprite><mini-sprite>Glimmora</mini-sprite><br>',
    'Prose with a stray <a href="https://pokepast.es/prose">paste</a> link.<br><br>',
    '<a href="https://pokepast.es/two">Zama Screens</a><br>',
    '<mini-sprite>Zamazenta</mini-sprite><mini-sprite>Cresselia</mini-sprite><mini-sprite>Ceruledge</mini-sprite><br>Prose.<br><br>',
    '<a href="https://pokepast.es/three">Too Big</a><br>',
    '<mini-sprite>Great Tusk</mini-sprite><mini-sprite>Iron Valiant</mini-sprite><mini-sprite>Kingambit</mini-sprite><mini-sprite>Glimmora</mini-sprite><br>Prose.',
    '</div></details>',
    '<details><summary>Archive</summary><div><a href="https://pokepast.es/four">Rain</a><br>',
    '<mini-sprite>Pelipper</mini-sprite><mini-sprite>Barraskewda</mini-sprite><br>Prose.</div></details>',
  ].join('');
  const html = page('123456', article('1001', 'OUOwner', resourceBody) +
    article('1002', 'Reply', '<h2>Hyper Offense</h2><div class="core">Great Tusk + Glimmora</div>'));
  const {records, report} = extractThread(source, [captured(html)]);
  assert.deepEqual(report.counts, {accepted: 3, ignored: 1, duplicate: 0, unresolved: 0});
  assert.deepEqual(records.map(record => [record.data.postId, record.data.memberIds, record.data.style]).sort(), [
    ['1001', ['deoxysspeed', 'glimmora'], 'hyper-offense'],
    ['1001', ['barraskewda', 'pelipper'], undefined],
    ['1001', ['ceruledge', 'cresselia', 'zamazenta'], 'hyper-offense'],
  ].sort());
  assert.ok(records.every(record => record.data.author === 'OUOwner'));
});

test('real ND Good Cores layout handles nested archive lists, ignores malformed/oversized entries and quarantines style conflicts', () => {
  const source = {
    format: 'gen9nationaldex', kind: 'core', threadUrl: 'https://www.smogon.com/forums/threads/real-layout.223456/',
    threadId: '223456', resourcePostIds: ['2001'], access: {approved: true, notes: 'test'},
    headings: {'Offensive Cores': 'offensive-cores', 'Balanced / Defensive Cores': null, Archive: null}, aliases: {},
  };
  const body = [
    '<details><summary>Archive</summary><div>2/20/23 - dated<br>',
    '<mini-sprite>Tapu Koko</mini-sprite><mini-sprite>Cyclizar</mini-sprite><mini-sprite>Espathra</mini-sprite><br>',
    '<a href="https://pokepast.es/a">Tapu Koko + Cyclizar + Espathra</a><br><br>',
    '<b>Offensive Cores</b><br><details><summary>List</summary><div>',
    '<mini-sprite>Dragapult</mini-sprite><mini-sprite>Lopunny-Mega</mini-sprite><br>',
    '<a href="https://pokepast.es/b">Dragapult + Mega Lopunny</a><br><br>',
    '<mini-sprite>Dragonite</mini-sprite><mini-sprite>Cyclizar</mini-sprite><br>',
    '<a href="https://pokepast.es/c">Dragonite + Cyclizar</a><br><br>',
    '<mini-sprite>Pelipper</mini-sprite><mini-sprite>Swampert-Mega</mini-sprite><mini-sprite>Barraskewda</mini-sprite> / ' +
    '<mini-sprite>Floatzel</mini-sprite><br>',
    '<a href="https://pokepast.es/d">Pelipper + Mega Swampert + Barraskewda / Floatzel</a><br><br>',
    '<mini-sprite>Urshifu-Rapid-Strike</mini-sprite><mini-sprite>Tapu Koko</mini-sprite><br>',
    '<a href="http://bad-link">Urshifu-R + Tapu Koko</a><br><br></div></details>',
    '<b>Balanced / Defensive Cores</b><br><details><summary>List</summary><div>',
    '<mini-sprite>Dragonite</mini-sprite><mini-sprite>Cyclizar</mini-sprite><br>',
    '<a href="https://pokepast.es/e">Dragonite + Cyclizar</a><br><br>',
    '<mini-sprite>Rotom-Wash</mini-sprite><mini-sprite>Ferrothorn</mini-sprite><br>',
    '<a href="https://pokepast.es/f">Rotom-W + Ferrothorn</a><br><br></div></details>',
    '<details><summary>Offensive Cores</summary><div>',
    '<mini-sprite>Iron Valiant</mini-sprite><mini-sprite>Tapu Koko</mini-sprite><br>',
    '<a href="https://pokepast.es/g">Iron Valiant + Tapu Koko</a><br></div></details>',
    '</div></details>',
  ].join('');
  const html = page('223456', article('2001', 'NDOwner', body));
  const {records, report} = extractThread(source, [captured(html)]);
  assert.deepEqual(report.counts, {accepted: 4, ignored: 2, duplicate: 0, unresolved: 2});
  assert.deepEqual(new Set(records.map(record => record.data.style)), new Set(['offensive-cores', undefined]));
  assert.deepEqual(new Set(records.map(record => record.data.memberIds.join(','))), new Set([
    'cyclizar,espathra,tapukoko', 'dragapult,lopunnymega', 'ferrothorn,rotomwash', 'ironvaliant,tapukoko',
  ]));
  assert.deepEqual(report.unresolved.map(entry => [entry.postId, entry.reason, entry.missing]), [
    ['2001', 'conflicting_style', ['style']], ['2001', 'conflicting_style', ['style']],
  ]);
});

test('real role layout splits br lines, qualifies duplicate labels, ignores notes/prose and keeps every role for a species', () => {
  const source = {
    format: 'gen9ou', kind: 'role_compendium', threadUrl: 'https://www.smogon.com/forums/threads/real-layout.323456/',
    threadId: '323456', resourcePostIds: ['3001'], access: {approved: true, notes: 'test'},
    headings: {'Wallbreakers / Mixed': 'mixed-wallbreaker', 'Walls / Mixed': 'mixed-wall',
      Physical: 'physical-wallbreaker'}, aliases: {},
  };
  const body = [
    '<b>Wallbreakers</b><br>',
    '<b>Mixed -</b> <mini-sprite>Great Tusk</mini-sprite><mini-sprite>Iron Valiant</mini-sprite><br>',
    '<b>Physical (Note) -</b> <mini-sprite>Kingambit</mini-sprite><br>',
    '<b>Walls</b><br>',
    '<b>Mixed - (Latias) |</b> <mini-sprite>Great Tusk</mini-sprite><mini-sprite>Great Tusk</mini-sprite>' +
    '<mini-sprite>Corviknight</mini-sprite><br>',
  ].join('');
  const html = page('323456', article('3001', 'RoleOwner', body +
    '<blockquote class="quote">Quoted <b>Mixed -</b> <mini-sprite>Gholdengo</mini-sprite></blockquote>' +
    '<aside class="message-signature"><div class="bbWrapper"><mini-sprite>Gholdengo</mini-sprite></div></aside>') +
    article('3002', 'Reply', '<b>Wallbreakers</b><br><b>Mixed -</b> <mini-sprite>Gholdengo</mini-sprite>'));
  const {records, report} = extractThread(source, [captured(html)]);
  assert.deepEqual(report.counts, {accepted: 5, ignored: 0, duplicate: 1, unresolved: 0});
  assert.deepEqual(records.map(record => [record.data.speciesId, record.data.roleId, record.data.roleLabel]).sort(), [
    ['corviknight', 'mixed-wall', 'Walls / Mixed'],
    ['greattusk', 'mixed-wall', 'Walls / Mixed'],
    ['greattusk', 'mixed-wallbreaker', 'Wallbreakers / Mixed'],
    ['ironvaliant', 'mixed-wallbreaker', 'Wallbreakers / Mixed'],
    ['kingambit', 'physical-wallbreaker', 'Physical'],
  ]);
  assert.equal(new Set(records.filter(record => record.data.speciesId === 'greattusk').map(record => record.id)).size, 2);
  assert.ok(records.every(record => record.data.postId === '3001' && record.data.author === 'RoleOwner'));
});
