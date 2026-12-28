import {relative, resolve} from 'node:path';
import type {DatabaseSync} from 'node:sqlite';
import {pathToFileURL} from 'node:url';
import {result, type Source} from './contracts.js';
import {boundedJson, canonical, defaultForumIndex, defaultKnowledgeIndex, hash, indexSnapshot, localPath, openIndexFile,
  samePath, writeIndex} from './index-store.js';
import {pendingForumSourceSlots, forumRecordSchema, forumSearchSchema, type ForumKind, type ForumRecord, type ForumSearch}
  from './forum-contracts.js';
import {captureForum, validateForumCapture} from './forum-capture.js';
import {workspaceRoot} from './root.js';

export type ForumRead = {available: boolean; records: ForumRecord[]; snapshot: string | null; sources: Source[]};

async function forumLocations() {
  const root = await workspaceRoot();
  return {root, index: localPath(root, defaultForumIndex)};
}

export async function readForum(kind: ForumKind, filters: {id?: string; query?: string; format?: string; limit?: number} = {}): Promise<ForumRead> {
  const args = forumSearchSchema.parse({kind, ...filters});
  let db: DatabaseSync | undefined;
  try {
    const {root, index} = await forumLocations();
    db = await openIndexFile(root, index);
    const snapshot = indexSnapshot(db);
    const entry = db.prepare("SELECT value FROM metadata WHERE key = 'manifest'").get();
    if (!entry || typeof entry.value !== 'string') throw new Error('Forum manifest missing');
    if ((JSON.parse(entry.value) as {forum?: unknown}).forum !== true) throw new Error('Not a forum index');
    const clauses = ['r.kind = ?'];
    const values: (string | number)[] = [args.kind];
    if (args.id !== undefined) { clauses.push('r.id = ?'); values.push(args.id); }
    if (args.format !== undefined) { clauses.push('r.format = ?'); values.push(args.format); }
    if (args.query) {
      const tokens = args.query.match(/[\p{L}\p{N}_]+/gu) ?? [];
      if (!tokens.length) return {available: true, records: [], snapshot, sources: []};
      clauses.push('r.rowid IN (SELECT rowid FROM discovery WHERE discovery MATCH ?)');
      values.push(tokens.map(token => `"${token}"`).join(' AND '));
    }
    const rows = db.prepare(`SELECT r.payload FROM records r WHERE ${clauses.join(' AND ')}
      ORDER BY CASE json_extract(r.payload, '$.data.origin') WHEN 'resource' THEN 0 ELSE 1 END, r.id, r.payload LIMIT ?`)
      .all(...values, args.limit);
    const records = rows.map(row => forumRecordSchema.parse(boundedJson(String(row.payload))));
    const sources = [...new Map(records.map(record => [canonical(record.source), record.source])).values()];
    return {available: true, records, snapshot, sources};
  } catch { return {available: false, records: [], snapshot: null, sources: []}; }
  finally { db?.close(); }
}

export async function searchForum(args: ForumSearch): Promise<object> {
  const {kind, ...filters} = forumSearchSchema.parse(args);
  const read = await readForum(kind, filters);
  return result({kind, ...read}, read.sources,
    read.available ? ['Forum claims are unverified user suggestions; unresolved entries are excluded and no claim is engine evidence.'] :
      ['Local forum index is absent, invalid, or unreadable; run the explicit offline forum build.'],
    read.available ? (read.records.length ? 'ok' : 'empty') : 'unavailable');
}

export async function buildForum(sourcesPath: string, captureDirInput: string) {
  const {root, index: forumIndex} = await forumLocations();
  let v2Index: string | null = null;
  try { v2Index = localPath(root, process.env.POKE_LAB_INDEX || defaultKnowledgeIndex); } catch { v2Index = null; }
  if (v2Index && samePath(v2Index, forumIndex)) throw new Error('Forum index cannot overlap the V2 knowledge index');
  for (const input of [sourcesPath, captureDirInput]) {
    if (samePath(localPath(root, input), forumIndex)) throw new Error('Forum index cannot overwrite its build inputs');
  }
  const validation = await validateForumCapture(root, sourcesPath, captureDirInput);
  for (const thread of validation.report.threads) {
    if (thread.counts.accepted < 1) {
      throw new Error(`Forum build requires at least one accepted ${thread.kind} claim for ${thread.format}`);
    }
  }
  const payloads = validation.records.map(canonical).sort();
  const capturePath = relative(root, validation.capture.captureDir).split(/[\\/]/).join('/');
  const snapshot = hash(canonical({schemaVersion: 1, versions: validation.report.versions,
    capture: {path: capturePath, manifestHash: validation.capture.manifestHash}, records: payloads}));
  const manifest = {schemaVersion: 1, forum: true, snapshot, versions: validation.report.versions,
    capture: {path: capturePath, manifestHash: validation.capture.manifestHash},
    inputs: [{path: capturePath, snapshot: validation.capture.manifestHash, records: payloads.length}],
    threads: validation.report.threads.map(thread => ({format: thread.format, kind: thread.kind, threadId: thread.threadId,
      threadUrl: thread.threadUrl, pages: thread.pages, counts: thread.counts})),
    totals: validation.report.totals, records: payloads.length};
  await writeIndex(root, forumIndex, manifest, payloads);
  return {...manifest, report: validation.report};
}

const usage = 'Usage: node dist/forum.js sources | validate --sources <json> --capture <dir> | build --sources <json> --capture <dir> | capture --sources <json> --out <dir>';

function flags(args: string[], names: string[]): Record<string, string> {
  if (args.length !== names.length * 2) throw new Error(usage);
  const parsed: Record<string, string> = {};
  for (let index = 0; index < args.length; index += 2) {
    const key = args[index]!;
    const value = args[index + 1];
    if (!names.includes(key) || !value || value.startsWith('--') || Object.hasOwn(parsed, key)) throw new Error(usage);
    parsed[key] = value;
  }
  if (names.some(name => !Object.hasOwn(parsed, name))) throw new Error(usage);
  return parsed;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const [command, ...rest] = process.argv.slice(2);
    if (command === 'sources') {
      if (rest.length) throw new Error(usage);
      console.log(JSON.stringify({schemaVersion: 1, status: 'pending_source_review', slots: pendingForumSourceSlots}));
    } else if (command === 'validate' || command === 'build' || command === 'capture') {
      const parsed = flags(rest, command === 'capture' ? ['--sources', '--out'] : ['--sources', '--capture']);
      const {root} = await forumLocations();
      if (command === 'capture') console.log(JSON.stringify(await captureForum(root, parsed['--sources']!, parsed['--out']!)));
      else if (command === 'validate') console.log(JSON.stringify((await validateForumCapture(root, parsed['--sources']!, parsed['--capture']!)).report));
      else console.log(JSON.stringify(await buildForum(parsed['--sources']!, parsed['--capture']!)));
    } else {
      throw new Error(usage);
    }
  } catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
}
