import {z} from 'zod';
import {Dex} from '@pkmn/dex';
import {Generations} from '@pkmn/data';
import {calculate, Pokemon, Move, Field} from '@smogon/calc/dist/adaptable.js';
import type {Generation} from '@smogon/calc/dist/data/interface.js';
import {checkAirLock, checkItem, getFinalSpeed} from '@smogon/calc/dist/mechanics/util.js';
import {name, result, type Source} from './contracts.js';
import {dex, mechanicsSource, supported} from './mechanics.js';
import {combatant, calculationContextSchema, contextFindings, championsTraining, evTraining, isChampions, type Combatant, type CalculationContext, type ClaimKind, type ClaimStatus} from './calculation-context.js';
import {championsSource, claimIdentity, engineProfiles} from './engine-profiles.js';
import {Boundary, executeEvents} from './battle-events.js';

const dataGen = new Generations(Dex, entry => (!('gen' in entry) || entry.gen <= 9) &&
  (!('isNonstandard' in entry) || !entry.isNonstandard || ['Past', 'LGPE'].includes(entry.isNonstandard))).get(9);
// The data adapter names G-Max species; the calculator expects its 'gmax' marker.
const calcMoveData = (move: NonNullable<ReturnType<typeof dataGen.moves.get>>) => ({...move, isMax: typeof move.isMax === 'string' ? 'gmax' as const : move.isMax});
const gen: Generation = {num: 9, species: dataGen.species, abilities: dataGen.abilities, items: dataGen.items,
  types: dataGen.types, natures: dataGen.natures, moves: {
    get(id) { const move = dataGen.moves.get(id); return move && calcMoveData(move); },
    *[Symbol.iterator]() { for (const move of dataGen.moves) yield calcMoveData(move); },
  }};
export const engineSource: Source = {
  url: 'https://www.npmjs.com/package/@smogon/calc/v/0.12.0', retrievedAt: '2026-12-23T11:03:00.000Z',
  snapshot: '@smogon/calc@0.12.0;sha512-rNkdYV/ZGIugxD+hZlHdDaZLdGPYRIm+AaMFM18X2T2Pf8jpuuro9aoeiaZh51zcRR4tN3NRjSPoEXZ5ZDTuuA==', generation: 9,
};
export const adapterSource: Source = {
  url: 'https://www.npmjs.com/package/@pkmn/data/v/0.11.3', retrievedAt: engineSource.retrievedAt,
  snapshot: '@pkmn/data@0.11.3;sha512-dz2Z0KgPCOIuC7F3qSvoMCwM8CA8BJs/O8qCpmT+KlaVzmGKQGCIVPRigqFpZ3o9pGS9Yl1C4ILrHcr9RidXuA==', generation: 9,
};
const sources = [mechanicsSource, engineSource, adapterSource];
const statNames = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'] as const;
const side = z.strictObject({
  isSR: z.boolean().default(false), spikes: z.number().int().min(0).max(3).default(0),
  isReflect: z.boolean().default(false), isLightScreen: z.boolean().default(false),
  isAuroraVeil: z.boolean().default(false), isProtected: z.boolean().default(false),
  isTailwind: z.boolean().default(false), isCharge: z.boolean().default(false),
  isSeeded: z.boolean().default(false), isSaltCured: z.boolean().default(false),
});
const fieldSchema = z.strictObject({
  weather: z.enum(['', 'Sun', 'Rain', 'Sand', 'Hail', 'Snow', 'Harsh Sunshine', 'Heavy Rain', 'Strong Winds']).default(''),
  terrain: z.enum(['', 'Electric', 'Grassy', 'Psychic', 'Misty']).default(''),
  isMagicRoom: z.boolean().default(false), isWonderRoom: z.boolean().default(false),
  isGravity: z.boolean().default(false), isTrickRoom: z.boolean().default(false),
  attackerSide: side.optional(), defenderSide: side.optional(),
});
export const damageSchema = z.strictObject({attacker: combatant, defender: combatant,
  move: name, isCrit: z.boolean().default(false), useZ: z.boolean().default(false), field: fieldSchema.optional(), context: calculationContextSchema.optional()});
export const speedSchema = z.strictObject({attacker: combatant, defender: combatant,
  attackerMove: name.optional(), defenderMove: name.optional(), field: fieldSchema.optional(), context: calculationContextSchema.optional()});
