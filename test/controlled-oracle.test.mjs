import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {controlledExpectation, oracleIdentity, selectResponse} from '../scripts/controlled-oracle.mjs';

const rolls = [29, 30, 30, 30, 31, 31, 31, 32, 32, 32, 33, 33, 33, 34, 34, 35];
function fixture() {
  const mon = {species: 'Mew', level: 100, nature: 'Serious', ability: 'Synchronize', item: '',
    gender: 'N', health: 'full', status: '', moves: ['Tackle'],
    evs: {hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0}, ivs: {hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31},
    boosts: {atk: 0, def: 0, spa: 0, spd: 0, spe: 0}, abilityOn: false, teraActive: false, isDynamaxed: false, alliesFainted: 0};
  const history = {ability: 'active', item: {state: 'none'}, activations: [],
    resources: {tera: 'available', z: 'forbidden', mega: 'forbidden'}, completed: {healing: 0, residualTicks: 0}};
  return {attacker: structuredClone(mon), defender: structuredClone(mon), move: 'Tackle', field: {},
    context: {format: 'gen9ou', attacker: structuredClone(history), defender: structuredClone(history), maxBranches: 4096,
      horizon: [{event: 'action', side: 'attacker', move: 'Tackle'}]}};
}

test('controlled oracle preserves literal Tackle rolls, full state and rational multiplicities without mutating its input', () => {
  const input = fixture(), before = structuredClone(input);
  const {status, outcome} = controlledExpectation(input);
  assert.equal(status, 'exact');
  assert.deepEqual(outcome.rolls, rolls);
  assert.equal(outcome.enumerated, 16);
  assert.equal(outcome.branches.length, 7);
  for (const branch of outcome.branches) {
    const [damage] = branch.damage;
    assert.equal(branch.probability.numerator * 16, rolls.filter(roll => roll === damage).length * branch.probability.denominator);
    assert.deepEqual(branch.state.attacker, {species: 'Mew', hp: 341, maxHP: 341, status: '', active: true,
      boosts: {atk: 0, def: 0, spa: 0, spd: 0, spe: 0, accuracy: 0, evasion: 0}, ability: 'active', item: '', itemState: 'none',
      teraActive: false, completed: {healing: 0, residualTicks: 0}, activations: [], resources: input.context.attacker.resources});
    assert.deepEqual(branch.state.defender, {...branch.state.attacker, hp: 341 - damage});
    assert.deepEqual(branch.state.field, {attackerSide: {isSR: false, spikes: 0}, defenderSide: {isSR: false, spikes: 0}, isMagicRoom: false});
  }
  assert.deepEqual(input, before);
});

test('controlled oracle independently enumerates repeated hits and defender responses up to its declared branch budget', () => {
  const input = fixture();
  input.context.horizon.push({event: 'action', side: 'attacker', move: 'Tackle'}, {event: 'action', side: 'defender', move: 'Tackle'});
  const {status, outcome} = controlledExpectation(input);
  assert.equal(status, 'exact');
  assert.equal(outcome.enumerated, 4096);
  for (const branch of outcome.branches) {
    assert.equal(branch.state.attacker.hp, 341 - branch.damage[2]);
    assert.equal(branch.state.defender.hp, 341 - branch.damage[0] - branch.damage[1]);
    const expectedMass = branch.damage.reduce((mass, damage) => mass * rolls.filter(roll => roll === damage).length, 1);
    assert.equal(branch.probability.numerator * 4096, branch.probability.denominator * expectedMass);
  }
  input.context.maxBranches = 256;
  assert.deepEqual(controlledExpectation(input).reasons.map(reason => reason.code), ['budget_limit']);
});

test('controlled oracle caps damage at zero HP and does not roll an action after a knockout', () => {
  const input = fixture();
  input.attacker.species = 'Deoxys-Attack';
  input.attacker.level = 100;
  input.attacker.ability = 'Pressure';
  input.attacker.moves = ['Psyshock'];
  input.attacker.evs.spa = 252;
  input.defender.species = 'Magikarp';
  input.defender.level = 1;
  input.move = 'Psyshock';
  input.context.horizon = [{event: 'action', side: 'attacker', move: 'Psyshock'}, {event: 'action', side: 'defender', move: 'Tackle'}];
  const {status, outcome} = controlledExpectation(input);
  assert.equal(status, 'exact');
  assert.equal(outcome.enumerated, 16);
  assert.ok(outcome.branches.every(branch => branch.damage.length === 1 && branch.state.defender.hp === 0 && !branch.state.defender.active && branch.knockoutBy === 'attacker'));
  assert.match(outcome.failure, /fainted/);
});

