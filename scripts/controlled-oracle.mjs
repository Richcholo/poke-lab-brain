import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile, readdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {calculate, Pokemon, Move, Field, Generations, toID} from '@smogon/calc';

const root = new URL('../', import.meta.url);
const generation = Generations.get(9);
const hash = value => createHash('sha256').update(value).digest('hex');
const pin = {version: '0.12.0', upstreamRevision: 'd7a69cf40616057ef40faf7623df7a628e58b535',
  integrity: 'sha512-rNkdYV/ZGIugxD+hZlHdDaZLdGPYRIm+AaMFM18X2T2Pf8jpuuro9aoeiaZh51zcRR4tN3NRjSPoEXZ5ZDTuuA==',
  runtimeIdentity: 'b59664133e051087dbed4f9a4d1b1a849d21080e9d4781f1ff86553fa4110b69'};
const stats = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
const stages = {atk: 0, def: 0, spa: 0, spd: 0, spe: 0, accuracy: 0, evasion: 0};
const abilities = new Set(['Synchronize', 'Pressure', 'Good as Gold', 'Bad Dreams', 'Magic Guard', 'Magic Bounce',
  'Quark Drive', 'Protosynthesis', 'Water Absorb', 'Volt Absorb', 'Levitate', 'Flash Fire', 'Blaze', 'Overgrow', 'Torrent',
  'Thick Fat', 'Technician', 'Multiscale', 'Shadow Shield', 'Vessel of Ruin', 'Sword of Ruin', 'Beads of Ruin', 'Tablets of Ruin',
  'Dauntless Shield', 'Intrepid Sword', 'Contrary', 'Mold Breaker', 'Teravolt', 'Turboblaze', 'Unaware', 'Regenerator',
  'Filter', 'Solid Rock', 'Prism Armor', 'Huge Power', 'Pure Power', 'Adaptability', 'Sharpness', 'Tough Claws', 'Iron Fist',
  'Strong Jaw', 'Mega Launcher', 'Shell Armor', 'Battle Armor', 'Soundproof', 'Bulletproof', 'Overcoat', 'Inner Focus',
  'Sturdy', 'Tera Shell', 'Intimidate', 'Static', 'Flame Body']);
const items = new Set(['', 'Leftovers', 'Black Sludge', 'Heavy-Duty Boots', 'Choice Band', 'Choice Specs', 'Choice Scarf',
  'Assault Vest', 'Eviolite', 'Earth Plate', 'Expert Belt', 'Muscle Band', 'Wise Glasses', 'Light Ball', 'Thick Club',
  'Charcoal', 'Mystic Water', 'Magnet', 'Miracle Seed', 'Never-Melt Ice', 'Black Belt', 'Poison Barb', 'Soft Sand',
  'Sharp Beak', 'Twisted Spoon', 'Silver Powder', 'Hard Stone', 'Spell Tag', 'Dragon Fang', 'Black Glasses', 'Metal Coat',
  'Silk Scarf', 'Pixie Plate', 'Dragonium Z', 'Fightinium Z', 'Latiosite', 'Wellspring Mask',
  'Life Orb', 'Rocky Helmet', 'Focus Sash', 'Air Balloon']);
// shortcut: only explicitly modelled deterministic transitions, extend with independent state rules and literal tests.
const moves = new Set(['Tackle', 'Pound', 'Scratch', 'Quick Attack', 'Extreme Speed', 'Bullet Punch', 'Ice Shard', 'Mach Punch',
  'Aqua Jet', 'Shadow Sneak', 'Earthquake', 'Stone Edge', 'Night Slash', 'Shadow Claw', 'Power Whip', 'Aura Sphere',
  'Dazzling Gleam', 'Dragon Pulse', 'Psyshock', 'Body Press', 'Foul Play', 'Gyro Ball', 'Electro Ball', 'Heavy Slam',
  'Hydro Pump', 'Seismic Toss', 'Night Shade', 'Close Combat', 'Headlong Rush', 'Make It Rain', 'Superpower', 'Draco Meteor', 'Overheat']);
