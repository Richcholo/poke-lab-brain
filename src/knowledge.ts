import {createHash, randomUUID} from 'node:crypto';
import {constants} from 'node:fs';
import {lstat, mkdir, open, realpath, rename, unlink} from 'node:fs/promises';
import {dirname, isAbsolute, join, relative, resolve, sep} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {pathToFileURL} from 'node:url';
import {crc32} from 'node:zlib';
import {fromBufferPromise} from 'yauzl';
import {z} from 'zod';
import {format, limit, name, query, result} from './contracts.js';
import {knowledgeKinds, type KnowledgeKind, type KnowledgeRecord, type KnowledgeFilter, type KnowledgeRead} from './workbench-contracts.js';

const maxInputBytes = 8 * 1024 * 1024;
const maxIndexBytes = 128 * 1024 * 1024;
const maxRecords = 20000;
const month = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/);
const rating = z.number().int().min(0).max(3000);
export const knowledgeSearchSchema = z.strictObject({kind: z.enum(knowledgeKinds), id: name.optional(),
  query: query.optional(), format: format.optional(), month: month.optional(), rating: rating.optional(), limit});
const sourceSchema = z.strictObject({
  url: z.url().max(2000).refine(value => {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password;
  }, 'Source must be an attributed HTTP(S) URL without credentials'),
  retrievedAt: z.iso.datetime({offset: true}), snapshot: z.string().min(1).max(200),
  generation: z.number().int().min(1).max(9).optional(), format: format.optional(),
});
const recordSchema = z.strictObject({kind: z.enum(knowledgeKinds), id: name,
  text: z.string().min(1).max(32000), source: sourceSchema,
  format: format.optional(), month: month.optional(), rating: rating.optional(), data: z.record(z.string().max(200), z.unknown()),
});
const inputSchema = z.strictObject({schemaVersion: z.literal(1), attribution: z.string().min(1).max(4000),
  records: z.array(recordSchema).max(maxRecords)});

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') return `{${Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([key, child]) => `${JSON.stringify(key)}:${canonical(child)}`).join(',')}}`;
  return JSON.stringify(value)!;
}
const hash = (text: string) => `sha256:${createHash('sha256').update(text).digest('hex')}`;

