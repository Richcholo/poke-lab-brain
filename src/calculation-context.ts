import {z} from 'zod';
import {member, name} from './contracts.js';

const boosts = z.strictObject({atk: z.number().int().min(-6).max(6).default(0), def: z.number().int().min(-6).max(6).default(0),
  spa: z.number().int().min(-6).max(6).default(0), spd: z.number().int().min(-6).max(6).default(0), spe: z.number().int().min(-6).max(6).default(0)});
export const combatant = member.extend({
  health: z.union([z.literal('full'), z.number().int().min(1).max(10000)]).optional(),
  status: z.enum(['', 'slp', 'psn', 'brn', 'frz', 'par', 'tox']).optional(),
  gender: z.enum(['M', 'F', 'N']).optional(), boosts: boosts.optional(),
  abilityOn: z.boolean().default(false), teraActive: z.boolean().default(false),
  isDynamaxed: z.boolean().default(false), alliesFainted: z.number().int().min(0).max(5).default(0),
  boostedStat: z.enum(['atk', 'def', 'spa', 'spd', 'spe', 'auto']).default('auto'),
});
export type Combatant = z.infer<typeof combatant>;

const resource = z.enum(['available', 'spent', 'forbidden']);
const activation = z.enum(['z', 'mega', 'tera']);
const history = z.strictObject({
  ability: z.enum(['active', 'suppressed']).optional(),
  entry: z.strictObject({boost: z.enum(['due', 'applied', 'none']), onceUsed: z.boolean()}).optional(),
  item: z.strictObject({state: z.enum(['held', 'none', 'consumed', 'removed', 'lost']), name: name.optional()}).optional(),
  activations: z.array(activation).max(3).optional(),
  resources: z.strictObject({z: resource.optional(), mega: resource.optional(), tera: resource.optional()}).optional(),
  completed: z.strictObject({healing: z.number().int().min(0).max(100000), residualTicks: z.number().int().min(0).max(1000)}).optional(),
});
const sideHistory = history.extend({bench: z.array(z.strictObject({combatant, history})).max(5).optional()});
const event = z.discriminatedUnion('event', [
  z.strictObject({event: z.enum(['entry', 'exit']), side: z.enum(['attacker', 'defender']), memberIndex: z.number().int().min(0).max(5).optional()}),
  z.strictObject({event: z.literal('action'), side: z.enum(['attacker', 'defender']), move: name, activate: activation.optional()}),
  z.strictObject({event: z.literal('residual')}),
]);
export const calculationContextSchema = z.strictObject({
  format: z.enum(['gen9ou', 'gen9nationaldex', 'gen9championsou', 'gen9championsnationaldex']),
  attacker: sideHistory.optional(), defender: sideHistory.optional(),
  horizon: z.array(event).min(1).max(16), maxBranches: z.number().int().min(1).max(4096).default(256),
}).describe('Combatants give current state before the finite horizon. Supply ability condition and item history on each side. Entry and exit use member 0 for the lead, 1–5 for the declared bench. Omit context for legacy calculations.');
export type CalculationContext = z.infer<typeof calculationContextSchema>;
export const isChampions = (format?: string) => format === 'gen9championsou' || format === 'gen9championsnationaldex';
export const championsTraining = {unit: 'stat point', perStat: 32, total: 66};
export const evTraining = {unit: 'EV', perStat: 252, total: 510};
export const calculationContract = {
  schemaVersion: 1,
  legacy: 'Omitted context keeps Gen 9 calculator interpretation: boosts precede entry adjustments; omitted boosts/flags are zero/inactive; explicit field {} is clear; two uses are uninterrupted.',
  current: 'Combatants supply current HP, status, stat stages, held item and form/species. Context does not add completed healing or residual ticks to current HP.',
  history: 'Entry boost due/applied and persistent onceUsed; active/suppressed ability; held/absent/consumed/removed/lost item; prior activations and available/spent/forbidden side resources.',
  certificationUnit: ['claim', 'pinned format identity', 'explicit current state and history', 'finite action horizon'],
  requiredEvidence: ['immutable engine/rules/mod/data pins', 'adapter identity', 'fixture identity',
    'independent literal expected-state cases', 'exact weighted branch coverage', 'matching PokeBench evidence'],
  claimStatuses: ['exact', 'proved_failure', 'unresolved', 'unavailable'],
  reasonCategories: ['missing_evidence', 'missing_history', 'conflicting_context', 'unsupported_mechanics',
    'unavailable_format', 'execution_limit', 'budget_limit'],
  bounds: {maxEvents: 16, maxBranches: 4096},
  partialEvidence: 'Each claim has its own scope; an unresolved longer horizon cannot certify or erase independently exact immediate evidence. Speed order does not prove move success.',
} as const;
export type ClaimStatus = typeof calculationContract.claimStatuses[number];
export type ContextFinding = {code: typeof calculationContract.reasonCategories[number]; message: string};
export type ClaimKind = 'damage' | 'speed' | 'training';
type Current = {item?: string; boosts?: object; abilityOn?: boolean; teraActive?: boolean};
export function contextFindings(context: CalculationContext, input: {attacker: Current; defender: Current; useZ?: boolean}) {
  const findings: ContextFinding[] = [];
  for (const side of ['attacker', 'defender'] as const) {
    const lead = context[side];
    if (!lead) { findings.push({code: 'missing_history', message: side + ': current condition does not establish battle history.'}); continue; }
    check(lead, input[side], side);
    const spent = new Set(lead.activations);
    for (const [index, {combatant, history}] of (lead.bench ?? []).entries()) {
      const label = side + '.bench.' + index;
      for (const kind of history.activations ?? []) {
        if (spent.has(kind)) findings.push({code: 'conflicting_context', message: label + ': multiple members spent the same side resource.'});
        spent.add(kind);
      }
      if (history.resources && Object.entries(history.resources).some(([key, value]) => value !== lead.resources?.[key as 'z' | 'mega' | 'tera'])) {
        findings.push({code: 'conflicting_context', message: label + ': conflicting side resource history.'});
      }
      check({...history, resources: lead.resources}, combatant, label);
    }
  }
  function check(past: z.infer<typeof history>, current: Current, side: string) {
    if (past.item?.state === 'none' && past.item.name) findings.push({code: 'conflicting_context', message: side + ': no item cannot carry an item name.'});
    if (past.entry?.boost === 'due' && past.entry.onceUsed) findings.push({code: 'conflicting_context', message: `${side}: a once-used entry boost cannot still be due.`});
    if (past.entry?.boost === 'applied' && !current.boosts) findings.push({code: 'missing_history', message: `${side}: already-applied entry boost requires explicit current stat stages.`});
    if (past.item?.state === 'held' && (!current.item || (past.item.name && past.item.name !== current.item))) findings.push({code: 'conflicting_context', message: `${side}: held-item history disagrees with current held item.`});
    if (past.item && past.item.state !== 'held' && current.item) findings.push({code: 'conflicting_context', message: `${side}: absent-item history disagrees with current held item.`});
    if (past.item && ['consumed', 'removed', 'lost'].includes(past.item.state) && !past.item.name) findings.push({code: 'missing_history', message: `${side}: item loss requires the previous item identity.`});
    if (past.ability === 'suppressed' && current.abilityOn) findings.push({code: 'conflicting_context', message: `${side}: suppressed ability cannot have an active ability flag.`});
    if (past.activations && new Set(past.activations).size !== past.activations.length) findings.push({code: 'conflicting_context', message: `${side}: activation history repeats a side resource.`});
    for (const used of past.activations ?? []) if (past.resources?.[used] !== 'spent') findings.push({code: 'conflicting_context', message: `${side}: ${used} activation requires its side resource to be spent.`});
    if (current.teraActive && (!past.activations?.includes('tera') || past.resources?.tera !== 'spent')) findings.push({code: 'missing_history', message: `${side}: active Tera requires activation history and a spent resource.`});
  }
  if (input.useZ && (!context.attacker?.resources?.z || !context.attacker.activations)) {
    findings.push({code: 'missing_history', message: 'attacker: Z activation requires an available side resource and explicit activation history.'});
  }
  return findings;
}