test('known unmodelled post-action state and missing history stay unresolved', () => {
  for (const change of [
    input => { input.defender.item = 'Colbur Berry'; input.context.defender.item = {state: 'held', name: 'Colbur Berry'}; },
    input => { input.attacker.item = 'Booster Energy'; input.context.attacker.item = {state: 'held', name: 'Booster Energy'}; },
    input => { input.attacker.moves = ['Giga Drain']; input.move = 'Giga Drain'; input.context.horizon[0].move = input.move; },
    input => { input.attacker.moves = ['Thunder Wave']; input.move = 'Thunder Wave'; input.context.horizon[0].move = input.move; },
    input => { input.defender.health = 300; },
    input => { delete input.context.attacker.resources; },
    input => { input.context.horizon = [null]; },
    input => { input.attacker.species = 'Not a Pokemon'; },
    input => { input.attacker.ivs.hp = 100; },
    input => { input.field = {defenderSide: {isSR: true}}; },
  ]) {
    const input = fixture();
    change(input);
    const result = controlledExpectation(input);
    assert.equal(result.status, 'unresolved');
    assert.equal(result.outcome, undefined);
    assert.equal(result.reasons[0].code, 'unsupported_mechanics');
  }
});

test('Life Orb and Rocky Helmet deduct independently rounded max-HP recoil and Magic Guard prevents it', () => {
  const input = fixture();
  input.attacker.item = 'Life Orb';
  input.context.attacker.item = {state: 'held', name: 'Life Orb'};
  input.defender.item = 'Rocky Helmet';
  input.context.defender.item = {state: 'held', name: 'Rocky Helmet'};
  const output = controlledExpectation(input);
  assert.equal(output.status, 'exact');
  assert.deepEqual(output.outcome.rolls, [38, 39, 39, 39, 40, 40, 40, 42, 42, 42, 43, 43, 43, 44, 44, 45]);
  for (const branch of output.outcome.branches) {
    assert.equal(branch.state.attacker.hp, 251);
    assert.equal(branch.state.attacker.item, 'Life Orb');
    assert.equal(branch.state.defender.item, 'Rocky Helmet');
  }
  input.attacker.ability = 'Magic Guard';
  assert.ok(controlledExpectation(input).outcome.branches.every(branch => branch.state.attacker.hp === 341));
});

test('Focus Sash consumes only on a lethal hit at full HP and cannot absorb a following hit', () => {
  const input = fixture();
  input.attacker.species = 'Deoxys-Attack';
  input.attacker.ability = 'Pressure';
  input.attacker.moves = ['Psyshock'];
  input.defender.species = 'Magikarp';
  input.defender.level = 1;
  input.defender.item = 'Focus Sash';
  input.context.defender.item = {state: 'held', name: 'Focus Sash'};
  input.move = 'Psyshock';
  input.context.horizon[0].move = 'Psyshock';
  const first = controlledExpectation(input);
  assert.equal(first.status, 'exact');
  assert.ok(first.outcome.branches.every(branch => branch.state.defender.hp === 1 &&
    branch.state.defender.item === '' && branch.state.defender.itemState === 'consumed' && branch.state.defender.previousItem === 'Focus Sash'));
  input.context.horizon.push({...input.context.horizon[0]});
  const second = controlledExpectation(input);
  assert.equal(second.status, 'exact');
  assert.ok(second.outcome.branches.every(branch => branch.state.defender.hp === 0 && branch.knockoutBy === 'attacker'));
});

test('Air Balloon stays intact on Ground immunity and pops after a damaging non-Ground action', () => {
  const input = fixture();
  input.defender.item = 'Air Balloon';
  input.context.defender.item = {state: 'held', name: 'Air Balloon'};
  const hit = controlledExpectation(input);
  assert.equal(hit.status, 'exact');
  assert.ok(hit.outcome.branches.every(branch => branch.state.defender.item === '' && branch.state.defender.previousItem === 'Air Balloon'));
  input.attacker.moves = ['Earthquake'];
  input.move = 'Earthquake';
  input.context.horizon[0].move = 'Earthquake';
  const immune = controlledExpectation(input);
  assert.equal(immune.status, 'exact');
  assert.equal(immune.outcome.enumerated, 1);
  assert.equal(immune.outcome.branches[0].state.defender.hp, 341);
  assert.equal(immune.outcome.branches[0].state.defender.item, 'Air Balloon');
  assert.deepEqual(immune.outcome.branches[0].damage, []);
  assert.match(immune.outcome.failure, /blocked or ineffective/);
});

test('oracle pin verifies installed built-in data and implementation independently of candidate imports', async () => {
  const identity = await oracleIdentity();
  assert.equal(identity.version, '0.12.0');
  assert.equal(identity.upstreamRevision, 'd7a69cf40616057ef40faf7623df7a628e58b535');
  assert.match(identity.implementationIdentity, /^[a-f0-9]{64}$/);
  const source = await readFile(new URL('../scripts/controlled-oracle.mjs', import.meta.url), 'utf8');
  for (const forbidden of ['../dist', '../src', '@pkmn/sim', 'adaptable']) assert.ok(!source.includes(forbidden));
  assert.equal(selectResponse({moves: ['Stealth Rock', 'Earthquake', 'Tackle']}), 'Earthquake');
  assert.equal(selectResponse({moves: ['Stealth Rock']}), null);
});

