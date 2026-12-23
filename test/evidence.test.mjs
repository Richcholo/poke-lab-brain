import {test} from 'node:test';
import assert from 'node:assert/strict';
import {connect, call, expandEvidence} from './client.mjs';
import {pikachu, blastoise} from './fixtures/evaluation/manual-spec-examples.mjs';

test('MCP audit retains complete referenced evidence beneath the response cap', async t => {
  const client = await connect(t);
  const args = {roster: Array(6).fill(pikachu), opponent: Array(6).fill({...blastoise, moves: ['Surf']}), detail: 'full'};
  const output = await call(client, 'audit_team', args);
  const {evidenceTable, profiles} = output.data;
  assert.ok(Object.keys(evidenceTable).length > 0);
  const expanded = expandEvidence(profiles, evidenceTable);
  assert.equal(expanded[0].rows.length, 30);
  const entry = expanded[0].rows[0].evidence.find(value => value.memberIndex === 0).evidence[0];
  assert.equal(entry.calculation.data.entry.startingHP, 211);
  assert.equal(entry.calculation.data.calc_breakdown.exactness, 'exact');
  assert.ok(Buffer.byteLength(JSON.stringify(output)) < 2_000_000);
  assert.deepEqual(await call(client, 'audit_team', args), output);
});

test('large repeated numeric arrays are interned losslessly', async () => {
  const {evidenceResult} = await import('../dist/evidence.js');
  const rolls = Array.from({length: 256}, () => 0);
  const original = {profiles: [{rows: [{evidence: [{rolls}, {rolls}, {rolls: rolls.map((_, index) => index)}]}]}]};
  const output = evidenceResult(original, []);
  const {evidenceTable, ...compact} = output.data;
  assert.deepEqual(expandEvidence(compact, evidenceTable), original);
  const values = Object.values(evidenceTable);
  assert.ok(values.some(value => Array.isArray(value) && value.length === 256 && value.every(entry => entry === 0)));
  assert.ok(JSON.stringify(output).length < JSON.stringify(original).length);
  assert.deepEqual(evidenceResult(original, []), output);
});

test('wire evidence decoder rejects dangling or cyclic references', () => {
  assert.throws(() => expandEvidence({evidenceRef: 'missing'}, {}), /Invalid/);
  assert.throws(() => expandEvidence({evidenceRef: 'a'}, {a: {evidenceRef: 'a'}}), /cyclic/);
  assert.throws(() => expandEvidence({evidenceRef: 'a', extra: true}, {a: {}}), /Invalid/);
});
