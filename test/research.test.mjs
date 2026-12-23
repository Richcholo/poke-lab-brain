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
  assert.equal((await call(client, 'search_knowledge', {kind: 'sets', species: 'Pikachu'})).status, 'needs_context');
  const data = await call(client, 'search_knowledge', {kind: 'sets', species: 'Pikachu', format: 'gen9nationaldex'});
  assert.equal(data.data.sets[0].fixed.moves[0], 'Thunderbolt');
  assert.deepEqual(data.data.sets[0].alternatives['moves.1'], ['Surf', 'Protect']);
  assert.deepEqual(data.data.sets[0].alternatives.item, ['Light Ball', 'Leftovers']);
  assert.equal(data.sources[0].format, 'gen9nationaldex');
  fail = true;
  const fallback = await call(client, 'search_knowledge', {kind: 'sets', species: 'Pikachu', format: 'gen9nationaldex'});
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
  assert.equal((await call(client, 'search_knowledge', {kind: 'sets', species: 'Pikachu', format: 'gen9ou'})).status, 'empty');
  let index = 1;
  for (mode of ['missing', 'malformed', 'oversized', 'redirect', 'timeout']) {
    const response = await call(client, 'search_knowledge', {kind: 'sets', species: 'Pikachu', format: `gen9test${index++}`});
    assert.equal(response.status, 'unavailable', mode);
    assert.deepEqual(response.sources, []);
    assert.ok(response.limitations.length > 0);
  }
  assert.equal((await client.callTool({name: 'search_knowledge', arguments: {kind: 'sets', species: 'Pikachu', format: '../evil'}})).isError, true);
});

test('sample teams preserve source fields that affect play and distinguish complete rosters from references', async t => {
  const upstream = await fixture(t, (_url, res) => res.end(JSON.stringify([
    {name: 'Example', data: Array.from({length: 6}, () => ({species: 'Pikachu', moves: ['Return'], happiness: 0, hpType: 'Ice'}))},
    {name: 'Reference only'},
  ])));
  const client = await connect(t, {upstream});
  const teams = await call(client, 'search_teams', {query: 'e', format: 'gen9ou'});
  assert.equal(teams.data.teams[0].url, 'https://data.pkmn.cc/teams/gen9ou.json');
  assert.equal(teams.data.teams[0].url, teams.sources[0].url);
  assert.equal(teams.sources[0].format, 'gen9ou');
  assert.equal(teams.data.teams[0].kind, 'structured_team');
  assert.equal(teams.data.teams[0].roster[0].happiness, 0);
  assert.equal(teams.data.teams[0].roster[0].hpType, 'Ice');
  assert.equal(teams.data.teams[1].kind, 'reference');
  assert.equal(teams.data.teams[1].structuredRetrieval, 'unsupported');
  assert.equal((await call(client, 'search_teams', {query: 'absent', format: 'gen9ou'})).status, 'empty');
});

test('sample team retrieval reports malformed rosters and outages as unavailable', async t => {
  const upstream = await fixture(t, (url, res) => {
    if (url.endsWith('/gen9ou.json')) {
      const data = Array.from({length: 5}, () => ({species: 'Pikachu', moves: ['Thunderbolt']}));
      return res.end(JSON.stringify([{name: 'Example', data}]));
    }
    res.writeHead(503).end();
  });
  const client = await connect(t, {upstream});
  for (const [format, reason] of [['gen9ou', /schema/i], ['gen9nationaldex', /503/]]) {
    const result = await call(client, 'search_teams', {query: 'Example', format});
    assert.equal(result.status, 'unavailable');
    assert.deepEqual(result.sources, []);
    assert.match(result.limitations.join(' '), reason);
  }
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
  const response = await call(client, 'search_knowledge', {kind: 'sets', species: 'Pikachu', format: 'gen9ou'});
  assert.equal(response.status, 'ok');
  assert.equal(response.sources[0].url, 'https://data.pkmn.cc/sets/gen9ou.json');
  assert.deepEqual(visited, ['https://data.pkmn.cc/sets/gen9ou.json', 'https://pkmn.github.io/smogon/data/sets/gen9ou.json']);
});

test('usage rejects incomplete/corrupted positive-battle tables, while complete zero-battle tables are empty', async t => {
  let body;
  const border = '+ ---- + ------------------ + --------- + ------ + ------- + ------ + ------- +';
  const header = `${border}\n| Rank | Pokemon | Usage % | Raw | % | Real | % |\n${border}`;
  const upstream = await fixture(t, (_url, res) => res.end(body));
  const client = await connect(t, {upstream});
  const broken = [
    'Total battles: 100\n| Rank | Pokemon | Usage % | Raw | % | Real | % |',
    `Total battles: 100\n${header}\n${border}`,
    `Total battles: 100\n${header}\n| X | Pikachu | 10% | 10 | 10% | 10 | 10% |\n${border}`,
    `Total battles: 100\n${header}\n| 1 | Pikachu | 10% | 10`,
  ];
  for (const [index, text] of broken.entries()) {
    body = text;
    assert.equal((await call(client, 'search_knowledge', {kind: 'usage', format: `gen9bad${index}`, month: '2026-11'})).status, 'unavailable');
  }
  body = `Total battles: 0\n${header}\n${border}`;
  assert.equal((await call(client, 'search_knowledge', {kind: 'usage', format: 'gen9empty', month: '2026-11'})).status, 'empty');
});
