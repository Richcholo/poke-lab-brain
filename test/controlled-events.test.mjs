import {test} from 'node:test';
import assert from 'node:assert/strict';
import {damage, damageSchema, eventOutcome} from '../dist/calculation.js';
import {controlledExpectation} from '../scripts/controlled-oracle.mjs';

const zero = {hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0};
const mew = {species: 'Mew', level: 100, nature: 'Serious', ability: 'Synchronize', item: 'Choice Band',
  gender: 'N', health: 'full', status: '', moves: ['Earthquake'], boosts: {atk: 0, def: 0, spa: 0, spd: 0, spe: 0},
  evs: zero, ivs: {hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31}};
const action = (side, move) => ({event: 'action', side, move});
const clean = value => JSON.parse(JSON.stringify(value));
function battle(attacker = mew, defender = mew, horizon = [action('attacker', 'Earthquake')], maxBranches = 4096) {
  const history = mon => ({ability: 'active', item: mon.item ? {state: 'held', name: mon.item} : {state: 'none'},
    entry: {boost: 'none', onceUsed: false}, activations: [], resources: {tera: 'available', z: 'forbidden', mega: 'forbidden'},
    completed: {healing: 0, residualTicks: 0}});
  return damageSchema.parse({attacker, defender, move: horizon[0].move, field: {},
    context: {format: 'gen9ou', attacker: history(attacker), defender: history(defender), horizon, maxBranches}});
}

test('controlled numeric damage preserves all weighted rolls and literal HP without granting certification', async () => {
  const input = battle();
  const actual = eventOutcome(input);
  // Level 100, Attack 236 * Choice Band 1.5, Defense 236 gives base damage 128.
  const expectedRolls = Array.from({length: 16}, (_, index) => Math.floor(128 * (85 + index) / 100));
  assert.deepEqual(actual.rolls, expectedRolls);
  assert.equal(actual.enumerated, 16);
  for (const branch of actual.branches) {
    assert.equal(branch.state.attacker.hp, 341);
    assert.equal(branch.state.defender.hp, 341 - branch.damage[0]);
    assert.deepEqual(branch.probability, {numerator: 1, denominator: 16});
    assert.equal(branch.state.attacker.item, 'Choice Band');
  }
  const expected = controlledExpectation(input);
  assert.equal(expected.status, 'exact');
  assert.deepEqual(clean(actual), clean(expected.outcome));
  const tool = await damage(input);
  assert.equal(tool.status, 'unresolved');
  assert.equal(tool.data.claims[0].status, 'exact');
  assert.equal(tool.data.claims[0].certified, false);
});

test('controlled source-like numeric abilities and items agree with independent built-in calculator data', () => {
  const attacker = {...mew, species: 'Great Tusk', ability: 'Protosynthesis', item: 'Rocky Helmet'};
  const defender = {...mew, species: 'Raging Bolt', ability: 'Protosynthesis', item: 'Leftovers', moves: ['Dragon Pulse']};
  const input = battle(attacker, defender, [action('attacker', 'Earthquake'), action('defender', 'Dragon Pulse')]);
  const expected = controlledExpectation(input);
  assert.equal(expected.status, 'exact');
  assert.deepEqual(clean(eventOutcome(input)), clean(expected.outcome));
});

test('expanded controlled execution keeps unsupported state, random secondaries and branch budgets unresolved', () => {
  const partial = battle({...mew, health: 100});
  assert.throws(() => eventOutcome(partial), /unsupported item transitions/);
  const secondary = battle({...mew, moves: ['Thunderbolt']}, mew, [action('attacker', 'Thunderbolt')]);
  assert.throws(() => eventOutcome(secondary), /Move has no verified event coverage/);
  const bounded = battle(mew, mew, [action('attacker', 'Earthquake'), action('defender', 'Earthquake')], 16);
  assert.throws(() => eventOutcome(bounded), error => error.code === 'budget_limit');
  const contact = battle({...mew, moves: ['Body Press']}, {...mew, ability: 'Static'}, [action('attacker', 'Body Press')]);
  assert.throws(() => eventOutcome(contact), /Unenumerated random effect/);
});

test('controlled deterministic item changes retain HP, consumed item identity and independent weighted state', () => {
  for (const [attacker, defender, move, check] of [
    [{...mew, item: 'Life Orb', moves: ['Body Press']}, {...mew, item: 'Rocky Helmet'}, 'Body Press',
      branch => assert.equal(branch.state.attacker.hp, 341 - 56 - 34)],
    [{...mew, item: '', moves: ['Dragon Pulse']}, {...mew, item: 'Air Balloon'}, 'Dragon Pulse',
      branch => assert.equal(branch.state.defender.previousItem, 'Air Balloon')],
    [{...mew, item: ''}, {...mew, item: 'Focus Sash', level: 1}, 'Earthquake',
      branch => assert.equal(branch.state.defender.hp, 1)],
  ]) {
    const input = battle(attacker, defender, [action('attacker', move)]);
    const expected = controlledExpectation(input);
    assert.equal(expected.status, 'exact');
    const actual = eventOutcome(input);
    actual.branches.forEach(check);
    assert.deepEqual(clean(actual), clean(expected.outcome));
  }
});

test('controlled self-stage drops affect the next state without suppressing their cost', () => {
  for (const [ability, stage] of [['Synchronize', -1], ['Contrary', 1]]) {
    const input = battle({...mew, item: '', ability, moves: ['Close Combat']}, {...mew, item: ''}, [action('attacker', 'Close Combat')]);
    const actual = eventOutcome(input);
    for (const branch of actual.branches) {
      assert.equal(branch.state.attacker.boosts.def, stage);
      assert.equal(branch.state.attacker.boosts.spd, stage);
      assert.equal(branch.state.defender.boosts.def, 0);
    }
    const expected = controlledExpectation(input);
    assert.equal(expected.status, 'exact');
    assert.deepEqual(clean(actual), clean(expected.outcome));
  }
});

test('faint resolution clears stages without mislabelling successful recoil actions', () => {
  const input = battle({...mew, item: 'Choice Band'}, {...mew, level: 80, item: 'Life Orb', moves: ['Close Combat']},
    [action('attacker', 'Earthquake'), action('attacker', 'Earthquake'), action('defender', 'Close Combat')]);
  const actual = eventOutcome(input);
  const fainted = actual.branches.filter(branch => !branch.state.defender.hp && branch.damage.length === 3);
  assert.ok(fainted.length > 0);
  for (const branch of fainted) {
    assert.equal(branch.failure, undefined);
    assert.equal(branch.state.defender.boosts.def, 0);
    assert.equal(branch.state.defender.boosts.spd, 0);
  }
  const expected = controlledExpectation(input);
  assert.equal(expected.status, 'exact');
  assert.deepEqual(clean(actual), clean(expected.outcome));
});
