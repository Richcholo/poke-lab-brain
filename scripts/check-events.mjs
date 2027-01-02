import assert from 'node:assert/strict';
import {hash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {cases, sources} from '../benchmarks/event-reference.mjs';
import {benchmarkSchema, damageSchema, speedSchema} from '../dist/calculation.js';

const root = new URL('../', import.meta.url);
function verifyReference(name, {cases, sources}, digest, caseDigest) {
  const text = readFileSync(new URL('benchmarks/' + name, root), 'utf8');
  assert.equal(hash('sha256', text.replaceAll('\r\n', '\n')), digest, 'Unreviewed reference: ' + name);
  assert.equal(hash('sha256', JSON.stringify(cases)), caseDigest, 'Changed mandatory cases: ' + name);
  for (const {file, sha256} of sources) assert.equal(hash('sha256', readFileSync(new URL(file, root))), sha256, file);
  return digest;
}
export function verifyReferences(champions) {
  if (champions) verifyReference('champions-reference.mjs', champions,
    '5f65125985a0681d7cc7950a304a60766dd44da49ea38b2fa3db57fb3f64c883', 'b7c9ee594776b4ecee881b9baf8e0257d1778d6ac3702288b5109b565bc69553');
  return verifyReference('event-reference.mjs', {cases, sources},
    '4bd9b3253faed9c146bed555aa7d05d816953634544fe18ab9987fcb5b31d360', 'e0da523f263153710d8236dcc87118dd6d9b19a52e5cc617715dd6ce344d933b');
}

export function checkCase({id, tool, format, input, expected}, {status, data: output}) {
  const {claims, calc_breakdown, ...result} = output;
  assert.equal(claims.length, 1, id);
  const [claim] = claims;
  assert.equal(status, claim.certified ? 'ok' : 'unresolved', id);
  assert.deepEqual(claim.reasons.map(reason => reason.code), claim.certified ? [] : ['missing_evidence'], id);
  const data = tool === 'ev_benchmark' && !claim.certified ? result.candidate : result;
  if (tool === 'damage') assert.equal(data.failure, claim.failure, id);
  assert.equal(claim.status, expected.status, id);
  assert.equal(claim.claim, tool === 'ev_benchmark' ? 'training' : tool, id);
  assert.equal(claim.format, format, id);
  assert.deepEqual(claim.horizon, input.context.horizon, id);
  const schema = {damage: damageSchema, speed: speedSchema, ev_benchmark: benchmarkSchema}[tool];
  assert.deepEqual(claim.state, schema.parse(input), id);
  assert.deepEqual(calc_breakdown.inputs, claim.state, id);
  for (const pin of ['profileIdentity', 'adapterIdentity', 'fixtureIdentity']) assert.match(claim.evidence[pin], /^[a-f0-9]{64}$/, id);
  if (tool !== 'damage') {
    const {status, evaluation, ...metrics} = expected;
    if (tool === 'ev_benchmark') {
      assert.equal(data.outcome, 'met', id);
      assert.ok(evaluation, id + ': missing independent training evaluation');
      if (input.target === 'outspeed') assert.deepEqual(data.evaluation, evaluation, id);
      else checkDamageResult(id, input, evaluation, data.evaluation);
      const role = input.target.startsWith('survive') ? 'defender' : 'attacker';
      const key = 'minimumStatPoints' in expected ? 'statPoints' : 'evs';
      assert.deepEqual(data.spread, {...input[role][key], [input.stat]: expected.minimumStatPoints ?? expected.minimumEV}, id);
    }
    assert.partialDeepStrictEqual(data, metrics, id);
    return data;
  }
  checkDamageResult(id, input, expected, data);
  return data;
}

function checkDamageResult(id, input, expected, data) {
  const {rolls, secondRolls, attacker, defender, field, completeState, knockoutBy, status: verdict} = expected;
  assert.deepEqual(data.rolls, rolls, id);
  assert.equal(!!data.failure, verdict === 'proved_failure', id);
  if (verdict === 'proved_failure') assert.notEqual(data.success, true, id);
  if (!rolls) assert.equal(data.ko, undefined, id);
  const paths = rolls?.flatMap(first => secondRolls ? secondRolls.map(second => [first, second]) : [[first]]) ?? [[]];
  assert.equal(data.enumerated, paths.length, id);
  const weights = Map.groupBy(paths, path => JSON.stringify(path));
  const total = path => path.reduce((sum, hit) => sum + hit, 0);
  const totals = [...new Set(paths.map(total))].sort((a, b) => b - a);
  if (Array.isArray(defender.hp)) assert.equal(totals.length, defender.hp.length, id);
  for (const {damage, probability, state, failure, knockoutBy: actualKnockout} of data.branches) {
    assert.equal(failure, data.failure, id);
    assert.equal(actualKnockout, knockoutBy, id + ': knockout attribution');
    const key = JSON.stringify(damage);
    const count = weights.get(key)?.length;
    assert.ok(count && weights.delete(key), id);
    const {numerator, denominator} = probability;
    assert.ok(Number.isSafeInteger(numerator) && numerator > 0 && Number.isSafeInteger(denominator) && denominator > 0, id);
    assert.equal(BigInt(numerator) * BigInt(paths.length), BigInt(denominator) * BigInt(count), id);
    const index = totals.indexOf(total(damage));
    const hp = Array.isArray(defender.hp) ? defender.hp[index] : defender.hp;
    const next = {attacker, defender: {...defender, hp}, field: field ?? input.field};
    if (Array.isArray(defender.completed?.healing)) next.defender.completed = {...defender.completed, healing: defender.completed.healing[index]};
    if (completeState) assert.deepEqual(state, next, id);
    else assert.partialDeepStrictEqual(state, next, id);
    if (attacker.activations) assert.deepEqual(state.attacker.activations, attacker.activations, id);
  }
  assert.equal(weights.size, 0, id);
}
