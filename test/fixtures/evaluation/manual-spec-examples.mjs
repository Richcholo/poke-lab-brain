// Synthetic manual specification examples, not reviewed production metagame data.
export const zero = {hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0};
export const perfect = {hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31};
export const pikachu = {species: 'Pikachu', ability: 'Static', item: '', level: 100, nature: 'Timid',
  evs: zero, ivs: perfect, moves: ['Thunderbolt']};
export const blastoise = {species: 'Blastoise', ability: 'Torrent', item: '', level: 100, nature: 'Modest',
  evs: zero, ivs: perfect, moves: ['Surf', 'Shell Smash']};
export const source = {url: 'https://example.invalid/synthetic-manual-spec', retrievedAt: '2026-01-01T00:00:00.000Z', snapshot: 'manual-spec-examples-v1'};
export const attribution = 'Synthetic manual specification examples only; not production metagame or trainer data.';
export const profiles = [
  ['gen9ou', ['ou-a', 'ou-b', 'ou-c', 'ou-d', 'ou-e', 'ou-f']],
  ['gen9nationaldex', ['nd-a', 'nd-b', 'nd-c', 'nd-d', 'nd-e', 'nd-f']],
].flatMap(([format, names]) => names.map(name => ({kind: 'profiles', id: name, text: attribution, format,
  source: {...source, format, snapshot: `manual-${format}-v1`}, data: {id: name, format, reviewed: true,
    reviewBasis: 'Synthetic manual spec example: six identical high-power Surf scenarios seed independent top-five rankings. Not a metagame sample.',
    scenarios: [{id: 'boosted-surf-switch', label: 'Manual boosted Surf switch', field: {}, threat: {...blastoise, boosts: {spa: 2}}, move: 'Surf', entry: 'switch'}]}})));
export const trainer = {kind: 'trainers', id: 'manual-trainer', text: attribution, source,
  data: {roster: [blastoise]}};
