import {createHash, randomUUID} from 'node:crypto';
import {constants} from 'node:fs';
import {lstat, mkdir, open, rename, unlink} from 'node:fs/promises';
import {dirname, isAbsolute, join, relative, resolve, sep} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {workspaceRoot} from './root.js';
import type {KnowledgeRecord} from './workbench-contracts.js';

export const maxInputBytes = 8 * 1024 * 1024;
export const maxIndexBytes = 128 * 1024 * 1024;
export const maxRecords = 20000;
export const defaultKnowledgeIndex = '.poke-lab/knowledge.sqlite';
export const defaultForumIndex = '.poke-lab/forum.sqlite';

export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') return `{${Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([key, child]) => `${JSON.stringify(key)}:${canonical(child)}`).join(',')}}`;
  return JSON.stringify(value)!;
}
export const hash = (text: string) => `sha256:${createHash('sha256').update(text).digest('hex')}`;

export function boundedJson(text: string): unknown {
  const value: unknown = JSON.parse(text);
  const stack = [{value, depth: 0}];
  let nodes = 0;
  while (stack.length) {
    const entry = stack.pop()!;
    if (++nodes > 200000 || entry.depth > 32) throw new Error('Knowledge JSON exceeds structural limits');
    if (typeof entry.value === 'number' && !Number.isFinite(entry.value)) throw new Error('Knowledge JSON numbers must be finite');
    if (typeof entry.value === 'string' && entry.value.length > 32000) throw new Error('Knowledge value exceeds 32000 characters');
    if (entry.value !== null && typeof entry.value === 'object') {
      for (const child of Object.values(entry.value)) stack.push({value: child, depth: entry.depth + 1});
    }
  }
  return value;
}

export function localPath(root: string, value: string): string {
  if (!value || value.split(/[\\/]/).includes('..')) throw new Error('Knowledge paths cannot contain traversal');
  const path = resolve(root, value);
  const rest = relative(root, path);
  if (rest.startsWith(`..${sep}`) || rest === '..' || isAbsolute(rest)) throw new Error('Knowledge paths must stay inside the workspace root');
  return path;
}

export async function noSymlinks(root: string, path: string, allowMissing = false) {
  let cursor = root;
  for (const segment of relative(root, path).split(sep).filter(Boolean)) {
    cursor = join(cursor, segment);
    try {
      if ((await lstat(cursor)).isSymbolicLink()) throw new Error('Knowledge paths cannot use symlinks');
    } catch (error) {
      if (allowMissing && (error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
  }
}

export async function knowledgeLocations() {
  const root = await workspaceRoot();
  const index = localPath(root, process.env.POKE_LAB_INDEX || defaultKnowledgeIndex);
  if (samePath(index, localPath(root, defaultForumIndex))) throw new Error('V2 knowledge index cannot overlap the forum index');
  return {root, index};
}

export const samePath = (a: string, b: string) => process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;

export async function openIndexFile(root: string, index: string): Promise<DatabaseSync> {
  await noSymlinks(root, index);
  const handle = await open(index, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > maxIndexBytes) throw new Error('Knowledge index must be a regular file under 128 MiB');
    const header = Buffer.alloc(20);
    await handle.read(header, 0, header.length, 0);
    // SQLite read-only WAL readers can still create sidecars; only offline DELETE-mode builds are eligible.
    if (header.toString('ascii', 0, 16) !== 'SQLite format 3\0' || header[18] !== 1 || header[19] !== 1) {
      throw new Error('Knowledge index must be a published rollback-journal SQLite build');
    }
  } finally { await handle.close(); }
  const db = new DatabaseSync(index, {readOnly: true, allowExtension: false});
  try {
    db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY;');
    return db;
  } catch (error) { db.close(); throw error; }
}

export function indexSnapshot(db: DatabaseSync): string {
  const entry = db.prepare("SELECT value FROM metadata WHERE key = 'manifest'").get();
  if (!entry || typeof entry.value !== 'string') throw new Error('Knowledge manifest missing');
  const manifest = JSON.parse(entry.value) as {schemaVersion?: unknown; snapshot?: unknown};
  if (manifest.schemaVersion !== 1 || typeof manifest.snapshot !== 'string' || !/^sha256:[a-f0-9]{64}$/.test(manifest.snapshot)) {
    throw new Error('Knowledge manifest invalid');
  }
  return manifest.snapshot;
}

export async function readBoundedFile(root: string, inputPath: string): Promise<{path: string; bytes: Buffer}> {
  const input = localPath(root, inputPath);
  await noSymlinks(root, input);
  const handle = await open(input, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > maxInputBytes) throw new Error('Knowledge input must be a regular file under 8 MiB');
    const buffer = Buffer.alloc(maxInputBytes + 1);
    let size = 0;
    while (size < buffer.length) {
      const {bytesRead} = await handle.read(buffer, size, buffer.length - size, null);
      if (!bytesRead) break;
      size += bytesRead;
    }
    if (size > maxInputBytes) throw new Error('Knowledge input exceeds 8 MiB');
    return {path: input, bytes: buffer.subarray(0, size)};
  } finally { await handle.close(); }
}

export async function writeIndex(root: string, index: string, manifest: object, payloads: string[]) {
  await noSymlinks(root, index, true);
  await mkdir(dirname(index), {recursive: true});
  await noSymlinks(root, index, true);
  try {
    if (!(await lstat(index)).isFile()) throw new Error('Refusing to replace a non-regular knowledge index');
  } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  const temporary = `${index}.${randomUUID()}.tmp`;
  let db: DatabaseSync | undefined;
  try {
    const temporaryHandle = await open(temporary, 'wx', 0o600);
    await temporaryHandle.close();
    db = new DatabaseSync(temporary, {allowExtension: false});
    db.exec(`PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL;
      CREATE TABLE metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE records (kind TEXT NOT NULL, id TEXT NOT NULL, format TEXT, month TEXT, rating INTEGER, payload TEXT NOT NULL);
      CREATE INDEX exact_records ON records(kind,id,format,month,rating);
      CREATE VIRTUAL TABLE discovery USING fts5(id,text);
      BEGIN;`);
    db.prepare('INSERT INTO metadata VALUES (?,?)').run('manifest', canonical(manifest));
    const insert = db.prepare('INSERT INTO records VALUES (?,?,?,?,?,?)');
    const discover = db.prepare('INSERT INTO discovery(rowid,id,text) VALUES (?,?,?)');
    for (const payload of payloads) {
      const record = JSON.parse(payload) as KnowledgeRecord;
      const {lastInsertRowid} = insert.run(record.kind, record.id, record.format ?? null, record.month ?? null, record.rating ?? null, payload);
      discover.run(lastInsertRowid, record.id, record.text);
    }
    db.exec('COMMIT;');
    db.close();
    db = undefined;
    if ((await lstat(temporary)).size > maxIndexBytes) throw new Error('Knowledge index exceeds 128 MiB');
    const published = await open(temporary, 'r+');
    try { await published.sync(); } finally { await published.close(); }
    await noSymlinks(root, index, true);
    await rename(temporary, index);
  } finally {
    db?.close();
    await unlink(temporary).catch(error => { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; });
  }
}
