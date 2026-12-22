import {test} from 'node:test';
import assert from 'node:assert/strict';
import {connect, call, fixture} from './client.mjs';

test('sets preserve format and slash alternatives; upstream failure uses explicitly labeled validated cache', async t => {
  let fail = false;
  const upstream = await fixture(t, (url, res) => {
    assert.equal(url, 'https://data.pkmn.cc/sets/gen9nationaldex.json');
    if (fail) { res.writeHead(503).end(); return; }
    res.end(JSON.stringify({Pikachu: {Example: {moves: ['Thunderbolt', ['Surf', 'Protect']], item: ['Light Ball', 'Leftovers']}}}));
  });
  const client = await connect(t, {upstream});
  assert.equal((await call(client, 'search_sets', {species: 'Pikachu'})).status, 'needs_context');
  const data = await call(client, 'search_sets', {species: 'Pikachu', format: 'gen9nationaldex'});
  assert.equal(data.data.sets[0].fixed.moves[0], 'Thunderbolt');
  assert.deepEqual(data.data.sets[0].alternatives['moves.1'], ['Surf', 'Protect']);
  assert.deepEqual(data.data.sets[0].alternatives.item, ['Light Ball', 'Leftovers']);
  assert.equal(data.sources[0].format, 'gen9nationaldex');
  fail = true;
  const fallback = await call(client, 'search_sets', {species: 'Pikachu', format: 'gen9nationaldex'});
  assert.equal(fallback.status, 'cached_fallback');
  assert.equal(fallback.sources[0].snapshot, data.sources[0].snapshot);
  assert.equal(fallback.sources[0].retrievedAt, data.sources[0].retrievedAt);
});

test('retrieval distinguishes empty, missing, malformed, oversized, redirect, and timeout responses', {timeout: 15000}, async t => {
  let mode = 'empty';
  const upstream = await fixture(t, (_url, res) => {
    if (mode === 'timeout') return;
    if (mode === 'missing') { res.writeHead(404).end(); return; }
    if (mode === 'redirect') { res.writeHead(302, {location: 'https://example.com/'}).end(); return; }
    if (mode === 'oversized') { res.writeHead(200, {'content-length': '8000001'}).end('x'); return; }
    res.end(mode === 'empty' ? '{}' : '{"Pikachu":{"Bad":{"moves":"not an array"}}}');
  });
  const client = await connect(t, {upstream});
  assert.equal((await call(client, 'search_sets', {species: 'Pikachu', format: 'gen9ou'})).status, 'empty');
  let index = 1;
  for (mode of ['missing', 'malformed', 'oversized', 'redirect', 'timeout']) {
    const response = await call(client, 'search_sets', {species: 'Pikachu', format: `gen9test${index++}`});
    assert.equal(response.status, 'unavailable', mode);
    assert.deepEqual(response.sources, []);
    assert.ok(response.limitations.length > 0);
  }
  assert.equal((await client.callTool({name: 'search_sets', arguments: {species: 'Pikachu', format: '../evil'}})).isError, true);
});

test('sample teams preserve source fields that affect play and distinguish complete rosters from references', async t => {
  const upstream = await fixture(t, (_url, res) => res.end(JSON.stringify([
    {name: 'Example', data: Array.from({length: 6}, () => ({species: 'Pikachu', moves: ['Return'], happiness: 0, hpType: 'Ice'}))},
    {name: 'Reference only'},
  ])));
  const client = await connect(t, {upstream});
  const teams = await call(client, 'search_teams', {query: 'e', format: 'gen9ou'});
  assert.equal(teams.data.teams[0].kind, 'structured_team');
  assert.equal(teams.data.teams[0].roster[0].happiness, 0);
  assert.equal(teams.data.teams[0].roster[0].hpType, 'Ice');
  assert.equal(teams.data.teams[1].kind, 'reference');
  assert.equal(teams.data.teams[1].structuredRetrieval, 'unsupported');
  assert.equal((await call(client, 'search_teams', {query: 'absent', format: 'gen9ou'})).status, 'empty');
});

test('canonical pkmn endpoint follows only its exact verified GitHub Pages mirror path', async t => {
  const visited = [];
  const upstream = await fixture(t, (url, res) => {
    visited.push(url);
    if (url === 'https://data.pkmn.cc/sets/gen9ou.json') {
      res.writeHead(301, {location: 'https://pkmn.github.io/smogon/data/sets/gen9ou.json'}).end();
    } else res.end(JSON.stringify({Pikachu: {Example: {moves: ['Thunderbolt']}}}));
  });
  const client = await connect(t, {upstream});
  const response = await call(client, 'search_sets', {species: 'Pikachu', format: 'gen9ou'});
  assert.equal(response.status, 'ok');
  assert.equal(response.sources[0].url, 'https://data.pkmn.cc/sets/gen9ou.json');
  assert.deepEqual(visited, ['https://data.pkmn.cc/sets/gen9ou.json', 'https://pkmn.github.io/smogon/data/sets/gen9ou.json']);
});
