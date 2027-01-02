export const provenance = 'Hand-worked singles cases from the pinned @pkmn/sim 0.11.3 source and PB04–06 arithmetic. The event implementation shares simulator lineage. No battle output was used to construct the expectations. Attacks condition on hits without critical hits. These isolated mechanics cases do not establish moveset legality.';
export const sources = Object.entries({
  'config/formats': '92b0b13944f653a006bbafd608ca6d3370e4ee841e2d4bb3e822bbffb2b42df3',
  'data/rulesets': '2efc7db61b9c9e248fc87dfc11cdcd53b8edc9a4566e0199a17ab38d7ff69730',
  'data/abilities': '1f86497e78dba8b95aad024150b7689461149f151a83d0cd69472b878dec9259',
  'data/pokedex': '9bfb7ab595a12fd2efae1acc0c632650327cf3d7530469aea6a88f4cdb73fa6a',
  'data/typechart': '18eddbdfcea9afb5fa32d5f43a0942f2da899edec591b73ba3c8ff2f05965fd3',
  'data/moves': '1844f683107707c0a563aaf5e02677c13d764783f6f944cb8891e5d9af0d7323',
  'data/items': '90aa3bf4267b31daf81a62b942881957db377342c2035aaa69fb12e57009e566',
  'data/conditions': '82f4e1b379c4d710b244d072a5007495eadd43d87f670dbd902efa1e57beb638',
  'data/natures': 'b9b64d984f9380954b2c90484f4f236f379ef2ad24f50d6f23f6d56b2ee54327',
  'sim/battle': '981be00673a9fe74d23f75f612072e40892b8d1fa83abfaa15bd35c612335a54',
  'sim/battle-actions': '8225c1abd777731fdc1a1261f854838aa4e20fc760325488c0d4ff4ec2711e24',
  'sim/pokemon': '64210fe7d0628e1c63d4645d0ad9a42e2b50f4e68da1045fa897e902819a39c1',
  'sim/dex-moves': '310e1653dd3fb3dc44dc0e690e82cb66ab7256146afd18c875a9218ba843be68',
  'sim/side': 'ecab1128fad08b552aa01d6d18f06fd617f731651d1c70ff2aff280723f80e14',
}).map(([file, sha256]) => ({file: `node_modules/@pkmn/sim/build/cjs/${file}.js`, sha256}));

const mew = {species: 'Mew', level: 100, nature: 'Serious', ability: 'Synchronize', item: '',
  gender: 'N', health: 'full', status: '', moves: ['Tackle'], evs: {hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0},
  ivs: {hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31}};
