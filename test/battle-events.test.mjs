import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cases} from '../benchmarks/event-reference.mjs';
import {checkCase, verifyReferences} from '../scripts/check-events.mjs';
import {call, connect} from './client.mjs';

test('explicit single-hit evidence preserves every weighted roll and both combatants', async t => {
  const client = await connect(t, {profile: 'full'});
  const {input, expected} = cases.find(row => row.id === 'gen9ou-tackle');
  const {data, status} = await call(client, 'damage', input);
  assert.equal(status, 'ok');
  assert.deepEqual(data.rolls, expected.rolls);
  assert.equal(data.claims[0].status, 'exact');
  assert.equal(data.branches.length, 7);
  assert.equal(data.claims[0].certified, true);
  assert.deepEqual(data.claims[0].evidence.independentCases, ['gen9ou-tackle']);
  const invented = structuredClone({data, status});
  invented.data.branches[0].knockoutBy = 'attacker';
  assert.throws(() => checkCase(cases.find(row => row.id === 'gen9ou-tackle'), invented), /knockout attribution/);
  for (const branch of data.branches) {
    const hits = expected.rolls.filter(roll => roll === branch.damage[0]).length;
    assert.equal(branch.probability.numerator * 16, hits * branch.probability.denominator);
    assert.equal(branch.state.attacker.hp, 341);
    assert.equal(branch.state.defender.hp, 341 - branch.damage[0]);
  }
});

test('partial damage cannot establish a two-hit minimum, and a stale horizon cannot inherit proof', async t => {
  const client = await connect(t, {profile: 'full'});
  const {input, expected} = cases.find(row => row.id === 'gen9ou-tackle');
  const repeated = {...input, context: {...input.context, maxBranches: 16, horizon: [...input.context.horizon, ...input.context.horizon]}};
  const {data} = await call(client, 'damage', repeated);
  assert.deepEqual(data.rolls, expected.rolls);
  assert.deepEqual(data.claims.map(claim => claim.status), ['exact', 'unresolved']);
  assert.equal(data.claims[1].reasons[0].code, 'budget_limit');
  const threshold = await call(client, 'ev_benchmark', {...repeated, target: 'two_hit_ko', stat: 'atk'});
  assert.equal(threshold.data.outcome, 'unresolved');
  assert.equal(threshold.data.minimumEV, undefined);
  const altered = await call(client, 'damage', {...input, attacker: {...input.attacker, health: 10}});
  assert.equal(altered.status, 'unresolved');
  assert.deepEqual(altered.data.rolls, expected.rolls);
  assert.equal(altered.data.claims[0].reasons[0].code, 'missing_evidence');
  assert.equal(altered.data.claims[0].certified, false);
  assert.equal(altered.data.claims[0].evidence.pokeBenchEvidence, null);
});

test('training literal checks reject altered nested probabilities, states and KO attribution', async t => {
  const client = await connect(t, {profile: 'full'});
  for (const id of ['gen9ou-ohko', 'gen9ou-two-hit-ko', 'gen9ou-outspeed']) {
    const row = cases.find(row => row.id === id);
    const output = await call(client, row.tool, row.input);
    checkCase(row, output);
    if (row.input.target === 'outspeed') {
      const changed = structuredClone(output);
      changed.data.evaluation.attackerSpeed = 999;
      assert.throws(() => checkCase(row, changed));
      continue;
    }
    for (const alter of [
      branch => { branch.probability = {numerator: 9, denominator: 7}; },
      branch => { branch.state.defender.hp = 99999; },
      branch => { branch.knockoutBy = 'defender'; },
    ]) {
      const changed = structuredClone(output);
      alter(changed.data.evaluation.branches[0]);
      assert.throws(() => checkCase(row, changed));
    }
    const previous = await call(client, row.tool, {...row.input, maxEV: row.expected.minimumEV - 1});
    assert.equal(previous.data.candidate?.outcome ?? previous.data.outcome, 'unreachable');
  }
});

