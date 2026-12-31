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
  assert.equal(altered.data.claims[0].certified, false);
  assert.equal(altered.data.claims[0].evidence.pokeBenchEvidence, null);
});

test('declared bench switches preserve each member and reject contradictory history', async t => {
  const client = await connect(t, {profile: 'full'});
  const {input} = cases.find(row => row.id === 'gen9ou-reentry');
  const side = 'defender';
  const bench = {combatant: input.attacker, history: input.context.attacker};
  const context = {...input.context, defender: {...input.context.defender, bench: [bench]},
    horizon: [{event: 'exit', side}, {event: 'entry', side, memberIndex: 1}, {event: 'exit', side}, {event: 'entry', side, memberIndex: 0}]};
  const full = await call(client, 'damage', {...input, context});
  assert.equal(full.status, 'ok');
  assert.deepEqual(full.data.branches[0].state.defender.team.map(mon => [mon.hp, mon.active]), [[169, true], [299, false]]);
  bench.history = {...bench.history, item: {state: 'held', name: 'Leftovers'}};
  const conflict = await call(client, 'damage', {...input, context});
  assert.equal(conflict.status, 'unresolved');
  assert.equal(conflict.data.claims[0].reasons[0].code, 'conflicting_context');
});

test('PB13: Gen 9 event claims match independent cases through the full tools and gateway', async t => {
  verifyReferences();
  const full = await connect(t, {profile: 'full'});
  const core = await connect(t);
  for (const row of cases) {
    const [direct, gateway] = await Promise.all([call(full, row.tool, row.input),
      core.callTool({name: 'poke_module', arguments: {action: 'call', name: row.tool, args: row.input}})]);
    assert.deepEqual(direct, gateway.structuredContent, row.id);
    checkCase(row, direct);
  }
});
