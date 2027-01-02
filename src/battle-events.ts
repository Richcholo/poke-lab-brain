import {createRequire} from 'node:module';
import type {Battle as Simulation, Pokemon as Mon, PokemonSet} from '@pkmn/sim';
import {calculate, Pokemon, Move, Field} from '@smogon/calc/dist/adaptable.js';
import type {Generation} from '@smogon/calc/dist/data/interface.js';
import {getFinalSpeed} from '@smogon/calc/dist/mechanics/util.js';
import {getBerryResistType} from '@smogon/calc/dist/items.js';
import {formatValidator} from './engine-profiles.js';
import {dex, id} from './mechanics.js';
import type {Battle, SpeedInput} from './calculation.js';
import type {CalculationContext, Combatant, ContextFinding} from './calculation-context.js';

const require = createRequire(import.meta.url);
const sides = ['attacker', 'defender'] as const;
type Side = typeof sides[number];
type History = NonNullable<CalculationContext[Side]>;
type Event = CalculationContext['horizon'][number];
type Member = {combatant: Combatant; history: History};
type Input = Battle | SpeedInput;
const triggers = new Map([['dauntlessshield', 'shieldBoost'], ['intrepidsword', 'swordBoost']] as const);
const abilities = new Set(['synchronize', 'pressure', 'goodasgold', 'moldbreaker', 'teravolt', 'turboblaze',
  'regenerator', 'blaze', 'technician', 'overgrow', 'thickfat', ...triggers.keys()]);
const actions = new Set(['tackle', 'nightslash', 'shadowclaw', 'thunderwave', 'defog', 'courtchange', 'tidyup']);
const controlledAbilities = new Set(['baddreams', 'magicguard', 'magicbounce', 'quarkdrive', 'protosynthesis',
  'waterabsorb', 'voltabsorb', 'levitate', 'flashfire', 'torrent', 'multiscale', 'shadowshield', 'vesselofruin',
  'swordofruin', 'beadsofruin', 'tabletsofruin', 'contrary', 'unaware', 'filter', 'solidrock', 'prismarmor',
  'hugepower', 'purepower', 'adaptability', 'sharpness', 'toughclaws', 'ironfist', 'strongjaw', 'megalauncher',
  'shellarmor', 'battlearmor', 'soundproof', 'bulletproof', 'overcoat', 'innerfocus', 'sturdy', 'terashell',
  'intimidate', 'static', 'flamebody']);
const controlledItems = new Set(['blacksludge', 'heavydutyboots', 'choiceband', 'choicespecs', 'choicescarf',
  'assaultvest', 'eviolite', 'earthplate', 'expertbelt', 'muscleband', 'wiseglasses', 'lightball', 'thickclub',
  'charcoal', 'mysticwater', 'magnet', 'miracleseed', 'nevermeltice', 'blackbelt', 'poisonbarb', 'softsand',
  'sharpbeak', 'twistedspoon', 'silverpowder', 'hardstone', 'spelltag', 'dragonfang', 'blackglasses', 'metalcoat',
  'silkscarf', 'pixieplate', 'wellspringmask', 'lifeorb', 'rockyhelmet', 'focussash', 'airballoon']);
const controlledActions = new Set(['pound', 'scratch', 'quickattack', 'extremespeed', 'bulletpunch', 'iceshard',
  'machpunch', 'aquajet', 'shadowsneak', 'earthquake', 'stoneedge', 'powerwhip', 'aurasphere', 'dazzlinggleam',
  'dragonpulse', 'psyshock', 'bodypress', 'foulplay', 'gyroball', 'electroball', 'heavyslam', 'hydropump',
  'closecombat', 'headlongrush', 'makeitrain', 'superpower', 'dracometeor', 'overheat']);
const championsActions = new Set(['earthquake', 'thunderwave', 'defog', 'courtchange']);
const needRoll = Symbol('next damage roll');

