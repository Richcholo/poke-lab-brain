import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm, writeFile, utimes} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {connect, call} from './client.mjs';

const zero = {hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0};
const member = {species: 'Pikachu', ability: 'Static', item: '', level: 100, nature: 'Timid',
  evs: zero, ivs: {...zero, hp: 31, spa: 31, spe: 31}, moves: ['Thunderbolt']};
const roster = Array(6).fill(member);
async function workspace(t) {
  const root = await mkdtemp(join(tmpdir(), 'poke-scoped-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  return {root, client: await connect(t, {root})};
}

test('PB01 challenge is explicit and violations dominate incomplete information', async t => {
  const {root, client} = await workspace(t);
  const profile = {schemaVersion: 1, teamSize: 6, levelCap: 50, duplicatePolicy: 'forbid',
    bans: {species: [], moves: [], items: [], abilities: []}, gimmicks: [], unresolved: ['Manual fixture unknown'], preferences: []};
  await writeFile(join(root, 'challenge.md'), `---\n${JSON.stringify(profile)}\n---\n`);
  assert.equal((await call(client, 'validate_team', {roster})).data.status, 'pass');
  const scoped = await call(client, 'validate_team', {roster, scope: {challenge: true}});
  assert.equal(scoped.data.status, 'fail');
  assert.ok(scoped.data.errors.some(f => f.code === 'LEVEL_BOUNDS' && f.memberIndex === 0));
  assert.ok(scoped.data.unresolved.some(f => f.code === 'CHALLENGE_UNRESOLVED'));
  const banOnly = {...profile, levelCap: 100, duplicatePolicy: 'allow', unresolved: [],
    bans: {...profile.bans, species: ['Pikachu']}};
  await writeFile(join(root, 'challenge.md'), `---\n${JSON.stringify(banOnly)}\n---\n`);
  const prohibited = await call(client, 'validate_team', {roster, scope: {challenge: true}});
  assert.equal(prohibited.data.status, 'fail');
  assert.ok(prohibited.data.errors.every(finding => finding.code === 'BANNED_SPECIES'));
  assert.deepEqual([...new Set(prohibited.data.errors.map(finding => finding.memberIndex))], [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(prohibited.data.unresolved, []);
  const allowedRoster = Array(6).fill({...member, species: 'Raichu'});
  const allowed = await call(client, 'validate_team', {roster: allowedRoster, scope: {challenge: true}});
  assert.equal(allowed.data.status, 'pass');
  assert.deepEqual(allowed.data.errors, []);
  assert.deepEqual(allowed.data.unresolved, []);
});

test('challenge context pins content rather than workspace path or file timestamps', async t => {
  const first = await workspace(t);
  const second = await workspace(t);
  const profile = {schemaVersion: 1, teamSize: 6, levelCap: 50, duplicatePolicy: 'allow',
    bans: {species: [], moves: [], items: [], abilities: []}, gimmicks: [], unresolved: [], preferences: []};
  const text = `---\n${JSON.stringify(profile)}\n---\n`;
  await writeFile(join(first.root, 'challenge.md'), text);
  await writeFile(join(second.root, 'challenge.md'), text);
  await utimes(join(first.root, 'challenge.md'), new Date('2026-01-01T00:00:00Z'), new Date('2026-01-01T00:00:00Z'));
  await utimes(join(second.root, 'challenge.md'), new Date('2026-02-01T00:00:00Z'), new Date('2026-02-01T00:00:00Z'));
  const check = client => call(client, 'validate_team', {roster, scope: {challenge: true}});
  const a = await check(first.client);
  const b = await check(second.client);
  assert.equal(a.data.contextId, b.data.contextId);
  assert.notEqual(a.sources.at(-1).url, b.sources.at(-1).url);
  assert.notEqual(a.sources.at(-1).retrievedAt, b.sources.at(-1).retrievedAt);
  await writeFile(join(second.root, 'challenge.md'), `${text}\nChanged challenge text.\n`);
  assert.notEqual((await check(second.client)).data.contextId, a.data.contextId);
});

test('named formats use pinned validators, not source metadata', async t => {
  const {client} = await workspace(t);
  const pins = (await call(client, 'status')).data.engineProfiles.profiles;
  for (const format of ['gen9ou', 'gen9nationaldex']) {
    const output = await call(client, 'validate_team', {roster, scope: {format}});
    assert.equal(output.data.rulesChecked.profileIdentity, pins.find(pin => pin.id === format).identity);
    assert.equal(output.data.status, 'fail');
    assert.ok(output.data.errors.some(f => f.code === 'FORMAT_LEGALITY'));
    assert.ok(output.sources.some(source => source.snapshot.includes('@pkmn/sim@0.11.3') && source.format === format));
    assert.match(output.data.scope, new RegExp(format));
  }
  const distinct = [
    ['Pikachu', 'Static', 'Thunderbolt'], ['Raichu', 'Static', 'Thunderbolt'],
    ['Blastoise', 'Torrent', 'Surf'], ['Charizard', 'Blaze', 'Flamethrower'],
    ['Venusaur', 'Overgrow', 'Energy Ball'], ['Dragonite', 'Inner Focus', 'Dragon Claw'],
  ].map(([species, ability, move]) => ({...member, species, ability, moves: [move], evs: {...zero, spe: 1}}));
  const legal = await call(client, 'validate_team', {roster: distinct, scope: {format: 'gen9ou'}});
  assert.equal(legal.data.status, 'pass');
  assert.equal(legal.data.rulesChecked.format, 'gen9ou');
  assert.ok(legal.data.rulesChecked.expandedRules.length > 0);
  delete distinct[0].ability;
  const missing = await call(client, 'validate_team', {roster: distinct, scope: {format: 'gen9ou'}});
  assert.equal(missing.data.status, 'unknown');
  assert.ok(missing.data.unresolved.some(finding => finding.code === 'MISSING_SET_DATA' && finding.memberIndex === 0));
});

for (const [benchmark, format] of [['PB14', 'gen9championsou'], ['PB15', 'gen9championsnationaldex']]) {
  test(benchmark + ': Champions legality uses stat points, mod items and pinned rules through core and full', async t => {
    const {root, client} = await workspace(t);
    const full = await connect(t, {root, profile: 'full'});
    const statPoints = {...zero, hp: 2, spa: 32, spe: 32};
    const ivs = {hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31};
    const team = [
      ['Heatran', 'Flash Fire', 'Magma Storm', 'Heatranite'], ['Raichu', 'Static', 'Thunderbolt'],
      ['Blastoise', 'Torrent', 'Surf'], ['Charizard', 'Blaze', 'Flamethrower'],
      ['Venusaur', 'Overgrow', 'Energy Ball'], ['Dragonite', 'Inner Focus', 'Dragon Claw'],
    ].map(([species, ability, move, item = '']) => ({species, ability, moves: [move], item,
      level: 80, nature: 'Serious', statPoints, ivs}));
    const args = {roster: team, scope: {format}};
    const legal = await call(client, 'validate_team', args);
    assert.deepEqual(await call(full, 'validate_team', args), legal);
    assert.equal(legal.data.status, 'pass', format);
    assert.equal(legal.data.rulesChecked.format, format);
    assert.ok(legal.data.checks.every(check => !check.code.startsWith('EV_')));
    const duplicate = team.map((set, index) => index === 1 || index === 2 ? {...set, item: 'Leftovers'} : set);
    const repeated = await call(client, 'validate_team', {...args, roster: duplicate});
    assert.equal(repeated.data.status, format === 'gen9championsou' ? 'fail' : 'pass');
    for (const [change, reason] of [
      [{statPoints: {...statPoints, hp: 1, spe: 33}}, /32 Stat Points/],
      [{statPoints: {...statPoints, hp: 3}}, /67 total Stat Points/],
      [{ivs: {...ivs, atk: 30}}, /31/],
      [{evs: zero}, /Use only statPoints/],
    ]) {
      const invalid = {...args, roster: [{...team[0], ...change}, ...team.slice(1)]};
      const result = await call(client, 'validate_team', invalid);
      assert.deepEqual(await call(full, 'validate_team', invalid), result);
      assert.equal(result.data.status, 'fail');
      assert.ok(result.data.errors.some(error => error.memberIndex === 0 && reason.test(error.message)));
    }
    const missing = await call(client, 'validate_team', {...args, roster: [{...team[0], statPoints: undefined}, ...team.slice(1)]});
    assert.equal(missing.data.status, 'unknown');
    assert.ok(missing.data.unresolved.some(finding => finding.code === 'MISSING_SET_DATA' && finding.message.includes('statPoints')));
  });
}

test('ordinary validation rejects stat points', async t => {
  const {client} = await workspace(t);
  const statPoints = zero;
  const ordinary = await call(client, 'validate_team', {roster: [{...member, statPoints}, ...roster.slice(1)]});
  assert.equal(ordinary.data.status, 'fail');
  assert.equal(ordinary.data.errors[0].code, 'TRAINING_UNIT');
});

test('pinned format legality resolves evolution-level exceptions without widening baseline scope', async t => {
  const {client} = await workspace(t);
  const team = [
    ['Pikachu', 'Static', 'Thunderbolt'], ['Raichu', 'Static', 'Thunderbolt'],
    ['Blastoise', 'Torrent', 'Surf'], ['Charizard', 'Blaze', 'Flamethrower'],
    ['Venusaur', 'Overgrow', 'Energy Ball'], ['Dragonite', 'Inner Focus', 'Dragon Claw'],
  ].map(([species, ability, move]) => ({...member, species, ability, moves: [move],
    level: species === 'Dragonite' ? 10 : 100, evs: {...zero, spe: 1},
    ivs: {hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31}}));
  for (const format of ['gen9ou', 'gen9nationaldex']) {
    const output = await call(client, 'validate_team', {roster: team, scope: {format}});
    assert.equal(output.data.status, 'pass', format);
    assert.deepEqual(output.data.unresolved, []);
    assert.equal(output.data.rulesChecked.format, format);
    assert.equal(output.data.rulesChecked.source.snapshot, '@pkmn/sim@0.11.3');
  }
  const baseline = await call(client, 'validate_team', {roster: team});
  assert.equal(baseline.data.status, 'unknown');
  assert.ok(baseline.data.unresolved.some(finding => finding.code === 'EVOLUTION_LEVEL' && finding.memberIndex === 5));
});

test('PB02 explicit spawn buckets retain allowed and forbidden evidence', async t => {
  const {root, client} = await workspace(t);
  const source = {url: 'https://example.invalid/manual-spawn-fixture', retrievedAt: '2026-01-01T00:00:00.000Z', snapshot: 'manual-spec-example-v1'};
  const records = [{kind: 'spawn', id: 'pikachu', text: 'Synthetic manual spec example, not game spawn data.', source,
    data: {species: 'Pikachu', complete: true, conditions: ['night'], alternatives: [{bucket: 'meadow'}]}}];
  await writeFile(join(root, 'manifest.json'), JSON.stringify({schemaVersion: 1, attribution: 'Synthetic manual spec examples only.', records}));
  const build = spawnSync(process.execPath, ['dist/knowledge.js', '--input', 'manifest.json'], {env: {...process.env, POKE_LAB_ROOT: root}, encoding: 'utf8'});
  assert.equal(build.status, 0, build.stderr);
  const check = async (buckets, conditions = []) => call(client, 'validate_team', {roster, scope: {cobbleverse: {buckets, conditions}}});
  const allowed = await check(['meadow'], ['night']);
  assert.equal(allowed.data.status, 'pass');
  assert.equal(allowed.data.availability[0].source.snapshot, source.snapshot);
  const forbidden = await check(['ocean']);
  assert.equal(forbidden.data.status, 'fail');
  assert.ok(forbidden.data.errors.some(f => f.code === 'AVAILABILITY_FORBIDDEN' && f.memberIndex === 0));
});

test('PB03 conditional or missing spawn evidence cannot become a pass', async t => {
  const {root, client} = await workspace(t);
  const check = async () => call(client, 'validate_team', {roster, scope: {cobbleverse: {buckets: ['meadow'], conditions: []}}});
  assert.equal((await check()).data.status, 'unknown');
  const source = {url: 'https://example.invalid/manual-conditional-spawn', retrievedAt: '2026-01-01T00:00:00.000Z', snapshot: 'manual-conditional-v1'};
  const records = [{kind: 'spawn', id: 'pikachu', text: 'Synthetic manual conditional example only.', source,
    data: {species: 'Pikachu', conditions: ['night'], alternatives: [{bucket: 'meadow'}]}}];
  await writeFile(join(root, 'manifest.json'), JSON.stringify({schemaVersion: 1, attribution: 'Synthetic manual spec example only.', records}));
  const build = spawnSync(process.execPath, ['dist/knowledge.js', '--input', 'manifest.json'], {env: {...process.env, POKE_LAB_ROOT: root}, encoding: 'utf8'});
  assert.equal(build.status, 0, build.stderr);
  const result = await check();
  assert.equal(result.data.status, 'unknown');
  assert.ok(result.data.unresolved.some(finding => finding.code === 'AVAILABILITY_UNRESOLVED'));
  assert.deepEqual(result.data.availability[0].evidence.conditions, ['night']);
});
