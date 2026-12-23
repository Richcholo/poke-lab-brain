import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import pkg from '../package.json' with {type: 'json'};
import {connect, call, fixture} from './client.mjs';

const core = ['status', 'search_knowledge', 'validate_team', 'audit_team', 'search_teams', 'poke_module'];
const calculators = ['damage', 'speed', 'ev_benchmark'];
const sandbox = ['slots', 'ablate', 'what_if', 'optimize', 'verify'];
const legacy = ['lookup_pokemon', 'search_sets', 'get_usage', 'get_ruleset', 'check_type_coverage', 'evaluate_matchup'];

test('core and full discovery expose only registered canonical tools, never legacy aliases', async t => {
  for (const profile of [undefined, 'core', 'full']) {
    const client = await connect(t, {profile});
    const {tools} = await client.listTools();
    assert.deepEqual(tools.map(tool => tool.name), profile === 'full' ? [...core, ...calculators, ...sandbox] : core);
    for (const tool of tools) {
      for (const branch of tool.inputSchema.anyOf ?? tool.inputSchema.oneOf ?? [tool.inputSchema]) {
        assert.equal(branch.additionalProperties, false, tool.name);
      }
      assert.equal((await client.callTool({name: tool.name, arguments: {unexpected: true}})).isError, true);
      assert.equal(tool.annotations.readOnlyHint, !['poke_module', 'slots', 'verify'].includes(tool.name), tool.name);
    }
    for (const name of legacy) assert.equal((await client.callTool({name})).isError, true, name);
  }
});

