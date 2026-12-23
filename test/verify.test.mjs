import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {connect, call} from './client.mjs';

async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'poke-verify-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  return {root, client: await connect(t, {root})};
}

const zeros = {hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0};
const ivs = {hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31};
const fish = {species: 'Magikarp', ability: 'Swift Swim', item: '', moves: ['Tackle'], level: 15, nature: 'Hardy', evs: {...zeros, spe: 28}, ivs};
const electric = {species: 'Pikachu', ability: 'Static', item: 'Light Ball', moves: ['Thunderbolt'], level: 100, nature: 'Hardy', evs: zeros, ivs};
function expandEvidence(value, table) {
  if (Array.isArray(value)) return value.map(child => expandEvidence(child, table));
  if (!value || typeof value !== 'object') return value;
  if ('evidenceRef' in value) {
    assert.ok(table[value.evidenceRef], 'all evidence references resolve');
    return expandEvidence(table[value.evidenceRef], table);
  }
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, expandEvidence(child, table)]));
}

test('PB10: verified preview is read-only and explicit promotion appends main across restart', async t => {
  const {root, client} = await setup(t);
  const base = Array.from({length: 6}, () => structuredClone(fish));
  const proposed = [electric, ...base.slice(1)];
  const scope = {opponent: Array.from({length: 6}, () => ({...structuredClone(fish), evs: zeros}))};
  const main = (await call(client, 'slots', {action: 'init', slot: 'main', roster: base})).data.head;
  const candidate = (await call(client, 'slots', {action: 'stage', roster: proposed, expectedMain: main, expectedCandidate: null})).data.head;
  const contextId = (await call(client, 'validate_team', {roster: base, scope})).data.contextId;
  const args = {base: {slot: 'main', head: main}, proposed: {slot: 'candidate', head: candidate}, scope, contextId, goal: {metric: 'covered', direction: 'up'}};
  const preview = (await call(client, 'verify', args)).data;
  assert.equal(preview.verdict, 'verified', JSON.stringify({reasons: preview.reasons, assertion: preview.assertion,
    baseLegality: preview.baseline.legality, proposedLegality: preview.proposed.legality, unresolved: preview.baseline.unresolved,
    proposedUnresolved: preview.proposed.unresolved}));
  assert.equal(preview.certified, true);
  assert.equal(preview.applied, false);
  assert.deepEqual(preview.assertion, {before: 0, after: 30, passed: true});
  assert.equal(preview.delta.newExposures.length, 0);
  assert.equal(preview.baseline.legality.status, 'pass');
  assert.equal(preview.proposed.legality.status, 'pass');
  assert.ok(Object.keys(preview.evidenceTable).length > 0);
  const evidence = expandEvidence(preview.proposed.profiles[0].rows[0].evidence, preview.evidenceTable);
  assert.equal(evidence[1].species, 'Pikachu');
  assert.equal(evidence[1].evidence[0].calculation.status, 'ok');
  assert.equal((await call(client, 'slots', {action: 'get', slot: 'main'})).data.head, main);
  const other = await connect(t, {root});
  const attempts = await Promise.allSettled([client, other].map(connection => call(connection, 'verify', {...args, apply: true, expectedMain: main, expectedCandidate: candidate})));
  assert.equal(attempts.filter(attempt => attempt.status === 'fulfilled').length, 1, 'only one concurrent promotion may commit');
  const applied = attempts.find(attempt => attempt.status === 'fulfilled').value.data;
  assert.equal(applied.verdict, 'verified');
  assert.equal(applied.applied, true);
  assert.equal(applied.promotion.before.main, main);
  assert.notEqual(applied.promotion.after.main, main);
  assert.notEqual(applied.promotion.after.main, candidate, 'promotion appends a main revision rather than merely reusing the staged revision');
  assert.equal(applied.promotion.after.candidate, candidate);
  assert.equal((await call(client, 'slots', {action: 'get', slot: 'main'})).data.parent, main);
  await assert.rejects(call(client, 'verify', {...args, apply: true, expectedMain: main, expectedCandidate: candidate}));
  await other.close();
  await client.close();
  const reopened = await connect(t, {root});
  const saved = (await call(reopened, 'slots', {action: 'get', slot: 'main'})).data;
  assert.deepEqual(saved.roster, proposed);
  assert.equal(saved.head, applied.promotion.after.main);
  assert.equal((await call(reopened, 'slots', {action: 'get', slot: 'main', head: main})).data.head, main);
  assert.equal((await call(reopened, 'slots', {action: 'undo', slot: 'main', expectedHead: saved.head})).data.head, main);
  assert.equal((await call(reopened, 'slots', {action: 'get', slot: 'candidate'})).data.head, candidate);
  assert.equal((await call(reopened, 'slots', {action: 'redo', slot: 'main', expectedHead: main})).data.head, saved.head);
  const {DatabaseSync} = await import('node:sqlite');
  const db = new DatabaseSync(join(root, '.poke-lab', 'state.sqlite'), {readOnly: true});
  try { assert.equal(db.prepare('SELECT COUNT(*) AS count FROM revisions').get().count, 3, 'one successful promotion appends exactly one immutable revision'); }
  finally { db.close(); }
});