export class Boundary extends Error {
  constructor(message: string, readonly code: ContextFinding['code'] = 'unsupported_mechanics') { super(message); }
}
function requireState(value: unknown, message: string, code?: ContextFinding['code']): asserts value {
  if (!value) throw new Boundary(message, code);
}
function controlledWindow(input: Input) {
  // shortcut: expanded mechanics use short clear action windows, widen with independent transition fixtures.
  const context = input.context!;
  return ['gen9ou', 'gen9nationaldex'].includes(context.format) && context.horizon.length <= 3 &&
    context.horizon.every(event => event.event === 'action' && !event.activate) &&
    !Object.values(input.field ?? {}).some(value => value && (typeof value !== 'object' || Object.values(value).some(Boolean))) &&
    sides.every(side => {
      const mon = input[side];
      return !context[side]?.bench?.length && mon.health === 'full' && mon.status === '' &&
        !Object.values(mon.boosts ?? {}).some(Boolean) && !mon.teraActive && !mon.isDynamaxed &&
        new Set(context.horizon.filter(event => 'side' in event && event.side === side)
          .map(event => event.event === 'action' ? event.move : '')).size <= 1;
    });
}

function prepare(input: Input, side: Side) {
  const controlled = controlledWindow(input);
  const past = input.context![side]!;
  const members: Member[] = [{combatant: input[side], history: past}, ...past.bench ?? []];
  const team = members.map(({combatant: mon, history}, index) => {
    const ability = id(mon.ability);
    const item = dex.items.get(mon.item);
    requireState(history.ability && history.item, side + ': ability condition and item history required.', 'missing_history');
    requireState((abilities.has(ability) || controlled && controlledAbilities.has(ability)) && !mon.abilityOn && !mon.alliesFainted, side + ': ability state outside tested event scope.');
    requireState(!mon.item || getBerryResistType(item.name) || item.id === 'leftovers' || item.zMove || item.megaStone ||
      controlled && controlledItems.has(item.id),
      side + ': unsupported item transitions.');
    requireState(!mon.status || ['brn', 'psn', 'par'].includes(mon.status), side + ': status needs more history.');
    const trigger = triggers.get(ability as 'dauntlessshield' | 'intrepidsword');
    if (trigger) {
      const entry = history.entry;
      requireState(entry, side + ': once-per-battle entry history required.', 'missing_history');
      const entering = input.context!.horizon.find(event => 'side' in event && event.side === side)?.event === 'entry' || index > 0;
      requireState(entry.boost === 'due' ? entering : entry.boost === 'applied' ? entry.onceUsed && !entering : entry.onceUsed || history.ability === 'suppressed',
        side + ': entry history disagrees with the declared events.', 'conflicting_context');
    } else requireState(!history.entry || history.entry.boost === 'none', side + ': entry effect has no verified trigger.');
    requireState(!dex.species.get(mon.species).isMega || history.activations?.includes('mega'), side + ': Mega form requires activation history.', 'missing_history');
    return {...mon, evs: mon.statPoints ?? mon.evs, name: mon.species, moves: [...mon.moves ?? []], ability: history.ability === 'suppressed' ? 'No Ability' : mon.ability} as PokemonSet;
  });
  return {members, player: {name: side, team}};
}

