import {test} from 'node:test';
import assert from 'node:assert/strict';
import {connect, call} from './client.mjs';

const zero = {hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0};
const ivs = {hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31};
const mew = {species: 'Mew', level: 100, nature: 'Serious', ability: 'Synchronize', item: '',
  gender: 'N', evs: zero, ivs, moves: ['Tackle'], health: 'full', status: ''};
const battle = {attacker: mew, defender: {...mew, health: 60}, move: 'Tackle', field: {}};
const run = (client, name, args) => call(client, 'poke_module', {action: 'call', name, args});

test('PB04: exact neutral single-hit damage and KO fractions agree with a worked reference', async t => {
  const client = await connect(t);
  const output = await run(client, 'damage', battle);
  assert.equal(output.status, 'ok');
  assert.deepEqual(output.data.rolls, [29, 30, 30, 30, 31, 31, 31, 32, 32, 32, 33, 33, 33, 34, 34, 35]);
  assert.deepEqual(output.data.hpAfterHit, [31, 30, 30, 30, 29, 29, 29, 28, 28, 28, 27, 27, 27, 26, 26, 25]);
  assert.deepEqual(output.data.ko.ohko, {numerator: 0, denominator: 1});
  assert.deepEqual(output.data.ko.bySecondHit, {numerator: 249, denominator: 256});
  assert.equal(output.data.calc_breakdown.exactness, 'exact');
  assert.deepEqual(output.data.calc_breakdown.unresolved, []);
  assert.equal(output.data.calc_breakdown.inputs.attacker.species, 'Mew');
  assert.equal(output.data.calc_breakdown.engine.version, '0.12.0');
  assert.match(output.sources[0].snapshot, /@pkmn\/dex@0.11.3/);
  assert.ok(output.sources.some(source => source.snapshot.startsWith('@smogon/calc@0.12.0;')));
  assert.deepEqual(output, await run(client, 'damage', battle));
  const full = await connect(t, {profile: 'full'});
  assert.deepEqual(await call(full, 'damage', battle), output);
  const chipped = await run(client, 'damage', {...battle, defender: {...mew, health: 32}});
  assert.deepEqual(chipped.data.ko.ohko, {numerator: 9, denominator: 16});
  assert.deepEqual(chipped.data.ko.bySecondHit, {numerator: 1, denominator: 1});
});

test('PB06: Speed ties, priority, modifiers, and minimum investment agree with a worked reference', async t => {
  const client = await connect(t);
  const input = {...battle, attackerMove: 'Tackle', defenderMove: 'Tackle'};
  delete input.move;
  const tie = await run(client, 'speed', input);
  assert.equal(tie.status, 'ok');
  assert.equal(tie.data.attackerSpeed, 236);
  assert.equal(tie.data.defenderSpeed, 236);
  assert.equal(tie.data.margin, 0);
  assert.equal(tie.data.order, 'tie');
  const priority = await run(client, 'speed', {...input, attacker: {...mew, nature: 'Brave'}, attackerMove: 'Quick Attack'});
  assert.equal(priority.data.attackerSpeed, 212);
  assert.equal(priority.data.order, 'attacker');
  const scarf = await run(client, 'speed', {...input, attacker: {...mew, item: 'Choice Scarf'}});
  assert.equal(scarf.data.attackerSpeed, 354);
  const paralyzed = await run(client, 'speed', {...input, attacker: {...mew, status: 'par'}});
  assert.equal(paralyzed.data.attackerSpeed, 118);
  const tailwind = await run(client, 'speed', {...input, field: {attackerSide: {isTailwind: true}}});
  assert.equal(tailwind.data.attackerSpeed, 472);
  const reversed = await run(client, 'speed', {...input, field: {isTrickRoom: true}, attacker: {...mew, item: 'Choice Scarf'}});
  assert.equal(reversed.data.order, 'defender');
  const threshold = await run(client, 'ev_benchmark', {...input, target: 'outspeed', stat: 'spe'});
  assert.equal(threshold.status, 'ok');
  assert.equal(threshold.data.outcome, 'met');
  assert.equal(threshold.data.minimumEV, 4);
  assert.equal(threshold.data.previousEV, 0);
  assert.deepEqual(threshold.data.spread, {...zero, spe: 4});
  assert.equal(threshold.data.evaluation.attackerSpeed, 237);
  const impossible = await run(client, 'ev_benchmark', {...input, target: 'outspeed', stat: 'spe', maxEV: 3});
  assert.equal(impossible.data.outcome, 'unreachable');
  const priorityThreshold = await run(client, 'ev_benchmark', {...input, attacker: {...mew, nature: 'Brave'},
    attackerMove: 'Quick Attack', target: 'outspeed', stat: 'spe'});
  assert.equal(priorityThreshold.data.outcome, 'met');
  assert.equal(priorityThreshold.data.minimumEV, 0);
  assert.equal(priorityThreshold.data.evaluation.order, 'attacker');
  const trickRoomThreshold = await run(client, 'ev_benchmark', {...input, attacker: {...mew, nature: 'Brave'},
    field: {isTrickRoom: true}, target: 'outspeed', stat: 'spe'});
  assert.equal(trickRoomThreshold.data.outcome, 'met');
  assert.equal(trickRoomThreshold.data.minimumEV, 0);
  assert.equal(trickRoomThreshold.data.evaluation.order, 'attacker');
});