export const benchmarkSchema = z.discriminatedUnion('target', [
  speedSchema.extend({target: z.literal('outspeed'), stat: z.literal('spe'), maxEV: z.number().int().min(0).max(252).optional()}),
  damageSchema.extend({target: z.enum(['ohko', 'two_hit_ko', 'survive_one', 'survive_two']),
    stat: z.enum(statNames), maxEV: z.number().int().min(0).max(252).optional()}),
]).overwrite(input => isChampions(input.context?.format) ? input : {...input, maxEV: input.maxEV ?? evTraining.perStat});
export type Battle = z.infer<typeof damageSchema>;
export type SpeedInput = z.infer<typeof speedSchema>;
const limitations = [
  'Gen 9 singles calculation, not legality validation or a battle simulation.',
  'Probabilities are conditional on the move hitting with the supplied critical-hit state; accuracy, random secondary effects, and opponent actions are excluded.',
  'Boosts start before calculator entry-ability adjustments. Omitted boosts and flags mean zero/inactive. An explicit field {} means no field or side effects.',
  'Two uses are uninterrupted with fixed field/boost durations. Unsupported state transitions remain unresolved.',
];
// shortcut: exactness is certified only for this stable-state subset; expand with independent regression cases.
const exactMoves = new Set(['Tackle', 'Pound', 'Scratch', 'Quick Attack', 'Extreme Speed', 'Bullet Punch', 'Ice Shard', 'Mach Punch',
  'Aqua Jet', 'Shadow Sneak', 'Thunderbolt', 'Flamethrower', 'Ice Beam', 'Surf', 'Hydro Pump', 'Fire Blast', 'Blizzard',
  'Earthquake', 'Earth Power', 'Shadow Ball', 'Moonblast', 'Dazzling Gleam', 'Psychic', 'Psyshock', 'Dark Pulse',
  'Dragon Pulse', 'Dragon Claw', 'Flash Cannon', 'Iron Head', 'Sludge Bomb', 'Sludge Wave', 'Aura Sphere', 'Focus Blast',
  'Energy Ball', 'Bug Buzz', 'Air Slash', 'Hurricane', 'Stone Edge', 'Rock Slide', 'Waterfall',
  'Seismic Toss', 'Night Shade', 'Body Press', 'Foul Play', 'Freeze-Dry', 'Gyro Ball', 'Electro Ball']);
const exactAbilities = new Set(['Synchronize', 'Static', 'Pressure', 'Blaze', 'Torrent', 'Overgrow', 'Swarm', 'Levitate',
  'Thick Fat', 'Water Absorb', 'Volt Absorb', 'Flash Fire', 'Wonder Guard', 'Huge Power', 'Pure Power', 'Technician',
  'Adaptability', 'Mold Breaker', 'Teravolt', 'Turboblaze', 'Sheer Force', 'Iron Fist', 'Strong Jaw', 'Mega Launcher',
  'Sharpness', 'Tough Claws', 'Sniper', 'Battle Armor', 'Shell Armor', 'Multiscale', 'Shadow Shield', 'Filter',
  'Solid Rock', 'Prism Armor', 'Unaware', 'Fur Coat', 'Ice Scales', 'Heatproof', 'Water Bubble', 'Sap Sipper',
  'Bulletproof', 'Soundproof', 'Dry Skin', 'Rain Dish', 'Ice Body', 'Overcoat', 'Magic Guard', 'Poison Heal',
  'Chlorophyll', 'Swift Swim', 'Sand Rush', 'Slush Rush', 'Surge Surfer', 'Quick Feet', 'Limber', 'Unburden',
  'Slow Start', 'Protosynthesis', 'Quark Drive', 'Air Lock', 'Cloud Nine', 'Clear Body', 'Inner Focus',
  'Rivalry', 'Guts', 'Marvel Scale', 'Solar Power', 'Sand Force', 'Punk Rock', 'Fairy Aura', 'Dark Aura',
  'Aura Break', 'Tera Shell', 'Illusion', 'Infiltrator', 'Prankster', 'Gale Wings', 'Triage']);
const exactItems = new Set(['', 'Leftovers', 'Black Sludge', 'Heavy-Duty Boots', 'Choice Band', 'Choice Specs', 'Choice Scarf',
  'Eviolite', 'Assault Vest', 'Light Ball', 'Thick Club', 'Metal Powder', 'Quick Powder', 'Iron Ball',
  'Macho Brace', 'Power Anklet', 'Power Band', 'Power Belt', 'Power Bracer', 'Power Lens', 'Power Weight',
  'Safety Goggles', 'Ring Target', 'Expert Belt', 'Muscle Band', 'Wise Glasses',
  'Charcoal', 'Mystic Water', 'Magnet', 'Miracle Seed', 'Never-Melt Ice', 'Black Belt', 'Poison Barb',
  'Soft Sand', 'Sharp Beak', 'Twisted Spoon', 'Silver Powder', 'Hard Stone', 'Spell Tag', 'Dragon Fang',
  'Black Glasses', 'Metal Coat', 'Silk Scarf', 'Pixie Plate']);

