import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm, access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {connect, call} from './client.mjs';

const base = [{species: 'Pikachu', moves: ['Thunderbolt'], item: 'Light Ball'}];
const move = {kind: 'move', memberIndex: 0, moveIndex: 0, move: 'Thunder'};
const item = {kind: 'item', memberIndex: 0, item: 'Leftovers'};
async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'poke-sandbox-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  return {root, client: await connect(t, {root})};
}

test('what-if proposals are independent, deduplicated, fully evaluated and read-only', async t => {
  const {root, client} = await setup(t);
  const args = {base, proposals: [move, move, item], max_evals: 2};
  const first = (await call(client, 'what_if', args)).data;
  const second = (await call(client, 'what_if', args)).data;
  assert.deepEqual(first, second);
  assert.equal(first.evaluationCount, 2);
  assert.equal(first.ignored.length, 1);
  assert.equal(first.candidates.length, 2);
  assert.deepEqual(first.baseline.roster, base);
  assert.equal(first.candidates[0].roster[0].item, 'Light Ball');
  assert.equal(first.candidates[1].roster[0].moves[0], 'Thunderbolt');
  for (const candidate of first.candidates) {
    assert.ok(candidate.evaluation);
    assert.ok(candidate.delta);
    assert.equal(candidate.certified, false, 'missing reviewed profiles cannot certify a comparison');
  }
  await assert.rejects(access(join(root, '.poke-lab')));
  await assert.rejects(call(client, 'what_if', {...args, max_evals: 251}));
});

test('PB12: what-if budget excludes baseline and never reports partial candidates', async t => {
  const {client} = await setup(t);
  const output = (await call(client, 'what_if', {base, proposals: [move, item], max_evals: 1})).data;
  assert.equal(output.evaluationCount, 1);
  assert.equal(output.candidates.length, 1);
  assert.equal(output.stoppingReason, 'budget_exhausted');
  assert.equal(output.complete, false);
});

test('PB12: ablation singles and pairs are diagnostic, deduplicated and read-only', async t => {
  const {root, client} = await setup(t);
  const output = (await call(client, 'ablate', {base, components: ['items', 'items', 'moves'], pairwise: true})).data;
  assert.equal(output.evaluationCount, 3);
  assert.equal(output.max_evals, 50);
  assert.equal(output.probes.length, 3);
  assert.equal(output.complete, true);
  assert.equal(output.promotable, false);
  const pair = output.probes.find(probe => probe.components.length === 2);
  assert.ok(pair);
  assert.equal(pair.diagnostic, true);
  assert.equal(pair.promotable, false);
  assert.deepEqual(pair.roster, [{species: 'Pikachu', moves: [], item: ''}]);
  assert.ok(pair.interaction);
  const limited = (await call(client, 'ablate', {base, components: ['items', 'moves'], pairwise: true, max_evals: 2})).data;
  assert.equal(limited.evaluationCount, 2);
  assert.equal(limited.complete, false);
  assert.equal(limited.stoppingReason, 'budget_exhausted');
  assert.equal(limited.weakest, undefined);
  await assert.rejects(access(join(root, '.poke-lab')));
});

test('PB12: optimizer stops on unresolved evidence instead of guessing a winner', async t => {
  const {root, client} = await setup(t);
  const output = (await call(client, 'optimize', {base, candidates: [move, item], goal: {metric: 'covered', direction: 'up'}})).data;
  assert.equal(output.stoppingReason, 'unresolved_evidence');
  assert.deepEqual(output.selectedEdits, []);
  assert.deepEqual(output.roster, base);
  assert.equal(output.certified, false);
  assert.equal(output.applied, false);
  await assert.rejects(call(client, 'optimize', {base, candidates: [item], goal: {metric: 'covered', direction: 'flat'}}));
  await assert.rejects(access(join(root, '.poke-lab')));
});

const zeros = {hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0};
const ivs = {hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31};
const fish = {species: 'Magikarp', ability: 'Swift Swim', item: '', moves: ['Tackle'], level: 15, nature: 'Hardy', evs: {...zeros, spe: 28}, ivs};
const electric = {species: 'Pikachu', ability: 'Static', item: 'Light Ball', moves: ['Thunderbolt'], level: 100, nature: 'Hardy', evs: zeros, ivs};
const opponent = Array.from({length: 6}, () => ({...structuredClone(fish), evs: zeros}));