test('status reports installed engines and live challenge state without creating team state', async t => {
  const root = await mkdtemp(join(tmpdir(), 'poke-status-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  for (const profile of ['core', 'full']) {
    const client = await connect(t, {root, profile});
    const output = await call(client, 'status');
    assert.equal(output.data.version, pkg.version);
    assert.equal(output.data.toolProfile, profile);
    assert.deepEqual(output.data.availableToolProfiles, ['core', 'full']);
    assert.equal(output.data.engines.mechanics.available, true);
    assert.equal(output.data.engines.mechanics.snapshot, output.sources[0].snapshot);
    assert.equal(output.data.engines.structuralAnalysis.available, true);
    for (const name of ['damage', 'speed', 'evBenchmark']) {
      assert.equal(output.data.engines[name].available, true);
      assert.equal(output.data.engines[name].snapshot, output.sources.find(source => source.url.includes('@smogon/calc')).snapshot);
    }
    assert.ok(output.sources.some(source => source.snapshot.startsWith('@pkmn/data@0.11.3;')));
    assert.equal(output.data.engines.formatValidation.available, true);
    assert.deepEqual(output.data.knowledgeIndex, {available: false, snapshot: null});
    assert.equal(output.data.slots.available, true);
    assert.equal(output.data.slots.exists, false);
    assert.equal(output.data.rulesProfiles.namedFormatsEnforced, true);
    assert.equal(output.data.challenge.active, false);
    assert.deepEqual(await readdir(root), []);
  }
  const client = await connect(t, {root});
  await writeFile(join(root, 'challenge.md'), 'malformed');
  const unknown = await call(client, 'status');
  assert.equal(unknown.status, 'unknown');
  assert.equal(unknown.data.challenge.active, true);
  assert.ok(unknown.data.challenge.error);
  const profile = {schemaVersion: 1, teamSize: 6, levelCap: 50, duplicatePolicy: 'allow',
    bans: {species: [], moves: [], items: [], abilities: []}, gimmicks: [], preferences: [], unresolved: []};
  await writeFile(join(root, 'challenge.md'), `---\n${JSON.stringify(profile)}\n---\nApproved fixture.\n`);
  const active = await call(client, 'status');
  assert.equal(active.status, 'ok');
  assert.equal(active.data.challenge.profile.levelCap, 50);
  assert.equal(active.sources.length, 4);
  assert.deepEqual(await readdir(root), ['challenge.md']);
});

test('gateway discovery and calls share schemas, results, and validation with direct tools', async t => {
  const full = await connect(t, {profile: 'full'});
  const {tools: allTools} = await full.listTools();
  for (const profile of ['core', 'full']) {
    const client = await connect(t, {profile});
    const {tools} = await client.listTools();
    const listed = await call(client, 'poke_module', {action: 'list'});
    assert.deepEqual(listed.data.tools, allTools.filter(tool => tool.name !== 'poke_module')
      .map(({name, description}) => ({name, description})));
    for (const [name, args] of [
      ['status', {}], ['search_knowledge', {kind: 'pokemon', query: 'Pikachu', limit: 1}],
      ['validate_team', {roster: []}], ['audit_team', {roster: []}], ['search_teams', {query: 'fixture'}],
    ]) {
      const described = await call(client, 'poke_module', {action: 'describe', name});
      assert.deepEqual(described.data.tool, tools.find(tool => tool.name === name));
      assert.deepEqual(await call(client, 'poke_module', {action: 'call', name, args}), await call(client, name, args));
      assert.equal((await client.callTool({name: 'poke_module', arguments: {action: 'call', name, args: {unexpected: true}}})).isError, true);
    }
    assert.deepEqual(await call(client, 'poke_module', {action: 'call', name: 'status'}), await call(client, 'status'));
    for (const name of sandbox) {
      const described = await call(client, 'poke_module', {action: 'describe', name});
      assert.equal(described.data.tool.name, name);
    }
    for (const name of [...legacy, 'constructor', '__proto__', 'poke_module']) {
      for (const action of ['describe', 'call']) {
        assert.equal((await client.callTool({name: 'poke_module', arguments: {action, name}})).isError, true, `${action} ${name}`);
      }
    }
  }
});

test('canonical sandbox operations agree through direct full and core gateway calls', async t => {
  const full = await connect(t, {profile: 'full'});
  const coreClient = await connect(t);
  const context = (await call(full, 'audit_team', {roster: []})).data.contextId;
  for (const [name, args] of [
    ['slots', {action: 'list'}],
    ['what_if', {base: [], proposals: [{kind: 'member', memberIndex: 0, member: {species: 'Pikachu'}}]}],
    ['ablate', {base: [], components: ['members']}],
    ['optimize', {base: [], goal: {metric: 'covered', direction: 'up'}, candidates: [{kind: 'item', memberIndex: 0, item: ''}]}],
    ['verify', {base: [], proposed: [], goal: {metric: 'covered', direction: 'flat'}, contextId: context}],
  ]) {
    const direct = await full.callTool({name, arguments: args});
    const gateway = await coreClient.callTool({name: 'poke_module', arguments: {action: 'call', name, args}});
    assert.equal(Boolean(direct.isError), Boolean(gateway.isError), name);
    assert.deepEqual(direct.structuredContent ?? direct.content, gateway.structuredContent ?? gateway.content, name);
  }
});

test('missing index never drops exact filters or silently turns indexed requests into live research', async t => {
  const upstream = await fixture(t, (_url, response) => { response.writeHead(500); response.end('Unexpected live request'); });
  const client = await connect(t, {upstream});
  for (const args of [
    {kind: 'pokemon', id: 'pikachu', query: 'Pikachu'},
    {kind: 'pokemon', query: 'Pikachu', format: 'gen9ou'},
    {kind: 'usage', id: 'pikachu', format: 'gen9ou', month: '2026-01'},
  ]) {
    const output = await call(client, 'search_knowledge', args);
    assert.equal(output.status, 'unavailable');
    assert.equal(output.data.available, false);
    assert.deepEqual(output.sources, []);
  }
});

test('canonical contracts reject unknown, oversized, cross-kind, and nested invalid inputs through both paths', async t => {
  const client = await connect(t);
  for (const [name, args] of [
    ['search_knowledge', {}], ['search_knowledge', {kind: 'move', query: 'Thunderbolt'}],
    ['search_knowledge', {kind: 'pokemon', query: 'x'.repeat(201)}],
    ['search_knowledge', {kind: 'pokemon', query: 'Pikachu', limit: 0}],
    ['search_knowledge', {kind: 'pokemon', query: 'Pikachu', limit: 21}],
    ['search_knowledge', {kind: 'pokemon', query: 'Pikachu', id: 'x'.repeat(101)}],
    ['search_knowledge', {kind: 'sets', species: 'x'.repeat(101)}],
    ['search_knowledge', {kind: 'ruleset', query: 'x'}],
    ['search_knowledge', {kind: 'usage', format: 'gen9ou', month: '2026-13'}],
    ['search_knowledge', {kind: 'usage', format: 'gen9ou', rating: 3001}],
    ['search_teams', {query: 'x', limit: 21}],
    ['audit_team', {roster: Array.from({length: 7}, () => ({species: 'Pikachu'}))}],
    ['audit_team', {roster: [], opponent: [{species: 'Pikachu', extra: true}]}],
    ['validate_team', {roster: [{species: 'Pikachu', evs: {extra: 0}}]}],
  ]) {
    assert.equal((await client.callTool({name, arguments: args})).isError, true, name);
    assert.equal((await client.callTool({name: 'poke_module', arguments: {action: 'call', name, args}})).isError, true, name);
  }
  for (const args of [{action: 'list', extra: true}, {action: 'describe'}, {action: 'call', name: 'status', args: []}, {action: 'call', name: 'status', args: null}]) {
    assert.equal((await client.callTool({name: 'poke_module', arguments: args})).isError, true);
  }
});

test('direct and gateway research enforce the response cap and preserve attributed results', async t => {
  let notes = 'fixture evidence';
  const upstream = await fixture(t, (_url, res) => res.end(JSON.stringify({Pikachu: {Fixture: {moves: ['Thunderbolt'], notes}}})));
  const client = await connect(t, {upstream});
  const args = {kind: 'sets', species: 'Pikachu', format: 'gen9ou'};
  const direct = await call(client, 'search_knowledge', args);
  const gateway = await call(client, 'poke_module', {action: 'call', name: 'search_knowledge', args});
  assert.deepEqual(gateway.data, direct.data);
  assert.equal(gateway.sources[0].snapshot, direct.sources[0].snapshot);
  assert.ok(Number.isFinite(Date.parse(gateway.sources[0].retrievedAt)));
  assert.deepEqual(gateway.limitations, direct.limitations);
  notes = 'x'.repeat(2_000_000);
  for (const [name, input] of [['search_knowledge', args], ['poke_module', {action: 'call', name: 'search_knowledge', args}]]) {
    const output = await client.callTool({name, arguments: input});
    assert.equal(output.isError, true);
    assert.match(output.content[0].text, /Response exceeds 2 MB/);
  }
});

test('an invalid tool profile fails startup rather than silently selecting a profile', async t => {
  await assert.rejects(connect(t, {profile: 'typo'}), /core|full/);
});