test('declared bench switches preserve each member and reject contradictory history', async t => {
  const client = await connect(t, {profile: 'full'});
  const {input} = cases.find(row => row.id === 'gen9ou-reentry');
  const side = 'defender';
  const bench = {combatant: input.attacker, history: input.context.attacker};
  const context = {...input.context, defender: {...input.context.defender, bench: [bench]},
    horizon: [{event: 'exit', side}, {event: 'entry', side, memberIndex: 1}, {event: 'exit', side}, {event: 'entry', side, memberIndex: 0}]};
  const full = await call(client, 'damage', {...input, context});
  assert.equal(full.status, 'unresolved');
  assert.equal(full.data.claims[0].reasons[0].code, 'missing_evidence');
  assert.deepEqual(full.data.branches[0].state.defender.team.map(mon => [mon.hp, mon.active]), [[169, true], [299, false]]);
  bench.history = {...bench.history, item: {state: 'held', name: 'Leftovers'}};
  const conflict = await call(client, 'damage', {...input, context});
  assert.equal(conflict.status, 'unresolved');
  assert.equal(conflict.data.claims[0].reasons[0].code, 'conflicting_context');
});

test('a single side resource cannot activate two teammates', async t => {
  const client = await connect(t, {profile: 'full'});
  const {input} = cases.find(row => row.id === 'gen9ou-tackle');
  const attacker = {...input.attacker, teraType: 'Normal', teraActive: true};
  const history = {...input.context.attacker, activations: ['tera'], resources: {tera: 'spent'}};
  const context = {...input.context, attacker: {...history, bench: [{combatant: attacker, history}]}};
  const result = await call(client, 'damage', {...input, attacker, context});
  assert.equal(result.data.claims[0].reasons[0]?.code, 'conflicting_context');
  assert.equal(result.data.branches, undefined);
});

test('residual history records healing before poison damage, including the last tick', async t => {
  const client = await connect(t, {profile: 'full'});
  const {input} = cases.find(row => row.id === 'gen9ou-leftovers');
  for (const [health, hp] of [[100, 79], [10, 0]]) {
    const {data} = await call(client, 'damage', {...input, defender: {...input.defender, health, status: 'psn'},
      context: {...input.context, horizon: [{event: 'residual'}]}});
    const {defender} = data.branches[0].state;
    assert.equal(defender.hp, hp);
    assert.deepEqual(defender.completed, {healing: 21, residualTicks: 1});
  }
});

test('a later poison knockout cannot qualify as a guaranteed OHKO', async t => {
  const client = await connect(t, {profile: 'full'});
  const {input} = cases.find(row => row.id === 'gen9ou-ohko');
  const {data} = await call(client, 'ev_benchmark', {...input, maxEV: 0, defender: {...input.defender, health: 50, status: 'psn'},
    context: {...input.context, horizon: [...input.context.horizon, {event: 'residual'}]}});
  assert.equal(data.minimumEV, undefined);
  assert.notEqual(data.outcome, 'met');
});

test('unresolved later events keep the longest supported prefix and its resulting state', async t => {
  const client = await connect(t, {profile: 'full'});
  const {input, expected} = cases.find(row => row.id === 'gen9ou-leftovers');
  const {horizon, defender} = input.context;
  const bench = [{combatant: {...input.attacker, species: 'Pikachu', ability: 'Static'}, history: input.context.attacker}];
  for (const context of [
    {...input.context, maxBranches: 16, horizon: [...horizon, horizon[0]]},
    {...input.context, defender: {...defender, bench}, horizon: [...horizon, {event: 'exit', side: 'defender'},
      {event: 'entry', side: 'defender', memberIndex: 1}]},
  ]) {
    const {data} = await call(client, 'damage', {...input, context});
    assert.deepEqual(data.claims.map(claim => claim.status), ['exact', 'unresolved']);
    assert.deepEqual(data.claims[0].horizon, context.horizon.slice(0, -1));
    assert.deepEqual(data.rolls, expected.rolls);
    assert.equal(data.branches[0].state.defender.completed.healing, 21);
  }
  const {input: recovery} = cases.find(row => row.id === 'gen9ou-reentry');
  const unsupported = {event: 'action', side: 'attacker', move: 'Pound'};
  const {data} = await call(client, 'damage', {...recovery, move: 'Pound', context: {...recovery.context,
    horizon: [...recovery.context.horizon, unsupported]}});
  assert.deepEqual(data.claims[0].horizon, recovery.context.horizon);
  assert.equal(data.branches[0].state.defender.hp, 169);
});

