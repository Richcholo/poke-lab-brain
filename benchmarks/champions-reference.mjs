export const provenance = 'Hand-worked singles cases from @pkmn/mods 0.11.3 Champions statModify and modifyDamage, with the PB13 @pkmn/sim 0.11.3 sources for species, moves, and inherited events. These sources share simulator lineage. Damage assumes a noncritical hit with sixteen equally likely rolls.';
export const sources = [{file: 'node_modules/@pkmn/mods/build/champions/index.js', sha256: '7bc6efaa9789956414609e33d5518b3974f8f9d50788d31213efafae8f377ae6'}];
export const cases = [];
const action = {event: 'action', side: 'attacker', move: 'Earthquake'};
const entry = {event: 'entry', side: 'defender'};
const exit = {event: 'exit', side: 'defender'};
const history = ({item}) => ({ability: 'active', item: item ? {state: 'held', name: item} : {state: 'none'}});
const resources = {z: 'forbidden', mega: 'available', tera: 'forbidden'};
const unused = {resources, activations: []};
const field = {attackerSide: {isSR: false, spikes: 0}, defenderSide: {isSR: true, spikes: 0}};

for (const format of ['gen9championsou', 'gen9championsnationaldex']) {
  const national = format === 'gen9championsnationaldex';
  const venusaur = {species: 'Venusaur', level: national ? 100 : 50, nature: 'Hardy', ability: 'Overgrow', item: '',
    gender: 'F', health: 'full', status: '', moves: ['Earthquake'], statPoints: {hp: 0, atk: 0, def: 0, spa: 1, spd: 0, spe: 0},
    ivs: {hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31}};
  const hp = national ? 301 : 155;
  const unhurt = {species: 'Venusaur', hp, maxHP: hp, status: '', item: ''};
  function add(family, id, {attacker = venusaur, defender = venusaur, horizon = [action], past = {}, tool = 'damage', ...options}, expected, basis) {
    const context = {format, horizon, attacker: {...history(attacker), ...past.attacker}, defender: {...history(defender), ...past.defender}};
    const selection = tool === 'damage' ? {move: attacker.moves[0]} : {attackerMove: 'Earthquake', defenderMove: 'Earthquake'};
    const input = {attacker, defender, field: {}, context, ...selection, ...options};
    cases.push({id: format + '-' + id, family, format, tool, input, expected: {status: 'exact', ...expected}, basis});
  }
  add('numeric', 'earthquake', {}, {attacker: unhurt,
    rolls: national ? [72, 73, 73, 74, 75, 76, 77, 78, 79, 79, 80, 81, 82, 83, 84, 85] : [38, 38, 39, 39, 40, 40, 40, 41, 41, 42, 42, 43, 43, 44, 44, 45],
    defender: {...unhurt, hp: national ? [216, 217, 218, 219, 220, 221, 222, 223, 224, 225, 226, 227, 228, 229] : [110, 111, 112, 113, 114, 115, 116, 117]}},
  'Grass resistance cancels Poison weakness. Level 50 Attack 102 vs Defense 103 gives 45 before randomness. Level 100 Attack 200 vs Defense 202 gives 85.');

  add('numeric', 'audit-earthquake', {defender: {...venusaur, gender: 'N'}}, cases.at(-1).expected,
    'The gender-neutral audit assumption leaves the preceding Earthquake distribution unchanged. Neither participant has a gender-dependent effect.');
  const trained = spe => ({...venusaur, statPoints: {...venusaur.statPoints, spa: 32, spd: 2, spe}});
  add('numeric', 'speed', {tool: 'speed', attacker: trained(32), defender: trained(31)},
    {attackerSpeed: national ? 259 : 132, defenderSpeed: national ? 257 : 131, order: 'attacker'},
    'At 66 total points and 32 Speed, base 80 reaches 132 at level 50 and 259 at level 100. One less point gives 131 and 257.');
  add('numeric', 'outspeed', {tool: 'ev_benchmark', target: 'outspeed', stat: 'spe', attacker: trained(0), defender: trained(31)},
    {minimumStatPoints: 32, evaluation: {attackerSpeed: national ? 259 : 132, defenderSpeed: national ? 257 : 131,
      margin: national ? 2 : 1, attackerPriority: 0, defenderPriority: 0, order: 'attacker'}},
    'Equal base Speed and priority tie at 31 points. Point 32 wins and uses the final point of the 66-point budget.');

  const past = {attacker: unused};
  add('resource', 'mega', {attacker: {...venusaur, item: 'Venusaurite'}, past, horizon: [{...action, activate: 'mega'}]},
    {attacker: {...unhurt, species: 'Venusaur-Mega', item: 'Venusaurite', activations: ['mega'], resources: {...resources, mega: 'spent'}},
      rolls: national ? [85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 98, 99, 100] : [45, 45, 46, 46, 47, 47, 48, 48, 49, 49, 50, 50, 51, 51, 52, 53],
      defender: {...unhurt, hp: national ? [201, 202, 203, 204, 205, 206, 207, 208, 209, 210, 211, 212, 213, 214, 215, 216] : [102, 103, 104, 105, 106, 107, 108, 109, 110]}},
    'Venusaurite changes base Attack to 100 without changing HP. Attack 120 against 103 gives 53 at level 50. Attack 236 against 202 gives 100 at level 100.');
  for (const activate of ['z', 'tera']) {
    add('resource', activate + '-forbidden', {past, horizon: [{...action, activate}]},
      {status: 'proved_failure', attacker: {...unhurt, ...unused}, defender: unhurt},
      'Champions disables Terastallization and excludes Z-Crystals. Standard NatDex also explicitly includes the Z-Move and Terastal clauses.');
  }

  const slowbro = {...venusaur, species: 'Slowbro', ability: 'Regenerator'};
  add('recovery', 'reentry', {defender: {...slowbro, health: 100}, field, horizon: [exit, entry]},
    {attacker: unhurt, defender: {species: 'Slowbro', status: '', item: '', active: true, hp: national ? 169 : 135,
      maxHP: national ? 331 : 170, completed: {healing: national ? 110 : 56, residualTicks: 0}}, field},
    'Regenerator restores a truncated third on exit. Stealth Rock takes a truncated eighth on entry. HP goes 100 → 156 → 135 at level 50 and 100 → 210 → 169 at level 100.');
  add('berry', 'shuca', {defender: {...venusaur, species: 'Typhlosion', ability: 'Blaze', item: 'Shuca Berry'}},
    {attacker: unhurt, defender: {species: 'Typhlosion', status: '', item: '', itemState: 'consumed', previousItem: 'Shuca Berry', maxHP: national ? 297 : 153,
      hp: national ? [208, 209, 210, 211, 212, 213, 214, 215, 216, 217, 218, 219, 220, 221, 222] : [106, 107, 108, 109, 110, 111, 112, 113, 114]},
      rolls: national ? [75, 76, 77, 78, 79, 80, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89] : [39, 40, 40, 41, 41, 42, 42, 43, 43, 44, 44, 45, 45, 46, 46, 47]},
    'Defense 98 at level 50 and 192 at level 100 give 47 and 89 before randomness. Shuca consumes to halve the doubled Ground damage.');

  const example = id => cases.find(row => row.id === format + '-' + id);
  const mega = example('mega');
  const activation = mega.input.context.horizon[0];
  const stone = mega.input.attacker;
  add('resource', 'mega-reuse', {attacker: stone, past, horizon: [activation, activation]}, {...mega.expected, status: 'proved_failure'},
    'The first hit spends Mega. A second attempt leaves the form, item, HP and single-hit distribution unchanged.');
  add('resource', 'mega-incompatible', {past, horizon: [activation]},
    {status: 'proved_failure', attacker: {...unhurt, ...unused}, defender: unhurt}, 'A stone-free Venusaur cannot Mega Evolve or spend the resource.');
  add('resource', 'mega-followup', {attacker: stone, past, horizon: [activation, action]},
    {...mega.expected, secondRolls: mega.expected.rolls, defender: {...unhurt, hp: national
      ? [101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118, 119, 120, 121, 122, 123, 124, 125, 126, 127, 128, 129, 130, 131]
      : [49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65]}},
    'The Mega form persists and can attack normally. Two independent hits deal 90–106 at level 50 and 170–200 at level 100.');
  const bro = {species: 'Slowbro', item: '', maxHP: national ? 331 : 170};
  add('recovery', 'exit-suppressed', {defender: {...slowbro, health: 100}, horizon: [exit], past: {defender: {ability: 'suppressed'}}},
    {attacker: unhurt, defender: {...bro, hp: 100, active: false, completed: {healing: 0}}}, 'Suppression prevents switch-out recovery.');
  add('recovery', 'entry-faint', {defender: {...slowbro, health: national ? 41 : 21}, field, horizon: [entry]},
    {attacker: unhurt, defender: {...bro, hp: 0, active: false, completed: {healing: 0}}, field}, 'Neutral Stealth Rock takes the last eighth. A faint does not trigger recovery.');
  add('recovery', 'reentry-twice', {defender: {...slowbro, health: 100}, field, horizon: [exit, entry, exit, entry]},
    {attacker: unhurt, defender: {...bro, hp: national ? 238 : 149, active: true, completed: {healing: national ? 220 : 91}}, field},
    'The second exit caps recovery from 135 to 170 before 21 chip at level 50. At level 100 the second cycle goes 169 → 279 → 238.');
  const berry = example('shuca');
  const fullRolls = national ? [150, 152, 154, 156, 158, 160, 160, 162, 164, 166, 168, 170, 172, 174, 176, 178] : [78, 80, 80, 82, 82, 84, 84, 86, 86, 88, 88, 90, 90, 92, 92, 94];
  const fullDamage = {maxHP: national ? 297 : 153, hp: national ? [119, 121, 123, 125, 127, 129, 131, 133, 135, 137, 139, 141, 143, 145, 147] : [59, 61, 63, 65, 67, 69, 71, 73, 75]};
  for (const state of ['consumed', 'removed', 'lost']) {
    add('berry', 'shuca-' + state, {defender: {...berry.input.defender, item: ''}, past: {defender: {item: {state, name: 'Shuca Berry'}}}},
      {attacker: unhurt, rolls: fullRolls, defender: {...fullDamage, item: '', itemState: state, previousItem: 'Shuca Berry'}},
      'A previously lost berry cannot halve the doubled Ground damage.');
  }
  const quake = example('earthquake').expected;
  add('berry', 'shuca-neutral', {defender: {...venusaur, item: 'Shuca Berry'}},
    {...quake, defender: {...quake.defender, item: 'Shuca Berry', itemState: 'held'}}, 'A neutral Ground hit does not activate Shuca.');
  add('berry', 'shuca-suppressed', {defender: berry.input.defender, field: {isMagicRoom: true}},
    {attacker: unhurt, rolls: fullRolls, defender: {...fullDamage, item: 'Shuca Berry', itemState: 'held'}},
    'Magic Room suppresses Shuca without consuming it. Ground damage remains doubled.');
  add('berry', 'shuca-followup', {defender: berry.input.defender, horizon: [action, action]},
    {...berry.expected, secondRolls: fullRolls, defender: {...berry.expected.defender, hp: national
      ? [30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72]
      : [12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36]}},
    'The berry halves only the first hit. All 256 pairs survive with total damage 117–141 at level 50 or 225–267 at level 100.');

  if (!national) continue;
  add('immunity', 'gold-blocks', {attacker: {...slowbro, moves: ['Thunder Wave']}, horizon: [{...action, move: 'Thunder Wave'}],
    defender: {...venusaur, species: 'Gholdengo', gender: 'N', ability: 'Good as Gold', moves: ['Recover']}},
  {status: 'proved_failure', attacker: {hp: 331, maxHP: 331, status: '', item: ''}, defender: {hp: 315, maxHP: 315, status: '', item: ''}},
  'Good as Gold blocks targeted Thunder Wave before paralysis. Gholdengo is an OU option in Champions National Dex only.');
  const shield = {defender: {...venusaur, species: 'Zamazenta', gender: 'N', ability: 'Dauntless Shield', moves: ['Body Press']},
    past: {defender: {entry: {boost: 'due', onceUsed: false}}}};
  const wolf = {maxHP: 325, status: '', item: ''};
  add('entry', 'shield-first', {...shield, horizon: [entry, action]}, {attacker: unhurt,
    rolls: [37, 37, 38, 38, 39, 39, 40, 40, 40, 41, 41, 42, 42, 43, 43, 44],
    defender: {...wolf, hp: [281, 282, 283, 284, 285, 286, 287, 288], boosts: {def: 1}, entry: {boost: 'applied', onceUsed: true}}},
  'First entry raises Defense from 266 to 399. Level 100 Earthquake with Attack 200 gives 44 before randomness.');
  add('entry', 'shield-reentry', {...shield, horizon: [entry, exit, entry, action]}, {attacker: unhurt,
    rolls: [55, 55, 56, 57, 57, 58, 59, 59, 60, 61, 61, 62, 63, 63, 64, 65],
    defender: {...wolf, hp: [260, 261, 262, 263, 264, 265, 266, 267, 268, 269, 270], boosts: {def: 0}, entry: {boost: 'none', onceUsed: true}}},
  'Switching clears the Defense boost but preserves the spent once-per-battle trigger. Defense 266 gives 65 before randomness.');
  const applied = example('shield-first').expected;
  const used = example('shield-reentry').expected;
  add('entry', 'shield-applied', {defender: {...shield.defender, boosts: {def: 1}}, past: {defender: {entry: {boost: 'applied', onceUsed: true}}}},
    applied, 'The declared stage already includes the first boost. No entry is due.');
  add('entry', 'shield-suppressed', {defender: shield.defender, past: {defender: {...shield.past.defender, ability: 'suppressed'}}, horizon: [entry, action]},
    {...used, defender: {...used.defender, entry: {boost: 'none', onceUsed: false}}}, 'Suppression leaves Defense at 266 without spending the trigger.');
  const gold = example('gold-blocks').input.defender;
  const immune = {hp: 315, maxHP: 315, status: '', item: ''};
  const hazards = {attackerSide: field.defenderSide, defenderSide: {isSR: false, spikes: 2}};
  function statusMove(species, ability, move) {
    return {attacker: {...venusaur, species, ability, moves: [move]}, defender: gold, horizon: [{...action, move}], field: hazards};
  }
  add('immunity', 'gold-bypass', statusMove('Tinkaton', 'Mold Breaker', 'Thunder Wave'),
    {attacker: {hp: 311, maxHP: 311}, defender: {...immune, status: 'par'}, field: hazards},
    'Mold Breaker bypasses Good as Gold. Thunder Wave paralyzes Steel/Ghost without touching hazards.');
  add('immunity', 'gold-defog', statusMove('Corviknight', 'Pressure', 'Defog'),
    {status: 'proved_failure', attacker: {hp: 337, maxHP: 337}, defender: {...immune, boosts: {evasion: 0}}, field: hazards},
    'Targeted Defog fails before evasion or hazards change.');
  add('immunity', 'gold-court-change', statusMove('Cinderace', 'Blaze', 'Court Change'),
    {attacker: {hp: 301, maxHP: 301}, defender: immune, field: {attackerSide: hazards.defenderSide, defenderSide: hazards.attackerSide}},
    'Court Change targets the field and swaps hazards without making either side enter.');
}