test('what-if complete EV edits report literal Speed threshold crossings without filling omitted state', async t => {
  const {client} = await setup(t);
  const roster = Array.from({length: 6}, () => ({...structuredClone(fish), evs: zeros}));
  const output = (await call(client, 'what_if', {base: roster, scope: {opponent: Array.from({length: 6}, () => structuredClone(fish))},
    proposals: [{kind: 'evs', memberIndex: 0, evs: {...zeros, spe: 252}}]})).data;
  assert.equal(output.evaluationCount, 1);
  assert.equal(output.candidates[0].roster[1].evs.spe, 0);
  const row = output.candidates[0].delta.thresholds.find(row => row.threatId === 'slot-1' && row.scenarioId === 'move-1-switch');
  assert.deepEqual(row.speedCrossings, [{metric: 'member-0.response-Tackle.speedMargin', before: -1, after: 9, change: 10}]);
});

test('PB12: redundant answers have a literal minus-30 pair interaction, not a weakest-member claim', async t => {
  const {client} = await setup(t);
  const roster = [electric, {...electric, nature: 'Modest'}, ...Array.from({length: 4}, () => structuredClone(fish))];
  const output = (await call(client, 'ablate', {base: roster, scope: {opponent}, components: ['members'], pairwise: true, max_evals: 7})).data;
  assert.equal(output.evaluationCount, 7);
  assert.equal(output.complete, true);
  assert.equal(output.stoppingReason, 'complete');
  assert.equal(output.ignored.length, 14);
  assert.equal(output.baseline.metrics.covered, 30);
  const firstSingle = output.probes.find(probe => probe.components.length === 1 && probe.components[0].memberIndex === 0);
  const secondSingle = output.probes.find(probe => probe.components.length === 1 && probe.components[0].memberIndex === 1);
  assert.ok(firstSingle);
  assert.ok(secondSingle);
  assert.equal(firstSingle.evaluation.metrics.covered, 30);
  assert.equal(secondSingle.evaluation.metrics.covered, 30);
  assert.equal(firstSingle.delta.metrics.covered.change, 0);
  assert.equal(secondSingle.delta.metrics.covered.change, 0);
  const pair = output.probes.find(probe => probe.components.length === 2 && probe.components.every(component => component.memberIndex < 2));
  assert.ok(pair);
  assert.equal(pair.evaluation.metrics.covered, 0);
  assert.equal(pair.delta.metrics.covered.change, -30);
  assert.equal(pair.interaction.metrics.covered, -30);
  assert.equal(pair.interaction.rows.length, 30);
  assert.equal(pair.promotable, false);
  assert.equal(output.weakest, undefined);
});

test('member ablation does not compare surviving members with the removed member after reindexing', async t => {
  const {client} = await setup(t);
  const roster = [electric, ...Array.from({length: 5}, () => structuredClone(fish))];
  const output = (await call(client, 'ablate', {base: roster, scope: {opponent}, components: ['members'], max_evals: 1})).data;
  const probe = output.probes[0];
  assert.deepEqual(probe.components, [{kind: 'member', memberIndex: 0}]);
  assert.ok(probe.delta.rows.length > 0);
  for (const row of probe.delta.rows) {
    assert.deepEqual(row.mechanics, {}, 'unchanged survivors do not gain or lose Speed or survival HP');
    assert.deepEqual(row.speedCrossings, []);
    assert.deepEqual(row.survivalCrossings, []);
  }
});

