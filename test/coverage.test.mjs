import {test} from 'node:test';
import assert from 'node:assert/strict';
import {connect, call} from './client.mjs';

test('coverage reports dual-type chart multipliers and immunities, not ability-adjusted battle outcomes', async t => {
  const client = await connect(t);
  const roster = [{species: 'Charizard', moves: ['Flamethrower', 'Roost']}, {species: 'Rotom-Wash', ability: 'Levitate', moves: ['Hydro Pump', 'Will-O-Wisp']}, {species: 'Gengar', moves: ['Shadow Ball']}, {species: 'Castform', moves: ['Weather Ball']}];
  const first = await call(client, 'audit_team', {roster});
  assert.equal(first.data.analysis, 'scenario_audit');
  assert.equal(first.data.structural.defensive[0].incoming.Rock, 4);
  assert.equal(first.data.structural.defensive[1].incoming.Ground, 2);
  assert.equal(first.data.structural.defensive[2].incoming.Normal, 0);
  assert.deepEqual(first.data.structural.damagingTypes, ['Fire', 'Ghost', 'Water']);
  assert.ok(first.data.structural.conditionalMoves.some(move => move.move === 'Weather Ball'));
  assert.match(first.limitations.join(' '), /abilit/i);
  assert.deepEqual(first, await call(client, 'audit_team', {roster}));
  const status = await call(client, 'audit_team', {roster: [{species: 'Pikachu', moves: ['Protect']}, {species: 'Pikachu'}]});
  assert.deepEqual(status.data.structural.damagingTypes, []);
  assert.ok(status.data.structural.unresolved.some(f => f.memberIndex === 1));
  const matchup = await call(client, 'audit_team', {roster: [{species: 'Pikachu', moves: ['Thunderbolt']}], opponent: [{species: 'Gyarados'}]});
  assert.equal(matchup.data.analysis, 'scenario_audit');
  assert.equal(matchup.data.structural.playerIntoOpponent[0].chartPressures[0].multiplier, 4);
  assert.match(matchup.limitations.join(' '), /not.*(counter|safe switch)/i);
});

test('fixed and special damage moves are not ordinary super-effective matchup pressures', async t => {
  const client = await connect(t);
  const response = await call(client, 'audit_team', {roster: [{species: 'Machamp', moves: ['Seismic Toss', 'Counter', 'Fissure']}], opponent: [{species: 'Tyranitar'}]});
  assert.deepEqual(response.data.structural.playerIntoOpponent[0].chartPressures, []);
  assert.deepEqual(response.data.structural.player.damagingTypes, []);
  assert.equal(response.data.structural.player.conditionalMoves.length, 3);
});
