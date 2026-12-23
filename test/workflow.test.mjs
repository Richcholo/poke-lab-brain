import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {hash} from 'node:crypto';
import lock from '../package-lock.json' with {type: 'json'};
import {connect, call, fixture} from './client.mjs';

const snapshot = text => `sha256:${hash('sha256', text)}`;

test('agent completes research, approved challenge, validation, and structural comparison over stdio', async t => {
  const root = await mkdtemp(join(tmpdir(), 'poke-workflow-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  const setsBody = JSON.stringify({Pikachu: {Example: {moves: ['Thunderbolt'], ability: 'Static'}}});
  const teamsBody = JSON.stringify([{name: 'Fixture', data: Array.from({length: 6}, () => ({species: 'Pikachu', moves: ['Thunderbolt']}))}]);
  const border = '+ ---- + ------------------ + --------- + ------ + ------- + ------ + ------- +';
  const usageBody = `Total battles: 100\n${border}\n| Rank | Pokemon | Usage % | Raw | % | Real | % |\n${border}\n| 1 | Pikachu | 10.00% | 10 | 10% | 10 | 10% |\n${border}\n`;
  const upstream = await fixture(t, (url, res) => {
    if (url.includes('/sets/')) return res.end(setsBody);
    if (url.includes('/teams/')) return res.end(teamsBody);
    assert.equal(url, 'https://www.smogon.com/stats/2026-11/gen9ou-1500.txt');
    res.end(usageBody);
  });
  const client = await connect(t, {root, upstream});
  const {tools} = await client.listTools();
  assert.equal(tools.length, 6);
  for (const tool of tools) {
    for (const branch of tool.inputSchema.anyOf ?? tool.inputSchema.oneOf ?? [tool.inputSchema]) {
      assert.equal(branch.additionalProperties, false, tool.name);
    }
    assert.equal((await client.callTool({name: tool.name, arguments: {unexpected: true}})).isError, true);
  }
  const lookup = await call(client, 'search_knowledge', {kind: 'pokemon', query: 'Pikachu', limit: 1});
  assert.equal(lookup.data.matches[0].id, 'pikachu');
  const sets = await call(client, 'search_knowledge', {kind: 'sets', species: 'Pikachu', format: 'gen9ou'});
  assert.equal(sets.data.sets[0].fixed.ability, 'Static');
  const usage = await call(client, 'search_knowledge', {kind: 'usage', format: 'gen9ou', month: '2026-11', rating: 1500, limit: 1});
  assert.equal(usage.data.statistics[0].usagePercent, 10);
  assert.equal(usage.data.month, '2026-11');
  assert.equal(usage.data.rating, 1500);
  const teams = await call(client, 'search_teams', {query: 'Fixture', format: 'gen9ou'});
  for (const [output, body] of [[sets, setsBody], [usage, usageBody], [teams, teamsBody]]) {
    assert.equal(output.sources[0].format, 'gen9ou');
    assert.equal(output.sources[0].snapshot, snapshot(body));
  }
  const roster = teams.data.teams[0].roster;
  const profile = {schemaVersion: 1, teamSize: 6, levelCap: 100, duplicatePolicy: 'allow', bans: {species: [], moves: [], items: [], abilities: []}, gimmicks: [], unresolved: [], preferences: ['Prefer varied species, not a hard restriction']};
  const document = `---\n${JSON.stringify(profile)}\n---\nApproved fixture challenge.\n`;
  assert.equal(spawnSync(process.execPath, ['dist/challenge.js', '--approve'], {input: document, env: {...process.env, POKE_LAB_ROOT: root}}).status, 0);
  const rules = await call(client, 'search_knowledge', {kind: 'ruleset'});
  assert.equal(rules.data.active, true);
  assert.equal(rules.sources[1].snapshot, snapshot(document));
  const validation = await call(client, 'validate_team', {roster, scope: {challenge: true}});
  assert.equal(validation.data.status, 'unknown');
  assert.equal(validation.data.errors.length, 0);
  assert.equal(validation.sources[1].snapshot, rules.sources[1].snapshot);
  const coverage = await call(client, 'audit_team', {roster});
  assert.deepEqual(coverage.data.structural.damagingTypes, ['Electric']);
  const matchup = await call(client, 'audit_team', {roster, opponent: [{species: 'Gyarados'}]});
  assert.equal(matchup.data.structural.playerIntoOpponent[0].chartPressures[0].multiplier, 4);
  const dex = lock.packages['node_modules/@pkmn/dex'];
  for (const output of [lookup, rules, validation, coverage, matchup]) {
    assert.equal(output.sources[0].snapshot, `@pkmn/dex@${dex.version};${dex.integrity}`);
  }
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
