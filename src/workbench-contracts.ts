import {z} from 'zod';
import {name, roster, stats, type Member, type Source} from './contracts.js';
import {calculationContextSchema} from './calculation-context.js';
import {damageSchema} from './calculation.js';

export const slotName = z.enum(['main', 'candidate', 'ref']);
export const head = z.string().regex(/^[a-f0-9]{64}$/);
export const pinnedTeam = z.strictObject({slot: slotName, head});
export const teamInput = z.union([roster, pinnedTeam]);
export type TeamInput = z.infer<typeof teamInput>;
export const scopeSchema = z.strictObject({
  format: calculationContextSchema.shape.format.optional(),
  challenge: z.boolean().default(false),
  cobbleverse: z.strictObject({buckets: z.array(name).min(1).max(30), conditions: z.array(name).max(50).default([])}).optional(),
  opponent: roster.optional(), trainer: name.optional(),
}).refine(value => !(value.opponent && value.trainer), 'Choose opponent or trainer, not both');
export type Scope = z.infer<typeof scopeSchema>;
export const evaluationInput = z.strictObject({roster: roster.optional(), team: pinnedTeam.optional(),
  scope: scopeSchema.optional(), opponent: roster.optional(), detail: z.enum(['summary', 'full']).default('summary'),
}).refine(value => (value.roster === undefined) !== (value.team === undefined), 'Supply exactly one roster or pinned team')
  .refine(value => !(value.opponent && (value.scope?.opponent || value.scope?.trainer)), 'Opponent scope is ambiguous');

export const knowledgeKinds = ['pokemon', 'moves', 'abilities', 'items', 'learnsets', 'sets', 'research', 'usage', 'spawn', 'trainers', 'profiles'] as const;
export type KnowledgeKind = typeof knowledgeKinds[number];
export type KnowledgeRecord = {id: string; kind: KnowledgeKind; text: string; source: Source;
  format?: string; month?: string; rating?: number; data: Record<string, unknown>};
export type KnowledgeFilter = {id?: string; query?: string; format?: string; month?: string; rating?: number; limit?: number};
export type KnowledgeRead = {available: boolean; records: KnowledgeRecord[]; snapshot: string | null; sources: Source[]};

export type Finding = {code: string; message: string; memberIndex?: number};
export type Legality = {status: 'pass' | 'fail' | 'unknown'; errors: Finding[]; unresolved: Finding[];
  checks: (Finding & {status: 'pass' | 'fail' | 'unknown'})[]; scope: string; warnings: Finding[]};
export type Verdict = 'covered' | 'conditional' | 'exposed' | 'unknown';
export type MatchupRow = {id: string; threatId: string; scenarioId: string; verdict: Verdict;
  evidence: object[]; unresolved: Finding[]; metrics: Record<string, number>};
export type AuditProfile = {id: string; format: string; snapshot: string; rows: MatchupRow[];
  bottlenecks: {id: string; verdict: Verdict; rowIds: string[]; evidence: object[]}[];
  metrics: Record<string, number>; unresolved: Finding[]};
export type TeamEvaluation = {status: 'ok' | 'unresolved' | 'needs_context' | 'unavailable'; contextId: string;
  roster: Member[]; legality: Legality; profiles: AuditProfile[]; metrics: Record<string, number>;
  unresolved: Finding[]; sources: Source[]; limitations: string[]};

export const scenarioSchema = z.strictObject({id: name, label: name,
  field: damageSchema.shape.field.unwrap(), threat: damageSchema.shape.attacker,
  context: damageSchema.shape.context,
  move: name, entry: z.enum(['revenge', 'switch', 'repeated']).default('switch'),
  chip: z.number().int().min(0).max(10000).default(0),
  boosts: damageSchema.shape.attacker.shape.boosts.optional(),
});
export const threatProfileSchema = z.strictObject({id: name, format: calculationContextSchema.shape.format,
  reviewed: z.literal(true), reviewBasis: z.string().min(1).max(2000), scenarios: z.array(scenarioSchema).min(1).max(60)});

export const slotSchema = z.discriminatedUnion('action', [
  z.strictObject({action: z.literal('list')}),
  z.strictObject({action: z.literal('get'), slot: slotName, head: head.optional()}),
  z.strictObject({action: z.literal('init'), slot: z.enum(['main', 'ref']), roster}),
  z.strictObject({action: z.literal('stage'), roster, expectedMain: head, expectedCandidate: head.nullable()}),
  z.strictObject({action: z.enum(['undo', 'redo']), slot: z.enum(['main', 'candidate']), expectedHead: head}),
  z.strictObject({action: z.literal('checkpoint'), slot: z.enum(['main', 'candidate']), expectedHead: head, name}),
  z.strictObject({action: z.literal('restore'), slot: z.enum(['main', 'candidate']), expectedHead: head, name}),
]);
export type SlotArgs = z.infer<typeof slotSchema>;
export const editSchema = z.discriminatedUnion('kind', [
  z.strictObject({kind: z.literal('member'), memberIndex: z.number().int().min(0).max(5), member: roster.element}),
  z.strictObject({kind: z.literal('move'), memberIndex: z.number().int().min(0).max(5), moveIndex: z.number().int().min(0).max(3), move: name}),
  z.strictObject({kind: z.literal('item'), memberIndex: z.number().int().min(0).max(5), item: z.string().trim().max(100)}),
  z.strictObject({kind: z.literal('evs'), memberIndex: z.number().int().min(0).max(5), evs: stats(252).required()}),
]);
export type Edit = z.infer<typeof editSchema>;
export const maxEvals = z.number().int().min(1).max(250).default(50);
export const goalSchema = z.strictObject({metric: name, direction: z.enum(['up', 'down', 'flat'])});
const sandboxFields = {base: teamInput, scope: scopeSchema.optional(), max_evals: maxEvals};
export const whatIfSchema = z.strictObject({...sandboxFields, proposals: z.array(editSchema).min(1).max(250)});
export const ablateSchema = z.strictObject({...sandboxFields, components: z.array(z.enum(['members', 'moves', 'items', 'evs'])).min(1).max(4), pairwise: z.boolean().default(false)});
export const optimizeSchema = z.strictObject({...sandboxFields, goal: goalSchema.extend({direction: z.enum(['up', 'down'])}), candidates: z.array(editSchema).min(1).max(250)});
export const verifySchema = z.strictObject({base: teamInput, proposed: teamInput, scope: scopeSchema.optional(), goal: goalSchema,
  contextId: head, apply: z.boolean().default(false), expectedMain: head.optional(), expectedCandidate: head.optional()});