function boundedJson(text: string): unknown {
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

function localPath(root: string, value: string): string {
  if (!value || value.split(/[\\/]/).includes('..')) throw new Error('Knowledge paths cannot contain traversal');
  const path = resolve(root, value);
  const rest = relative(root, path);
  if (rest.startsWith(`..${sep}`) || rest === '..' || isAbsolute(rest)) throw new Error('Knowledge paths must stay inside POKE_LAB_ROOT');
  return path;
}

async function noSymlinks(root: string, path: string, allowMissing = false) {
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

async function locations() {
  const root = await realpath(process.env.POKE_LAB_ROOT ?? process.cwd());
  const index = localPath(root, process.env.POKE_LAB_INDEX || '.poke-lab/knowledge.sqlite');
  return {root, index};
}

async function openIndex(): Promise<DatabaseSync> {
  const {root, index} = await locations();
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

function indexSnapshot(db: DatabaseSync): string {
  const entry = db.prepare("SELECT value FROM metadata WHERE key = 'manifest'").get();
  if (!entry || typeof entry.value !== 'string') throw new Error('Knowledge manifest missing');
  const manifest = JSON.parse(entry.value) as {schemaVersion?: unknown; snapshot?: unknown};
  if (manifest.schemaVersion !== 1 || typeof manifest.snapshot !== 'string' || !/^sha256:[a-f0-9]{64}$/.test(manifest.snapshot)) {
    throw new Error('Knowledge manifest invalid');
  }
  return manifest.snapshot;
}

export async function knowledgeStatus(): Promise<{available: boolean; snapshot: string | null}> {
  let db: DatabaseSync | undefined;
  try {
    db = await openIndex();
    const snapshot = indexSnapshot(db);
    db.prepare('SELECT id FROM records LIMIT 1').get();
    db.prepare('SELECT rowid FROM discovery LIMIT 1').get();
    return {available: true, snapshot};
  } catch { return {available: false, snapshot: null}; }
  finally { db?.close(); }
}

export async function readKnowledge(kind: KnowledgeKind, filters: KnowledgeFilter = {}): Promise<KnowledgeRead> {
  const args = knowledgeSearchSchema.parse({kind, ...filters});
  let db: DatabaseSync | undefined;
  try {
    db = await openIndex();
    const snapshot = indexSnapshot(db);
    const clauses = ['r.kind = ?'];
    const values: (string | number)[] = [args.kind];
    for (const key of ['id', 'format', 'month', 'rating'] as const) {
      if (args[key] !== undefined) { clauses.push(`r.${key} = ?`); values.push(args[key]); }
    }
    if (args.query) {
      const tokens = args.query.match(/[\p{L}\p{N}_]+/gu) ?? [];
      if (!tokens.length) return {available: true, records: [], snapshot, sources: []};
      clauses.push('r.rowid IN (SELECT rowid FROM discovery WHERE discovery MATCH ?)');
      values.push(tokens.map(token => `"${token}"`).join(' AND '));
    }
    const rows = db.prepare(`SELECT r.payload FROM records r WHERE ${clauses.join(' AND ')}
      ORDER BY r.id, COALESCE(r.format,''), COALESCE(r.month,''), COALESCE(r.rating,-1), r.payload LIMIT ?`).all(...values, filters.limit === undefined ? maxRecords : args.limit);
    const records: KnowledgeRecord[] = rows.map(row => recordSchema.parse(boundedJson(String(row.payload))));
    const sources = [...new Map(records.map(record => [canonical(record.source), record.source])).values()];
    return {available: true, records, snapshot, sources};
  } catch { return {available: false, records: [], snapshot: null, sources: []}; }
  finally { db?.close(); }
}

export async function searchKnowledge(args: z.infer<typeof knowledgeSearchSchema>): Promise<object> {
  const {kind, ...filters} = knowledgeSearchSchema.parse(args);
  const read = await readKnowledge(kind, filters);
  return result({kind, ...read}, read.sources,
    read.available ? ['Local snapshot evidence only; missing fields and acquisition conditions remain unresolved.'] :
      ['Local knowledge index is absent, invalid, or unreadable; run the explicit offline knowledge build.'],
    read.available ? (read.records.length ? 'ok' : 'empty') : 'unavailable');
}

async function archiveManifest(bytes: Buffer): Promise<Buffer> {
  const zip = await fromBufferPromise(bytes, {lazyEntries: true, strictFileNames: true, validateEntrySizes: true});
  try {
    if (zip.entryCount !== 1) throw new Error('Knowledge bundle must contain exactly one manifest.json entry');
    let manifest: Buffer | undefined;
    let compressed = 0;
    let decompressed = 0;
    for await (const entry of zip.eachEntry()) {
      if (/[\\\0]/.test(entry.fileName) || entry.fileName.startsWith('/') || /^[a-z]:/i.test(entry.fileName) ||
        entry.fileName.split('/').includes('..') || entry.fileName !== 'manifest.json' ||
        !entry.fileNameRaw.equals(Buffer.from('manifest.json')) || manifest) throw new Error('Unsafe or unexpected archive entry path');
      const type = (entry.externalFileAttributes >>> 16) & 0xf000;
      if ((type !== 0 && type !== 0x8000) || (entry.externalFileAttributes & 0x10)) throw new Error('Archive entry must be a regular file, not a symlink');
      if (entry.generalPurposeBitFlag & 0x2041) throw new Error('Encrypted archive entries are unsupported');
      if (![0, 8].includes(entry.compressionMethod)) throw new Error('Unsupported archive compression method');
      compressed += entry.compressedSize;
      decompressed += entry.uncompressedSize;
      if (compressed > maxInputBytes || decompressed > maxInputBytes) throw new Error('Archive sizes exceed 8 MiB');
      const local = await zip.readLocalFileHeaderPromise(entry);
      if (!local.fileName.equals(entry.fileNameRaw) || local.generalPurposeBitFlag !== entry.generalPurposeBitFlag ||
        local.compressionMethod !== entry.compressionMethod || (!(entry.generalPurposeBitFlag & 8) &&
          (local.compressedSize !== entry.compressedSize || local.uncompressedSize !== entry.uncompressedSize || local.crc32 !== entry.crc32))) {
        throw new Error('Archive local header does not match its entry');
      }
      const stream = await zip.openReadStreamPromise(entry);
      const chunks: Buffer[] = [];
      let size = 0;
      let checksum = 0;
      for await (const chunk of stream) {
        size += chunk.length;
        if (size > maxInputBytes) throw new Error('Decompressed archive exceeds 8 MiB');
        checksum = crc32(chunk, checksum);
        chunks.push(chunk);
      }
      if (size !== entry.uncompressedSize || checksum !== entry.crc32) throw new Error('Archive entry size or checksum mismatch');
      manifest = Buffer.concat(chunks, size);
    }
    if (!manifest) throw new Error('Knowledge bundle manifest missing');
    return manifest;
  } finally { zip.close(); }
}

async function buildKnowledge(inputPath: string, archive = false) {
  const {root, index} = await locations();
  const input = localPath(root, inputPath);
  await noSymlinks(root, input);
  const handle = await open(input, constants.O_RDONLY | constants.O_NOFOLLOW);
  let bytes: Buffer;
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
    bytes = buffer.subarray(0, size);
  } finally { await handle.close(); }
  const text = new TextDecoder('utf-8', {fatal: true}).decode(archive ? await archiveManifest(bytes) : bytes);
  const inputManifest = inputSchema.parse(boundedJson(text));
  const payloads = inputManifest.records.map(canonical).sort();
  if (new Set(payloads).size !== payloads.length) throw new Error('Duplicate knowledge record');
  const normalized = {...inputManifest, records: payloads.map(payload => JSON.parse(payload))};
  const snapshot = hash(canonical(normalized));
  const manifest = {schemaVersion: 1, snapshot, attribution: inputManifest.attribution,
    inputs: [{path: relative(root, input).split(sep).join('/'), snapshot, records: payloads.length}],
    snapshots: [...new Set(inputManifest.records.map(record => record.source.snapshot))].sort(), records: payloads.length};
  await noSymlinks(root, index, true);
  await mkdir(dirname(index), {recursive: true});
  await noSymlinks(root, index, true);
  try {
    if (!(await lstat(index)).isFile()) throw new Error('Refusing to replace a non-regular knowledge index');
  } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  if (input === index) throw new Error('Knowledge index cannot replace its input');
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
    return manifest;
  } finally {
    db?.close();
    await unlink(temporary).catch(error => { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const args = process.argv.slice(2);
    if (args.length !== 2 || !['--input', '--archive'].includes(args[0]!) || !args[1]) {
      throw new Error('Usage: node dist/knowledge.js --input <manifest-json> | --archive <bundle.zip>');
    }
    console.log(JSON.stringify(await buildKnowledge(args[1], args[0] === '--archive')));
  } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
}
