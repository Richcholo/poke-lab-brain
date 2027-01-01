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
    'd95f71011ac9511728abdd2f83f94b844cd27d9351c4f3fb54e8fcc24d58c6db', '76c4dcc59bf0e3074f95078357c24383c7ceff34847d5598e70c3e958b48899f');
  return verifyReference('event-reference.mjs', {cases, sources},
    '99581bb7f7ff7e0f899439ca65656d79e8f107075efe3e902794766e58e4d460', '28ac7b5e58ed81d3004932c774d73d8341cfb8734ead12265617ff3fa5c32c96');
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
  const {rolls, secondRolls, attacker, defender, field, completeState, status: verdict, ...metrics} = expected;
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
    const index = totals.indexOf(total(damage));
    const hp = Array.isArray(defender.hp) ? defender.hp[index] : defender.hp;
    const next = {attacker, defender: {...defender, hp}, field: field ?? input.field};
    if (Array.isArray(defender.completed?.healing)) next.defender.completed = {...defender.completed, healing: defender.completed.healing[index]};
    if (completeState) assert.deepEqual(state, next, id);
    else assert.partialDeepStrictEqual(state, next, id);
    if (attacker.activations) assert.deepEqual(state.attacker.activations, attacker.activations, id);
  }
  assert.equal(weights.size, 0, id);
  return data;
}