test('a blocked move does not erase the next residual event', async t => {
  const client = await connect(t, {profile: 'full'});
  const {input} = cases.find(row => row.id === 'gen9ou-gold-blocks');
  const {data} = await call(client, 'damage', {...input, attacker: {...input.attacker, status: 'psn'},
    context: {...input.context, horizon: [...input.context.horizon, {event: 'residual'}]}});
  assert.equal(data.claims[0].status, 'proved_failure');
  assert.equal(data.branches[0].state.attacker.hp, 299);
  assert.equal(data.branches[0].state.attacker.completed.residualTicks, 1);
});

test('the event referee rejects altered conditioning, failed branches, and incomplete enumeration', async t => {
  const client = await connect(t, {profile: 'full'});
  const row = cases.find(row => row.id === 'gen9ou-tackle');
  const output = await call(client, row.tool, row.input);
  checkCase(row, output);
  for (const alter of [data => data.claims[0].state.isCrit = true, data => data.branches[0].failure = 'blocked',
    data => data.enumerated--, data => data.branches[0].probability.numerator++,
    data => data.branches[0].probability.denominator = null, data => data.branches.pop(),
    data => data.branches[0].state.defender.boosts.def++, data => data.branches[0].state.attacker.activations.push('mega')]) {
    const changed = structuredClone(output);
    alter(changed.data);
    assert.throws(() => checkCase(row, changed), assert.AssertionError);
  }
});

test('the event referee rejects altered recovery history and activity', async t => {
  const client = await connect(t, {profile: 'full'});
  for (const id of ['gen9ou-exit', 'gen9ou-reentry-twice', 'gen9nationaldex-exit-cap']) {
    const row = cases.find(row => row.id === id);
    const output = await call(client, row.tool, row.input);
    checkCase(row, output);
    for (const alter of [state => state.defender.completed.healing++, state => state.defender.active = !state.defender.active]) {
      const changed = structuredClone(output);
      alter(changed.data.branches[0].state);
      assert.throws(() => checkCase(row, changed), assert.AssertionError);
    }
  }
});

test('switching keeps activation on its user and expenditure on its side', async t => {
  const client = await connect(t, {profile: 'full'});
  const {input} = cases.find(row => row.id === 'gen9ou-tera');
  const bench = [{combatant: input.defender, history: input.context.defender}];
  const context = {...input.context, attacker: {...input.context.attacker, bench}, horizon: [...input.context.horizon,
    {event: 'exit', side: 'attacker'}, {event: 'entry', side: 'attacker', memberIndex: 1}]};
  const {data} = await call(client, 'damage', {...input, context});
  const {attacker} = data.branches[0].state;
  assert.equal(attacker.resources.tera, 'spent');
  assert.deepEqual(attacker.activations, []);
  assert.deepEqual(attacker.team.map(member => member.activations), [['tera'], []]);
});

test('PB13: Gen 9 event claims match independent cases through the full tools and gateway', async t => {
  verifyReferences();
  const full = await connect(t, {profile: 'full'});
  const core = await connect(t);
  for (const row of cases) {
    const [direct, gateway] = await Promise.all([call(full, row.tool, row.input),
      core.callTool({name: 'poke_module', arguments: {action: 'call', name: row.tool, args: row.tool === 'ev_benchmark' ? {...row.input, maxEV: 252} : row.input}})]);
    assert.deepEqual(direct, gateway.structuredContent, row.id);
    checkCase(row, direct);
  }
});
