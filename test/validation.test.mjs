import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {connect, call} from './client.mjs';
import {tmpdir} from 'node:os';

const zero = {hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0};
const full = {species: 'Pikachu', ability: 'Static', item: '', level: 100, nature: 'Timid',
  evs: zero, ivs: {...zero, hp: 31, spa: 31, spe: 31}, moves: ['Thunderbolt']};

async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'poke-validation-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  return {root, client: await connect(t, {root})};
}

test('a form checks its required item even when the rest of the set is incomplete', async t => {
  const {client} = await setup(t);
  for (const [item, itemStatus, teamStatus] of [
    ['Leftovers', 'fail', 'fail'],
    [undefined, 'unknown', 'unknown'],
    ['Griseous Core', 'pass', 'unknown'],
  ]) {
    const roster = [...Array(5).fill(full), {species: 'Giratina-Origin', item}];
    const result = await call(client, 'validate_team', {roster});
    assert.ok(result.sources[0].snapshot.startsWith('@pkmn/dex@0.11.3;'));
    const check = result.data.checks.find(c => c.code === 'FORM_ITEM' && c.memberIndex === 5);
    assert.equal(check?.status, itemStatus);
    assert.equal(result.data.status, teamStatus);
  }
});

test('preferences allow a pass while unresolved or malformed challenges prevent one', async t => {
  const {root, client} = await setup(t);
  const path = join(root, 'challenge.md');
  const check = async () => (await call(client, 'validate_team', {roster: Array(6).fill(full), scope: {challenge: true}})).data;
  const profile = {schemaVersion: 1, teamSize: 6, levelCap: 100, duplicatePolicy: 'allow',
    bans: {species: [], moves: [], items: [], abilities: []}, gimmicks: [], preferences: ['Prefer six different species']};
  const save = unresolved => writeFile(path, `---\n${JSON.stringify({...profile, unresolved})}\n---\n`);
  await save([]);
  assert.equal((await check()).status, 'pass');
  await save(['Biome availability unverified']);
  const result = await check();
  assert.equal(result.status, 'unknown');
  assert.ok(result.unresolved.some(f => f.code === 'CHALLENGE_UNRESOLVED'));
  await writeFile(path, 'invalid frontmatter');
  assert.equal((await check()).status, 'unknown');
});

test('validation distinguishes supported pass, hard failures, and incomplete unknown without inventing stats', async t => {
  const {root, client} = await setup(t);
  const roster = Array.from({length: 6}, () => structuredClone(full));
  const check = async (roster, scope) => (await call(client, 'validate_team', {roster, ...(scope ? {scope} : {})})).data;
  assert.equal((await check(roster)).status, 'pass');
  const incomplete = await check(Array.from({length: 6}, () => ({species: 'Pikachu'})));
  assert.equal(incomplete.status, 'unknown');
  assert.ok(incomplete.unresolved.some(f => f.code === 'MISSING_SET_DATA' && f.memberIndex === 0));
  const broken = structuredClone(roster);
  broken[0].ability = 'Levitate';
  broken[1].moves = ['Roar of Time'];
  broken[2].evs = {hp: 252, atk: 252, spe: 252};
  broken[3].ivs.hp = 32;
  broken[4].level = 101;
  const bad = await check(broken);
  assert.equal(bad.status, 'fail');
  for (const code of ['ABILITY_INCOMPATIBLE', 'MOVE_INCOMPATIBLE', 'EV_BUDGET', 'IV_BOUNDS', 'LEVEL_BOUNDS']) assert.ok(bad.errors.some(f => f.code === code), code);
  assert.equal((await check(roster.slice(0, 5))).status, 'fail');
  const historical = structuredClone(roster);
  historical[0].moves = ['Hidden Power Ice'];
  assert.equal((await check(historical)).status, 'unknown');
  await writeFile(join(root, 'challenge.md'), `---\n${JSON.stringify({schemaVersion: 1, teamSize: 6, levelCap: 100, duplicatePolicy: 'forbid', bans: {species: [], moves: [], items: [], abilities: []}, gimmicks: [], unresolved: ['Only legendary species'], preferences: ['Prefer Pikachu']})}\n---\n`);
  const challenge = await check(roster, {challenge: true});
  assert.equal(challenge.status, 'fail');
  assert.ok(challenge.errors.some(f => f.code === 'DUPLICATE_SPECIES'));
  assert.ok(challenge.unresolved.some(f => f.code === 'CHALLENGE_UNRESOLVED'));
  await writeFile(join(root, 'challenge.md'), `---\n${JSON.stringify({schemaVersion: 1, teamSize: 6, levelCap: 100, duplicatePolicy: 'allow', bans: {species: [], moves: ['tbolt'], items: [], abilities: []}, gimmicks: [], unresolved: [], preferences: []})}\n---\n`);
  const aliasBan = await check(roster, {challenge: true});
  assert.equal(aliasBan.status, 'fail');
  assert.ok(aliasBan.errors.some(f => f.code === 'BANNED_MOVES'));
});

test('holding an unusable Mega Stone is not activation or an item ban', async t => {
  const {root, client} = await setup(t);
  await writeFile(join(root, 'challenge.md'), `---\n${JSON.stringify({schemaVersion: 1, teamSize: 6, levelCap: 100, duplicatePolicy: 'allow', bans: {species: [], moves: [], items: [], abilities: []}, gimmicks: [], unresolved: [], preferences: []})}\n---\n`);
  const roster = Array.from({length: 6}, () => structuredClone(full));
  roster[0].item = 'Charizardite X';
  const response = await call(client, 'validate_team', {roster});
  assert.equal(response.data.status, 'pass');
  assert.ok(!response.data.errors.some(f => f.code === 'GIMMICK_DISABLED'));
  roster[0].item = 'Electrium Z';
  const crystal = await call(client, 'validate_team', {roster});
  assert.equal(crystal.data.status, 'unknown');
  assert.equal(crystal.data.errors.length, 0);
  assert.ok(crystal.data.unresolved.some(f => f.code === 'GIMMICK_ACTIVATION'));
});
