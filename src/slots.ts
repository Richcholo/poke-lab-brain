import {createHash} from 'node:crypto';
import {lstatSync, mkdirSync, realpathSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {result, type Member} from './contracts.js';
import {workspaceRootSync} from './root.js';
import {slotSchema, teamInput, type SlotArgs, type TeamInput} from './workbench-contracts.js';

type Slot = {head: string; past: string; future: string};
type Revision = {head: string; parent: string | null; roster: string};
function exists(path: string) {
  try {
    const stat = lstatSync(path);
    if (stat.isSymbolicLink()) throw new Error('State storage must not be a symlink');
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}
function open(write = false): DatabaseSync | undefined {
  const root = workspaceRootSync();
  const directory = join(root, '.poke-lab');
  if (!exists(directory)) {
    if (!write) return;
    try { mkdirSync(directory, {mode: 0o700}); } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
  exists(directory);
  if (realpathSync(directory) !== directory) throw new Error('State storage must remain within the resolved workspace');
  const file = join(directory, 'state.sqlite');
  const present = exists(file);
  for (const suffix of ['-journal', '-wal', '-shm']) exists(file + suffix);
  if (!present && !write) return;
  const db = new DatabaseSync(file, {readOnly: !write, timeout: 5000});
  try {
    db.exec('PRAGMA trusted_schema=OFF;');
    if (write) db.exec(`
      CREATE TABLE IF NOT EXISTS revisions (head TEXT PRIMARY KEY, slot TEXT NOT NULL, parent TEXT, roster TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS slots (name TEXT PRIMARY KEY, head TEXT NOT NULL, past TEXT NOT NULL, future TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS checkpoints (slot TEXT NOT NULL, name TEXT NOT NULL, head TEXT NOT NULL, PRIMARY KEY(slot, name));
    `);
    return db;
  } catch (error) { db.close(); throw error; }
}
function heads(db?: DatabaseSync) {
  return Object.fromEntries(db ? (db.prepare('SELECT name, head FROM slots ORDER BY name').all() as {name: string; head: string}[])
    .map(row => [row.name, row.head]) : []);
}
function current(db: DatabaseSync, slot: string): Slot | undefined {
  return db.prepare('SELECT head, past, future FROM slots WHERE name = ?').get(slot) as Slot | undefined;
}
function requireHead(db: DatabaseSync, slot: string, expected: string | null) {
  const value = current(db, slot);
  if ((value?.head ?? null) !== expected) throw new Error(`Stale ${slot} head`);
  return value;
}
function revision(db: DatabaseSync, head: string): Revision {
  const row = db.prepare('SELECT head, parent, roster FROM revisions WHERE head = ?').get(head) as Revision | undefined;
  if (!row) throw new Error('Unknown revision');
  return row;
}
function append(db: DatabaseSync, slot: string, roster: Member[], parent: string | null) {
  const content = JSON.stringify({slot, parent, roster});
  const head = createHash('sha256').update(content).digest('hex');
  db.prepare('INSERT OR IGNORE INTO revisions (head, slot, parent, roster) VALUES (?, ?, ?, ?)').run(head, slot, parent, JSON.stringify(roster));
  return head;
}
function move(db: DatabaseSync, slot: string, head: string, past: string[], future: string[] = []) {
  db.prepare('INSERT INTO slots (name, head, past, future) VALUES (?, ?, ?, ?) ON CONFLICT(name) DO UPDATE SET head=excluded.head, past=excluded.past, future=excluded.future')
    .run(slot, head, JSON.stringify(past), JSON.stringify(future));
}
function get(db: DatabaseSync, slot: string, requested?: string) {
  const active = current(db, slot);
  if (!active) throw new Error(`Slot ${slot} is not initialized`);
  const row = revision(db, requested ?? active.head);
  return {slot, head: row.head, parent: row.parent, roster: JSON.parse(row.roster) as Member[],
    checkpoints: Object.fromEntries((db.prepare('SELECT name, head FROM checkpoints WHERE slot = ? ORDER BY name').all(slot) as {name: string; head: string}[])
      .map(checkpoint => [checkpoint.name, checkpoint.head]))};
}

export async function slotStatus(): Promise<{available: boolean; exists: boolean; heads?: object}> {
  const db = open();
  try { return {available: true, exists: !!db, heads: heads(db)}; } finally { db?.close(); }
}
export async function resolveTeam(input: TeamInput): Promise<Member[]> {
  const parsed = teamInput.parse(input);
  if (Array.isArray(parsed)) return structuredClone(parsed);
  const db = open();
  if (!db) throw new Error('Slot state does not exist');
  try {
    requireHead(db, parsed.slot, parsed.head);
    return get(db, parsed.slot, parsed.head).roster;
  } finally { db.close(); }
}
export async function slots(input: SlotArgs): Promise<object> {
  const args = slotSchema.parse(input);
  const write = args.action !== 'list' && args.action !== 'get';
  const db = open(write);
  if (!db) {
    if (args.action === 'list') return result({heads: {}}, []);
    throw new Error('Slot state does not exist');
  }
  try {
    if (args.action === 'list') return result({heads: heads(db)}, []);
    if (args.action === 'get') return result(get(db, args.slot, args.head), []);
    db.exec('BEGIN IMMEDIATE');
    try {
      let slot: string;
      if (args.action === 'init') {
        slot = args.slot;
        if (current(db, slot)) throw new Error(`Slot ${slot} is already initialized`);
        move(db, slot, append(db, slot, args.roster, null), []);
      } else if (args.action === 'stage') {
        slot = 'candidate';
        requireHead(db, 'main', args.expectedMain);
        const candidate = requireHead(db, slot, args.expectedCandidate);
        const parent = candidate?.head ?? args.expectedMain;
        move(db, slot, append(db, slot, args.roster, parent), [...(candidate ? JSON.parse(candidate.past) as string[] : []), parent]);
      } else {
        slot = args.slot;
        const active = requireHead(db, slot, args.expectedHead)!;
        const past: string[] = JSON.parse(active.past), future: string[] = JSON.parse(active.future);
        if (args.action === 'checkpoint') {
          db.prepare('INSERT INTO checkpoints (slot, name, head) VALUES (?, ?, ?)').run(slot, args.name, active.head);
        } else if (args.action === 'restore') {
          const checkpoint = db.prepare('SELECT head FROM checkpoints WHERE slot = ? AND name = ?').get(slot, args.name) as {head: string} | undefined;
          if (!checkpoint) throw new Error('Unknown checkpoint');
          move(db, slot, checkpoint.head, [...past, active.head]);
        } else if (args.action === 'undo') {
          const target = past.pop();
          if (!target) throw new Error('Nothing to undo');
          move(db, slot, target, past, [...future, active.head]);
        } else {
          const target = future.pop();
          if (!target) throw new Error('Nothing to redo');
          move(db, slot, target, [...past, active.head], future);
        }
      }
      const output = result({...get(db, slot), heads: heads(db)}, []);
      db.exec('COMMIT');
      return output;
    } catch (error) { db.exec('ROLLBACK'); throw error; }
  } finally { db.close(); }
}

// Promotion is deliberately not an action exposed by slots.
export async function promote(args: {main: string; candidate: string; contextId: string; context: () => Promise<string>}) {
  const db = open();
  if (!db) throw new Error('Slot state does not exist');
  db.close();
  const writable = open(true)!;
  try {
    writable.exec('BEGIN IMMEDIATE');
    try {
      const before = heads(writable);
      const main = requireHead(writable, 'main', args.main)!;
      requireHead(writable, 'candidate', args.candidate);
      const candidate = revision(writable, args.candidate);
      move(writable, 'main', append(writable, 'main', JSON.parse(candidate.roster) as Member[], main.head), [...JSON.parse(main.past) as string[], main.head]);
      if (await args.context() !== args.contextId) throw new Error('Stale evaluation context');
      const after = heads(writable);
      writable.exec('COMMIT');
      return {before, after};
    } catch (error) { writable.exec('ROLLBACK'); throw error; }
  } finally { writable.close(); }
}
