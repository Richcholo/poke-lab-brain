import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {normalizedResults, normalizeEvidence} from '../scripts/pokebench.mjs';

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