function setup(battle: Simulation, input: Input, side: Side, members: Member[]) {
  const team = side === 'attacker' ? battle.p1 : battle.p2;
  const field = input.field![side === 'attacker' ? 'attackerSide' : 'defenderSide'];
  const context = input.context!;
  const resources = {...context[side]!.resources};
  const past = battle.ruleTable.has('+tag:past');
  const allowed = {z: past && !battle.ruleTable.has('zmoveclause'), mega: past || battle.dex.currentMod === 'champions',
    tera: battle.dex.currentMod !== 'champions' && !battle.ruleTable.has('terastalclause')};
  for (const kind of ['z', 'mega', 'tera'] as const) {
    requireState(!resources[kind] || allowed[kind] === (resources[kind] !== 'forbidden'),
      side + ': resource history conflicts with format rules.', 'conflicting_context');
  }
  team.zMoveUsed = resources.z === 'spent';
  const roster = team.pokemon.map((mon, index) => {
    const {combatant, history} = members[index]!;
    if (typeof combatant.health === 'number') {
      requireState(combatant.health <= mon.maxhp, 'Current HP exceeds maximum HP.', 'conflicting_context');
      mon.hp = combatant.health;
    }
    if (combatant.boosts) mon.setBoost(combatant.boosts);
    if (combatant.teraActive) mon.terastallized = combatant.teraType;
    if (combatant.status) requireState(mon.setStatus(combatant.status, mon, null, true), 'Cannot initialize status.');
    const trigger = triggers.get(id(combatant.ability) as 'dauntlessshield' | 'intrepidsword');
    if (trigger) mon[trigger] = history.entry!.onceUsed;
    const completed = {...(history.completed ?? {healing: 0, residualTicks: 0})};
    const heal = mon.heal.bind(mon);
    mon.heal = (...args) => {
      const restored = heal(...args);
      if (restored) completed.healing += restored;
      return restored;
    };
    return {mon, combatant, history, trigger, completed, activations: [...history.activations ?? []]};
  });
  let active = 0;
  const current = () => roster[active]!;
  const lead = current().mon;
  if (field) {
    requireState(!Object.entries(field).some(([key, value]) => value && !['isSR', 'spikes'].includes(key)), 'Unverified side condition.');
    if (field.isSR) team.addSideCondition('stealthrock', lead);
    for (let layer = 0; layer < field.spikes; layer++) team.addSideCondition('spikes', lead);
  }
  let first = true;
  function transition(event: Extract<Event, {event: 'entry' | 'exit'}>) {
    const index = event.memberIndex ?? active;
    const next = roster[index];
    requireState(next, 'Missing declared team member.', 'missing_history');
    const {mon} = current();
    if (event.event === 'exit') {
      requireState(mon.isActive && index === active && mon.hp, 'An exit requires a living active member.', 'conflicting_context');
      requireState(battle.runEvent('SwitchOut', mon), 'Switch-out interrupted.');
      mon.clearVolatile();
      mon.isActive = mon.isStarted = false;
      delete team.active[0];
    } else {
      requireState((!mon.isActive || first && active === index) && next.mon.hp, 'An entry requires a vacant position and living member.', 'conflicting_context');
      active = index;
      team.active[0] = next.mon;
      next.mon.isActive = true;
      battle.actions.runSwitch(next.mon);
    }
    first = false;
  }
  function snapshot({mon, combatant, history, trigger, completed, activations}: typeof roster[number]) {
    const item = mon.item ? mon.getItem().name : '';
    const itemState = item ? 'held' : combatant.item ? 'consumed' : history.item!.state;
    return {species: mon.species.name, hp: mon.hp, maxHP: mon.maxhp, status: mon.status, active: mon.isActive && !!mon.hp,
      boosts: {...mon.boosts}, ability: history.ability, item, itemState, previousItem: !item && (combatant.item || history.item!.name) || undefined,
      teraActive: !!mon.terastallized, teraType: mon.terastallized || undefined, completed, activations,
      entry: trigger ? {onceUsed: mon[trigger], boost: mon[trigger] && mon.boosts[trigger === 'shieldBoost' ? 'def' : 'atk'] > 0 ? 'applied' : 'none'} : undefined};
  }
  return {current, transition, resources, allowed,
    acted() { first = false; },
    state: () => ({...snapshot(current()), resources,
      ...(roster.length > 1 && {memberIndex: active, team: roster.map(snapshot)})}),
    hazards: () => ({isSR: !!team.sideConditions.stealthrock, spikes: Number(team.sideConditions.spikes?.layers ?? 0)})};
}