test('PB12: optimizer ties are deterministic and budgets count distinct candidates', async t => {
  const {client} = await setup(t);
  const roster = Array.from({length: 6}, () => structuredClone(fish));
  const edits = [
    {kind: 'member', memberIndex: 1, member: electric},
    {kind: 'member', memberIndex: 0, member: electric},
    {kind: 'member', memberIndex: 0, member: electric},
  ];
  const args = {base: roster, scope: {opponent}, candidates: edits, goal: {metric: 'covered', direction: 'up'}, max_evals: 3};
  const output = (await call(client, 'optimize', args)).data;
  const reverse = (await call(client, 'optimize', {...args, candidates: [...edits].reverse()})).data;
  assert.deepEqual(output.roster, reverse.roster);
  assert.deepEqual(output.selectedEdits, reverse.selectedEdits);
  assert.equal(output.selectedEdits.length, 1);
  assert.equal(output.selectedEdits[0].memberIndex, 0);
  assert.equal(output.baseline.metrics.covered, 0);
  assert.equal(output.evaluation.metrics.covered, 30);
  assert.equal(output.evaluationCount, 3);
  assert.equal(output.stoppingReason, 'local_optimum', JSON.stringify({baseline: {status: output.baseline.status, legality: output.baseline.legality.status,
    unresolved: output.baseline.unresolved}, candidates: output.candidates.map(candidate => ({species: candidate.edit.member.species,
      rejection: candidate.rejection, unresolved: candidate.evaluation.unresolved, legality: candidate.evaluation.legality.unresolved}))}));
  assert.equal(output.applied, false);
  assert.equal(output.certified, true);
  const limited = (await call(client, 'optimize', {...args, max_evals: 1})).data;
  assert.equal(limited.evaluationCount, 1);
  assert.equal(limited.stoppingReason, 'budget_exhausted');
  assert.deepEqual(limited.selectedEdits, []);
});

test('PB12: optimizer accepts two cumulative best-improvement steps then stops at a local optimum', async t => {
  const {client} = await setup(t);
  const anchor = {species: 'Jolteon', ability: 'Volt Absorb', item: '', moves: ['Quick Attack'], level: 100, nature: 'Calm', evs: {...zeros, hp: 252, spd: 252}, ivs};
  const roster = [anchor, ...Array.from({length: 5}, () => ({...electric, item: '', moves: ['Quick Attack']}))];
  const threat = (species, ability, move) => ({species, ability, item: '', moves: [move], level: 100, nature: 'Hardy', evs: zeros, ivs});
  const opponents = [
    ...Array.from({length: 3}, () => threat('Mantine', 'Water Absorb', 'Surf')),
    ...Array.from({length: 3}, () => threat('Swampert', 'Torrent', 'Earthquake')),
  ];
  const fastSpecial = {...zeros, spa: 252, spe: 252};
  const bird = {species: 'Kilowattrel', ability: 'Volt Absorb', item: 'Choice Specs', moves: ['Thunderbolt'], level: 100, nature: 'Modest', evs: {...zeros, hp: 252, spa: 252}, ivs};
  const venusaur = {species: 'Venusaur', ability: 'Overgrow', item: 'Choice Specs', moves: ['Energy Ball'], level: 100, nature: 'Timid', evs: fastSpecial, ivs};
  const output = (await call(client, 'optimize', {base: roster, scope: {opponent: opponents}, goal: {metric: 'covered', direction: 'up'}, max_evals: 3,
    candidates: [{kind: 'member', memberIndex: 1, member: venusaur}, {kind: 'member', memberIndex: 2, member: bird}]})).data;
  assert.equal(output.stoppingReason, 'local_optimum', JSON.stringify({baseline: {status: output.baseline.status, legality: output.baseline.legality.status,
    unresolved: output.baseline.unresolved}, candidates: output.candidates.map(candidate => ({species: candidate.edit.member.species,
      rejection: candidate.rejection, unresolved: candidate.evaluation.unresolved, legality: candidate.evaluation.legality.unresolved}))}));
  assert.equal(output.evaluationCount, 3);
  assert.equal(output.baseline.metrics.covered, 0);
  assert.equal(output.evaluation.metrics.covered, 27);
  assert.deepEqual(output.selectedEdits.map(edit => edit.member.species), ['Kilowattrel', 'Venusaur']);
  assert.deepEqual(output.accepted.map(step => step.delta.metrics.covered.change), [15, 12]);
  assert.equal(output.roster[1].species, 'Venusaur');
  assert.equal(output.roster[2].species, 'Kilowattrel');
  assert.equal(output.applied, false);
});
