import {test} from 'node:test';
import assert from 'node:assert/strict';
import {connect, call} from './client.mjs';

test('coverage reports dual-type chart multipliers and immunities, not ability-adjusted battle outcomes', async t => {
  const client = await connect(t);
  const roster = [{species: 'Charizard', moves: ['Flamethrower', 'Roost']}, {species: 'Rotom-Wash', ability: 'Levitate', moves: ['Hydro Pump', 'Will-O-Wisp']}, {species: 'Gengar', moves: ['Shadow Ball']}, {species: 'Castform', moves: ['Weather Ball']}];
  const first = await call(client, 'check_type_coverage', {roster});
  assert.equal(first.data.defensive[0].incoming.Rock, 4);
  assert.equal(first.data.defensive[1].incoming.Ground, 2);
  assert.equal(first.data.defensive[2].incoming.Normal, 0);
  assert.deepEqual(first.data.damagingTypes, ['Fire', 'Ghost', 'Water']);
  assert.ok(first.data.conditionalMoves.some(move => move.move === 'Weather Ball'));
  assert.match(first.limitations.join(' '), /abilit/i);
  assert.deepEqual(first, await call(client, 'check_type_coverage', {roster}));
  const status = await call(client, 'check_type_coverage', {roster: [{species: 'Pikachu', moves: ['Protect']}, {species: 'Pikachu'}]});
  assert.deepEqual(status.data.damagingTypes, []);
  assert.ok(status.data.unresolved.some(f => f.memberIndex === 1));
  const matchup = await call(client, 'evaluate_matchup', {player: [{species: 'Pikachu', moves: ['Thunderbolt']}], opponent: [{species: 'Gyarados'}]});
  assert.equal(matchup.data.playerIntoOpponent[0].chartPressures[0].multiplier, 4);
  assert.match(matchup.limitations.join(' '), /not.*(counter|safe switch)/i);
});

test('fixed and special damage moves are not ordinary super-effective matchup pressures', async t => {
  const client = await connect(t);
  const response = await call(client, 'evaluate_matchup', {player: [{species: 'Machamp', moves: ['Seismic Toss', 'Counter', 'Fissure']}], opponent: [{species: 'Tyranitar'}]});
  assert.deepEqual(response.data.playerIntoOpponent[0].chartPressures, []);
  assert.deepEqual(response.data.player.damagingTypes, []);
  assert.equal(response.data.player.conditionalMoves.length, 3);
});