test('hazards apply once and two-hit evidence includes bounded recovery and fresh HP-dependent damage', async t => {
  const client = await connect(t);
  const recovered = await run(client, 'damage', {...battle, defender: {...mew, item: 'Leftovers', health: 85},
    field: {defenderSide: {isSR: true}}});
  assert.equal(recovered.status, 'ok');
  assert.deepEqual(recovered.data.entry, {startingHP: 85, hazardDamage: 42, hpAfterEntry: 43});
  assert.deepEqual(recovered.data.ko.bySecondHit, {numerator: 137, denominator: 256});
  const threshold = await run(client, 'damage', {...battle, attacker: {...mew, evs: {...zero, atk: 68}},
    defender: {...mew, item: 'Leftovers', health: 85}, field: {defenderSide: {isSR: true}}});
  assert.deepEqual(threshold.data.ko.bySecondHit, {numerator: 1, denominator: 1});
  const full = await run(client, 'damage', {...battle, defender: {...mew, ability: 'Multiscale', health: 50}});
  const half = await run(client, 'damage', {...battle, defender: {...mew, ability: 'Multiscale', health: 'full'}});
  assert.deepEqual(full.data.rolls, [29, 30, 30, 30, 31, 31, 31, 32, 32, 32, 33, 33, 33, 34, 34, 35]);
  assert.equal(half.data.rolls[0], 14);
  const immune = await run(client, 'damage', {...battle, move: 'Thunderbolt', defender: {...mew, ability: 'Volt Absorb'}});
  assert.deepEqual(immune.data.rolls, [0]);
  assert.deepEqual(immune.data.ko.bySecondHit, {numerator: 0, denominator: 1});
});

test('incomplete inputs and unsupported mechanics stay unresolved without numeric claims', async t => {
  const client = await connect(t);
  const missing = await run(client, 'damage', {attacker: {species: 'Mew'}, defender: {species: 'Mew'}, move: 'Tackle'});
  assert.equal(missing.status, 'unresolved');
  for (const finding of ['attacker.item', 'attacker.evs.hp', 'defender.ivs.spe', 'field']) {
    assert.ok(missing.data.calc_breakdown.unresolved.some(message => message.startsWith(finding)), finding);
  }
  assert.equal(missing.data.rolls, undefined);
  for (const change of [
    {move: 'Double Slap'}, {move: 'Fissure'}, {move: 'Protect'}, {move: 'Imaginary Move'},
    {attacker: {...mew, ability: 'Parental Bond'}},
    {attacker: {...mew, ability: 'Plus'}},
    {defender: {...mew, ability: 'Disguise'}}, {defender: {...mew, item: 'Focus Sash'}},
    {attacker: {...mew, isDynamaxed: true}}, {attacker: {...mew, teraActive: true}},
    {attacker: {...mew, health: 9999}}, {attacker: {...mew, evs: {...zero, atk: 253}}},
    {attacker: {...mew, ivs: {...ivs, hp: 32}}}, {move: 'Knock Off'},
  ]) {
    const output = await run(client, 'damage', {...battle, ...change});
    assert.equal(output.status, 'unresolved', JSON.stringify(change));
    assert.equal(output.data.calc_breakdown.exactness, 'unresolved');
    assert.ok(output.data.calc_breakdown.unresolved.length);
    assert.equal(output.data.rolls, undefined);
    assert.equal(output.data.ko, undefined);
  }
  const spent = await run(client, 'damage', {...battle, attacker: {...mew, health: 1, status: 'brn'}});
  assert.equal(spent.status, 'unresolved');
  assert.ok(spent.data.calc_breakdown.unresolved.some(message => message.includes('second attack')));
  assert.ok(Object.keys(spent.data.calc_breakdown.modifiers).length > 0);
});

