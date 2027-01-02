import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {benchmarkSchema, damageSchema, speedSchema, eventOutcome} from '../dist/calculation.js';
import {engineProfiles, claimIdentity} from '../dist/engine-profiles.js';
import {cases} from '../benchmarks/event-reference.mjs';
import * as champions from '../benchmarks/champions-reference.mjs';
import {checkCase, verifyReferences} from './check-events.mjs';

assert.deepEqual(process.argv.slice(2), ['--write'], 'Build first, then explicitly use --write to refresh literal-case evidence.');
verifyReferences(champions);
const pins = await engineProfiles();
const evidence = {};
for (const row of [...cases, ...champions.cases]) {
  const profile = pins.profiles.find(profile => profile.id === row.format);
  assert.ok(profile.available, row.id);
  const state = {damage: damageSchema, speed: speedSchema, ev_benchmark: benchmarkSchema}[row.tool].parse(row.input);
  const outcome = eventOutcome(state);
  const claim = row.tool === 'ev_benchmark' ? 'training' : row.tool;
  const status = outcome.failure ? 'proved_failure' : 'exact';
  const output = {status: 'unresolved', data: {
    ...(row.tool === 'ev_benchmark' ? {candidate: outcome} : outcome),
    claims: [{claim, state, status, certified: false, format: row.format, horizon: state.context.horizon,
      failure: outcome.failure, reasons: [{code: 'missing_evidence'}],
      evidence: {profileIdentity: profile.identity, adapterIdentity: pins.adapter.identity, fixtureIdentity: profile.fixtureIdentity}}],
    calc_breakdown: {inputs: state}}};
  checkCase(row, JSON.parse(JSON.stringify(output)));
  const proof = evidence[row.format] ??= {profileIdentity: profile.identity, scopes: {}};
  proof.scopes[row.id] = claimIdentity(profile.identity, claim, state, status, outcome);
}
await writeFile(new URL('../benchmarks/event-evidence.json', import.meta.url), JSON.stringify(evidence, null, 2) + '\n');
const path = new URL('../benchmarks/engine-pins.json', import.meta.url);
const frozen = JSON.parse(await readFile(path, 'utf8'));
for (const format of ['gen9championsou', 'gen9championsnationaldex']) {
  frozen.profiles[format].evidence = createHash('sha256').update(JSON.stringify(evidence[format])).digest('hex');
}
await writeFile(path, JSON.stringify(frozen, null, 2) + '\n');
console.log(JSON.stringify({literalCasesChecked: cases.length + champions.cases.length,
  note: 'Only existing independent literal cases were refreshed. Run npm run verify for public tool and PokeBench validation.'}));