test('PB11: coverage gain creating an exposure outside the displayed top five rejects and survives restart unchanged', async t => {
  const {root, client} = await setup(t);
  const anchor = {species: 'Jolteon', ability: 'Volt Absorb', item: '', moves: ['Quick Attack'], level: 100, nature: 'Calm', evs: {...zeros, hp: 252, spd: 252}, ivs};
  const filler = {...electric, item: '', moves: ['Quick Attack']};
  const base = [anchor, ...Array.from({length: 5}, () => structuredClone(filler))];
  const proposed = [{...electric, nature: 'Modest', evs: {...zeros, spa: 252}}, ...base.slice(1)];
  const threat = {species: 'Vaporeon', ability: 'Water Absorb', item: 'Choice Specs', moves: ['Surf'], level: 90, nature: 'Modest', evs: {...zeros, spa: 252}, ivs};
  const scope = {opponent: Array.from({length: 6}, () => structuredClone(threat))};
  const main = (await call(client, 'slots', {action: 'init', slot: 'main', roster: base})).data.head;
  const candidate = (await call(client, 'slots', {action: 'stage', roster: proposed, expectedMain: main, expectedCandidate: null})).data.head;
  const contextId = (await call(client, 'validate_team', {roster: base, scope})).data.contextId;
  const args = {base: {slot: 'main', head: main}, proposed: {slot: 'candidate', head: candidate}, scope, contextId,
    goal: {metric: 'covered', direction: 'up'}, apply: true, expectedMain: main, expectedCandidate: candidate};
  const output = (await call(client, 'verify', args)).data;
  assert.equal(output.verdict, 'rejected');
  assert.equal(output.certified, false);
  assert.equal(output.applied, false);
  assert.deepEqual(output.assertion, {before: 0, after: 6, passed: true});
  assert.ok(output.reasons.includes('new_exposure'));
  assert.equal(output.baseline.unresolved.length, 0);
  assert.equal(output.proposed.unresolved.length, 0);
  assert.equal(output.proposed.profiles[0].rows.length, 30);
  assert.deepEqual(output.proposed.profiles[0].bottlenecks.map(row => row.id), ['slot-1', 'slot-2', 'slot-3', 'slot-4', 'slot-5']);
  assert.ok(output.delta.newExposures.some(row => row.threatId === 'slot-6'));
  assert.equal((await call(client, 'slots', {action: 'get', slot: 'main'})).data.head, main);
  await client.close();
  const reopened = await connect(t, {root});
  assert.deepEqual((await call(reopened, 'slots', {action: 'list'})).data.heads, {main, candidate});
  assert.deepEqual((await call(reopened, 'slots', {action: 'get', slot: 'main'})).data.roster, base);
});

test('verify refuses missing evidence, unpinned application and stale context without mutation', async t => {
  const {root, client} = await setup(t);
  const base = [{species: 'Pikachu'}], proposed = [{species: 'Raichu'}];
  const main = (await call(client, 'slots', {action: 'init', slot: 'main', roster: base})).data.head;
  const candidate = (await call(client, 'slots', {action: 'stage', roster: proposed, expectedMain: main, expectedCandidate: null})).data.head;
  const contextId = (await call(client, 'what_if', {base, proposals: [{kind: 'member', memberIndex: 0, member: proposed[0]}]})).data.contextId;
  const args = {base: {slot: 'main', head: main}, proposed: {slot: 'candidate', head: candidate}, contextId, goal: {metric: 'covered', direction: 'up'}};
  const before = (await call(client, 'slots', {action: 'list'})).data;
  const output = (await call(client, 'verify', {...args, apply: true, expectedMain: main, expectedCandidate: candidate})).data;
  assert.equal(output.certified, false);
  assert.equal(output.applied, false);
  assert.ok(['uncertified', 'rejected'].includes(output.verdict));
  const stale = (await call(client, 'verify', {...args, contextId: '0'.repeat(64)})).data;
  assert.equal(stale.verdict, 'rejected');
  assert.ok(stale.reasons.includes('stale_context'));
  const unpinned = (await call(client, 'verify', {...args, base, proposed, apply: true})).data;
  assert.equal(unpinned.applied, false);
  assert.equal(unpinned.verdict, 'rejected');
  assert.deepEqual((await call(client, 'slots', {action: 'list'})).data, before);
  await client.close();
  const reopened = await connect(t, {root});
  assert.deepEqual((await call(reopened, 'slots', {action: 'list'})).data, before);
});