test('PB05: hazard, recovery, and two-turn thresholds meet the correct minimum EV', async t => {
  const client = await connect(t);
  const attacker = {...mew, evs: {...zero, atk: 68}};
  const twoTurn = await run(client, 'ev_benchmark', {attacker, defender: {...mew, health: 70},
    move: 'Tackle', field: {}, target: 'two_hit_ko', stat: 'atk'});
  assert.equal(twoTurn.status, 'ok');
  assert.equal(twoTurn.data.outcome, 'met');
  assert.equal(twoTurn.data.minimumEV, 180);
  assert.equal(twoTurn.data.previousEV, 68);
  assert.deepEqual(twoTurn.data.evaluation.ko.bySecondHit, {numerator: 1, denominator: 1});
  const oneTurn = await run(client, 'ev_benchmark', {attacker: {...attacker, evs: {...zero, atk: 60}},
    defender: {...mew, health: 37}, move: 'Tackle', field: {}, target: 'ohko', stat: 'atk'});
  assert.equal(oneTurn.data.outcome, 'met');
  assert.equal(oneTurn.data.minimumEV, 236);
  assert.deepEqual(oneTurn.data.evaluation.ko.ohko, {numerator: 1, denominator: 1});
  const unreachable = await run(client, 'ev_benchmark', {attacker: {...mew, evs: {...zero, hp: 252, def: 252, spd: 6}},
    defender: {...mew, health: 37}, move: 'Tackle', field: {}, target: 'ohko', stat: 'atk'});
  assert.equal(unreachable.data.outcome, 'unreachable');
  assert.equal(unreachable.data.maxLegalEV, 0);
  const diglett = {species: 'Diglett', level: 100, nature: 'Serious', ability: 'Sand Force', item: '',
    gender: 'M', evs: zero, ivs, moves: ['Tackle'], health: 'full', status: ''};
  const survival = await run(client, 'ev_benchmark', {attacker: mew, defender: diglett,
    move: 'Body Press', field: {}, target: 'survive_one', stat: 'hp'});
  assert.equal(survival.status, 'ok');
  assert.equal(survival.data.outcome, 'met');
  assert.equal(survival.data.role, 'defender');
  assert.equal(survival.data.minimumEV, 104);
  assert.equal(survival.data.previousEV, 0);
  assert.deepEqual(survival.data.spread, {...zero, hp: 104});
  assert.deepEqual(survival.data.evaluation.ko.ohko, {numerator: 0, denominator: 1});
  const exactSurvival = await run(client, 'damage', {attacker: mew,
    defender: {...diglett, evs: {...zero, hp: 104}}, move: 'Body Press', field: {}});
  assert.deepEqual(exactSurvival.data.ko.ohko, {numerator: 0, denominator: 1});
  const previousSurvival = await run(client, 'damage', {attacker: mew,
    defender: {...diglett, evs: {...zero, hp: 100}}, move: 'Body Press', field: {}});
  assert.deepEqual(previousSurvival.data.ko.ohko, {numerator: 1, denominator: 16});
  const hazard = await run(client, 'ev_benchmark', {attacker: {...attacker, evs: {...zero, atk: 68}},
    defender: {...mew, item: 'Leftovers', health: 85}, move: 'Tackle', field: {defenderSide: {isSR: true}},
    target: 'two_hit_ko', stat: 'atk'});
  assert.equal(hazard.data.outcome, 'met');
  assert.equal(hazard.data.minimumEV, 68);
  const unresolved = await run(client, 'ev_benchmark', {...battle, target: 'ohko', stat: 'atk', move: 'Double Slap'});
  assert.equal(unresolved.status, 'unresolved');
  assert.equal(unresolved.data.outcome, 'unresolved');
});

test('full profile exposes canonical module tools and agrees with the core gateway', async t => {
  const core = await connect(t);
  const full = await connect(t, {profile: 'full'});
  const {tools: fullTools} = await full.listTools();
  const {tools: coreTools} = await core.listTools();
  for (const name of ['damage', 'speed', 'ev_benchmark']) {
    assert.equal(coreTools.some(tool => tool.name === name), false);
    const tool = fullTools.find(tool => tool.name === name);
    assert.ok(tool, name);
    for (const branch of tool.inputSchema.anyOf ?? tool.inputSchema.oneOf ?? [tool.inputSchema]) {
      assert.equal(branch.additionalProperties, false, name);
    }
    assert.equal((await full.callTool({name, arguments: {unexpected: true}})).isError, true, name);
    assert.equal((await core.callTool({name: 'poke_module', arguments: {action: 'call', name, args: {unexpected: true}}})).isError, true, name);
  }
  for (const [name, args] of [
    ['damage', {...battle, move: 'x'.repeat(101)}],
    ['damage', {...battle, defender: {...mew, health: 10001}}],
    ['damage', {...battle, attacker: {...mew, boosts: {atk: 7}}}],
    ['damage', {...battle, attacker: {...mew, evs: {...zero, atk: 10001}}}],
    ['damage', {...battle, attacker: {...mew, evs: {...zero, extra: 0}}}],
    ['damage', {...battle, field: {unexpected: true}}],
    ['speed', {attacker: mew, defender: mew, field: {unexpected: true}}],
    ['ev_benchmark', {...battle, target: 'ohko', stat: 'atk', maxEV: 253}],
  ]) {
    assert.equal((await full.callTool({name, arguments: args})).isError, true, name);
    assert.equal((await core.callTool({name: 'poke_module', arguments: {action: 'call', name, args}})).isError, true, name);
  }
  for (const [name, args] of [['damage', battle], ['speed', {attacker: mew, defender: mew, attackerMove: 'Tackle', defenderMove: 'Tackle', field: {}}],
    ['ev_benchmark', {...battle, target: 'ohko', stat: 'atk'}]]) {
    const described = await call(core, 'poke_module', {action: 'describe', name});
    assert.deepEqual(described.data.tool, fullTools.find(tool => tool.name === name));
    assert.deepEqual(await call(full, name, args), await run(core, name, args));
  }
});