function makePokemon(input: Combatant, label: string, unresolved: string[], explicit = false) {
  if (input.statPoints) unresolved.push(label + ': stat points require a Champions format.');
  const species = dex.species.get(input.species);
  if (!supported(species) || !gen.species.get(species.id)) unresolved.push(`${label}.species: unsupported identifier`);
  for (const key of ['level', 'nature', 'ability', 'item', 'health', 'status', 'gender'] as const) {
    if (input[key] === undefined) unresolved.push(`${label}.${key}: missing`);
  }
  for (const key of ['evs', 'ivs'] as const) {
    for (const stat of statNames) if (input[key]?.[stat] === undefined) unresolved.push(`${label}.${key}.${stat}: missing`);
  }
  if (input.level !== undefined && (input.level < 1 || input.level > 100)) unresolved.push(`${label}.level: outside 1–100`);
  if (input.evs && (Object.values(input.evs).some(value => value > 252) || Object.values(input.evs).reduce((a, b) => a + b, 0) > 510)) unresolved.push(`${label}.evs: illegal budget`);
  if (input.ivs && Object.values(input.ivs).some(value => value > 31)) unresolved.push(`${label}.ivs: outside 0–31`);
  const nature = dex.natures.get(input.nature ?? '');
  const ability = dex.abilities.get(input.ability ?? '');
  const item = dex.items.get(input.item ?? '');
  if (input.nature !== undefined && !nature.exists) unresolved.push(`${label}.nature: unrecognized`);
  if (input.ability !== undefined && !supported(ability)) unresolved.push(`${label}.ability: unsupported`);
  if (input.item && !supported(item)) unresolved.push(`${label}.item: unsupported`);
  if (!explicit && ability.exists && !exactAbilities.has(ability.name)) unresolved.push(`${label}.ability: not certified for exact state transitions`);
  if (!explicit && input.item && !exactItems.has(item.name)) unresolved.push(`${label}.item: consumption or effects are not certified`);
  if (input.teraActive && (!input.teraType || !dex.types.get(input.teraType).exists)) unresolved.push(`${label}.teraType: active Tera needs a recognized type`);
  if (input.isDynamaxed || (input.teraActive && input.teraType === 'Stellar')) unresolved.push(`${label}: Dynamax and Stellar activation are unsupported`);
  if (input.status === 'tox') unresolved.push(`${label}.status: toxic turn counters are unsupported`);
  if (unresolved.length) return;
  const pokemon = new Pokemon(gen, species.name, {level: input.level, nature: nature.name, ability: ability.name,
    item: input.item ? item.name : undefined, gender: input.gender, evs: input.evs, ivs: input.ivs,
    boosts: input.boosts, status: input.status, abilityOn: input.abilityOn, alliesFainted: input.alliesFainted,
    boostedStat: input.boostedStat, teraType: input.teraActive ? dex.types.get(input.teraType!).name : undefined});
  if (typeof input.health === 'number') {
    if (input.health > pokemon.maxHP()) { unresolved.push(`${label}.health: exceeds maximum HP`); return; }
    pokemon.originalCurHP = input.health;
  }
  return pokemon;
}
export function maxHP(input: Combatant) {
  return makePokemon(input, 'member', [], true)?.maxHP();
}
function battleSetup(input: {attacker: Combatant; defender: Combatant; field?: Battle['field']}, unresolved: string[]) {
  const attacker = makePokemon(input.attacker, 'attacker', unresolved);
  const defender = makePokemon(input.defender, 'defender', unresolved);
  if (!input.field) unresolved.push('field: missing; supply {} for an explicit clear field');
  const field = input.field && new Field({...input.field, weather: input.field.weather || undefined, terrain: input.field.terrain || undefined});
  if (!attacker || !defender || !field || unresolved.length) return {attacker, defender, field};
  checkAirLock(attacker, field);
  checkAirLock(defender, field);
  checkItem(attacker, field.isMagicRoom);
  checkItem(defender, field.isMagicRoom);
  return {attacker, defender, field};
}
function prepare(input: Battle, unresolved: string[]) {
  const {attacker, defender, field} = battleSetup(input, unresolved);
  const move = dex.moves.get(input.move);
  if (!supported(move) || !gen.moves.get(move.id)) unresolved.push('move: unsupported identifier');
  if (input.useZ || move.isZ || move.isMax) unresolved.push('Z/Max move activation is unsupported');
  if (!attacker || !defender || !field || unresolved.length) return;
  return {attacker, defender, move, field};
}
function fraction(numerator: number, denominator: number) {
  let a = numerator;
  let b = denominator;
  while (b) [a, b] = [b, a % b];
  return {numerator: numerator / a, denominator: denominator / a};
}
function rollsOf(damage: number | number[] | number[][]): number[] | undefined {
  if (typeof damage === 'number') return [damage];
  if (damage.every(value => typeof value === 'number')) return damage as number[];
}
function evidence(input: {context?: CalculationContext}, unresolved: string[], modifiers: object = {}) {
  const champions = isChampions(input.context?.format);
  return {engine: champions ? {name: '@pkmn/sim', version: '0.11.3', snapshot: '@pkmn/sim@0.11.3 + @pkmn/mods@0.11.3'}
    : {name: '@smogon/calc', version: '0.12.0', snapshot: engineSource.snapshot},
    mechanics: mechanicsSource, adapter: adapterSource, inputs: input, modifiers,
    exactness: unresolved.length ? 'unresolved' : 'exact', unresolved};
}
function battleTypes(pokemon: Pokemon) {
  return pokemon.teraType ? [pokemon.teraType] : pokemon.types;
}
function grounded(pokemon: Pokemon, field: Field) {
  return field.isGravity || pokemon.hasItem('Iron Ball') ||
    (!battleTypes(pokemon).includes('Flying') && !pokemon.hasAbility('Levitate'));
}
function entryDamage(pokemon: Pokemon, field: Field, side: Field['defenderSide']) {
  if (pokemon.hasAbility('Magic Guard') || pokemon.hasItem('Heavy-Duty Boots')) return 0;
  let damage = 0;
  if (side.isSR) {
    let effectiveness = 1;
    for (const type of battleTypes(pokemon)) {
      if (!dex.getImmunity('Rock', type)) { effectiveness = 0; break; }
      effectiveness *= 2 ** dex.getEffectiveness('Rock', type);
    }
    damage += Math.floor(pokemon.maxHP() * effectiveness / 8);
  }
  if (grounded(pokemon, field) && side.spikes) damage += Math.floor(pokemon.maxHP() / [0, 8, 6, 4][side.spikes]!);
  return damage;
}
function endTurn(pokemon: Pokemon, field: Field, hp: number) {
  if (hp <= 0) return 0;
  const max = pokemon.maxHP();
  const types = battleTypes(pokemon);
  const heal = (amount: number) => { hp = Math.min(max, Math.max(0, hp + amount)); };
  if (field.hasWeather('Sun', 'Harsh Sunshine') && pokemon.hasAbility('Dry Skin', 'Solar Power')) heal(-Math.floor(max / 8));
  else if (field.hasWeather('Rain', 'Heavy Rain')) {
    if (pokemon.hasAbility('Dry Skin')) heal(Math.floor(max / 8));
    else if (pokemon.hasAbility('Rain Dish')) heal(Math.floor(max / 16));
  } else if (field.hasWeather('Sand') && !types.some(type => ['Rock', 'Ground', 'Steel'].includes(type)) &&
    !pokemon.hasAbility('Magic Guard', 'Overcoat', 'Sand Force', 'Sand Rush') && !pokemon.hasItem('Safety Goggles')) heal(-Math.floor(max / 16));
  else if (field.hasWeather('Hail', 'Snow')) {
    if (pokemon.hasAbility('Ice Body')) heal(Math.floor(max / 16));
    else if (field.hasWeather('Hail') && !types.includes('Ice') && !pokemon.hasAbility('Magic Guard', 'Overcoat') && !pokemon.hasItem('Safety Goggles')) heal(-Math.floor(max / 16));
  }
  if (hp <= 0) return 0;
  if (field.hasTerrain('Grassy') && grounded(pokemon, field)) heal(Math.floor(max / 16));
  if (pokemon.hasItem('Leftovers')) heal(Math.floor(max / 16));
  else if (pokemon.hasItem('Black Sludge')) {
    if (types.includes('Poison')) heal(Math.floor(max / 16));
    else if (!pokemon.hasAbility('Magic Guard')) heal(-Math.floor(max / 8));
  }
  if (hp <= 0) return 0;
  if (pokemon.hasStatus('psn')) {
    if (pokemon.hasAbility('Poison Heal')) heal(Math.floor(max / 8));
    else if (!pokemon.hasAbility('Magic Guard')) heal(-Math.floor(max / 8));
  } else if (pokemon.hasStatus('brn') && !pokemon.hasAbility('Magic Guard')) heal(-Math.floor(max / (pokemon.hasAbility('Heatproof') ? 32 : 16)));
  return hp;
}
function damageResult(input: Battle) {
  const unresolved: string[] = [];
  const state = prepare(input, unresolved);
  if (!state) return result({calc_breakdown: evidence(input, unresolved)}, sources, limitations, 'unresolved');
  const {attacker, defender, move, field} = state;
  if (move.multihit || attacker.hasAbility('Parental Bond')) unresolved.push('Multi-hit distributions are unsupported; the calculator may approximate them');
  if (move.category === 'Status' || move.ohko) unresolved.push('Status and OHKO moves are unsupported');
  if (!exactMoves.has(move.name)) unresolved.push('Move effects are not certified for exact repeated-use evidence');
  if (field.attackerSide.isSeeded || field.defenderSide.isSeeded || field.attackerSide.isSaltCured || field.defenderSide.isSaltCured) unresolved.push('Leech Seed and Salt Cure residuals are unsupported');
  if (unresolved.length) return result({calc_breakdown: evidence(input, unresolved)}, sources, limitations, 'unresolved');
  const startingHP = defender.curHP();
  const hazardDamage = entryDamage(defender, field, field.defenderSide);
  const attackerEntry = entryDamage(attacker, field, field.attackerSide);
  if (hazardDamage >= startingHP || attackerEntry >= attacker.curHP()) {
    unresolved.push('A combatant faints on entry; there is no attack to calculate');
    return result({calc_breakdown: evidence(input, unresolved)}, sources, limitations, 'unresolved');
  }
  defender.originalCurHP -= hazardDamage;
  attacker.originalCurHP -= attackerEntry;
  const calcMove = new Move(gen, move.name, {isCrit: input.isCrit, ability: attacker.ability, item: attacker.item});
  const calculated = calculate(gen, attacker, defender, calcMove, field);
  const rolls = rollsOf(calculated.damage);
  if (!rolls?.length) {
    unresolved.push('Engine did not return an exact single-hit distribution');
    return result({calc_breakdown: evidence(input, unresolved)}, sources, limitations, 'unresolved');
  }
  const hp = defender.curHP();
  let koTwice = 0;
  let secondOutcomes = 0;
  const hpAfterSecondHit: number[] = [];
  const attackerAfterTurn = endTurn(attacker, field, attacker.curHP());
  for (const first of rolls) {
    const nextHP = endTurn(defender, field, hp - first);
    if (nextHP <= 0) {
      koTwice += rolls.length;
      secondOutcomes += rolls.length;
      hpAfterSecondHit.push(...rolls.map(() => 0));
      continue;
    }
    if (attackerAfterTurn <= 0) {
      unresolved.push('Attacker cannot make the second attack after residual damage');
      break;
    }
    const nextAttacker = attacker.clone();
    const nextDefender = defender.clone();
    nextAttacker.originalCurHP = attackerAfterTurn;
    nextDefender.originalCurHP = nextHP;
    const second = rollsOf(calculate(gen, nextAttacker, nextDefender, calcMove, field).damage);
    if (!second?.length) { unresolved.push('Second attack has no exact distribution'); break; }
    for (const roll of second) {
      const remaining = Math.max(0, nextHP - roll);
      if (remaining === 0) koTwice++;
      hpAfterSecondHit.push(remaining);
      secondOutcomes++;
    }
  }
  if (unresolved.length) return result({calc_breakdown: evidence(input, unresolved, calculated.rawDesc)}, sources, limitations, 'unresolved');
  return result({rolls, hpAfterHit: rolls.map(damage => Math.max(0, hp - damage)),
    hpAfterSecondHit, entry: {startingHP, hazardDamage, hpAfterEntry: hp},
    ko: {ohko: fraction(rolls.filter(damage => damage >= hp).length, rolls.length), bySecondHit: fraction(koTwice, secondOutcomes)},
    calc_breakdown: evidence(input, unresolved, calculated.rawDesc)}, sources, limitations);
}
type Benchmark = z.infer<typeof benchmarkSchema>;
const eventLimitations = [
  'Declared singles events only. Moves are conditional on hits with supplied critical state and available PP. No turn or entry is implicit.',
  'Order does not prove success. Mechanical effects do not establish team legality.',
];
export function eventOutcome(input: SpeedInput | Battle | Benchmark) {
  const generation = isChampions(input.context!.format) ? {...gen, num: 0 as const} : gen;
  return 'target' in input ? training(input, generation) : executeEvents(input, generation);
}
async function contextResult(input: SpeedInput | Battle | Benchmark, claim: ClaimKind) {
  const context = input.context!;
  const pins = await engineProfiles();
  const profile = pins.profiles.find(entry => entry.id === context.format)!;
  const champions = profile.mod.id === 'champions';
  const eventSources = champions ? [...sources, {...championsSource, format: context.format}] : sources;
  const reasons = contextFindings(context, input);
  const problems: string[] = [];
  if (!profile.available) reasons.push({code: 'unavailable_format', message: profile.unresolved.map(row => row.message).join(' ')});
  else if (!pins.adapter.identity || !profile.fixtureIdentity || (champions && !profile.numericCompatibility.verified)) {
    reasons.push({code: 'missing_evidence', message: 'Missing verified profile evidence.'});
  }
  else {
    if (!input.field) problems.push('An explicit field is required.');
    if (champions && 'maxEV' in input) problems.push('Champions benchmarks use stat points and cannot accept an EV cap.');
    for (const side of ['attacker', 'defender'] as const) {
      for (const mon of [input[side], ...context[side]?.bench?.map(entry => entry.combatant) ?? []]) {
        if (!champions) makePokemon(mon, side, problems, true);
        else {
          if (['health', 'status', 'gender', 'nature', 'item', 'ability'].some(key => mon[key as keyof Combatant] === undefined)) {
            problems.push(side + ': incomplete Champions combatant.');
          }
          if (mon.evs || statNames.some(stat => mon.statPoints?.[stat] === undefined || mon.ivs?.[stat] !== 31)) {
            problems.push(side + ': supply all six stat point investments and all IVs at 31, without EVs.');
          }
          const points = Object.values(mon.statPoints ?? {});
          if (points.some(value => value > profile.training.perStat) || points.reduce((sum, value) => sum + value, 0) > profile.training.total) {
            problems.push(side + ': stat point budget exceeded.');
          }
          if (!mon.level || mon.level < 1 || mon.level > 100 || (!profile.numericCompatibility.levelClauseMod && mon.level !== 50)) {
            problems.push(side + ': supply the effective battle level for this format.');
          }
        }
      }
    }
    for (const message of problems) reasons.push({code: 'conflicting_context', message});
  }
  function scope(state: typeof input, status: ClaimStatus, outcome?: object, failure?: string) {
    const digest = outcome && claimIdentity(profile.identity, claim, state, status, outcome);
    const proof = profile.certifiedScopes.find(row => row.digest === digest);
    return {claim, format: context.format, state, horizon: state.context!.horizon, status, certified: !!proof,
      reasons: !outcome ? reasons : proof ? [] : [{code: 'missing_evidence', message: 'No matching PokeBench evidence for this state and horizon.'}], failure,
      evidence: {profileIdentity: outcome ? profile.identity : null, adapterIdentity: pins.adapter.identity,
        fixtureIdentity: profile.fixtureIdentity, independentCases: proof ? [proof.caseId] : [],
        pokeBenchEvidence: proof ? {benchmark: profile.benchmark, ...proof} : null}};
  }
  const claims = [] as ReturnType<typeof scope>[];
  let partial;
  if (!reasons.length) {
    try {
      const data = eventOutcome(input);
      const failure = 'failure' in data ? data.failure : undefined;
      const computed = scope(input, failure ? 'proved_failure' : 'exact', data, failure);
      if (champions && !computed.certified) throw new Boundary('No verified Champions outcome for this state and horizon.', 'missing_evidence');
      claims.push(computed);
      const output = !computed.certified && 'target' in input ? {outcome: 'unresolved', candidate: data} : data;
      return result({...output, claims, calc_breakdown: evidence(input, computed.reasons.map(reason => reason.message))},
        eventSources, eventLimitations, computed.certified ? 'ok' : 'unresolved');
    } catch (error) {
      reasons.push(error instanceof Boundary ? {code: error.code, message: error.message} : {code: 'execution_limit', message: 'Upstream event execution failed.'});
      for (let end = context.horizon.length - 1; claim === 'damage' && end > 0; end--) {
        const horizon = context.horizon.slice(0, end);
        const state = {...input, context: {...context, horizon}};
        for (const side of ['attacker', 'defender'] as const) {
          if (context[side]?.bench && !horizon.some(event => event.event === 'entry' && event.side === side && event.memberIndex)) {
            state.context[side] = {...context[side], bench: undefined};
          }
        }
        try {
          const prefix = eventOutcome(state);
          if ('branches' in prefix) {
            const immediate = scope(state, prefix.failure ? 'proved_failure' : 'exact', prefix, prefix.failure);
            if (!champions || immediate.certified) {
              partial = prefix;
              claims.push(immediate);
              break;
            }
          }
        } catch { continue; }
      }
    }
  }
  const status = profile.available ? 'unresolved' : 'unavailable';
  claims.push(scope(input, status));
  return result({...partial, ...(claim === 'training' && {outcome: 'unresolved'}), claims,
    calc_breakdown: evidence(input, reasons.map(reason => reason.code + ': ' + reason.message))}, eventSources, eventLimitations, status);
}
function investmentCap(input: Benchmark, spread: NonNullable<Combatant['evs']>) {
  const limits = isChampions(input.context?.format) ? championsTraining : evTraining;
  const fixed = statNames.filter(stat => stat !== input.stat).reduce((sum, stat) => sum + spread[stat]!, 0);
  return Math.min(input.maxEV ?? limits.perStat, limits.total - fixed);
}
function training(input: Benchmark, generation: Generation) {
  const role = input.target.startsWith('survive') ? 'defender' : 'attacker';
  const current = input[role];
  const champions = generation.num === 0;
  const key = champions ? 'statPoints' : 'evs';
  const investment = current[key]!;
  const actions = input.context!.horizon.filter(event => event.event === 'action');
  const required = ['two_hit_ko', 'survive_two'].includes(input.target) ? 2 : 1;
  if (actions.length !== required || actions.some(event => event.side !== 'attacker' ||
    ('move' in input && (event.move !== input.move || dex.moves.get(event.move).category === 'Status'))) ||
    input.context!.horizon.some(event => 'memberIndex' in event && event.memberIndex)) throw new Boundary('Target needs the complete selected action horizon.');
  const cap = investmentCap(input, investment);
  const basis = {target: input.target, role, stat: input.stat, ...(champions
    ? {previousStatPoints: investment[input.stat], unit: 'stat point'} : {previousEV: investment[input.stat], unit: 'EV'})};
  let previousStat: number | undefined;
  for (let amount = 0; amount <= cap; amount++) {
    const spread = {...investment, [input.stat]: amount};
    const member = {...current, [key]: spread};
    if (!champions) {
      const pokemon = makePokemon(member, role, [], true);
      if (!pokemon) throw new Boundary('Candidate state cannot be evaluated.');
      if (pokemon.rawStats[input.stat] === previousStat) continue;
      previousStat = pokemon.rawStats[input.stat];
    }
    const evaluation = executeEvents({...input, [role]: member}, generation);
    const met = 'order' in evaluation ? evaluation.order === 'attacker' : evaluation.branches.every(({state, damage, knockoutBy}) =>
      role === 'defender' ? state.defender.hp > 0 && damage.length === required : knockoutBy === 'attacker');
    if (met) return {...basis, outcome: 'met', ...(champions ? {minimumStatPoints: amount} : {minimumEV: amount}), spread, evaluations: amount + 1, evaluation};
  }
  return {...basis, outcome: 'unreachable', ...(champions ? {maxLegalStatPoints: cap} : {maxLegalEV: cap}), evaluations: cap + 1};
}

