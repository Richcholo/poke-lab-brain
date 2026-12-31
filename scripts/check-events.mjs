import assert from 'node:assert/strict';
import {hash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {cases, sources} from '../benchmarks/event-reference.mjs';
import {benchmarkSchema, damageSchema, speedSchema} from '../dist/calculation.js';

const root = new URL('../', import.meta.url);
export function verifyReferences(champions) {
  if (champions) {
    const text = readFileSync(new URL('benchmarks/champions-reference.mjs', root), 'utf8');
    assert.equal(hash('sha256', text.replaceAll('\r\n', '\n')), '1060ba4f80433b4d63160265ea4b4d759bc23151079bf5018eae987ac4686cb6', 'Unreviewed Champions reference');
    assert.equal(hash('sha256', JSON.stringify(champions.cases)), 'fe8c8910435cba3b0b889540f0d1e6e3f49f646dce96ae20c94d312afe569fa3', 'Changed Champions cases');
    for (const {file, sha256} of champions.sources) assert.equal(hash('sha256', readFileSync(new URL(file, root))), sha256, file);
  }
  const text = readFileSync(new URL('benchmarks/event-reference.mjs', root), 'utf8');
  const digest = hash('sha256', text.replaceAll('\r\n', '\n'));
  assert.equal(digest, '6d2d84a1c851d56e55facef3178b6b24c24a4acbf8e9163e3e9ffd83bfb9beda', 'Unreviewed event reference');
  assert.equal(hash('sha256', JSON.stringify(cases)), 'ebb458ab0b80f550cd4bfc503293af7d864df0e7c485b41f21cd304781067cd4', 'Changed mandatory cases');
  for (const {file, sha256} of sources) assert.equal(hash('sha256', readFileSync(new URL(file, root))), sha256, file);
  return digest;
}

export function checkCase({id, tool, format, input, expected}, {status, data: output}) {
  const {claims, calc_breakdown, ...result} = output;
  assert.equal(claims.length, 1, id);
  const [claim] = claims;
  assert.equal(status, claim.certified ? 'ok' : 'unresolved', id);
  assert.deepEqual(claim.reasons.map(reason => reason.code), claim.certified ? [] : ['missing_evidence'], id);
  const data = tool === 'ev_benchmark' && !claim.certified ? result.candidate : result;
  assert.equal(claim.status, expected.status, id);
  assert.equal(claim.claim, tool === 'ev_benchmark' ? 'training' : tool, id);
  assert.equal(claim.format, format, id);
  assert.deepEqual(claim.horizon, input.context.horizon, id);
  const schema = {damage: damageSchema, speed: speedSchema, ev_benchmark: benchmarkSchema}[tool];
  assert.deepEqual(claim.state, schema.parse(input), id);
  assert.deepEqual(calc_breakdown.inputs, claim.state, id);
  for (const pin of ['profileIdentity', 'adapterIdentity', 'fixtureIdentity']) assert.match(claim.evidence[pin], /^[a-f0-9]{64}$/, id);
  const {rolls, secondRolls, attacker, defender, field, status: verdict, ...metrics} = expected;
  assert.deepEqual(data.rolls, rolls, id);
  if (tool !== 'damage') {
    if (tool === 'ev_benchmark') assert.equal(data.outcome, 'met', id);
    assert.partialDeepStrictEqual(data, metrics, id);
    return data;
  }
  assert.equal(!!data.failure, verdict === 'proved_failure', id);
  assert.equal(data.failure, claim.failure, id);
  if (verdict === 'proved_failure') assert.notEqual(data.success, true, id);
  if (!rolls) assert.equal(data.ko, undefined, id);
  const paths = rolls?.flatMap(first => secondRolls ? secondRolls.map(second => [first, second]) : [[first]]) ?? [[]];
  assert.equal(data.enumerated, paths.length, id);
  const weights = Map.groupBy(paths, path => JSON.stringify(path));
  const total = path => path.reduce((sum, hit) => sum + hit, 0);
  const totals = [...new Set(paths.map(total))].sort((a, b) => b - a);
  if (Array.isArray(defender.hp)) assert.equal(totals.length, defender.hp.length, id);
  for (const {damage, probability, state, failure} of data.branches) {
    assert.equal(failure, data.failure, id);
    const key = JSON.stringify(damage);
    const count = weights.get(key)?.length;
    assert.ok(count && weights.delete(key), id);
    const {numerator, denominator} = probability;
    assert.ok(Number.isSafeInteger(numerator) && numerator > 0 && Number.isSafeInteger(denominator) && denominator > 0, id);
    assert.equal(BigInt(numerator) * BigInt(paths.length), BigInt(denominator) * BigInt(count), id);
    const hp = Array.isArray(defender.hp) ? defender.hp[totals.indexOf(total(damage))] : defender.hp;
    assert.partialDeepStrictEqual(state, {attacker, defender: {...defender, hp}, field: field ?? input.field}, id);
    if (attacker.activations) assert.deepEqual(state.attacker.activations, attacker.activations, id);
  }
  assert.equal(weights.size, 0, id);
  return data;
}
