import {result, type Member} from './contracts.js';
import {loadChallenge, challengeLimitations} from './challenge.js';
import {banTables, dex, id, learnset, supported} from './mechanics.js';

type Finding = {code: string; message: string; memberIndex?: number};
type Check = Finding & {status: 'pass' | 'fail' | 'unknown'};
const statKeys = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'] as const;

export async function validateTeam({roster}: {roster: Member[]}) {
  const challenge = await loadChallenge();
  const profile = challenge.profile;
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
  for (const rule of profile.unresolved) record('unknown', 'CHALLENGE_UNRESOLVED', rule);
  const seen = new Set<string>();
  for (const [index, member] of roster.entries()) {
    const check = (status: Check['status'], code: string, message: string) => record(status, code, message, index);
    const species = dex.species.get(member.species);
    if (!supported(species)) { check('fail', 'UNKNOWN_SPECIES', `Unsupported species/form: ${member.species}`); continue; }
    check('pass', 'SPECIES', species.name);
    const base = id(species.baseSpecies);
    if (profile.duplicatePolicy === 'forbid' && seen.has(base)) check('fail', 'DUPLICATE_SPECIES', 'Duplicate base species is forbidden, including alternate forms.');
    seen.add(base);
    const missing = ['ability', 'item', 'level', 'nature'].filter(key => member[key as keyof Member] === undefined);
    for (const key of ['evs', 'ivs'] as const) if (!member[key] || statKeys.some(stat => member[key]?.[stat] === undefined)) missing.push(`${key} (all six values)`);
    if (!member.moves?.length) missing.push('moves (at least one explicitly chosen move)');
    if (profile.gimmicks?.includes('tera') && member.teraType === undefined) missing.push('teraType');
    if (missing.length) check('unknown', 'MISSING_SET_DATA', `Required information missing: ${missing.join(', ')}. No defaults assumed.`);
    if (member.level !== undefined) {
      check(member.level >= 1 && member.level <= profile.levelCap ? 'pass' : 'fail', 'LEVEL_BOUNDS', `Level must be 1–${profile.levelCap}.`);
      if (species.evoLevel && member.level < species.evoLevel) check('unknown', 'EVOLUTION_LEVEL', 'Encounter/evolution exceptions below evolution level are not modeled.');
    }
    if (member.evs) {
      check(Object.values(member.evs).every(v => v >= 0 && v <= 252) ? 'pass' : 'fail', 'EV_BOUNDS', 'Each EV must be 0–252.');
      check(Object.values(member.evs).reduce((a, b) => a + b, 0) <= 510 ? 'pass' : 'fail', 'EV_BUDGET', 'EV total must be at most 510.');
    }
    if (member.ivs) check(Object.values(member.ivs).every(v => v >= 0 && v <= 31) ? 'pass' : 'fail', 'IV_BOUNDS', 'Each IV must be 0–31.');
    if (member.nature !== undefined) check(dex.natures.get(member.nature).exists ? 'pass' : 'fail', 'NATURE', 'Nature must be recognized.');
    if (member.teraType !== undefined) check(dex.types.get(member.teraType).exists ? 'pass' : 'fail', 'TERA_TYPE', 'Tera type must be recognized.');
    if (member.ability !== undefined) {
      const ability = dex.abilities.get(member.ability);
      check(supported(ability) && Object.values(species.abilities).some(a => id(a) === ability.id) ? 'pass' : 'fail',
        'ABILITY_INCOMPATIBLE', 'Ability must belong to the declared species/form.');
      if (id(member.ability) === id(species.abilities.H)) check('unknown', 'HIDDEN_ABILITY_COMPATIBILITY', 'Hidden-ability acquisition and event compatibility are not established.');
    }
    const item = dex.items.get(member.item);
    if (member.item) check(supported(item) ? 'pass' : 'fail', 'ITEM', 'Held item must be recognized.');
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
    else if (applicableMegaStone) check('unknown', 'GIMMICK_ACTIVATION', 'A matching Mega Stone can be held without activating it; activation intent and mechanics are not established.');
    if (species.isPrimal || item.isPrimalOrb) check('unknown', 'PRIMAL_MECHANICS', 'Primal activation and interactions are not modeled.');
    if (item.zMove || item.zMoveType) check('unknown', 'GIMMICK_ACTIVATION', 'Holding a Z-Crystal does not establish activation intent or complete Z-Move compatibility.');
    if (species.forme === 'Gmax') gimmicks.add('dynamax');
    // A Tera type alone describes a plan; an explicit empty list disallows that plan.
    if (member.teraType) gimmicks.add('tera');
    for (const gimmick of gimmicks) {
      if (profile.gimmicks === undefined) check('unknown', 'GIMMICK_UNDECLARED', `Declare settings for ${gimmick} before validation.`);
      else if (!profile.gimmicks.includes(gimmick as NonNullable<typeof profile.gimmicks>[number])) check('fail', 'GIMMICK_DISABLED', `${gimmick} is disabled.`);
      else check('unknown', 'GIMMICK_MECHANICS', `${gimmick} is declared, but activation and interactions are not fully checked.`);
    }
    if (species.battleOnly || item.forcedForme || applicableMegaStone) check('unknown', 'BATTLE_FORM_COMPATIBILITY', 'Battle transformation/forced-form requirements need additional verification.');
    const allowed = new Map((await learnset(species)).map(move => [move.id, move.sources]));
    const direct = await dex.learnsets.get(species.name);
    if (direct.eventOnly) check('unknown', 'EVENT_COMPATIBILITY', 'Event-only species constraints are not fully modeled.');
    const selected = new Set<string>();
    for (const moveName of member.moves ?? []) {
      const move = dex.moves.get(moveName);
      if (!supported(move) || move.isZ || move.isMax) { check('fail', 'UNKNOWN_MOVE', `Not a supported selectable move: ${moveName}`); continue; }
      if (selected.has(move.id)) check('fail', 'DUPLICATE_MOVE', 'Move slots must be distinct.');
      selected.add(move.id);
      if (!allowed.has(move.id)) {
        check(species.id === 'smeargle' || species.battleOnly ? 'unknown' : 'fail', 'MOVE_INCOMPATIBLE', `${move.name} has no supported learnset source for ${species.name}.`);
      } else {
        const sources = direct.learnset?.[move.id] ?? [];
        const ordinary = sources.some(source => source === '9M' || /^9L\d+$/.test(source) && member.level !== undefined && Number(source.slice(2)) <= member.level);
        check(ordinary ? 'pass' : 'unknown', 'MOVE_SOURCE_COMPATIBILITY', ordinary ? `${move.name}: direct Gen 9 machine/level-up source.` : `${move.name}: historical, breeding, event, inherited, or conditional sources need full combination validation.`);
      }
      if (move.id.startsWith('hiddenpower') || ['terablast', 'terastarstorm'].includes(move.id)) check('unknown', 'CONDITIONAL_MOVE', `${move.name} depends on IVs or battle state not fully modeled.`);
    }
    for (const [kind, banned] of Object.entries(profile.bans)) {
      const table = banTables[kind as keyof typeof banTables];
      const values = kind === 'species' ? [species.name, species.baseSpecies] : kind === 'moves' ? member.moves ?? [] : [kind === 'items' ? member.item : member.ability];
      for (const value of values) if (value && banned.some(name => table.get(name).id === table.get(value).id)) check('fail', `BANNED_${kind.toUpperCase()}`, `Explicit ${kind} restriction forbids ${value}.`);
    }
  }
  return result({status: errors.length ? 'fail' : unresolved.length ? 'unknown' : 'pass',
    scope: 'Supported structure, explicit challenge rules, and direct Gen 9 machine/level-up combinations only.',
    errors, warnings: [{code: 'FORMAT_NOT_CHECKED', message: 'No official format legality or tier banlists checked.'}], unresolved, checks,
  }, challenge.sources, [...challengeLimitations,
    'Pass means only the documented supported subset passed. Historical/event/breeding/hidden-ability/battle-form combinations yield unknown.',
  ]);
}