export async function damage(input: Battle) { return input.context ? contextResult(input, 'damage') : damageResult(input); }

type SpeedEvidence = {calc_breakdown: ReturnType<typeof evidence>; attackerSpeed?: number; defenderSpeed?: number; margin?: number;
  attackerPriority?: number; defenderPriority?: number; order?: string | null};
function speedResult(input: z.infer<typeof speedSchema>): {status: 'ok' | 'unresolved'; data: SpeedEvidence; sources: Source[]; limitations: string[]} {
  const unresolved: string[] = [];
  const {attacker, defender, field} = battleSetup(input, unresolved);
  if (!attacker || !defender || !field || unresolved.length) return result({calc_breakdown: evidence(input, unresolved)}, sources, limitations, 'unresolved');
  const attackerSpeed = getFinalSpeed(gen, attacker, field, field.attackerSide);
  const defenderSpeed = getFinalSpeed(gen, defender, field, field.defenderSide);
  function priority(pokemon: Pokemon, selected: string | undefined, label: string) {
    const move = dex.moves.get(selected ?? '');
    if (!selected || !supported(move)) { unresolved.push(`${label}Move: missing or unsupported`); return 0; }
    if (!exactMoves.has(move.name) && !['Protect', 'Recover', 'Roost', 'Swords Dance', 'Calm Mind', 'Thunder Wave', 'Will-O-Wisp', 'Tailwind'].includes(move.name)) {
      unresolved.push(`${label}Move: conditional timing is not certified`);
    }
    if (pokemon.hasStatus('slp', 'frz')) unresolved.push(`${label}: sleep/freeze action timing is unsupported`);
    let priority = move.priority;
    if (pokemon.hasAbility('Prankster') && move.category === 'Status') priority++;
    if (pokemon.hasAbility('Gale Wings') && move.type === 'Flying' && pokemon.curHP() === pokemon.maxHP()) priority++;
    if (pokemon.hasAbility('Triage') && move.flags.heal) priority += 3;
    return priority;
  }
  const attackerPriority = priority(attacker, input.attackerMove, 'attacker');
  const defenderPriority = priority(defender, input.defenderMove, 'defender');
  let order: 'attacker' | 'defender' | 'tie' | null = null;
  const margin = attackerSpeed - defenderSpeed;
  if (!unresolved.length) {
    if (attackerPriority !== defenderPriority) order = attackerPriority > defenderPriority ? 'attacker' : 'defender';
    else if (margin === 0) order = 'tie';
    else order = (margin > 0) !== input.field!.isTrickRoom ? 'attacker' : 'defender';
  }
  return result({attackerSpeed, defenderSpeed, margin, attackerPriority, defenderPriority, order,
    calc_breakdown: evidence(input, unresolved, {weather: field.weather ?? '', terrain: field.terrain ?? '',
      attacker: {rawSpeed: attacker.rawStats.spe, boost: attacker.boosts.spe, ability: attacker.ability, item: attacker.item ?? '', tailwind: field.attackerSide.isTailwind},
      defender: {rawSpeed: defender.rawStats.spe, boost: defender.boosts.spe, ability: defender.ability, item: defender.item ?? '', tailwind: field.defenderSide.isTailwind},
      trickRoom: input.field!.isTrickRoom})}, sources, [...limitations, 'Move order is not a guarantee a selected move can act or succeed.'], unresolved.length ? 'unresolved' : 'ok');
}
export async function speed(input: SpeedInput): Promise<{status: string; data: SpeedEvidence; sources: Source[]; limitations: string[]}> {
  return input.context ? contextResult(input, 'speed') : speedResult(input);
}

