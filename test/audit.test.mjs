import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {connect, call, expandEvidence} from './client.mjs';
import {pikachu, blastoise, source, attribution, profiles, trainer} from './fixtures/evaluation/manual-spec-examples.mjs';

const roster = Array(6).fill(pikachu);
async function workspace(t, records) {
  const root = await mkdtemp(join(tmpdir(), 'poke-evaluation-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  if (records) await index(root, records);
  return {root, client: await connect(t, {root})};
}
async function index(root, records) {
  await writeFile(join(root, 'manifest.json'), JSON.stringify({schemaVersion: 1, attribution, records}));
  const output = spawnSync(process.execPath, ['dist/knowledge.js', '--input', 'manifest.json'], {env: {...process.env, POKE_LAB_ROOT: root}, encoding: 'utf8'});
  assert.equal(output.status, 0, output.stderr);
}
async function audit(client, args = {}) {
  const result = await call(client, 'audit_team', {roster, detail: 'full', ...args});
  return {...result, data: {...result.data, profiles: expandEvidence(result.data.profiles, result.data.evidenceTable)}};
}

test('PB07 separate OU/NatDex fixture profiles keep independent deterministic top-five rankings', async t => {
  const {root, client} = await workspace(t, profiles);
  const first = await audit(client);
  const second = await audit(client);
  assert.equal(first.data.contextId, second.data.contextId);
  assert.deepEqual(first.data.profiles, second.data.profiles);
  assert.deepEqual(first.data.profiles.map(profile => profile.id), ['gen9ou', 'gen9nationaldex']);
  assert.deepEqual(first.data.profiles.map(profile => profile.bottlenecks.map(item => item.id)), [
    ['ou-a', 'ou-b', 'ou-c', 'ou-d', 'ou-e'], ['nd-a', 'nd-b', 'nd-c', 'nd-d', 'nd-e'],
  ]);
  for (const profile of first.data.profiles) {
    assert.equal(profile.rows.length, 6);
    assert.ok(profile.rows.every(row => row.verdict === 'exposed'));
    assert.ok(profile.bottlenecks.every(item => item.evidence.length > 0));
  }
  const scoped = await audit(client, {scope: {format: 'gen9ou'}});
  assert.deepEqual(scoped.data.profiles.map(profile => profile.id), ['gen9ou']);
  const changed = structuredClone(profiles);
  changed[0].source.snapshot = 'manual-gen9ou-v2';
  await index(root, changed);
  assert.notEqual((await audit(client)).data.contextId, first.data.contextId);
});

test('PB08 explicit repeated-entry fixture exposes depletion with exact ordered evidence', async t => {
  const {client} = await workspace(t);
  const result = await audit(client, {opponent: [{...blastoise, moves: ['Surf']}]});
  const profile = result.data.profiles[0];
  assert.equal(profile.id, 'opponent');
  const repeated = profile.rows.find(row => row.scenarioId === 'move-1-repeated');
  assert.equal(repeated.verdict, 'exposed');
  const first = profile.rows.find(row => row.scenarioId === 'move-1-switch');
  assert.equal(first.verdict, 'conditional');
  const calculation = repeated.evidence.find(item => item.memberIndex === 0).evidence.find(item => item.kind === 'entry').calculation;
  assert.equal(calculation.data.calc_breakdown.exactness, 'exact');
  assert.equal(calculation.data.entry.startingHP, 211);
  assert.deepEqual([Math.min(...calculation.data.rolls), Math.max(...calculation.data.rolls)], [160, 190]);
  assert.ok(repeated.evidence.find(item => item.memberIndex === 0).evidence.some(item => item.kind === 'repeated-entry'));
  const hazards = profile.rows.find(row => row.scenarioId === 'move-1-hazards');
  assert.equal(hazards.verdict, 'exposed');
  const hazardEntry = hazards.evidence.find(item => item.memberIndex === 0).evidence.find(item => item.kind === 'entry').calculation;
  assert.equal(hazardEntry.data.calc_breakdown.exactness, 'exact');
  // Pinned 211-HP Pikachu: neutral Stealth Rock and one grounded Spikes layer each remove 26 HP.
  assert.deepEqual(hazardEntry.data.entry, {startingHP: 211, hazardDamage: 52, hpAfterEntry: 159});
  assert.equal(hazardEntry.data.calc_breakdown.inputs.field.defenderSide.isSR, true);
  assert.equal(hazardEntry.data.calc_breakdown.inputs.field.defenderSide.spikes, 1);
  const chip = profile.rows.find(row => row.scenarioId === 'move-1-chip');
  const chipEntry = chip.evidence.find(item => item.memberIndex === 0).evidence.find(item => item.kind === 'chip');
  assert.equal(chipEntry.chipHP, 25);
  assert.deepEqual(chipEntry.calculation.data.entry, {startingHP: 186, hazardDamage: 0, hpAfterEntry: 186});
  assert.equal(result.data.metrics['declared.hazardControl'], 0);
  assert.ok(hazards.evidence[0].teamOptions.every(option => option.role !== 'hazardControl'));
  assert.deepEqual(profile.rows.filter(row => row.scenarioId === 'missing').map(row => row.threatId), ['slot-2', 'slot-3', 'slot-4', 'slot-5', 'slot-6']);
  assert.ok(profile.rows.filter(row => row.scenarioId === 'missing').every(row => row.verdict === 'unknown'));
  const changed = await audit(client, {opponent: [{species: 'Pikachu', moves: ['Thunderbolt']}]});
  assert.notEqual(result.data.contextId, changed.data.contextId);
  assert.ok(changed.data.profiles[0].rows.every(row => row.verdict === 'unknown'));
  const incomplete = changed.data.profiles[0].rows.find(row => row.threatId === 'slot-1').evidence.find(item => item.memberIndex === 0).evidence[0].calculation;
  assert.equal(incomplete.data.calc_breakdown.inputs.attacker.ability, undefined);
  assert.ok(incomplete.data.calc_breakdown.unresolved.includes('attacker.ability: missing'));
});

test('PB09 indexed synthetic trainer replaces defaults and exposes a declared setup line', async t => {
  const {client} = await workspace(t, [...profiles, trainer]);
  const result = await audit(client, {scope: {trainer: 'manual-trainer'}});
  assert.deepEqual(result.data.profiles.map(profile => profile.id), ['trainer-manualtrainer']);
  const profile = result.data.profiles[0];
  const setup = profile.rows.find(row => row.scenarioId === 'move-1-setup-shellsmash');
  assert.equal(setup.verdict, 'exposed');
  assert.deepEqual(setup.evidence[0].scenario.boosts, {atk: 2, def: -1, spa: 2, spd: -1, spe: 2});
  assert.equal(setup.evidence[0].provenance.record.source.snapshot, source.snapshot);
  assert.ok(profile.rows.filter(row => row.threatId !== 'slot-1').every(row => row.verdict === 'unknown'));
});

test('absent reviewed profiles stay individually unavailable, not fabricated production data', async t => {
  const {client} = await workspace(t);
  const result = await audit(client);
  assert.equal(result.status, 'unavailable');
  assert.deepEqual(result.data.profiles.map(profile => [profile.id, profile.rows.length]), [['gen9ou', 0], ['gen9nationaldex', 0]]);
  assert.ok(result.data.profiles.every(profile => profile.unresolved.some(item => item.code === 'PROFILE_UNAVAILABLE')));
  const challenge = await audit(client, {scope: {challenge: true}});
  assert.equal(challenge.status, 'needs_context');
  assert.equal(challenge.data.profiles.length, 0);
});

test('unsupported sets and recovery transitions remain unknown rather than exposed', async t => {
  const {client} = await workspace(t);
  const result = await audit(client, {roster: Array(6).fill({...pikachu, item: 'Leftovers'}), opponent: [blastoise]});
  const repeated = result.data.profiles[0].rows.find(row => row.scenarioId === 'move-1-repeated');
  assert.equal(repeated.verdict, 'unknown');
  assert.ok(repeated.unresolved.some(item => item.code === 'REENTRY_UNRESOLVED'));
});

test('context identity excludes the evaluated roster and missing profiles do not substitute formats', async t => {
  const {client} = await workspace(t, [profiles.find(profile => profile.id === 'ou-a')]);
  const first = await audit(client);
  const second = await audit(client, {roster: Array(6).fill({...pikachu, item: 'Heavy-Duty Boots'})});
  assert.equal(first.data.contextId, second.data.contextId);
  assert.deepEqual(first.data.profiles.map(profile => [profile.id, profile.rows.length]), [['gen9ou', 1], ['gen9nationaldex', 0]]);
  const status = await call(client, 'status');
  assert.deepEqual(status.data.profiles.profiles.map(profile => [profile.format, profile.available]), [['gen9ou', true], ['gen9nationaldex', false]]);
  assert.equal(status.data.profiles.profiles[0].profiles[0].snapshot, 'manual-gen9ou-v1');
});

test('indexed trainer holes retain their slot identities and conflicting scope never falls back', async t => {
  const sparse = {...trainer, data: {roster: [{...blastoise, moves: ['Surf']}, null, {species: 'Pikachu'}]}};
  const {root, client} = await workspace(t, [sparse]);
  const result = await audit(client, {scope: {trainer: 'manual-trainer'}});
  const rows = result.data.profiles[0].rows;
  assert.ok(rows.some(row => row.threatId === 'slot-2' && row.scenarioId === 'missing' && row.verdict === 'unknown'));
  assert.ok(rows.some(row => row.threatId === 'slot-3' && row.scenarioId === 'missing' && row.verdict === 'unknown'));
  await index(root, [{...sparse, format: 'gen9nationaldex'}]);
  const conflict = await audit(client, {scope: {format: 'gen9ou', trainer: 'manual-trainer'}});
  assert.equal(conflict.status, 'needs_context');
  assert.equal(conflict.data.profiles.length, 0);
});

test('summary preserves ranked evidence while full detail retains every deterministic row', async t => {
  const {client} = await workspace(t);
  const opponent = [{...blastoise, moves: ['Surf']}];
  const full = await audit(client, {opponent});
  const summary = await audit(client, {opponent, detail: 'summary'});
  assert.equal(summary.data.contextId, full.data.contextId);
  assert.equal(summary.data.profiles[0].rows, undefined);
  assert.equal(summary.data.profiles[0].rowCount, 10);
  assert.deepEqual(summary.data.profiles[0].bottlenecks, full.data.profiles[0].bottlenecks);
});

function scenarioProfile(scenario) {
  return [{kind: 'profiles', id: 'manual-state', text: attribution, format: 'gen9ou', source: {...source, format: 'gen9ou'},
    data: {id: 'manual-state', format: 'gen9ou', reviewed: true, reviewBasis: attribution,
      scenarios: [{id: 'state', label: 'Synthetic response-state regression', ...scenario}]}}];
}

test('response calculations preserve declared chip and health-threshold transitions', async t => {
  const records = scenarioProfile({field: {}, threat: {...pikachu, level: 1, moves: ['Tackle']}, move: 'Tackle', entry: 'revenge', chip: 210});
  const {client} = await workspace(t, records);
  const result = await audit(client, {roster: Array(6).fill({...blastoise, moves: ['Surf']}), scope: {format: 'gen9ou'}});
  const row = result.data.profiles[0].rows[0];
  const responses = row.evidence.find(item => item.memberIndex === 0).evidence.filter(item => item.kind === 'response');
  assert.ok(responses.length > 0);
  // Blastoise has 299 HP in this pinned set; declared 210 HP chip leaves Torrent active at 89 HP.
  assert.ok(responses.every(response => response.calculation.data.calc_breakdown.inputs.attacker.health === 89));
});

test('switch responses use each exact post-hit HP state instead of pre-entry health', async t => {
  const records = scenarioProfile({field: {}, threat: {...pikachu, moves: ['Tackle']}, move: 'Tackle', entry: 'switch', chip: 180});
  const {client} = await workspace(t, records);
  const player = {...blastoise, nature: 'Timid', evs: {...blastoise.evs, spe: 252}, moves: ['Surf']};
  const result = await audit(client, {roster: Array(6).fill(player), scope: {format: 'gen9ou'}});
  const evidence = result.data.profiles[0].rows[0].evidence.find(item => item.memberIndex === 0).evidence;
  const incoming = evidence.find(item => item.kind === 'chip').calculation;
  const responses = evidence.filter(item => item.kind === 'response');
  assert.ok(responses.length > 0);
  // Exact adapter post-hit HP is the reference; no second HP/damage implementation in the evaluator.
  assert.deepEqual([...new Set(responses.map(item => item.calculation.data.calc_breakdown.inputs.attacker.health))].sort((a, b) => a - b),
    [...new Set(incoming.data.hpAfterHit)].sort((a, b) => a - b));
  assert.ok(responses.every(item => item.calculation.data.calc_breakdown.inputs.attacker.health < 119));
});

test('harmful residual between switch entry and fast action cannot certify survival', async t => {
  const records = scenarioProfile({field: {weather: 'Sand'}, threat: {...pikachu, level: 1, moves: ['Tackle']}, move: 'Tackle', entry: 'switch', chip: 200});
  const {client} = await workspace(t, records);
  const result = await audit(client, {scope: {format: 'gen9ou'}});
  const row = result.data.profiles[0].rows[0];
  assert.equal(row.verdict, 'unknown');
  assert.ok(row.unresolved.some(item => item.code === 'RESPONSE_STATE_UNRESOLVED'));
  const evidence = row.evidence.find(item => item.memberIndex === 0).evidence;
  assert.ok(evidence.every(item => item.kind !== 'response'));
});

test('harmful held-item residual without weather cannot certify a switch response', async t => {
  const records = scenarioProfile({field: {}, threat: {...pikachu, level: 1, moves: ['Tackle']}, move: 'Tackle', entry: 'switch', chip: 200});
  const {client} = await workspace(t, records);
  const result = await audit(client, {roster: Array(6).fill({...pikachu, item: 'Black Sludge'}), scope: {format: 'gen9ou'}});
  const row = result.data.profiles[0].rows[0];
  assert.equal(row.verdict, 'unknown');
  assert.ok(row.unresolved.some(item => item.code === 'RESPONSE_STATE_UNRESOLVED'));
  assert.ok(row.evidence.find(item => item.memberIndex === 0).evidence.every(item => item.kind !== 'response'));
});

test('threat-side entry hazards stay unknown when adapter omits attacker transition HP', async t => {
  const records = scenarioProfile({field: {attackerSide: {isSR: true}}, threat: {...blastoise, moves: ['Surf']}, move: 'Surf', entry: 'switch'});
  const {client} = await workspace(t, records);
  const result = await audit(client, {scope: {format: 'gen9ou'}});
  const row = result.data.profiles[0].rows[0];
  assert.equal(row.verdict, 'unknown');
  assert.ok(row.unresolved.some(item => item.code === 'THREAT_STATE_UNRESOLVED'));
  assert.ok(row.evidence.filter(item => item.memberIndex !== undefined).every(item => item.evidence.every(value => value.kind !== 'response')));
});

test('a Speed tie cannot turn unsupported recovery into a certified conditional response', async t => {
  const records = scenarioProfile({field: {}, threat: {...pikachu, moves: ['Tackle']}, move: 'Tackle', entry: 'switch'});
  const {client} = await workspace(t, records);
  const result = await audit(client, {roster: Array(6).fill({...pikachu, moves: ['Recover']}), scope: {format: 'gen9ou'}});
  const row = result.data.profiles[0].rows[0];
  assert.equal(row.verdict, 'unknown');
  const evidence = row.evidence.find(item => item.memberIndex === 0).evidence;
  assert.equal(evidence.find(item => item.kind === 'response-order').calculation.data.order, 'tie');
  const response = evidence.find(item => item.kind === 'response').calculation;
  assert.equal(response.status, 'unresolved');
  assert.ok(response.data.calc_breakdown.unresolved.includes('Status and OHKO moves are unsupported'));
});

test('explicit challenge scope with unresolved approved rules needs context even with an opponent', async t => {
  const {root, client} = await workspace(t, profiles);
  const profile = {schemaVersion: 1, teamSize: 6, levelCap: 100, duplicatePolicy: 'allow',
    bans: {species: [], moves: [], items: [], abilities: []}, gimmicks: [],
    unresolved: ['Synthetic challenge restriction still needs an explicit species list.'], preferences: []};
  await writeFile(join(root, 'challenge.md'), `---\n${JSON.stringify(profile)}\n---\nSynthetic approved challenge.\n`);
  const result = await audit(client, {opponent: [{...blastoise, moves: ['Surf']}], scope: {challenge: true}});
  assert.equal(result.status, 'needs_context');
  assert.deepEqual(result.data.profiles.map(profile => profile.id), ['opponent']);
  assert.ok(result.data.legality.unresolved.some(item => item.code === 'CHALLENGE_UNRESOLVED'));
});

test('reviewed member profiles preserve distinct source identities and literal omitted set fields', async t => {
  const records = ['sample-a-slot-1', 'sample-b-slot-1'].map((id, index) => {
    const [record] = scenarioProfile({field: {}, threat: {species: 'Pikachu', moves: ['Thunderbolt'], evs: {spe: 252}}, move: 'Thunderbolt'});
    return {...record, id, text: `Synthetic source member ${index + 1}; source-only gender is not activated.`,
      source: {...record.source, snapshot: `synthetic-member-${index + 1}`}, data: {...record.data, id}};
  });
  const {client} = await workspace(t, records);
  const result = await audit(client, {scope: {format: 'gen9ou'}});
  const profile = result.data.profiles[0];
  assert.deepEqual(profile.rows.map(row => row.threatId), ['sample-a-slot-1', 'sample-b-slot-1']);
  assert.deepEqual(profile.bottlenecks.map(item => item.id), ['sample-a-slot-1', 'sample-b-slot-1']);
  for (const [index, row] of profile.rows.entries()) {
    assert.equal(row.verdict, 'unknown');
    assert.deepEqual(row.evidence[0].provenance.record, records[index]);
    const calculation = row.evidence.find(item => item.memberIndex === 0).evidence[0].calculation;
    const inputs = calculation.data.calc_breakdown.inputs.attacker;
    assert.equal(inputs.level, undefined);
    assert.equal(inputs.ivs, undefined);
    assert.equal(inputs.gender, 'N');
    assert.deepEqual(inputs.evs, {spe: 252});
    assert.ok(calculation.data.calc_breakdown.unresolved.includes('attacker.level: missing'));
  }
});
