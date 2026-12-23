import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm, access, symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {connect, call} from './client.mjs';

const team = species => [{species}];
async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'poke-slots-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  return {root, client: await connect(t, {root})};
}
const slot = (client, args) => call(client, 'slots', args).then(result => result.data);

test('slot reads do not create state; history and independent checkpoints survive restart', async t => {
  const {root, client} = await setup(t);
  assert.deepEqual((await slot(client, {action: 'list'})).heads, {});
  await assert.rejects(slot(client, {action: 'get', slot: 'main'}));
  await assert.rejects(access(join(root, '.poke-lab')));
  const main = (await slot(client, {action: 'init', slot: 'main', roster: team('Pikachu')})).head;
  const ref = (await slot(client, {action: 'init', slot: 'ref', roster: team('Eevee')})).head;
  await assert.rejects(slot(client, {action: 'init', slot: 'ref', roster: team('Ditto')}));
  const first = (await slot(client, {action: 'stage', roster: team('Raichu'), expectedMain: main, expectedCandidate: null})).head;
  await slot(client, {action: 'checkpoint', slot: 'candidate', expectedHead: first, name: 'first'});
  const second = (await slot(client, {action: 'stage', roster: team('Ditto'), expectedMain: main, expectedCandidate: first})).head;
  assert.equal((await slot(client, {action: 'undo', slot: 'candidate', expectedHead: second})).head, first);
  assert.equal((await slot(client, {action: 'redo', slot: 'candidate', expectedHead: first})).head, second);
  assert.equal((await slot(client, {action: 'restore', slot: 'candidate', expectedHead: second, name: 'first'})).head, first);
  assert.deepEqual((await slot(client, {action: 'get', slot: 'candidate', head: second})).roster, team('Ditto'));
  await client.close();
  const reopened = await connect(t, {root});
  assert.deepEqual((await slot(reopened, {action: 'list'})).heads, {main, candidate: first, ref});
  assert.deepEqual((await slot(reopened, {action: 'get', slot: 'main'})).roster, team('Pikachu'));
  assert.deepEqual((await slot(reopened, {action: 'get', slot: 'candidate'})).checkpoints, {first});
  await assert.rejects(slot(reopened, {action: 'stage', slot: 'main', roster: team('Ditto'), expectedMain: main, expectedCandidate: first}));
});

test('two server processes race with mandatory expected heads; rejected writes roll back', async t => {
  const {root, client} = await setup(t);
  const other = await connect(t, {root});
  const main = (await slot(client, {action: 'init', slot: 'main', roster: team('Pikachu')})).head;
  const writes = await Promise.allSettled([client, other].map((connection, index) => slot(connection,
    {action: 'stage', roster: team(index ? 'Eevee' : 'Ditto'), expectedMain: main, expectedCandidate: null})));
  assert.equal(writes.filter(value => value.status === 'fulfilled').length, 1);
  const heads = (await slot(client, {action: 'list'})).heads;
  await assert.rejects(slot(other, {action: 'checkpoint', slot: 'candidate', expectedHead: main, name: 'bad'}));
  await assert.rejects(slot(other, {action: 'restore', slot: 'candidate', expectedHead: heads.candidate, name: 'missing'}));
  assert.deepEqual((await slot(client, {action: 'list'})).heads, heads);
  assert.deepEqual((await slot(client, {action: 'get', slot: 'candidate'})).checkpoints, {});
  await slot(client, {action: 'undo', slot: 'candidate', expectedHead: heads.candidate});
  const edited = (await slot(client, {action: 'stage', roster: team('Raichu'), expectedMain: main, expectedCandidate: main})).head;
  await assert.rejects(slot(client, {action: 'redo', slot: 'candidate', expectedHead: edited}));
  assert.equal((await slot(client, {action: 'get', slot: 'main'})).head, main);
});

test('state refuses symlinked storage and never writes the target workspace', async t => {
  const {root, client} = await setup(t);
  const outside = await mkdtemp(join(tmpdir(), 'poke-slots-outside-'));
  t.after(() => rm(outside, {recursive: true, force: true}));
  await symlink(outside, join(root, '.poke-lab'), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(slot(client, {action: 'init', slot: 'main', roster: team('Pikachu')}), /symlink|symbolic/i);
  await assert.rejects(access(join(outside, 'state.sqlite')));
});

test('slot storage directly preserves omitted fields and rolls back failed promotion', async t => {
  const {slots, resolveTeam, promote, slotStatus} = await import('../dist/slots.js');
  const root = await mkdtemp(join(tmpdir(), 'poke-storage-'));
  const previous = process.env.POKE_LAB_ROOT;
  process.env.POKE_LAB_ROOT = root;
  t.after(async () => {
    if (previous === undefined) delete process.env.POKE_LAB_ROOT;
    else process.env.POKE_LAB_ROOT = previous;
    await rm(root, {recursive: true, force: true});
  });
  assert.deepEqual(await slotStatus(), {available: true, exists: false, heads: {}});
  const main = (await slots({action: 'init', slot: 'main', roster: team('Pikachu')})).data.head;
  const candidate = (await slots({action: 'stage', roster: team('Raichu'), expectedMain: main, expectedCandidate: null})).data.head;
  assert.deepEqual(await resolveTeam({slot: 'main', head: main}), [{species: 'Pikachu'}]);
  const before = await slotStatus();
  await assert.rejects(promote({main, candidate, contextId: 'a'.repeat(64), context: async () => 'b'.repeat(64)}), /Stale evaluation context/);
  assert.deepEqual(await slotStatus(), before);
  assert.deepEqual(await resolveTeam({slot: 'main', head: main}), [{species: 'Pikachu'}]);
  const {DatabaseSync} = await import('node:sqlite');
  const db = new DatabaseSync(join(root, '.poke-lab', 'state.sqlite'), {readOnly: true});
  try { assert.equal(db.prepare('SELECT COUNT(*) AS count FROM revisions').get().count, 2, 'failed promotion leaves no orphan revision'); }
  finally { db.close(); }
  const reopened = await connect(t, {root});
  assert.deepEqual((await slot(reopened, {action: 'list'})).heads, {main, candidate});
});
