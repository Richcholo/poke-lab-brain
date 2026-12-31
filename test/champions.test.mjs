import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cases} from '../benchmarks/champions-reference.mjs';
import {checkCase} from '../scripts/check-events.mjs';
import {call, connect} from './client.mjs';

test('unproved levels, missing set data and EV inputs cannot inherit Champions evidence', async t => {
  const client = await connect(t, {profile: 'full'});
  const {input} = cases.find(row => row.id === 'gen9championsnationaldex-earthquake');
  for (const change of [{level: 80}, {gender: undefined}, {evs: input.attacker.statPoints},
    {statPoints: {...input.attacker.statPoints, spe: 33}}, {health: 302}]) {
    const response = await call(client, 'damage', {...input, attacker: {...input.attacker, ...change}});
    assert.equal(response.status, 'unresolved');
    assert.equal(response.data.rolls, undefined);
    assert.equal(response.data.claims[0].certified, false);
  }
  const benchmark = cases.find(row => row.id === 'gen9championsou-outspeed');
  const capped = await call(client, benchmark.tool, {...benchmark.input, maxEV: 32});
  assert.equal(capped.data.outcome, 'unresolved');
  assert.equal(capped.data.minimumStatPoints, undefined);
});

for (const [format, rows] of Map.groupBy(cases, row => row.format)) {
  const benchmark = format === 'gen9championsou' ? 'PB14' : 'PB15';
  test(benchmark + ': ' + format + ' independently matches pinned rolls, stats and transitions', async t => {
    const full = await connect(t, {profile: 'full'});
    const core = await connect(t);
    for (const row of rows) {
      const direct = await call(full, row.tool, row.input);
      const gateway = await core.callTool({name: 'poke_module', arguments: {action: 'call', name: row.tool, args: row.input}});
      assert.deepEqual(direct, gateway.structuredContent, row.id);
      checkCase(row, direct);
      if (row.tool === 'ev_benchmark') {
        assert.equal(direct.data.unit, 'stat point');
        assert.equal(direct.data.minimumEV, undefined);
        assert.equal(direct.data.evaluations, 33);
      }
      const claim = direct.data.claims.at(-1);
      assert.equal(claim.evidence.pokeBenchEvidence?.benchmark, benchmark);
      assert.deepEqual(claim.evidence.independentCases, [row.id]);
    }
  });
}
