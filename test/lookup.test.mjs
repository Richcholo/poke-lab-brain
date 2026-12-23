import {test} from 'node:test';
import assert from 'node:assert/strict';
import {connect, call} from './client.mjs';

test('stdio client discovers strict lookup and resolves canonical forms from pinned data', async t => {
  const client = await connect(t);
  const {tools} = await client.listTools();
  const lookup = tools.find(tool => tool.name === 'search_knowledge');
  assert.ok(lookup);
  const result = await call(client, 'search_knowledge', {kind: 'pokemon', query: 'rotomwash', limit: 1});
  assert.equal(result.data.matches[0].name, 'Rotom-Wash');
  assert.deepEqual(result.data.matches[0].types, ['Electric', 'Water']);
  assert.equal(result.data.matches[0].baseStats.spa, 105);
  assert.ok(result.data.matches[0].learnset.some(move => move.id === 'hydropump'));
  assert.ok(result.data.matches[0].learnset.some(move => move.id === 'thunderbolt'));
  assert.match(result.sources[0].snapshot, /@pkmn\/dex@0.11.3/);
  assert.deepEqual(result, await call(client, 'search_knowledge', {kind: 'pokemon', query: 'rotomwash', limit: 1}));
  for (const args of [{query: ''}, {query: 'x', limit: 21}, {query: 'x', extra: true}]) {
    const invalid = await client.callTool({name: 'search_knowledge', arguments: {kind: 'pokemon', ...args}});
    assert.equal(invalid.isError, true);
  }
});
