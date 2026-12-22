import {result, baselineLimitations, type Member} from './contracts.js';
import {dex, mechanicsSource, supported} from './mechanics.js';

const limitations = [...baselineLimitations,
  'Base type-chart relationships only: abilities (including immunities), items, Tera, transformations, weather, terrain, and other conditional effects are not applied.',
  'Nominal move types do not establish legal sets, damage, speed order, counters, safe switches, or victory. No bot behavior is inferred.',
];
const conditional = new Set(['weatherball', 'terrainpulse', 'revelationdance', 'judgment', 'multiattack', 'technoblast', 'naturalgift', 'terablast', 'terastarstorm', 'ivycudgel', 'aurawheel', 'ragingbull', 'aurawheelhangry', 'struggle']);
const exceptions = new Set(['freezedry', 'flyingpress', 'thousandarrows', 'synchronoise']);
const types = dex.types.all().filter(type => type.exists && type.name !== 'Stellar' && type.name !== '???');
function multiplier(attack: string, defense: string[]) {
  return defense.reduce((product, type) => {
    const code = dex.types.get(type).damageTaken[attack as keyof ReturnType<typeof dex.types.get>['damageTaken']];
    return product * (code === 3 ? 0 : code === 1 ? 2 : code === 2 ? 0.5 : 1);
  }, 1);
}

function coverage(roster: Member[]) {
  const defensive: {memberIndex: number; species: string; types: string[]; incoming: Record<string, number>; ability: string | null}[] = [];
  const unresolved: {memberIndex: number; message: string}[] = [];
  const damagingMoves: {memberIndex: number; move: string; type: string}[] = [];
  const conditionalMoves: {memberIndex: number; move: string; nominalType: string; reason: string}[] = [];
  for (const [memberIndex, member] of roster.entries()) {
    const species = dex.species.get(member.species);
    if (!supported(species)) unresolved.push({memberIndex, message: `Unsupported species: ${member.species}`});
    else defensive.push({memberIndex, species: species.name, types: species.types,
      incoming: Object.fromEntries(types.map(type => [type.name, multiplier(type.name, species.types)])),
      ability: member.ability ?? null});
    if (!member.moves?.length) unresolved.push({memberIndex, message: 'Moves missing; offensive coverage is incomplete.'});
    for (const name of member.moves ?? []) {
      const move = dex.moves.get(name);
      if (!supported(move) || move.isZ || move.isMax) { unresolved.push({memberIndex, message: `Unsupported selectable move: ${name}`}); continue; }
      if (move.category === 'Status') continue;
      if (conditional.has(move.id) || move.id.startsWith('hiddenpower') || exceptions.has(move.id) || move.ignoreImmunity || move.damage || move.ohko || move.basePower === 0) {
        conditionalMoves.push({memberIndex, move: move.name, nominalType: move.type, reason: 'Variable type, special damage, effectiveness, or immunity rule; excluded from fixed chart coverage.'});
      } else damagingMoves.push({memberIndex, move: move.name, type: move.type});
    }
  }
  const damagingTypes = [...new Set(damagingMoves.map(move => move.type))].sort();
  return {defensive, damagingMoves, damagingTypes, conditionalMoves, unresolved,
    offensive: damagingTypes.map(type => ({type, superEffectiveAgainst: types.filter(target => multiplier(type, [target.name]) > 1).map(t => t.name)})),
  };
}

export async function checkTypeCoverage({roster}: {roster: Member[]}) {
  return result(coverage(roster), [mechanicsSource], limitations);
}

export async function evaluateMatchup({player, opponent}: {player: Member[]; opponent: Member[]}) {
  const a = coverage(player);
  const b = coverage(opponent);
  const compare = (attack: ReturnType<typeof coverage>, defense: ReturnType<typeof coverage>) =>
    defense.defensive.map(member => ({memberIndex: member.memberIndex, species: member.species,
      chartPressures: attack.damagingTypes.filter(type => member.incoming[type]! > 1)
        .map(type => ({type, multiplier: member.incoming[type]})),
      chartImmunities: attack.damagingTypes.filter(type => member.incoming[type] === 0),
    }));
  return result({playerIntoOpponent: compare(a, b), opponentIntoPlayer: compare(b, a),
    player: a, opponent: b, conclusion: 'Structural chart comparison only, not guaranteed counters or safe switches.'},
  [mechanicsSource], limitations);
}
