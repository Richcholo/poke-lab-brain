import {Dex} from '@pkmn/dex';
import {z} from 'zod';
import {format, limit, name, query} from './contracts.js';
import {canonical, hash} from './index-store.js';

export const forumFormats = ['gen9ou', 'gen9nationaldex'] as const;
export const forumKinds = ['core', 'role_compendium'] as const;
export type ForumFormat = typeof forumFormats[number];
export type ForumKind = typeof forumKinds[number];
export const forumVersion = 'forum-parser@1';
const dex = Dex.forGen(9);

export const forumSearchSchema = z.strictObject({kind: z.enum(forumKinds), id: name.optional(),
  query: query.optional(), format: format.optional(), limit});
export type ForumSearch = z.infer<typeof forumSearchSchema>;

export const forumFormatSchema = z.enum(forumFormats);
export const forumKindSchema = z.enum(forumKinds);
export const threadUrlSchema = z.string().max(2000).regex(
  /^https:\/\/www\.smogon\.com\/forums\/threads\/([a-z0-9][a-z0-9-]*)\.(\d+)\/$/,
  'Thread URL must be a canonical HTTPS Smogon thread URL');
export const decimalId = z.string().regex(/^(0|[1-9]\d*)$/, 'Identifier must be a decimal string');
export const utcTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/, 'Time must be UTC')
  .refine(value => !Number.isNaN(Date.parse(value)), 'Time must be valid UTC');
export const sha256Schema = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const speciesIdSchema = z.string().regex(/^[a-z0-9][a-z0-9-]*$/).refine(value => {
  const species = dex.species.get(value);
  return species.exists && species.id === value && species.gen <= 9 &&
    (!species.isNonstandard || ['Past', 'LGPE'].includes(species.isNonstandard));
}, 'Unknown Gen 9 form ID');
export const forumStyleIds = ['offensive', 'defensive', 'balanced', 'hyper-offense', 'offense', 'bulky-offense',
  'balance', 'stall', 'offensive-cores'] as const;
const styleSchema = z.enum(forumStyleIds);
const roleIdSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,60}$/);

export function pageUrl(threadUrl: string, page: number) {
  return page === 1 ? threadUrl : `${threadUrl.replace(/\/$/, '')}/page-${page}`;
}
export function postUrl(threadUrl: string, postId: string) { return `${threadUrl}post-${postId}`; }

export function speciesForm(label: string, aliases: Record<string, string> = {}) {
  const trimmed = label.trim();
  if (!trimmed) return undefined;
  const alias = Object.keys(aliases).find(key => key.trim().toLowerCase() === trimmed.toLowerCase());
  const value = (alias ? aliases[alias]! : trimmed).trim();
  const species = dex.species.get(value);
  if (!species.exists || species.gen > 9 || (species.isNonstandard && !['Past', 'LGPE'].includes(species.isNonstandard))) return undefined;
  if (species.name.toLowerCase() !== value.toLowerCase() && species.id !== value.toLowerCase()) return undefined;
  return {id: species.id, name: species.name};
}
export function speciesName(id: string) { return dex.species.get(id).name; }

export function forumRecordId(formatValue: string, kind: ForumKind, threadId: string, postId: string, key: string | string[]) {
  return hash(canonical([formatValue, kind, threadId, postId, key]));
}
export function forumCoreText(formatValue: string, memberIds: string[], style?: string) {
  const names = memberIds.map(speciesName);
  return `Core: ${names.join(' + ')} (${memberIds.join(', ')})${style ? `, ${style}` : ''} — ${formatValue} forum claim.`;
}
export function forumRoleText(formatValue: string, speciesId: string, roleId: string, roleLabel: string) {
  return `Role: ${speciesName(speciesId)} (${speciesId}) — ${roleLabel} [${roleId}], ${formatValue} forum claim.`;
}

const sourceSchema = z.strictObject({
  url: z.url().max(2000).refine(value => {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash;
  }, 'Source must be an attributed HTTPS URL without credentials'),
  retrievedAt: utcTime, snapshot: sha256Schema, generation: z.literal(9), format: forumFormatSchema,
});
const provenanceShape = {evidence: z.literal('forum_claim'), origin: z.enum(['resource', 'submission']),
  threadUrl: threadUrlSchema, threadId: decimalId, postId: decimalId,
  author: z.string().trim().min(1).max(100), fetchedAt: utcTime};
