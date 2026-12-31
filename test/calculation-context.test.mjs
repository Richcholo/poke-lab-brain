import {test} from 'node:test';
import assert from 'node:assert/strict';
import {connect, call} from './client.mjs';

const zero = {hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0};
const ivs = {hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31};
const mew = {species: 'Mew', level: 100, nature: 'Serious', ability: 'Synchronize', item: '',
  gender: 'N', evs: zero, ivs, moves: ['Tackle'], health: 'full', status: ''};
const battle = {attacker: mew, defender: {...mew, health: 60}, move: 'Tackle', field: {}};
const context = {format: 'gen9ou', horizon: [{event: 'action', side: 'attacker', move: 'Tackle'}]};

test('explicit calculation history remains unresolved until independently proved execution exists', async t => {
  const core = await connect(t);
  const full = await connect(t, {profile: 'full'});
  const output = await call(full, 'damage', {...battle, context});
  assert.equal(output.status, 'unresolved');
  assert.equal(output.data.rolls, undefined);
  assert.equal(output.data.claims[0].status, 'unresolved');
  assert.equal(output.data.claims[0].format, 'gen9ou');
  assert.equal(output.data.claims[0].evidence.profileIdentity, null);
  assert.deepEqual(output.data.claims[0].evidence.independentCases, []);
  assert.deepEqual(await call(core, 'poke_module', {action: 'call', name: 'damage', args: {...battle, context}}), output);
  const legacy = await call(full, 'damage', battle);
  assert.equal(legacy.status, 'ok');
  assert.deepEqual(legacy.data.rolls, [29, 30, 30, 30, 31, 31, 31, 32, 32, 32, 33, 33, 33, 34, 34, 35]);
  assert.equal(legacy.data.claims, undefined);
});

test('calculation context distinguishes current stages, item state and spent resources from history', async t => {
  const client = await connect(t, {profile: 'full'});
  const applied = await call(client, 'damage', {...battle, attacker: {...mew, boosts: {def: 1}}, context: {...context,
    attacker: {entry: {boost: 'applied', onceUsed: true}, item: {state: 'none'},
      completed: {healing: 113, residualTicks: 2}}, defender: {item: {state: 'consumed', name: 'Colbur Berry'}}}});
  assert.equal(applied.status, 'unresolved');
  assert.equal(applied.data.calc_breakdown.inputs.attacker.boosts.def, 1);
  assert.equal(applied.data.calc_breakdown.inputs.defender.health, 60);
  assert.equal(applied.data.calc_breakdown.inputs.defender.item, '');
  assert.equal(applied.data.claims[0].reasons.some(reason => reason.code === 'conflicting_context'), false);
  for (const [change, history, expected] of [
    [{}, {entry: {boost: 'due', onceUsed: true}}, /once-used entry boost/],
    [{}, {item: {state: 'held', name: 'Leftovers'}}, /held-item history/],
    [{item: 'Colbur Berry'}, {item: {state: 'consumed', name: 'Colbur Berry'}}, /absent-item history/],
    [{abilityOn: true}, {ability: 'suppressed'}, /suppressed ability/],
    [{}, {activations: ['z'], resources: {z: 'available'}}, /resource to be spent/],
    [{}, {activations: ['mega', 'mega'], resources: {mega: 'spent'}}, /repeats a side resource/],
  ]) {
    const output = await call(client, 'damage', {...battle, attacker: {...mew, ...change}, context: {...context, attacker: history}});
    assert.equal(output.status, 'unresolved');
    assert.ok(output.data.claims[0].reasons.some(reason => reason.code === 'conflicting_context' && expected.test(reason.message)));
    assert.equal(output.data.rolls, undefined);
  }
  const spent = await call(client, 'damage', {...battle, useZ: true, context: {...context, attacker: {resources: {z: 'spent'}}}});
  assert.ok(spent.data.claims[0].reasons.some(reason => /Z activation requires an available/.test(reason.message)));
});