const selfDrops = {'Close Combat': {def: -1, spd: -1}, 'Headlong Rush': {def: -1, spd: -1},
  'Make It Rain': {spa: -1}, Superpower: {atk: -1, def: -1}, 'Draco Meteor': {spa: -2}, Overheat: {spa: -2}};
const unresolved = message => ({status: 'unresolved', reasons: [{code: 'unsupported_mechanics', message}]});

export async function oracleIdentity() {
  const directory = new URL('node_modules/@smogon/calc/', root);
  const metadata = JSON.parse(await readFile(new URL('package.json', directory), 'utf8'));
  const lock = JSON.parse(await readFile(new URL('package-lock.json', root), 'utf8'));
  const files = (await readdir(new URL('dist/', directory), {recursive: true})).map(file => file.replaceAll('\\', '/'))
    .filter(file => file.endsWith('.js') && !file.startsWith('test/')).sort();
  const identities = await Promise.all(files.map(async file => ({file, sha256: hash(await readFile(new URL('dist/' + file, directory)))})));
  assert.equal(metadata.version, pin.version, 'Oracle package version changed');
  assert.equal(lock.packages['node_modules/@smogon/calc'].integrity, pin.integrity, 'Oracle archive pin changed');
  assert.equal(hash(JSON.stringify({metadata, files: identities})), pin.runtimeIdentity, 'Oracle installed bytes changed');
  assert.equal(createRequire(import.meta.url).resolve('@smogon/calc'), fileURLToPath(new URL(metadata.main, directory)), 'Oracle loader changed');
  return {provider: 'smogon/damage-calc', entry: '@smogon/calc', data: 'built-in Gen 9', ...pin,
    independence: 'Expected outcomes use the public calculator with its built-in data, without candidate or simulator imports. Calculator arithmetic lineage is shared.',
    implementationIdentity: hash(await readFile(new URL('scripts/controlled-oracle.mjs', root)))};
}

export function selectResponse(member) {
  return member.moves?.find(name => moves.has(name)) ?? member.moves?.find(name => {
    const move = generation.moves.get(toID(name));
    return move && move.category !== 'Status';
  }) ?? null;
}

function pokemon(mon, hp, item = mon.item, boosts = mon.boosts) {
  return new Pokemon(9, mon.species, {level: mon.level, nature: mon.nature, ability: mon.ability, item,
    gender: mon.gender, evs: mon.evs, ivs: mon.ivs, boosts, abilityOn: false, curHP: hp});
}

function initial(mon, history) {
  const calc = pokemon(mon);
  return {species: mon.species, hp: calc.maxHP(), maxHP: calc.maxHP(), status: '', active: true, boosts: {...stages},
    ability: history.ability, item: mon.item, itemState: mon.item ? 'held' : 'none', teraActive: false,
    completed: {healing: 0, residualTicks: 0}, activations: [...history.activations], resources: {...history.resources},
    ...(['Dauntless Shield', 'Intrepid Sword'].includes(mon.ability) && {entry: {onceUsed: true, boost: 'none'}})};
}

function fraction(numerator, denominator) {
  let a = numerator, b = denominator;
  while (b) [a, b] = [b, a % b];
  return {numerator: numerator / a, denominator: denominator / a};
}