const coreRecordSchema = z.strictObject({
  kind: z.literal('core'), id: name, format: forumFormatSchema, text: z.string().min(1).max(32000),
  source: sourceSchema,
  data: z.strictObject({...provenanceShape, memberIds: z.array(speciesIdSchema).min(2).max(3), style: styleSchema.optional()}),
});
const roleRecordSchema = z.strictObject({
  kind: z.literal('role_compendium'), id: name, format: forumFormatSchema, text: z.string().min(1).max(32000),
  source: sourceSchema,
  data: z.strictObject({...provenanceShape, speciesId: speciesIdSchema, roleId: roleIdSchema,
    roleLabel: z.string().trim().min(1).max(100)}),
});
export const forumRecordSchema = z.discriminatedUnion('kind', [coreRecordSchema, roleRecordSchema])
  .superRefine((record, ctx) => {
    const issue = (message: string, path: string[] = []) => ctx.addIssue({code: 'custom', message, path});
    if (record.source.format !== record.format) issue('Source format must match record format', ['source', 'format']);
    if (record.data.fetchedAt !== record.source.retrievedAt) issue('Capture and retrieval times must match', ['data', 'fetchedAt']);
    if (record.source.url !== postUrl(record.data.threadUrl, record.data.postId)) issue('Source URL must be the canonical post permalink', ['source', 'url']);
    if (/\.(\d+)\/$/.exec(record.data.threadUrl)?.[1] !== record.data.threadId) issue('Thread URL and thread ID must match', ['data', 'threadUrl']);
    if (record.kind === 'core') {
      const ids = record.data.memberIds;
      if (new Set(ids).size !== ids.length || ids.some((id, index) => index > 0 && ids[index - 1]! >= id)) {
        issue('Core members must be distinct and sorted', ['data', 'memberIds']);
      }
      if (record.id !== forumRecordId(record.format, 'core', record.data.threadId, record.data.postId, ids)) issue('Record ID does not match claim identity', ['id']);
      if (record.text !== forumCoreText(record.format, ids, record.data.style)) issue('Core text must be derived from canonical claim fields', ['text']);
    } else {
      const {speciesId, roleId, roleLabel} = record.data;
      if (record.id !== forumRecordId(record.format, 'role_compendium', record.data.threadId, record.data.postId, [speciesId, roleId])) {
        issue('Record ID does not match claim identity', ['id']);
      }
      if (record.text !== forumRoleText(record.format, speciesId, roleId, roleLabel)) issue('Role text must be derived from canonical claim fields', ['text']);
    }
  });
export type ForumRecord = z.infer<typeof forumRecordSchema>;

export const forumSourceThreadSchema = z.strictObject({
  format: forumFormatSchema, kind: forumKindSchema, threadUrl: threadUrlSchema, threadId: decimalId,
  resourcePostIds: z.array(decimalId).min(1).max(100),
  access: z.strictObject({approved: z.literal(true), notes: z.string().trim().min(1).max(2000)}),
  headings: z.record(z.string().trim().min(1).max(100), z.union([z.string(), z.null()])),
  aliases: z.record(z.string().trim().min(1).max(100), z.string().trim().min(1).max(100)),
}).superRefine((thread, ctx) => {
  const issue = (message: string, path: string[]) => ctx.addIssue({code: 'custom', message, path});
  if (!thread.threadUrl.endsWith(`.${thread.threadId}/`)) issue('Thread URL and thread ID must match', ['threadId']);
  if (new Set(thread.resourcePostIds).size !== thread.resourcePostIds.length) issue('Resource post IDs must be distinct', ['resourcePostIds']);
  const labels = Object.keys(thread.headings);
  if (!labels.length) issue('At least one recognized heading is required', ['headings']);
  for (const [label, value] of Object.entries(thread.headings)) {
    if (thread.kind === 'core') {
      if (value !== null && !styleSchema.safeParse(value).success) issue(`Unknown core style for heading ${label}`, ['headings', label]);
    } else if (!value || !roleIdSchema.safeParse(value).success) issue(`Unknown role heading mapping for ${label}`, ['headings', label]);
  }
});
export const forumSourcesSchema = z.strictObject({
  schemaVersion: z.literal(1), mappingVersion: z.string().trim().min(1).max(100),
  threads: z.array(forumSourceThreadSchema).length(4),
}).superRefine((sources, ctx) => {
  const seen = new Set<string>();
  for (const [index, thread] of sources.threads.entries()) {
    const key = `${thread.format}/${thread.kind}`;
    if (seen.has(key)) ctx.addIssue({code: 'custom', message: `Duplicate forum source slot ${key}`, path: ['threads', index]});
    seen.add(key);
  }
  for (const formatValue of forumFormats) for (const kind of forumKinds) {
    if (!seen.has(`${formatValue}/${kind}`)) ctx.addIssue({code: 'custom', message: `Missing forum source slot ${formatValue}/${kind}`, path: ['threads']});
  }
});
export type ForumSources = z.infer<typeof forumSourcesSchema>;
export type ForumSourceThread = z.infer<typeof forumSourceThreadSchema>;

export const pendingForumSourceSlots = [
  {format: 'gen9ou', kind: 'core', status: 'pending_source_review' as const,
    threadUrl: 'https://www.smogon.com/forums/threads/sv-ou-good-cores.3732908/', threadId: '3732908',
    resourcePostIds: [], access: 'pending review', headings: {}, aliases: {}},
  {format: 'gen9ou', kind: 'role_compendium', status: 'pending_source_review' as const,
    threadUrl: 'https://www.smogon.com/forums/threads/sv-ou-role-compendium.3713852/', threadId: '3713852',
    resourcePostIds: [], access: 'pending review', headings: {}, aliases: {}},
  {format: 'gen9nationaldex', kind: 'core', status: 'pending_source_review' as const,
    threadUrl: 'https://www.smogon.com/forums/threads/national-dex-good-cores-updated-5-14-23.3716581/', threadId: '3716581',
    resourcePostIds: [], access: 'pending review', headings: {}, aliases: {}},
  {format: 'gen9nationaldex', kind: 'role_compendium', status: 'pending_source_review' as const,
    threadUrl: 'https://www.smogon.com/forums/threads/national-dex-role-compendium-newly-updated-6-21-25.3716506/', threadId: '3716506',
    resourcePostIds: [], access: 'pending review', headings: {}, aliases: {}},
];