test('deterministic self stat drops persist into later damage calculations and Contrary reverses them', () => {
  const input = fixture();
  input.attacker.moves = ['Make It Rain'];
  input.move = 'Make It Rain';
  input.context.horizon = [{event: 'action', side: 'attacker', move: 'Make It Rain'}, {event: 'action', side: 'attacker', move: 'Make It Rain'}];
  for (const [ability, stage] of [['Synchronize', -2], ['Contrary', 2]]) {
    input.attacker.ability = ability;
    const result = controlledExpectation(input);
    assert.equal(result.status, 'exact');
    for (const branch of result.outcome.branches) {
      assert.equal(branch.state.attacker.boosts.spa, stage);
      assert.equal(branch.state.attacker.boosts.atk, 0);
      assert.equal(branch.state.defender.boosts.spa, 0);
      assert.equal(branch.state.defender.hp, Math.max(0, 341 - branch.damage[0] - branch.damage[1]));
    }
    const minimumFirst = Math.min(...result.outcome.branches.map(branch => branch.damage[0]));
    const maximumSecond = Math.max(...result.outcome.branches.map(branch => branch.damage[1]));
    if (stage < 0) assert.ok(maximumSecond < minimumFirst);
    else assert.ok(maximumSecond > minimumFirst);
  }
});

test('large exact expected branch states respect the declared evidence response budget', () => {
  const input = fixture();
  input.attacker.moves = ['Earthquake'];
  input.move = 'Earthquake';
  input.context.horizon = Array.from({length: 3}, () => ({event: 'action', side: 'attacker', move: 'Earthquake'}));
  const result = controlledExpectation(input);
  assert.equal(result.status, 'unresolved');
  assert.deepEqual(result.reasons.map(reason => reason.code), ['budget_limit']);
  assert.match(result.reasons[0].message, /response budget/);
});

test('a successful Close Combat keeps its self drops when it knocks out the target', () => {
  const input = fixture();
  input.attacker.moves = ['Close Combat'];
  input.move = 'Close Combat';
  input.context.horizon[0].move = 'Close Combat';
  input.defender.species = 'Magikarp';
  input.defender.level = 1;
  const result = controlledExpectation(input);
  assert.equal(result.status, 'exact');
  assert.equal(result.outcome.failure, undefined);
  for (const branch of result.outcome.branches) {
    assert.equal(branch.state.defender.hp, 0);
    assert.equal(branch.state.attacker.boosts.def, -1);
    assert.equal(branch.state.attacker.boosts.spd, -1);
  }
});

test('faint resolution clears previously applied stages after a later successful attack', () => {
  const input = fixture();
  input.attacker.level = 1;
  input.attacker.moves = ['Close Combat'];
  input.move = 'Close Combat';
  input.context.horizon = [{event: 'action', side: 'attacker', move: 'Close Combat'}, {event: 'action', side: 'defender', move: 'Tackle'}];
  const result = controlledExpectation(input);
  assert.equal(result.status, 'exact');
  assert.equal(result.outcome.failure, undefined);
  for (const branch of result.outcome.branches) {
    assert.equal(branch.damage.length, 2);
    assert.equal(branch.state.attacker.hp, 0);
    assert.equal(branch.state.attacker.active, false);
    assert.deepEqual(branch.state.attacker.boosts, {atk: 0, def: 0, spa: 0, spd: 0, spe: 0, accuracy: 0, evasion: 0});
    assert.equal(branch.knockoutBy, 'defender');
  }
});

test('Life Orb self-faint clears stages without turning the completed damaging action into a failure', () => {
  const input = fixture();
  input.attacker.species = 'Great Tusk';
  input.attacker.ability = 'Protosynthesis';
  input.attacker.nature = 'Adamant';
  input.attacker.evs.atk = 252;
  input.attacker.item = 'Choice Band';
  input.context.attacker.item = {state: 'held', name: 'Choice Band'};
  input.attacker.moves = ['Earthquake'];
  input.defender.item = 'Life Orb';
  input.context.defender.item = {state: 'held', name: 'Life Orb'};
  input.defender.moves = ['Close Combat'];
  input.move = 'Earthquake';
  input.context.horizon = [{event: 'action', side: 'attacker', move: 'Earthquake'}, {event: 'action', side: 'defender', move: 'Close Combat'}];
  const result = controlledExpectation(input);
  assert.equal(result.status, 'exact');
  assert.equal(result.outcome.failure, undefined);
  assert.deepEqual(result.outcome.rolls, [271, 274, 277, 280, 283, 286, 289, 292, 297, 300, 303, 306, 309, 312, 315, 319]);
  assert.ok(result.outcome.branches.some(branch => !branch.state.defender.hp));
  assert.ok(result.outcome.branches.some(branch => branch.state.defender.hp));
  for (const branch of result.outcome.branches) {
    assert.equal(branch.damage.length, 2);
    assert.equal(branch.state.defender.hp, Math.max(0, 341 - branch.damage[0] - 34));
    assert.equal(branch.state.defender.boosts.def, branch.state.defender.hp ? -1 : 0);
    assert.equal(branch.state.defender.boosts.spd, branch.state.defender.hp ? -1 : 0);
    assert.equal(branch.failure, undefined);
  }
});
