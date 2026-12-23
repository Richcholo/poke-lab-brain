import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {connect, call, fixture} from './client.mjs';

test('agent completes research, approved challenge, validation, and structural comparison over stdio', async t => {
  const root = await mkdtemp(join(tmpdir(), 'poke-workflow-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const upstream = await fixture(t, (url, res) => {
    if (url.includes('/sets/')) return res.end(JSON.stringify({Pikachu: {Example: {moves: ['Thunderbolt'], ability: 'Static'}}}));
    if (url.includes('/teams/')) return res.end(JSON.stringify([{name: 'Fixture', data: Array.from({length: 6}, () => ({species: 'Pikachu', moves: ['Thunderbolt']}))}]));
    assert.equal(url, 'https://www.smogon.com/stats/2026-11/gen9ou-1500.txt');
    const border = '+ ---- + ------------------ + --------- + ------ + ------- + ------ + ------- +';
    res.end(`Total battles: 100\n${border}\n| Rank | Pokemon | Usage % | Raw | % | Real | % |\n${border}\n| 1 | Pikachu | 10.00% | 10 | 10% | 10 | 10% |\n${border}\n`);
  });
  const client = await connect(t, {root, upstream});
  const {tools} = await client.listTools();
  assert.equal(tools.length, 8);
  for (const tool of tools) {
    assert.equal(tool.inputSchema.additionalProperties, false, tool.name);
    assert.equal((await client.callTool({name: tool.name, arguments: {unexpected: true}})).isError, true);
  }
  const lookup = await call(client, 'lookup_pokemon', {query: 'Pikachu', limit: 1});
  assert.equal(lookup.data.matches[0].id, 'pikachu');
  const sets = await call(client, 'search_sets', {species: 'Pikachu', format: 'gen9ou'});
  assert.equal(sets.data.sets[0].fixed.ability, 'Static');
  const usage = await call(client, 'get_usage', {format: 'gen9ou', month: '2026-11', rating: 1500, limit: 1});
  assert.equal(usage.data.statistics[0].usagePercent, 10);
  assert.equal(usage.data.month, '2026-11');
  assert.equal(usage.data.rating, 1500);
  const teams = await call(client, 'search_teams', {query: 'Fixture', format: 'gen9ou'});
  for (const output of [sets, usage, teams]) assert.equal(output.sources[0].format, 'gen9ou');
  const roster = teams.data.teams[0].roster;
  const profile = {schemaVersion: 1, teamSize: 6, levelCap: 100, duplicatePolicy: 'allow', bans: {species: [], moves: [], items: [], abilities: []}, gimmicks: [], unresolved: [], preferences: ['Prefer varied species, not a hard restriction']};
  const document = `---\n${JSON.stringify(profile)}\n---\nApproved fixture challenge.\n`;
  assert.equal(spawnSync(process.execPath, ['dist/challenge.js', '--approve'], {input: document, env: {...process.env, POKE_LAB_ROOT: root}}).status, 0);
  const rules = await call(client, 'get_ruleset');
  assert.equal(rules.data.active, true);
  const validation = await call(client, 'validate_team', {roster});
  assert.equal(validation.data.status, 'unknown');
  assert.equal(validation.data.errors.length, 0);
  assert.equal(validation.sources[1].snapshot, rules.sources[1].snapshot);
  const coverage = await call(client, 'check_type_coverage', {roster});
  assert.deepEqual(coverage.data.damagingTypes, ['Electric']);
  const matchup = await call(client, 'evaluate_matchup', {player: roster, opponent: [{species: 'Gyarados'}]});
  assert.equal(matchup.data.playerIntoOpponent[0].chartPressures[0].multiplier, 4);
  for (const output of [lookup, sets, usage, teams, rules, validation, coverage, matchup]) {
    assert.ok(output.limitations.length);
    assert.ok(output.sources.length);
    for (const source of output.sources) {
      assert.ok(URL.canParse(source.url));
      assert.ok(Number.isFinite(Date.parse(source.retrievedAt)));
      assert.ok(source.snapshot);
    }
  }
});