export function controlledExpectation(input) {
  const context = input?.context;
  if (!context || !['gen9ou', 'gen9nationaldex'].includes(context.format) || !input.field || Array.isArray(input.field) ||
      Object.values(input.field).some(value => value && (typeof value !== 'object' || Object.values(value).some(Boolean)))) {
    return unresolved('Oracle requires an explicit Gen 9 format and clear field.');
  }
  const horizon = context.horizon;
  if (!Array.isArray(horizon) || !horizon.length || horizon.length > 3 || input.useZ || input.isCrit ||
      horizon.some((event, index) => !event || event.event !== 'action' || event.activate ||
        !['attacker', 'defender'].includes(event.side) || (event.side === 'defender' && index !== horizon.length - 1)) ||
      horizon[0].side !== 'attacker' || horizon[0].move !== input.move ||
      !Number.isInteger(context.maxBranches) || context.maxBranches < 1 || context.maxBranches > 4096) {
    return unresolved('Oracle covers at most three declared damage actions without transformations.');
  }
  for (const side of ['attacker', 'defender']) {
    const mon = input[side], history = context[side];
    if (!mon || !history || history.ability !== 'active' || history.bench?.length || !Array.isArray(history.activations) ||
        !history.resources || Array.isArray(history.resources) ||
        ['z', 'mega', 'tera'].some(kind => !['available', 'spent', 'forbidden'].includes(history.resources[kind])) ||
        history.completed?.healing || history.completed?.residualTicks ||
        mon.health !== 'full' || mon.status !== '' || !['M', 'F', 'N'].includes(mon.gender) ||
        !mon.boosts || stats.filter(stat => stat !== 'hp').some(stat => mon.boosts[stat] !== 0) ||
        Object.values(mon.boosts).some(value => value !== 0) || mon.abilityOn || mon.teraActive || mon.isDynamaxed || mon.alliesFainted ||
        !Number.isInteger(mon.level) || mon.level < 1 || mon.level > 100 ||
        !generation.species.get(toID(mon.species)) || !generation.natures.get(toID(mon.nature)) ||
        !abilities.has(mon.ability) || !items.has(mon.item) ||
        ['evs', 'ivs'].some(key => stats.some(stat => !Number.isInteger(mon[key]?.[stat]) || mon[key][stat] < 0 || mon[key][stat] > (key === 'evs' ? 252 : 31))) ||
        Object.values(mon.evs ?? {}).reduce((sum, value) => sum + value, 0) > 510 ||
        history.item?.state !== (mon.item ? 'held' : 'none') || (mon.item && history.item.name !== mon.item)) {
      return unresolved(side + ': oracle requires complete full-HP neutral combatants, explicit history and supported ability/item state.');
    }
    if (['Dauntless Shield', 'Intrepid Sword'].includes(mon.ability) &&
        (history.entry?.onceUsed !== true || history.entry?.boost !== 'none')) {
      return unresolved(side + ': neutral once-per-battle ability requires used history after its boosts were cleared.');
    }
    if (mon.species.includes('-Mega') && (!history.activations.includes('mega') || history.resources.mega !== 'spent')) {
      return unresolved(side + ': current Mega form requires a spent side resource and activation history.');
    }
    if (mon.ability === 'Flash Fire' && horizon.some(event =>
      event.side !== side && generation.moves.get(toID(event.move))?.type === 'Fire')) {
      return unresolved(side + ': Flash Fire activation needs persistent ability state.');
    }
    if (['Water Absorb', 'Volt Absorb'].includes(mon.ability) && horizon.some(event => event.side !== side &&
        generation.moves.get(toID(event.move))?.type === (mon.ability === 'Water Absorb' ? 'Water' : 'Electric'))) {
      return unresolved(side + ': absorption recovery needs an independently enumerated healing transition.');
    }
    if (['Static', 'Flame Body'].includes(mon.ability) && horizon.some(event => event.side !== side &&
        generation.moves.get(toID(event.move))?.flags.contact)) {
      return unresolved(side + ': contact ability has an unenumerated status branch.');
    }
    if (horizon.some(event => event.side === side && (!mon.moves?.includes(event.move) || !moves.has(event.move)))) {
      return unresolved(side + ': move needs independent post-action transition rules.');
    }
    if (new Set(horizon.filter(event => event.side === side).map(event => event.move)).size > 1 && mon.item.startsWith('Choice ')) {
      return unresolved(side + ': sequence violates its Choice lock.');
    }
  }
  try {
    const start = {attacker: initial(input.attacker, context.attacker), defender: initial(input.defender, context.defender),
      field: {attackerSide: {isSR: false, spikes: 0}, defenderSide: {isSR: false, spikes: 0}, isMagicRoom: false}};
    const paths = [];
    let rolls;
    function advance(index, state, damage, denominator, failure, knockoutBy) {
      if (index === horizon.length) {
        paths.push({state, damage, denominator, failure, knockoutBy});
        if (paths.length > context.maxBranches) throw new Error('Exact enumeration exceeds the branch budget.');
        return;
      }
      const event = horizon[index], targetSide = event.side === 'attacker' ? 'defender' : 'attacker';
      const source = state[event.side], target = state[targetSide];
      if (!source.hp || !target.hp) {
        advance(index + 1, state, damage, denominator, failure ?? 'A fainted combatant cannot continue the action sequence.', knockoutBy);
        return;
      }
      const attacker = pokemon(input[event.side], source.hp, source.item, source.boosts);
      const defender = pokemon(input[targetSide], target.hp, target.item, target.boosts);
      const move = new Move(9, event.move, {ability: attacker.ability, item: attacker.item, isCrit: false});
      const result = calculate(9, attacker, defender, move, new Field());
      if (result.damage === 0) {
        advance(index + 1, state, damage, denominator, failure ?? 'Move blocked or ineffective: ' + event.move, knockoutBy);
        return;
      }
      const values = typeof result.damage === 'number' ? [result.damage] : result.damage;
      if (![1, 16].includes(values.length) || !values.every(value => Number.isInteger(value) && value > 0)) {
        throw new Error('Oracle has no flat exhaustive damage distribution for this action.');
      }
      rolls ??= values;
      for (const value of values) {
        const next = structuredClone(state);
        let applied = value;
        const bypass = ['Mold Breaker', 'Teravolt', 'Turboblaze'].includes(input[event.side].ability);
        if (target.hp === target.maxHP && value >= target.hp &&
            (target.item === 'Focus Sash' || input[targetSide].ability === 'Sturdy' && !bypass)) {
          applied = target.hp - 1;
          if (target.item === 'Focus Sash' && !(input[targetSide].ability === 'Sturdy' && !bypass)) {
            next[targetSide].item = '';
            next[targetSide].itemState = 'consumed';
            next[targetSide].previousItem = 'Focus Sash';
          }
        }
        next[targetSide].hp = Math.max(0, target.hp - applied);
        next[targetSide].active = next[targetSide].hp > 0;
        if (target.item === 'Air Balloon') {
          next[targetSide].item = '';
          next[targetSide].itemState = 'consumed';
          next[targetSide].previousItem = 'Air Balloon';
        }
        if (input[event.side].ability !== 'Magic Guard') {
          if (target.item === 'Rocky Helmet' && move.flags.contact) {
            next[event.side].hp = Math.max(0, next[event.side].hp - Math.max(1, Math.floor(source.maxHP / 6)));
          }
          if (source.item === 'Life Orb' && next[event.side].hp) {
            next[event.side].hp = Math.max(0, next[event.side].hp - Math.max(1, Math.floor(source.maxHP / 10)));
          }
        }
        next[event.side].active = next[event.side].hp > 0;
        if (next[event.side].hp) for (const [stat, change] of Object.entries(selfDrops[event.move] ?? {})) {
          const direction = input[event.side].ability === 'Contrary' ? -1 : 1;
          next[event.side].boosts[stat] = Math.max(-6, Math.min(6, source.boosts[stat] + direction * change));
        }
        // Faint resolution clears volatile stages even when the damaging action succeeded.
        for (const side of ['attacker', 'defender']) if (!next[side].hp) next[side].boosts = {...stages};
        advance(index + 1, next, [...damage, value], denominator * values.length, failure, next[targetSide].hp ? knockoutBy : event.side);
      }
    }
    advance(0, start, [], 1);
    const total = Math.max(...paths.map(path => path.denominator));
    const groups = new Map();
    for (const {denominator, ...path} of paths) {
      const key = JSON.stringify(path);
      const group = groups.get(key) ?? {...path, weight: 0};
      group.weight += total / denominator;
      groups.set(key, group);
    }
    const branches = [...groups.values()].map(({weight, ...path}) => ({...path, probability: fraction(weight, total)}));
    assert.equal([...groups.values()].reduce((sum, path) => sum + path.weight, 0), total);
    if (JSON.stringify(branches).length >= 800000) {
      return {status: 'unresolved', reasons: [{code: 'budget_limit', message: 'Expected state evidence exceeds the response budget.'}]};
    }
    return {status: 'exact', outcome: {branches, rolls, enumerated: paths.length,
      failure: branches.every(branch => branch.failure) ? branches[0].failure : undefined}};
  } catch (error) {
    return {status: 'unresolved', reasons: [{code: error.message.includes('budget') ? 'budget_limit' : 'unsupported_mechanics', message: error.message}]};
  }
}