const action = (move, activate) => ({event: 'action', side: 'attacker', move, ...(activate && {activate})});
const entry = {event: 'entry', side: 'defender'};
const exit = {event: 'exit', side: 'defender'};
const residual = {event: 'residual'};
const history = ({item}) => ({ability: 'active', item: item ? {state: 'held', name: item} : {state: 'none'}});
const tackle = [29, 30, 30, 30, 31, 31, 31, 32, 32, 32, 33, 33, 33, 34, 34, 35];
const unhurt = {hp: 341, maxHP: 341, status: '', item: ''};
const tackled = {...unhurt, hp: [306, 307, 308, 309, 310, 311, 312]};
const stages = {atk: 0, def: 0, spa: 0, spd: 0, spe: 0, accuracy: 0, evasion: 0};
function nextState(mon, past, expected) {
  const itemState = expected.itemState ?? (expected.item ? 'held' : past.item.state);
  return {species: mon.species, active: true, ability: past.ability, itemState,
    ...(itemState !== 'held' && past.item.name && {previousItem: past.item.name}),
    teraActive: false, activations: past.activations ?? [], resources: past.resources ?? {},
    completed: past.completed ?? {healing: 0, residualTicks: 0}, ...expected, boosts: {...stages, ...expected.boosts}};
}
export const cases = [];
for (const format of ['gen9ou', 'gen9nationaldex']) {
  function add(family, id, {move = 'Tackle', attacker = mew, defender = mew, field = {}, horizon = [action(move)],
    past = {}, tool = 'damage', ...options}, expected, basis) {
    const context = {format, horizon, attacker: {...history(attacker), ...past.attacker}, defender: {...history(defender), ...past.defender}};
    const selection = tool === 'speed' || options.target === 'outspeed' ? {attackerMove: move, defenderMove: 'Tackle'} : {move};
    const input = {attacker: {...attacker, moves: [move]}, defender, field, context, ...selection, ...options};
    const state = tool === 'damage' ? {completeState: true,
      attacker: nextState(attacker, context.attacker, expected.attacker),
      defender: nextState(defender, context.defender, expected.defender),
      field: {attackerSide: {isSR: false, spikes: 0}, defenderSide: {isSR: false, spikes: 0}, isMagicRoom: false, ...(expected.field ?? field)}} : {};
    cases.push({id: `${format}-${id}`, family, format, tool, input, expected: {status: 'exact', ...expected, ...state}, basis});
  }
  add('numeric', 'tackle', {}, {rolls: tackle, attacker: unhurt, defender: tackled},
    'PB04. Equal neutral stats 236 give 35 before the sixteen 85–100% rolls. Mew has 341 HP.');
  add('numeric', 'speed', {tool: 'speed'}, {attackerSpeed: 236, defenderSpeed: 236, order: 'tie'},
    'PB06. Equal zero-priority moves and equal Speed 236.');
  add('numeric', 'outspeed', {tool: 'ev_benchmark', target: 'outspeed', stat: 'spe'}, {minimumEV: 4,
    evaluation: {attackerSpeed: 237, defenderSpeed: 236, margin: 1, attackerPriority: 0, defenderPriority: 0, order: 'attacker'}},
    'PB06. Speed 236 for EV 0–3 ties and 237 for EV 4 wins.');
  const trainedState = {completeState: true, knockoutBy: 'attacker',
    attacker: nextState(mew, history(mew), unhurt),
    defender: nextState(mew, history(mew), {...unhurt, hp: 0, active: false}),
    field: {attackerSide: {isSR: false, spikes: 0}, defenderSide: {isSR: false, spikes: 0}, isMagicRoom: false}};
  add('numeric', 'ohko', {tool: 'ev_benchmark', target: 'ohko', stat: 'atk', defender: {...mew, health: 37}}, {minimumEV: 236,
    evaluation: {...trainedState, rolls: [37, 37, 38, 38, 39, 39, 40, 40, 40, 41, 41, 42, 42, 43, 43, 44]}},
    'PB05. Attack 294 through EV 235 gives minimum 36. EV 236 raises Attack to 295 and minimum damage to 37.');
  add('numeric', 'two-hit-ko', {tool: 'ev_benchmark', target: 'two_hit_ko', stat: 'atk', defender: {...mew, health: 70},
    horizon: [action('Tackle'), action('Tackle')]}, {minimumEV: 180, evaluation: {...trainedState,
      rolls: [35, 36, 36, 36, 37, 37, 38, 38, 39, 39, 39, 40, 40, 41, 41, 42],
      secondRolls: [35, 36, 36, 36, 37, 37, 38, 38, 39, 39, 39, 40, 40, 41, 41, 42]}},
    'PB05. Attack 280 through EV 179 gives minimum 34 twice. EV 180 raises Attack to 281, guaranteeing 35 twice against 70 HP.');
  add('numeric', 'leftovers', {defender: {...mew, item: 'Leftovers'}, horizon: [action('Tackle'), residual]},
    {rolls: tackle, attacker: {...unhurt, completed: {healing: 0, residualTicks: 1}},
      defender: {...tackled, item: 'Leftovers', hp: [327, 328, 329, 330, 331, 332, 333], completed: {healing: 21, residualTicks: 1}}},
    'After a single Tackle, Leftovers restores floor(341/16) = 21 once.');

  const resisted = [51, 51, 52, 52, 53, 54, 54, 55, 55, 56, 57, 57, 58, 58, 59, 60];
  const unresisted = [102, 102, 104, 104, 106, 108, 108, 110, 110, 112, 114, 114, 116, 116, 118, 120];
  const noBerryHP = [221, 223, 225, 227, 229, 231, 233, 235, 237, 239];
  for (const [id, item, move] of [['colbur', 'Colbur Berry', 'Night Slash'], ['kasib', 'Kasib Berry', 'Shadow Claw']]) {
    const defender = {...mew, item};
    const consumed = {...unhurt, itemState: 'consumed'};
    add('berry', id, {defender, move}, {rolls: resisted, attacker: unhurt,
      defender: {...consumed, hp: [281, 282, 283, 284, 285, 286, 287, 288, 289, 290]}},
    'Both 70-power attacks give 60 before randomness. Psychic weakness doubles each roll, then the matching berry halves it and is consumed.');
    add('berry', id + '-twice', {defender, move, horizon: [action(move), action(move)]},
      {rolls: resisted, secondRolls: unresisted, attacker: unhurt, defender: {...consumed,
        hp: [161, 162, 163, 164, 165, 166, 167, 168, 169, 170, 171, 172, 173, 174, 175, 176, 177, 178, 179, 180, 181, 182, 183, 184, 185, 186, 187, 188]}},
      'The first attack consumes the berry. The second deals twice the ordinary 51–60 roll, giving 256 ordered pairs and 153–180 total damage.');
    add('berry', id + '-neutral', {defender}, {rolls: tackle, attacker: unhurt, defender: {...tackled, item, itemState: 'held'}},
      'Neutral Normal damage does not meet either berry trigger.');
    add('berry', id + '-suppressed', {move, defender, field: {isMagicRoom: true}},
      {rolls: unresisted, attacker: unhurt, defender: {...unhurt, hp: noBerryHP, item, itemState: 'held'}},
      'Magic Room suppresses the held item, leaving the super-effective damage and the berry intact.');
    for (const state of ['consumed', 'removed', 'lost']) {
      add('berry', id + '-' + state, {move, past: {defender: {item: {state, name: item}}}},
        {rolls: unresisted, attacker: unhurt, defender: {...unhurt, hp: noBerryHP, itemState: state}},
        'An absent berry cannot halve the super-effective damage or change the recorded loss.');
    }
  }

  const shield = {...mew, species: 'Zamazenta', ability: 'Dauntless Shield'};
  const due = {boost: 'due', onceUsed: false}, applied = {boost: 'applied', onceUsed: true}, used = {boost: 'none', onceUsed: true};
  const boosted = {rolls: [17, 18, 18, 18, 18, 18, 19, 19, 19, 19, 19, 20, 20, 20, 20, 21], attacker: unhurt,
    defender: {hp: [304, 305, 306, 307, 308], maxHP: 325, status: '', item: '', boosts: {def: 1}, entry: applied}};
  const unboosted = {rolls: [26, 26, 26, 27, 27, 27, 28, 28, 28, 29, 29, 29, 30, 30, 30, 31], attacker: unhurt,
    defender: {hp: [294, 295, 296, 297, 298, 299], maxHP: 325, status: '', item: '', boosts: {def: 0}, entry: used}};
  const entering = [entry, action('Tackle')];
  add('entry', 'shield-first', {defender: shield, past: {defender: {entry: due}}, horizon: entering}, boosted,
    'Zamazenta 325 HP. Defense 266 becomes 399 on first activation. Tackle gives floor(42×40×236/399/50)+2 = 21.');
  add('entry', 'shield-applied', {defender: {...shield, boosts: {def: 1}}, past: {defender: {entry: applied}}}, boosted,
    'The current +1 already accounts for the entry boost. No entry event is due.');
  add('entry', 'shield-used', {defender: shield, past: {defender: {entry: used}}, horizon: entering}, unboosted,
    'A previously used Shield does not fire again. Defense 266 gives Tackle 31 before randomness.');
  add('entry', 'shield-reentry', {defender: shield, past: {defender: {entry: due}}, horizon: [entry, exit, ...entering]}, unboosted,
    'Switching clears the Defense stage. The persistent shieldBoost flag survives clearVolatile and prevents another activation.');
  add('entry', 'shield-suppressed', {defender: shield, past: {defender: {entry: due, ability: 'suppressed'}}, horizon: entering},
    {...unboosted, defender: {...unboosted.defender, entry: {boost: 'none', onceUsed: false}}},
    'Suppressing onStart prevents both the Defense increase and expenditure of the first trigger.');

  const slowbro = {...mew, species: 'Slowbro', ability: 'Regenerator', gender: 'M', health: 100};
  const healed = {maxHP: 331, status: '', item: ''};
  const clear = {isSR: false, spikes: 0}, rocks = {isSR: true, spikes: 0};
  const field = {attackerSide: clear, defenderSide: rocks};
  add('recovery', 'no-exit', {defender: slowbro, horizon: [residual], past: {defender: {completed: {healing: 110, residualTicks: 1}}}},
    {attacker: {...unhurt, completed: {healing: 0, residualTicks: 1}},
      defender: {...healed, hp: 100, completed: {healing: 110, residualTicks: 2}}}, 'Completed healing is already reflected in HP. Regenerator has no residual trigger.');
  add('recovery', 'exit', {defender: slowbro, horizon: [exit]},
    {attacker: unhurt, defender: {...healed, hp: 210, active: false, completed: {healing: 110, residualTicks: 0}}},
    'Slowbro has 331 HP. Regenerator onSwitchOut and Pokemon.heal truncate 331/3 to 110.');
  add('recovery', 'exit-cap', {defender: {...slowbro, health: 300}, horizon: [exit]},
    {attacker: unhurt, defender: {...healed, hp: 331, active: false, completed: {healing: 31, residualTicks: 0}}}, 'Only 31 HP can be restored before reaching maximum HP.');
  add('recovery', 'exit-suppressed', {defender: slowbro, horizon: [exit], past: {defender: {ability: 'suppressed'}}},
    {attacker: unhurt, defender: {...healed, hp: 100, active: false}}, 'Suppression disables onSwitchOut during the exit.');
  add('recovery', 'reentry', {defender: slowbro, field, horizon: [exit, entry]},
    {attacker: unhurt, defender: {...healed, hp: 169, completed: {healing: 110, residualTicks: 0}}, field}, '100 + 110 on exit − floor(331/8) neutral Stealth Rock damage = 169.');
  add('recovery', 'reentry-twice', {defender: slowbro, field, horizon: [exit, entry, exit, entry]},
    {attacker: unhurt, defender: {...healed, hp: 238, completed: {healing: 220, residualTicks: 0}}, field}, 'Two cycles carry HP 100 → 210 → 169 → 279 → 238 with the same hazards.');
  add('recovery', 'entry-faint', {defender: {...slowbro, health: 41}, field, horizon: [entry]},
    {attacker: unhurt, defender: {hp: 0, maxHP: 331, status: '', item: '', active: false}, field}, 'Stealth Rock removes the last 41 HP. A faint does not trigger switch-out healing.');
  add('recovery', 'colbur-reentry', {defender: {...slowbro, health: 'full', item: 'Colbur Berry'}, field,
    move: 'Night Slash', horizon: [action('Night Slash'), exit, entry]},
    {rolls: [47, 48, 48, 49, 49, 50, 50, 51, 52, 52, 53, 53, 54, 54, 55, 56], attacker: unhurt,
      defender: {...healed, hp: 290, itemState: 'consumed', completed: {healing: [56, 55, 54, 53, 52, 51, 50, 49, 48, 47], residualTicks: 0}}, field},
    'Slowbro Defense 256 gives 56 before randomness. Colbur cancels the Dark weakness once. Every 275–284 HP branch heals to 331 on exit and re-enters at 290 without its berry.');

  const gold = {...mew, species: 'Gholdengo', ability: 'Good as Gold', moves: ['Recover']};
  const immune = {hp: 315, maxHP: 315, status: '', item: ''};
  const hazards = {attackerSide: rocks, defenderSide: {isSR: false, spikes: 2}};
  add('immunity', 'gold-blocks', {move: 'Thunder Wave', defender: gold},
    {status: 'proved_failure', attacker: unhurt, defender: immune}, 'Good as Gold blocks a status move targeting another Pokémon before paralysis.');
  add('immunity', 'gold-order', {tool: 'speed', move: 'Thunder Wave', defender: {...gold, moves: ['Tackle']}},
    {attackerSpeed: 236, defenderSpeed: 204, order: 'attacker'}, 'Base Speed 100 vs 84 gives 236 vs 204 at equal priority, independently of move success.');
  add('immunity', 'gold-bypass', {move: 'Thunder Wave', defender: gold,
    attacker: {...mew, species: 'Tinkaton', ability: 'Mold Breaker', gender: 'F'}},
    {attacker: {hp: 311, maxHP: 311, status: '', item: ''}, defender: {...immune, status: 'par'}},
    'Mold Breaker sets ignoreAbility. Good as Gold is breakable, and Steel/Ghost has no type immunity to Thunder Wave.');
  add('immunity', 'gold-defog', {move: 'Defog', defender: gold, field: hazards,
    attacker: {...mew, species: 'Corviknight', ability: 'Pressure', gender: 'F'}},
    {status: 'proved_failure', attacker: {hp: 337, maxHP: 337, status: '', item: ''}, defender: {...immune, boosts: {evasion: 0}}, field: hazards},
    'Targeted Defog is blocked before its evasion drop or hazard removal on either side.');
  add('immunity', 'gold-court-change', {move: 'Court Change', defender: gold, field: hazards,
    attacker: {...mew, species: 'Cinderace', ability: 'Blaze', gender: 'M'}},
    {attacker: {hp: 301, maxHP: 301, status: '', item: ''}, defender: immune,
      field: {attackerSide: {isSR: false, spikes: 2}, defenderSide: rocks}},
    'Court Change targets the field. Rocks and both Spikes layers trade sides without an entry.');
  add('immunity', 'gold-tidy-up', {move: 'Tidy Up', defender: gold, field: hazards,
    attacker: {...mew, species: 'Maushold', ability: 'Technician'}},
    {attacker: {hp: 289, maxHP: 289, status: '', item: '', boosts: {atk: 1, spe: 1}}, defender: immune,
      field: {attackerSide: clear, defenderSide: clear}},
    'Tidy Up targets the user. Both hazard stacks disappear and the user gains one Attack and one Speed stage.');

  const national = format === 'gen9nationaldex';
  const resources = national ? {z: 'available', mega: 'available', tera: 'forbidden'} : {z: 'forbidden', mega: 'forbidden', tera: 'available'};
  const past = {attacker: {activations: [], resources}};
  const crystal = {...mew, item: 'Normalium Z'};
  const stone = {...mew, species: 'Venusaur', gender: 'F', ability: 'Overgrow', item: 'Venusaurite'};
  const z = action('Tackle', 'z'), mega = action('Tackle', 'mega'), tera = action('Tackle', 'tera');
  const holding = {...unhurt, item: 'Normalium Z', ...past.attacker};
  const plant = {hp: 301, maxHP: 301, status: '', item: 'Venusaurite', ...past.attacker};
  const forbidden = {status: 'proved_failure', defender: unhurt};
  const teraInput = {attacker: {...mew, teraType: 'Normal'}, past, horizon: [tera]};
  if (national) {
    const spent = {activations: ['z'], resources: {...resources, z: 'spent'}};
    const burst = {rolls: [73, 73, 74, 75, 76, 77, 78, 79, 79, 80, 81, 82, 83, 84, 85, 86], attacker: {...holding, ...spent},
      defender: {...unhurt, hp: [255, 256, 257, 258, 259, 260, 261, 262, 263, 264, 265, 266, 267, 268]}};
    add('resource', 'z', {attacker: crystal, past, horizon: [z]}, burst,
      'NatDex Mod admits Past items. Normalium Z converts Tackle to power 100, giving 86 before randomness. The side spends Z and keeps the crystal.');
    add('resource', 'z-reuse', {attacker: crystal, past, horizon: [z, z]}, {...burst, status: 'proved_failure'},
      'getZMove rejects an already spent side. The first attack stands and the rejected second attempt deals no further damage.');
    add('resource', 'z-spent', {attacker: crystal, past: {attacker: spent}, horizon: [z]}, {...forbidden, attacker: {...holding, ...spent}},
      'Earlier Z use by the same side blocks this activation even with the original crystal held.');
    add('resource', 'z-wrong-type', {attacker: {...mew, item: 'Waterium Z'}, past, horizon: [z]},
      {...forbidden, attacker: {...holding, item: 'Waterium Z'}}, 'Waterium Z requires a Water move and cannot upgrade Tackle.');
    add('resource', 'z-follow-up', {attacker: crystal, past, horizon: [z, action('Tackle')]},
      {...burst, secondRolls: tackle, defender: {...unhurt, hp: [220, 221, 222, 223, 224, 225, 226, 227, 228, 229, 230, 231, 232, 233, 234, 235, 236, 237, 238, 239]}},
      'Ordinary Tackle remains available after the burst. The two attacks deal 73–86 and 29–35 over 256 ordered pairs.');
    add('resource', 'mega', {attacker: stone, past, horizon: [mega]}, {rolls: tackle, defender: tackled,
      attacker: {...plant, species: 'Venusaur-Mega', activations: ['mega'], resources: {...resources, mega: 'spent'}}},
      'Venusaurite matches Venusaur. Mega Venusaur has the same 301 HP and Attack 236, giving PB04 damage and spending only Mega.');
    const evolved = {rolls: tackle, defender: tackled,
      attacker: {...plant, species: 'Venusaur-Mega', activations: ['mega'], resources: {...resources, mega: 'spent'}}};
    add('resource', 'mega-reuse', {attacker: stone, past, horizon: [mega, mega]}, {...evolved, status: 'proved_failure'},
      'The first Tackle spends Mega. Attempted reuse leaves the evolved user, held stone and first-hit distribution intact.');
    add('resource', 'mega-incompatible', {attacker: {...stone, item: 'Blastoisinite'}, past, horizon: [mega]},
      {...forbidden, attacker: {...plant, species: 'Venusaur', item: 'Blastoisinite'}},
      'Blastoisinite cannot evolve Venusaur. The incompatible activation spends no resource and deals no damage.');
    add('resource', 'mega-follow-up', {attacker: stone, past, horizon: [mega, action('Tackle')]},
      {...evolved, secondRolls: tackle, defender: {...unhurt, hp: [271, 272, 273, 274, 275, 276, 277, 278, 279, 280, 281, 282, 283]}},
      'Both ordinary Tackles use Attack 236 and independently deal 29–35. Mega remains spent across all 256 ordered roll pairs.');
    add('resource', 'tera-forbidden', teraInput, {...forbidden, attacker: {...unhurt, ...past.attacker}},
      'National Dex explicitly includes Terastal Clause. No Tera activation or damage occurs.');
  } else {
    add('resource', 'z-forbidden', {attacker: crystal, past, horizon: [z]}, {...forbidden, attacker: holding},
      'Standard OU has no NatDex Mod. Normalium Z is a Past item.');
    add('resource', 'mega-forbidden', {attacker: stone, past, horizon: [mega]}, {...forbidden, attacker: {...plant, species: 'Venusaur'}},
      'Standard OU has no NatDex Mod. Venusaurite is a Past item.');
    const transformed = {rolls: [66, 66, 67, 67, 69, 69, 70, 70, 72, 72, 73, 73, 75, 75, 76, 78],
      attacker: {...unhurt, teraActive: true, teraType: 'Normal', activations: ['tera'], resources: {...resources, tera: 'spent'}},
      defender: {...unhurt, hp: [263, 265, 266, 268, 269, 271, 272, 274, 275]}};
    add('resource', 'tera', teraInput, transformed,
      'OU permits Tera. Normal Tackle rises to power 60, giving 52 before randomness. Mew gains 1.5× STAB with halves rounded down.');
    add('resource', 'tera-reuse', {...teraInput, horizon: [tera, tera]}, {...transformed, status: 'proved_failure'},
      'The first Tackle spends Tera. Attempted reuse leaves the current Normal type and first-hit distribution intact.');
    add('resource', 'tera-spent', {attacker: {...mew, teraType: 'Normal', teraActive: true},
      past: {attacker: {activations: ['tera'], resources: {...resources, tera: 'spent'}}}, horizon: [tera]},
      {...forbidden, attacker: transformed.attacker}, 'An already transformed user cannot spend the same side resource a second time.');
    add('resource', 'tera-follow-up', {...teraInput, horizon: [tera, action('Tackle')]},
      {...transformed, secondRolls: transformed.rolls, defender: {...unhurt,
        hp: [185, 187, 188, 189, 190, 191, 192, 193, 194, 195, 196, 197, 198, 199, 200, 201, 202, 203, 204, 205, 206, 207, 208, 209]}},
      'Tera stays active for the following ordinary action. Two independent 66–78 distributions have 256 ordered pairs, with 155 total damage unreachable.');
  }
}
