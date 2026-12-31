import {result, type Member} from './contracts.js';
import {loadChallenge} from './challenge.js';
import {banTables, dex as gen9, id, learnset, supported} from './mechanics.js';
import {mechanicsSource} from './mechanics.js';
import {championsSource, engineProfiles, formatValidator} from './engine-profiles.js';
import {z} from 'zod';
import {readKnowledge} from './knowledge.js';
import type {Scope} from './workbench-contracts.js';
import type {Source} from './contracts.js';

type Finding = {code: string; message: string; memberIndex?: number};
type Check = Finding & {status: 'pass' | 'fail' | 'unknown'};
const statKeys = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'] as const;

const spawnSchema = z.strictObject({species: z.string().min(1), conditions: z.array(z.string().min(1)).default([]),
  complete: z.boolean().default(false), alternatives: z.array(z.strictObject({bucket: z.string().min(1),
    conditions: z.array(z.string().min(1)).default([]), status: z.enum(['allowed', 'forbidden', 'unresolved']).default('allowed')})).min(1)});

export async function validateTeam({roster, scope}: {roster: Member[]; scope?: Scope}) {
  const challenge = scope?.challenge ? await loadChallenge() : undefined;
  const profile = challenge?.profile ?? {levelCap: 100, duplicatePolicy: 'allow', bans: {species: [], moves: [], items: [], abilities: []}, unresolved: [], gimmicks: undefined};
  const sources: Source[] = challenge?.sources ?? [mechanicsSource];
  const availability: object[] = [];
  const engine = scope?.format && (await engineProfiles()).profiles.find(entry => entry.id === scope.format);
  const named = scope?.format && engine?.available ? formatValidator(scope.format) : undefined;
  const champions = engine?.mod.id === 'champions';
  const dex = champions && named?.validator ? named.validator.dex : gen9;
  const training = champions ? 'statPoints' : 'evs';
  const recognized = (entry: Parameters<typeof supported>[0]) => champions ? entry.exists : supported(entry);
  const checks: Check[] = [];
  const errors: Finding[] = [];
  const unresolved: Finding[] = [];
  const record = (status: Check['status'], code: string, message: string, memberIndex?: number) => {
    const finding = {code, message, ...(memberIndex === undefined ? {} : {memberIndex})};
    checks.push({...finding, status});
    if (status === 'fail') errors.push(finding);
    if (status === 'unknown') unresolved.push(finding);
  };
  record(roster.length === 6 ? 'pass' : 'fail', 'TEAM_SIZE', 'A complete team requires exactly six members.');
  if (scope?.challenge && !challenge?.active) record('unknown', 'CHALLENGE_UNAVAILABLE', 'Explicit challenge scope requires an approved challenge.md.');
  if (scope?.format) {
    const unproved = champions && engine.available && !engine.numericCompatibility.verified;
    if (!named?.validator || unproved) {
      const reason = unproved ? 'Missing verified Champions evidence.' : named?.error ?? scope.format + ': compatible pinned runtime unavailable.';
      record('unknown', unproved ? 'MISSING_EVIDENCE' : 'FORMAT_UNAVAILABLE', reason);
      return result({status: errors.length ? 'fail' as const : 'unknown' as const, scope: scope.format, errors,
        warnings: [], unresolved, checks, availability, rulesChecked: null}, sources,
        ['Only team size was checked. ' + reason], unproved ? 'unresolved' : 'unavailable');
    } else {
      sources.push(named.source);
      if (champions) sources.push({...championsSource, format: scope.format});
      try {
        const team = structuredClone(roster).map(member => ({...member, name: member.species,
          evs: member[training]})) as NonNullable<Parameters<typeof named.validator.validateTeam>[0]>;
        const problems = named.validator.validateTeam(structuredClone(team));
        const indexes = new Map<string, number[]>();
        for (const [index, member] of team.entries()) for (const message of named.validator.validateSet(member, {}) ?? []) {
          indexes.set(message, [...(indexes.get(message) ?? []), index]);
        }
        if (!problems?.length) record('pass', 'FORMAT_LEGALITY', `${scope!.format}: ${named.source.snapshot}.`);
        for (const message of problems ?? []) {
          const index = indexes.get(message)?.shift() ?? -1;
          const member = roster[index];
          // shortcut: omitted-default diagnostics use pinned English messages; revisit when the validator version changes.
          const omitted = member && ((member.ability === undefined && /abilit/i.test(message)) ||
            (!member.moves?.length && /moves?/i.test(message)) ||
            (member.level === undefined && /\blevel\b/i.test(message)) ||
            (member.nature === undefined && /\bnature\b/i.test(message)) ||
            (member.item === undefined && /\bitem\b|\bhold/i.test(message)) ||
            (statKeys.some(stat => member[training]?.[stat] === undefined) &&
              (champions ? /exactly 0 Stat Points|one of your EVs/ : /\bEVs?\b/).test(message)) ||
            (statKeys.some(stat => member.ivs?.[stat] === undefined) && /\bIVs?\b/.test(message)));
          record(omitted ? 'unknown' : 'fail', 'FORMAT_LEGALITY', message, index < 0 ? undefined : index);
        }
      } catch (error) { record('unknown', 'FORMAT_UNAVAILABLE', error instanceof Error ? error.message : 'Pinned validation failed'); }
    }
  }
  for (const rule of profile.unresolved) record('unknown', 'CHALLENGE_UNRESOLVED', rule);
  const seen = new Set<string>();
  for (const [index, member] of roster.entries()) {
    const check = (status: Check['status'], code: string, message: string) => record(status, code, message, index);
    const species = dex.species.get(member.species);
    if (!recognized(species)) { check('fail', 'UNKNOWN_SPECIES', `Unsupported species/form: ${member.species}`); continue; }
    check('pass', 'SPECIES', species.name);
    const base = id(species.baseSpecies);
    if (profile.duplicatePolicy === 'forbid' && seen.has(base)) check('fail', 'DUPLICATE_SPECIES', 'Duplicate base species is forbidden, including alternate forms.');
    seen.add(base);
    const missing = ['ability', 'item', 'level', 'nature'].filter(key => member[key as keyof Member] === undefined);
    for (const key of [training, 'ivs'] as const) if (!member[key] || statKeys.some(stat => member[key]?.[stat] === undefined)) missing.push(`${key} (all six values)`);
    if (!member.moves?.length) missing.push('moves (at least one explicitly chosen move)');
    if (profile.gimmicks?.includes('tera') && member.teraType === undefined) missing.push('teraType');
    if (missing.length) check('unknown', 'MISSING_SET_DATA', `Required information missing: ${missing.join(', ')}. No defaults assumed.`);
    if (member.level !== undefined) {
      check(member.level >= 1 && member.level <= profile.levelCap ? 'pass' : 'fail', 'LEVEL_BOUNDS', `Level must be 1–${profile.levelCap}.`);
      if (!scope?.format && species.evoLevel && member.level < species.evoLevel) check('unknown', 'EVOLUTION_LEVEL', 'Encounter/evolution exceptions below evolution level are not modeled.');
    }
    if (champions ? member.evs : member.statPoints) check('fail', 'TRAINING_UNIT', `Use only ${training} for this scope.`);
    if (!champions && member.evs) {
      check(Object.values(member.evs).every(v => v >= 0 && v <= 252) ? 'pass' : 'fail', 'EV_BOUNDS', 'Each EV must be 0–252.');
      check(Object.values(member.evs).reduce((a, b) => a + b, 0) <= 510 ? 'pass' : 'fail', 'EV_BUDGET', 'EV total must be at most 510.');
    }
    if (member.ivs) check(Object.values(member.ivs).every(v => champions ? v === 31 : v >= 0 && v <= 31) ? 'pass' : 'fail',
      'IV_BOUNDS', champions ? 'Each IV must be 31.' : 'Each IV must be 0–31.');
    if (member.nature !== undefined) check(dex.natures.get(member.nature).exists ? 'pass' : 'fail', 'NATURE', 'Nature must be recognized.');
    if (member.teraType !== undefined) check(dex.types.get(member.teraType).exists ? 'pass' : 'fail', 'TERA_TYPE', 'Tera type must be recognized.');
    if (member.ability !== undefined) {
      const ability = dex.abilities.get(member.ability);
      check(recognized(ability) && Object.values(species.abilities).some(a => id(a) === ability.id) ? 'pass' : 'fail',
        'ABILITY_INCOMPATIBLE', 'Ability must belong to the declared species/form.');
      if (!scope?.format && id(member.ability) === id(species.abilities.H)) check('unknown', 'HIDDEN_ABILITY_COMPATIBILITY', 'Hidden-ability acquisition and event compatibility are not established.');
    }
    const item = dex.items.get(member.item);
    if (member.item) check(recognized(item) ? 'pass' : 'fail', 'ITEM', 'Held item must be recognized.');
    if (species.requiredItem || species.requiredItems) {
      const required = species.requiredItems ?? [species.requiredItem!];
      check(member.item === undefined ? 'unknown' : required.some(name => id(name) === item.id) ? 'pass' : 'fail', 'FORM_ITEM', `Form requires one of: ${required.join(', ')}.`);
    }
    if (species.requiredAbility) check(member.ability === undefined ? 'unknown' : id(member.ability) === id(species.requiredAbility) ? 'pass' : 'fail', 'FORM_ABILITY', `Form requires ${species.requiredAbility}.`);
    if (species.requiredMove) check(!member.moves ? 'unknown' : member.moves.some(move => id(move) === id(species.requiredMove)) ? 'pass' : 'fail', 'FORM_MOVE', `Form requires ${species.requiredMove}.`);
    if (species.requiredTeraType && member.teraType) check(id(member.teraType) === id(species.requiredTeraType) ? 'pass' : 'fail', 'FORM_TERA', `Form requires Tera ${species.requiredTeraType}.`);
    const gimmicks = new Set<string>();
    const applicableMegaStone = Object.keys(item.megaStone ?? {}).some(name => id(name) === id(species.baseSpecies));
    if (species.isMega) gimmicks.add('mega');
    else if (!scope?.format && applicableMegaStone) check('unknown', 'GIMMICK_ACTIVATION', 'A matching Mega Stone can be held without activating it; activation intent and mechanics are not established.');
    if (!scope?.format && (species.isPrimal || item.isPrimalOrb)) check('unknown', 'PRIMAL_MECHANICS', 'Primal activation and interactions are not modeled.');
    if (!scope?.format && (item.zMove || item.zMoveType)) check('unknown', 'GIMMICK_ACTIVATION', 'Holding a Z-Crystal does not establish activation intent or complete Z-Move compatibility.');
    if (species.forme === 'Gmax') gimmicks.add('dynamax');
    // A Tera type alone describes a plan; an explicit empty list disallows that plan.
    if (member.teraType) gimmicks.add('tera');
    for (const gimmick of scope?.format && !scope.challenge ? [] : gimmicks) {
      if (profile.gimmicks === undefined) check('unknown', 'GIMMICK_UNDECLARED', `Declare settings for ${gimmick} before validation.`);
      else if (!profile.gimmicks.includes(gimmick as NonNullable<typeof profile.gimmicks>[number])) check('fail', 'GIMMICK_DISABLED', `${gimmick} is disabled.`);
      else check(scope?.format ? 'pass' : 'unknown', 'GIMMICK_MECHANICS', scope?.format ? `${gimmick}: selected format validator checks declared legality, not battle activation.` : `${gimmick} is declared, but activation and interactions are not fully checked.`);
    }
    if (!scope?.format && (species.battleOnly || item.forcedForme || applicableMegaStone)) check('unknown', 'BATTLE_FORM_COMPATIBILITY', 'Battle transformation/forced-form requirements need additional verification.');
    const allowed = scope?.format ? undefined : new Set((await learnset(gen9.species.get(species.name))).map(move => move.id));
    const direct = scope?.format ? undefined : await gen9.learnsets.get(species.name);
    if (direct?.eventOnly) check('unknown', 'EVENT_COMPATIBILITY', 'Event-only species constraints are not fully modeled.');
    const selected = new Set<string>();
    for (const moveName of member.moves ?? []) {
      const move = dex.moves.get(moveName);
      if (!recognized(move) || move.isZ || move.isMax) { check('fail', 'UNKNOWN_MOVE', `Not a supported selectable move: ${moveName}`); continue; }
      if (selected.has(move.id)) check('fail', 'DUPLICATE_MOVE', 'Move slots must be distinct.');
      selected.add(move.id);
      if (allowed && !allowed.has(move.id)) {
        check(species.id === 'smeargle' || species.battleOnly ? 'unknown' : 'fail', 'MOVE_INCOMPATIBLE', `${move.name} has no supported learnset source for ${species.name}.`);
      } else if (direct) {
        const sources = direct.learnset?.[move.id] ?? [];
        const ordinary = sources.some(source => source === '9M' || /^9L\d+$/.test(source) && member.level !== undefined && Number(source.slice(2)) <= member.level);
        check(ordinary ? 'pass' : 'unknown', 'MOVE_SOURCE_COMPATIBILITY', ordinary ? `${move.name}: direct Gen 9 machine/level-up source.` : `${move.name}: historical, breeding, event, inherited, or conditional sources need full combination validation.`);
      }
      if (!scope?.format && (move.id.startsWith('hiddenpower') || ['terablast', 'terastarstorm'].includes(move.id))) check('unknown', 'CONDITIONAL_MOVE', `${move.name} depends on IVs or battle state not fully modeled.`);
    }
    for (const [kind, banned] of Object.entries(profile.bans)) {
      const table = banTables[kind as keyof typeof banTables];
      const values = kind === 'species' ? [species.name, species.baseSpecies] : kind === 'moves' ? member.moves ?? [] : [kind === 'items' ? member.item : member.ability];
      for (const value of values) if (value && banned.some(name => table.get(name).id === table.get(value).id)) check('fail', `BANNED_${kind.toUpperCase()}`, `Explicit ${kind} restriction forbids ${value}.`);
    }
  }
  if (scope?.cobbleverse) {
    const data = await readKnowledge('spawn', {});
    sources.push(...data.sources);
    for (const [memberIndex, member] of roster.entries()) {
      const records = data.records.filter(record => id(record.id) === id(member.species) || id(String(record.data.species ?? '')) === id(member.species));
      const outcomes: ('pass' | 'fail' | 'unknown')[] = [];
      for (const entry of records) {
        const parsed = spawnSchema.safeParse(entry.data);
        if (!parsed.success || !entry.source.snapshot || !entry.source.url || id(parsed.data.species) !== id(member.species)) {
          outcomes.push('unknown'); availability.push({memberIndex, recordId: entry.id, source: entry.source, status: 'unknown', reason: 'Malformed spawn evidence'}); continue;
        }
        const selected = parsed.data.alternatives.filter(option => scope.cobbleverse!.buckets.includes(option.bucket));
        const met = selected.filter(option => [...parsed.data.conditions, ...option.conditions].every(condition => scope.cobbleverse!.conditions.includes(condition)));
        const status = met.some(option => option.status === 'forbidden') ? 'fail' : met.some(option => option.status === 'allowed') ? 'pass'
          : !selected.length && parsed.data.complete ? 'fail' : 'unknown';
        outcomes.push(status);
        availability.push({memberIndex, recordId: entry.id, source: entry.source, snapshot: data.snapshot,
          buckets: scope.cobbleverse.buckets, conditions: scope.cobbleverse.conditions, evidence: parsed.data, status});
      }
      const status = outcomes.includes('fail') ? 'fail' : !data.available || !outcomes.length || outcomes.includes('unknown') ? 'unknown' : 'pass';
      record(status, status === 'fail' ? 'AVAILABILITY_FORBIDDEN' : status === 'unknown' ? 'AVAILABILITY_UNRESOLVED' : 'AVAILABILITY_ALLOWED',
        `${member.species}: explicit buckets ${scope.cobbleverse.buckets.join(', ')}; conditions ${scope.cobbleverse.conditions.join(', ') || '(none)'}; snapshot ${data.snapshot ?? 'unavailable'}.`, memberIndex);
    }
  }
  return result({status: errors.length ? 'fail' as const : unresolved.length ? 'unknown' as const : 'pass' as const,
    scope: `Supported structure and set data${scope?.format ? `; pinned ${scope.format}` : '; direct Gen 9 machine/level-up combinations only'}${scope?.challenge ? '; explicit approved challenge' : ''}${scope?.cobbleverse ? '; explicit Cobbleverse buckets and conditions' : ''}.`,
    errors, warnings: scope?.format ? [] : [{code: 'FORMAT_NOT_CHECKED', message: 'No official format legality or tier banlists checked.'}], unresolved, checks, availability,
    rulesChecked: named?.validator ? {format: named.validator.format.id, profileIdentity: engine!.identity, name: named.validator.format.name,
      ruleset: named.validator.format.ruleset, banlist: named.validator.format.banlist,
      expandedRules: [...named.validator.ruleTable], source: named.source} : null,
  }, sources, [
    'Pass is limited to the explicitly selected scope; missing evidence prevents a pass.',
  ]);
}
