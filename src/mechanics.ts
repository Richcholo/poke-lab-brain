import {Dex, toID, type Species} from '@pkmn/dex';
import {baselineLimitations, result, type Source} from './contracts.js';

export const dex = Dex.forGen(9);
export const id = toID;
export const banTables = {species: dex.species, moves: dex.moves, items: dex.items, abilities: dex.abilities};
export const mechanicsSource: Source = {
  url: 'https://www.npmjs.com/package/@pkmn/dex/v/0.11.3',
  retrievedAt: '2026-12-22T16:06:30.527Z',
  snapshot: '@pkmn/dex@0.11.3;sha512-lqwbdXgDpz2Jg6kTCb7lSlNvtRJPl+RWXTLJal0or+g+aoB3xoV7kqHpvPej7MbUCiOeonOv/rf4YwXs7PJKjw==',
  generation: 9,
};
export const supported = (entry: {exists: boolean; gen: number; isNonstandard: string | null}) =>
  entry.exists && entry.gen <= 9 && (!entry.isNonstandard || ['Past', 'LGPE'].includes(entry.isNonstandard));

export async function learnset(species: Species) {
  const moves: Record<string, string[]> = {};
  const visited = new Set<string>();
  async function collect(current: Species) {
    if (!current.exists || visited.has(current.id)) return;
    visited.add(current.id);
    const data = await dex.learnsets.get(current.name);
    for (const [move, sources] of Object.entries(data.learnset ?? {})) {
      const valid = sources.filter(source => /^[1-9]/.test(source));
      if (valid.length) moves[move] = [...new Set([...(moves[move] ?? []), ...valid])].sort();
    }
    if (current.prevo) await collect(dex.species.get(current.prevo));
    if (current.changesFrom) await collect(dex.species.get(current.changesFrom));
    if (!data.learnset && current.baseSpecies !== current.name) await collect(dex.species.get(current.baseSpecies));
  }
  await collect(species);
  return Object.entries(moves).sort(([a], [b]) => a.localeCompare(b)).map(([move, sources]) => ({id: move, sources}));
}

export async function lookupPokemon({query, limit}: {query: string; limit: number}) {
  const exact = dex.species.get(query);
  const matches = dex.species.all().filter(species => supported(species) &&
    (species.id.includes(id(query)) || (exact.exists && species.id === exact.id)))
    .sort((a, b) => Number(b.id === exact.id) - Number(a.id === exact.id) || a.name.localeCompare(b.name));
  return result({matches: await Promise.all(matches.slice(0, limit).map(async species => ({
    id: species.id, name: species.name, baseSpecies: species.baseSpecies,
    forms: dex.species.get(species.baseSpecies).otherFormes ?? [],
    types: species.types, baseStats: species.baseStats, abilities: species.abilities,
    learnset: await learnset(species),
  }))), total: matches.length}, [mechanicsSource], [...baselineLimitations,
    'Learnsets include historical and pre-evolution source markers; they do not prove simultaneous move/event/ability compatibility.',
  ]);
}