export async function evBenchmark(input: z.infer<typeof benchmarkSchema>) {
  if (input.context) return contextResult(input, 'training');
  const benchmarkLimitations = [...limitations,
    'Benchmarks vary only the selected stat from 0 while all other EVs stay fixed.',
    'Benchmarks require guaranteed damage/survival conditional on hits; outspeed requires the resulting move order to put the attacker first, honoring priority and Trick Room so ties do not qualify.'];
  const role = input.target.startsWith('survive') ? 'defender' : 'attacker';
  const before = input[role].evs;
  const initial = input.target === 'outspeed' ? speedResult(input) : damageResult(input);
  if (initial.status !== 'ok' || !before || statNames.some(stat => before[stat] === undefined)) {
    return result({outcome: 'unresolved', calc_breakdown: initial.data.calc_breakdown}, sources, benchmarkLimitations, 'unresolved');
  }
  const cap = investmentCap(input, before);
  let evaluations = 0;
  for (let ev = 0; ev <= cap; ev++) {
    const spread = {...before, [input.stat]: ev};
    const candidate = {...input, [role]: {...input[role], evs: spread}};
    const speedOutput = candidate.target === 'outspeed' ? speedResult(candidate) : undefined;
    const damageOutput = candidate.target === 'outspeed' ? undefined : damageResult(candidate);
    const output = speedOutput ?? damageOutput!;
    evaluations++;
    if (output.status !== 'ok') return result({outcome: 'unresolved', evaluations, calc_breakdown: output.data.calc_breakdown}, sources, benchmarkLimitations, 'unresolved');
    if (!speedOutput && damageOutput?.status !== 'ok') return result({outcome: 'unresolved', evaluations, calc_breakdown: output.data.calc_breakdown}, sources, benchmarkLimitations, 'unresolved');
    let met = false;
    if (speedOutput) met = speedOutput.data.order === 'attacker';
    else if (damageOutput) {
      const data = damageOutput.data as {ko?: {ohko: {numerator: number; denominator: number}; bySecondHit: {numerator: number; denominator: number}}};
      if (!data.ko) return result({outcome: 'unresolved', evaluations, calc_breakdown: output.data.calc_breakdown}, sources, benchmarkLimitations, 'unresolved');
      const ko = data.ko;
      const probability = input.target === 'ohko' || input.target === 'survive_one' ? ko.ohko : ko.bySecondHit;
      met = input.target.startsWith('survive') ? probability.numerator === 0 : probability.numerator === probability.denominator;
    }
    if (met) return result({outcome: 'met', target: input.target, role, stat: input.stat, previousEV: before[input.stat], minimumEV: ev,
      spread, evaluations, evaluation: output.data, calc_breakdown: output.data.calc_breakdown}, sources, benchmarkLimitations);
  }
  return result({outcome: 'unreachable', target: input.target, role, stat: input.stat, previousEV: before[input.stat],
    maxLegalEV: cap, evaluations, calc_breakdown: initial.data.calc_breakdown}, sources, benchmarkLimitations);
}