function numeric(gen: Generation, mon: Mon) {
  if (gen.num === 0 && mon.level !== 50) return {speed: mon.getStat('spe')};
  const calc = new Pokemon(gen, mon.species.name, {level: mon.level, nature: dex.natures.get(mon.set.nature).name, gender: mon.gender || 'N',
    ability: dex.abilities.get(mon.ability).name, item: mon.ignoringItem() ? undefined : dex.items.get(mon.item).name,
    status: mon.status as Combatant['status'], evs: mon.set.evs, ivs: mon.set.ivs, boosts: mon.boosts,
    teraType: mon.terastallized ? dex.types.get(mon.terastallized).name : undefined, curHP: mon.hp});
  const field = new Field();
  const speed = getFinalSpeed(gen, calc, field, field.attackerSide);
  requireState(mon.maxhp === calc.maxHP() && mon.hp === calc.curHP() && speed === mon.getStat('spe'),
    'Calculator and simulator HP or Speed disagree.', 'missing_evidence');
  return {calc, speed};
}

function replay(battle: Simulation, input: Input, gen: Generation, teams: Record<Side, ReturnType<typeof prepare>>, tape: number[]) {
  const context = input.context!;
  const field = input.field!;
  requireState(!field.weather && !field.terrain && !field.isWonderRoom && !field.isGravity && !field.isTrickRoom,
    'Unverified field or timing effects.');
  for (const team of battle.sides) {
    const lead = team.pokemon[0]!;
    team.active[0] = lead;
    lead.isActive = lead.isStarted = true;
  }
  const pair = {attacker: setup(battle, input, 'attacker', teams.attacker.members), defender: setup(battle, input, 'defender', teams.defender.members)};
  if (field.isMagicRoom) battle.field.addPseudoWeather('magicroom', battle.p1.active[0]);
  const supportedActions = gen.num === 0 ? championsActions : actions;
  const controlled = controlledWindow(input);
  const attacker = numeric(gen, pair.attacker.current().mon);
  const defender = numeric(gen, pair.defender.current().mon);
  if ('attackerMove' in input || !('move' in input)) {
    const action = context.horizon[0]!;
    requireState(context.horizon.length === 1 && action.event === 'action' && !action.activate && action.side === 'attacker' &&
      input.attackerMove && id(input.attackerMove) === id(action.move) && input.defenderMove, 'Speed covers only the selected immediate action.');
    const [a, d] = [battle.dex.moves.get(input.attackerMove), battle.dex.moves.get(input.defenderMove)];
    requireState(supportedActions.has(a.id) && supportedActions.has(d.id), 'Unverified move timing.');
    requireState(input.attacker.moves?.some(move => id(move) === a.id) && input.defender.moves?.some(move => id(move) === d.id),
      'Speed needs both selected moves in the supplied sets.', 'missing_history');
    const margin = attacker.speed - defender.speed;
    const order = a.priority - d.priority || margin;
    return {speed: {attackerSpeed: attacker.speed, defenderSpeed: defender.speed, margin, attackerPriority: a.priority, defenderPriority: d.priority,
      order: order > 0 ? 'attacker' : order < 0 ? 'defender' : 'tie'}};
  }
  let consumed = 0;
  const damage: number[] = [];
  let knockoutBy: Side | undefined;
  let rolls: number[] | undefined;
  let failure: string | undefined;
  const rng = () => { throw new Boundary('Unenumerated random effect.'); };
  battle.prng.random = rng;
  battle.prng.shuffle = list => {
    // Sorting the active roster does not select an action. Tied effect handlers can change the result.
    if (list.some(entry => !(entry instanceof battle.p1.pokemon[0]!.constructor))) rng();
  };
  const randomizer = battle.randomizer.bind(battle);
  battle.randomizer = base => {
    if (consumed === tape.length) throw needRoll;
    battle.random = size => size === 16 ? 15 - tape[consumed++]! : rng();
    try { return randomizer(base); } finally { battle.random = rng; }
  };
  const getDamage = battle.actions.getDamage.bind(battle.actions);
  battle.actions.getDamage = (source, target, move, silent) => {
    requireState(typeof move === 'object', 'Unverified damage source.');
    move.willCrit = input.isCrit;
    const value = getDamage(source, target, move, silent);
    if (typeof value === 'number') damage.push(value);
    return value;
  };
  const selfDrops = battle.actions.selfDrops.bind(battle.actions);
  battle.actions.selfDrops = (targets, source, move, moveData, isSecondary) => {
    const previous = battle.random;
    if (controlled && !isSecondary && moveData.self?.boosts &&
        (moveData.self.chance === undefined || moveData.self.chance === 100)) {
      // The simulator draws an unused roll even for guaranteed self-stage changes.
      battle.random = (from, to) => {
        battle.random = previous;
        requireState(from === 100 && to === undefined, 'Unverified self-stage random effect.');
        return 0;
      };
    }
    try { selfDrops(targets, source, move, moveData, isSecondary); } finally { battle.random = previous; }
  };
  let firstMove = true;
  for (const event of context.horizon) {
    if (event.event === 'residual') {
      requireState(!field.isMagicRoom, 'Magic Room duration is missing.', 'missing_history');
      for (const side of sides) {
        pair[side].acted();
        const {mon, completed} = pair[side].current();
        if (mon.isActive && mon.hp) completed.residualTicks++;
      }
      battle.fieldEvent('Residual');
      continue;
    }
    const actor = pair[event.side];
    if (event.event !== 'action') { actor.transition(event); continue; }
    const source = actor.current().mon;
    const target = pair[event.side === 'attacker' ? 'defender' : 'attacker'].current().mon;
    if (!source.hp || !target.hp) { failure ??= 'A fainted combatant cannot continue the action sequence.'; continue; }
    requireState(source.isActive && target.isActive, 'An action requires two active members.', 'conflicting_context');
    const move = battle.dex.moves.get(event.move);
    requireState(supportedActions.has(move.id) || controlled && controlledActions.has(move.id), 'Move has no verified event coverage.');
    requireState(source.getMoveData(move)?.pp, 'Selected move is not present or has no PP.', 'missing_history');
    requireState(!firstMove || event.side === 'attacker' && move.id === id(input.move), 'First action disagrees with selected move.', 'conflicting_context');
    const kind = event.activate ?? (firstMove && input.useZ ? 'z' : undefined);
    requireState(!firstMove || !input.useZ || kind === 'z', 'Conflicting activation selection.', 'conflicting_context');
    firstMove = false;
    sides.forEach(side => pair[side].acted());
    let zMove: string | undefined;
    if (kind) {
      requireState(actor.resources[kind] && actor.current().history.activations, 'Activation history and resource state required.', 'missing_history');
      if (!actor.allowed[kind] || actor.resources[kind] === 'spent') { failure ??= kind + ' is forbidden or already spent.'; continue; }
      if (kind === 'z') {
        zMove = battle.actions.getZMove(move, source);
        if (!zMove) { failure ??= 'Incompatible Z-Move.'; continue; }
        requireState(move.category !== 'Status', 'Status Z-Moves are unverified.');
      } else if (kind === 'mega') {
        source.canMegaEvo = battle.actions.canMegaEvo(source);
        if (!battle.actions.runMegaEvo(source)) { failure ??= 'Incompatible Mega Evolution.'; continue; }
      } else {
        requireState(source.set.teraType && dex.types.get(source.set.teraType).exists && source.set.teraType !== 'Stellar', 'Explicit supported Tera type required.', 'missing_history');
        if (!battle.actions.canTerastallize(source)) { failure ??= 'Incompatible Tera activation.'; continue; }
        battle.actions.terastallize(source);
      }
      actor.resources[kind] = 'spent';
      actor.current().activations.push(kind);
    }
    const before = consumed;
    const a = numeric(gen, source).calc;
    const d = numeric(gen, target).calc;
    const reference = move.category === 'Status' || !a || !d ? undefined : calculate(gen, a, d,
      new Move(gen, move.name, {isCrit: input.isCrit, ability: a.ability, item: a.item, useZ: !!zMove}), new Field({isMagicRoom: field.isMagicRoom})).damage;
    battle.randomChance = (chance, total) => total === 100 && chance === move.accuracy ? true : rng();
    battle.actions.runMove(move, source, 1, {zMove});
    battle.clearActiveMove();
    // Faint resolution clears moveThisTurnResult after a successful recoil/contact action.
    if (!source.moveThisTurnResult && consumed === before) { failure ??= 'Move blocked or ineffective: ' + move.name; continue; }
    if (reference !== undefined) {
      requireState(Array.isArray(reference) && reference.length === 16 && typeof reference[0] === 'number' && consumed === before + 1 &&
        reference[tape[before]!] === damage[before], 'Calculator and simulator damage disagree.', 'missing_evidence');
      rolls ??= reference as number[];
    }
    if (consumed > before && !target.hp) knockoutBy = event.side;
  }
  const state = {attacker: pair.attacker.state(), defender: pair.defender.state(),
    field: {attackerSide: pair.attacker.hazards(), defenderSide: pair.defender.hazards(), isMagicRoom: field.isMagicRoom}};
  return {state, damage, failure, rolls, knockoutBy};
}

export function executeEvents(input: Input, gen: Generation) {
  const {Battle, toID} = require('@pkmn/sim') as typeof import('@pkmn/sim');
  const {format, maxBranches} = input.context!;
  const definition = gen.num === 0 ? formatValidator(format).validator?.format : undefined;
  requireState(gen.num !== 0 || definition?.mod === 'champions', 'Champions rules unavailable.', 'unavailable_format');
  const teams = {attacker: prepare(input, 'attacker'), defender: prepare(input, 'defender')};
  const pending: number[][] = [[]];
  type Path = Extract<ReturnType<typeof replay>, {state: object}>;
  const groups = new Map<string, {path: Path; mass: number}>();
  const firstRolls: number[] = [];
  let count = 0;
  let denominator = 1;
  while (pending.length) {
    const tape = pending.pop()!;
    const battle = new Battle({formatid: toID(format), format: definition, seed: '1,2,3,4',
      p1: structuredClone(teams.attacker.player), p2: structuredClone(teams.defender.player)});
    try {
      const path = replay(battle, input, gen, teams, tape);
      if (path.speed) return path.speed;
      count++;
      if (!path.rolls && path.damage.length) {
        const index = tape[0];
        requireState(index !== undefined && path.damage.length === tape.length, 'Unverified simulator distribution.');
        requireState(firstRolls[index] === undefined || firstRolls[index] === path.damage[0], 'Inconsistent first hit.');
        firstRolls[index] = path.damage[0]!;
      }
      denominator = Math.max(denominator, 16 ** tape.length);
      const key = JSON.stringify([path.damage, path.state, path.failure, path.knockoutBy]);
      const group = groups.get(key) ?? {path, mass: 0};
      group.mass += 1 / 16 ** tape.length;
      groups.set(key, group);
    } catch (error) {
      if (error !== needRoll) throw error;
      requireState(count + pending.length + 16 <= maxBranches && 16 ** (tape.length + 1) <= maxBranches,
        'Exact enumeration exceeds the branch budget.', 'budget_limit');
      for (let roll = 15; roll >= 0; roll--) pending.push([...tape, roll]);
    } finally { battle.destroy(); }
  }
  const paths = [...groups.values()];
  requireState(paths.reduce((sum, group) => sum + group.mass, 0) === 1, 'Incomplete distribution.', 'execution_limit');
  const branches = paths.map(({path: {state, damage, failure, knockoutBy}, mass}) => {
    let total = denominator;
    while (total > 1 && Number.isInteger(mass * total / 2)) total /= 2;
    return {state, damage, failure, knockoutBy, probability: {numerator: mass * total, denominator: total}};
  });
  requireState(JSON.stringify(branches).length < 800000, 'State evidence exceeds the response budget.', 'budget_limit');
  if (firstRolls.length) requireState(firstRolls.filter(Number.isInteger).length === 16, 'Incomplete simulator rolls.');
  const rolls = firstRolls.length ? firstRolls : paths[0]!.path.rolls;
  return {branches, rolls, enumerated: count,
    failure: branches.every(branch => branch.failure) ? branches[0]!.failure : undefined};
}
