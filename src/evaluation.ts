import {createHash} from 'node:crypto';
import {readFile, readdir} from 'node:fs/promises';
import {z} from 'zod';
import {roster as rosterSchema, type Member, type Source} from './contracts.js';
import {damage, damageSchema, maxHP, speed, speedSchema, engineSource, adapterSource} from './calculation.js';
import {dex, id, mechanicsSource} from './mechanics.js';
import {loadChallenge} from './challenge.js';
import {readKnowledge} from './knowledge.js';
import {validateTeam} from './validation.js';
import {isChampions} from './calculation-context.js';
import {engineProfiles} from './engine-profiles.js';
import {knowledgeKinds, scopeSchema, scenarioSchema, threatProfileSchema, type Scope, type TeamEvaluation,
  type AuditProfile, type MatchupRow, type Finding, type Verdict, type KnowledgeRead, type KnowledgeRecord} from './workbench-contracts.js';

type Scenario = z.infer<typeof scenarioSchema>;
type Combatant = z.infer<typeof damageSchema>['attacker'];
const formats = ['gen9ou', 'gen9nationaldex'] as const;
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') return `{${Object.entries(value).filter(([, child]) => child !== undefined)
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, child]) => `${JSON.stringify(key)}:${canonical(child)}`).join(',')}}`;
  return JSON.stringify(value) ?? 'null';
}
const hash = (value: unknown) => createHash('sha256').update(canonical(value)).digest('hex');
const finding = (code: string, message: string): Finding => ({code, message});
const uniqueSources = (sources: Source[]) => [...new Map(sources.map(source => [canonical(source), source])).values()];
const counts = (rows: MatchupRow[]) => Object.fromEntries((['covered', 'conditional', 'exposed', 'unknown'] as const)
  .map(verdict => [verdict, rows.filter(row => row.verdict === verdict).length]));

async function context(scope?: Scope) {
  const selected = scopeSchema.parse(scope ?? {});
  const knowledge = Object.fromEntries(await Promise.all(knowledgeKinds.map(async kind => [kind, await readKnowledge(kind, {})]))) as Record<typeof knowledgeKinds[number], KnowledgeRead>;
  const challenge = selected?.challenge ? await loadChallenge() : null;
  const engines = (await engineProfiles()).profiles.filter(profile => selected.format
    ? profile.id === selected.format : formats.some(format => format === profile.id));
  const implementation = await Promise.all((await readdir(new URL('.', import.meta.url))).filter(file => file.endsWith('.js')).sort()
    .map(async file => ({file, content: await readFile(new URL(file, import.meta.url), 'utf8')})));
  const lock = JSON.parse(await readFile(new URL('../package-lock.json', import.meta.url), 'utf8'));
  const challengeIdentity = challenge && {active: challenge.active, profile: challenge.profile, error: challenge.error,
    sources: challenge.sources.map(({snapshot, generation, format}) => ({snapshot, generation, format}))};
  return {id: hash({scope: selected, knowledge, challenge: challengeIdentity, engines: engines.map(({identity, certifiedScopes}) => ({identity, certifiedScopes})), implementation, lock,
    sources: [mechanicsSource, engineSource, adapterSource]}), scope: selected, knowledge, challenge, engines};
}

export async function evaluationContext(scope?: Scope): Promise<string> { return (await context(scope)).id; }

function reviewed(read: KnowledgeRead, format: NonNullable<Scope['format']>) {
  const valid: {record: KnowledgeRecord; profile: z.infer<typeof threatProfileSchema>}[] = [];
  const unresolved: Finding[] = [];
  for (const record of read.records.filter(record => record.format === format || record.data.format === format)) {
    const parsed = threatProfileSchema.safeParse(record.data);
    if (!parsed.success || (record.format !== undefined && record.format !== format) || parsed.data.format !== format ||
        (record.source.format !== undefined && record.source.format !== format) ||
        parsed.data.scenarios.some(scenario => scenario.context && scenario.context.format !== format) ||
        new Set(parsed.data.scenarios.map(scenario => scenario.id)).size !== parsed.data.scenarios.length) {
      unresolved.push(finding('PROFILE_INVALID', `${record.id}: invalid or conflicting reviewed profile, source, or scenario identity.`));
    } else valid.push({record, profile: parsed.data});
  }
  if (!read.available || !valid.length) unresolved.push(finding('PROFILE_UNAVAILABLE', `No reviewed ${format} threat profile is available; no substitute or invented sets used.`));
  if (new Set(valid.map(entry => entry.profile.id)).size !== valid.length) {
    unresolved.push(finding('PROFILE_AMBIGUOUS', `${format}: conflicting profile identities.`));
    return {valid: [], unresolved};
  }
  return {valid, unresolved};
}

export async function profileStatus(): Promise<object> {
  const read = await readKnowledge('profiles', {});
  const profiles = formats.map(format => {
    const checked = reviewed(read, format);
    return {id: format, format, available: checked.valid.length > 0 && !checked.unresolved.length,
      snapshot: read.snapshot, sources: checked.valid.map(entry => entry.record.source),
      profiles: checked.valid.map(entry => ({id: entry.profile.id, snapshot: entry.record.source.snapshot,
        reviewBasis: entry.profile.reviewBasis, scenarios: entry.profile.scenarios.map(scenario => scenario.id)})), unresolved: checked.unresolved};
  });
  return {defaultProfiles: [...formats], activeProfiles: profiles.filter(profile => profile.available).map(profile => profile.id), profiles};
}

function assumed(member: Member | Scenario['threat']): Combatant {
  return damageSchema.shape.attacker.parse({health: 'full', status: '', gender: 'N', ...member});
}
const assumptions = [
  'Explicit horizons use only the declared events. Without a horizon, Champions scenarios remain unknown and other scenarios use the legacy single response window.',
  'Player starts at full health with no status before declared chip and entry hazards; omitted threat health/status use the same explicit scenario assumptions.',
  'Gender-neutral calculations do not assert actual genders; gender-dependent abilities remain unresolved.',
  'Omitted flags are inactive, boosts zero, clear field {} unless declared. No unprovided moves, spreads, abilities, items, or levels are filled.',
  'Damage is conditional on hits without critical hits; action order does not establish move success.',
  'Covered means a guaranteed immediate KO after surviving the declared entry/action window; exposed means every certified declared response fails that window. Other exact ranges are conditional, not a proven counter.',
  'Random secondary effects and alternative opponent choices are excluded; setup success and fixed field duration are explicit scenario assumptions.',
  'Utility inventories describe explicitly declared moves, not proof they can be used safely. Unsupported recovery, denial and residual transitions stay unknown.',
];

function teamOptions(roster: Member[]) {
  return roster.flatMap((member, memberIndex) => (member.moves ?? []).map(name => ({memberIndex, move: dex.moves.get(name)})))
    .flatMap(({memberIndex, move}) => {
      const roles = [
        move.sideCondition && ['stealthrock', 'spikes', 'toxicspikes', 'stickyweb'].includes(move.sideCondition) ? 'hazards' : '',
        ['rapidspin', 'mortalspin', 'defog', 'tidyup', 'courtchange'].includes(move.id) ? 'hazardControl' : '',
        move.heal ? 'recovery' : '', move.priority > 0 && move.category !== 'Status' ? 'priority' : '',
        move.forceSwitch || ['haze', 'clearsmog', 'taunt', 'encore'].includes(move.id) ? 'setupDenial' : '',
      ].filter(Boolean);
      return roles.map(role => ({memberIndex, move: move.name, role, basis: 'Declared move inventory only; success not established'}));
    });
}

function unknownRow(threatId: string, scenarioId: string, reason: string, evidence: object[] = []): MatchupRow {
  return {id: `${threatId}/${scenarioId}`, threatId, scenarioId, verdict: 'unknown', evidence,
    unresolved: [finding('SCENARIO_UNRESOLVED', reason)], metrics: {covered: 0, conditional: 0, exposed: 0, unknown: 1}};
}
type DamageData = {hpAfterHit: number[]; hpAfterSecondHit: number[];
  entry: {startingHP: number; hazardDamage: number; hpAfterEntry: number};
  ko: {ohko: {numerator: number; denominator: number}; bySecondHit: {numerator: number; denominator: number}}};
const certain = (fraction: {numerator: number; denominator: number}) => fraction.denominator > 0 && fraction.numerator === fraction.denominator;
const impossible = (fraction: {numerator: number; denominator: number}) => fraction.numerator === 0;

async function matchup(roster: Member[], threatId: string, scenario: Scenario, format: string, provenance: object): Promise<MatchupRow> {
  const row = unknownRow(threatId, scenario.id, 'No complete certified response is available.', [{scenario, provenance, assumptions, teamOptions: teamOptions(roster)}]);
  if (isChampions(format) && (!scenario.context || scenario.chip)) {
    row.unresolved = [scenario.context ? finding('CHIP_UNRESOLVED', 'Champions pre-entry chip lacks verified HP evidence.')
      : finding('missing_history', 'Champions requires an explicit calculation context and horizon.')];
    return row;
  }
  if (!scenario.threat.moves?.some(move => id(move) === id(scenario.move))) {
    row.unresolved = [finding('THREAT_MOVE_MISSING', 'Scenario move is not explicitly present in the supplied threat set.')]; return row;
  }
  const threat = assumed({...scenario.threat, ...(scenario.boosts ? {boosts: scenario.boosts} : {})});
  if (!scenario.context && (scenario.field.attackerSide?.isSR || scenario.field.attackerSide?.spikes)) {
    row.unresolved = [finding('THREAT_STATE_UNRESOLVED', 'Adapter does not expose threat HP after attacker-side entry hazards; response state is unavailable.')]; return row;
  }
  if (id(threat.ability) === 'rivalry' && !scenario.threat.gender) {
    row.unresolved = [finding('GENDER_UNRESOLVED', 'Rivalry requires actual genders, not a gender-neutral assumption.')]; return row;
  }
  const outcomes: Verdict[] = [];
  const reasons: Finding[] = [];
  for (const [memberIndex, member] of roster.entries()) {
    const evidence: object[] = [];
    const memberOutcomes: Verdict[] = [];
    row.evidence.push({memberIndex, species: member.species, evidence});
    if (id(member.ability) === 'rivalry' || id(threat.ability) === 'rivalry') {
      outcomes.push('unknown'); reasons.push({...finding('GENDER_UNRESOLVED', 'Actual genders are not declared by roster members.'), memberIndex}); continue;
    }
    let player = assumed(member);
    if (scenario.context) {
      const bench = scenario.context.defender?.bench;
      if (bench?.length) {
        const remaining = roster.filter((_, index) => index !== memberIndex).map(canonical);
        const matched = bench.every(({combatant}) => {
          const index = remaining.indexOf(canonical(rosterSchema.element.strip().parse(combatant)));
          if (index < 0) return false;
          remaining.splice(index, 1);
          return true;
        });
        if (!matched) {
          outcomes.push('unknown');
          reasons.push({code: 'BENCH_MISMATCH', message: 'Declared bench sets must match distinct other roster members.', memberIndex});
          continue;
        }
      }
      if (scenario.chip) {
        const hp = maxHP(player);
        if (hp === undefined || hp <= scenario.chip) {
          outcomes.push('unknown');
          reasons.push({code: 'CHIP_UNRESOLVED', message: 'Cannot establish positive HP after the declared chip.', memberIndex});
          continue;
        }
        player.health = hp - scenario.chip;
      }
      const calculation = await damage(damageSchema.parse({attacker: threat, defender: player, move: scenario.move,
        field: scenario.field, context: scenario.context}));
      evidence.push({kind: 'horizon', calculation});
      const {data} = calculation;
      const claim = 'claims' in data ? data.claims.at(-1) : undefined;
      const branches = 'branches' in data ? data.branches : undefined;
      if (calculation.status !== 'ok' || !claim?.certified || claim.horizon.length !== scenario.context.horizon.length || !branches?.length) {
        for (const reason of claim?.reasons ?? []) reasons.push({...reason, memberIndex});
        outcomes.push('unknown');
        continue;
      }
      const response = claim.horizon.some(event => event.event === 'action' && event.side === 'defender');
      if (branches.every(({state}) => state.defender.hp === 0)) outcomes.push('exposed');
      else if (!response || branches.some(branch => branch.failure)) outcomes.push('unknown');
      else outcomes.push(branches.every(({state}) => state.defender.hp > 0 && state.attacker.hp === 0) ? 'covered' : 'conditional');
      continue;
    }
    let incoming = await damage(damageSchema.parse({attacker: threat, defender: player, move: scenario.move, field: scenario.field}));
    evidence.push({kind: 'entry', calculation: incoming});
    if (incoming.status !== 'ok') { outcomes.push('unknown'); continue; }
    let incomingData = incoming.data as DamageData;
    if (scenario.chip) {
      const health = incomingData.entry.startingHP - scenario.chip;
      if (health <= 0) { outcomes.push('unknown'); reasons.push(finding('CHIP_UNRESOLVED', 'Declared chip leaves no valid pre-entry combatant.')); continue; }
      player = {...player, health};
      incoming = await damage(damageSchema.parse({attacker: threat, defender: player, move: scenario.move, field: scenario.field}));
      evidence.push({kind: 'chip', chipHP: scenario.chip, calculation: incoming});
      if (incoming.status !== 'ok') { outcomes.push('unknown'); continue; }
      incomingData = incoming.data as DamageData;
    }
    // shortcut: end-turn HP is not exposed; widen residual scenarios when the adapter provides both combatants’ states.
    if (scenario.entry !== 'revenge' && (scenario.field.weather || scenario.field.terrain ||
        scenario.field.attackerSide?.isSeeded || scenario.field.attackerSide?.isSaltCured ||
        scenario.field.defenderSide?.isSeeded || scenario.field.defenderSide?.isSaltCured ||
        [player, threat].some(combatant => combatant.status || ['Leftovers', 'Black Sludge'].includes(dex.items.get(combatant.item).name)))) {
      outcomes.push('unknown');
      reasons.push({...finding('RESPONSE_STATE_UNRESOLVED', 'Adapter does not expose both combatants’ end-turn HP before a switch response; residual/recovery survival cannot be certified.'), memberIndex});
      if (scenario.entry === 'repeated') reasons.push({...finding('REENTRY_UNRESOLVED', 'Repeated-entry residual/recovery transitions are unavailable.'), memberIndex});
      continue;
    }
    let survival = incomingData.hpAfterHit;
    let repeatedUnknown = false;
    if (scenario.entry === 'repeated') {
      const remaining: number[] = [];
      for (const health of [...new Set(survival)].sort((a, b) => a - b)) {
        if (!health) { remaining.push(0); continue; }
        const second = await damage(damageSchema.parse({attacker: threat, defender: {...player, health}, move: scenario.move, field: scenario.field}));
        evidence.push({kind: 'repeated-entry', healthBeforeEntry: health,
          assumption: 'Two entries into the same selected attack, no intervening healing/residual or setup changes; threat remains at declared health.', calculation: second});
        if (second.status !== 'ok') { repeatedUnknown = true; break; }
        remaining.push(...(second.data as DamageData).hpAfterHit);
      }
      survival = remaining;
    }
    for (const move of member.moves ?? []) {
      const responseField = {...scenario.field, attackerSide: {...scenario.field.defenderSide, isSR: false, spikes: 0},
        defenderSide: {...scenario.field.attackerSide, isSR: false, spikes: 0}};
      const order = await speed(speedSchema.parse({attacker: {...player, health: incomingData.entry.hpAfterEntry}, defender: threat, attackerMove: move,
        defenderMove: scenario.move, field: responseField}));
      evidence.push({kind: 'response-order', move, calculation: order});
      if (repeatedUnknown || order.status !== 'ok' ||
          (id(player.ability) === 'galewings' && (scenario.entry !== 'revenge' || scenario.chip > 0)) ||
          (scenario.field.terrain === 'Psychic' && ((order.data.attackerPriority ?? 0) > 0 || (order.data.defenderPriority ?? 0) > 0))) {
        memberOutcomes.push('unknown'); continue;
      }
      const first = order.data.order === 'attacker';
      const tie = order.data.order === 'tie';
      const hitsBefore = scenario.entry === 'revenge' ? (first || tie ? 0 : 1) : first || tie ? 1 : 2;
      let responseHP = hitsBefore === 0 ? [incomingData.entry.hpAfterEntry]
        : hitsBefore === 1 ? incomingData.hpAfterHit : incomingData.hpAfterSecondHit;
      if (scenario.entry === 'repeated') {
        if (!first) { memberOutcomes.push('unknown'); continue; }
        responseHP = survival;
      }
      const states: Verdict[] = [];
      for (const health of [...new Set(responseHP)].sort((a, b) => a - b)) {
        if (health === 0) { states.push('exposed'); continue; }
        const outgoing = await damage(damageSchema.parse({attacker: {...player, health}, defender: threat, move, field: responseField}));
        evidence.push({kind: 'response', move, order, healthBeforeAction: health, calculation: outgoing});
        if (outgoing.status !== 'ok') { states.push('unknown'); continue; }
        const out = outgoing.data as DamageData;
        if (certain(out.ko.ohko)) states.push('covered');
        else if (scenario.entry === 'revenge' && first && impossible(out.ko.ohko) && certain(incomingData.ko.ohko)) states.push('exposed');
        else states.push('conditional');
      }
      memberOutcomes.push(!states.length || states.includes('unknown') ? 'unknown' : !tie && states.every(verdict => verdict === 'covered') ? 'covered'
        : states.every(verdict => verdict === 'exposed') ? 'exposed' : 'conditional');
    }
    const verdict = memberOutcomes.includes('covered') ? 'covered' : memberOutcomes.includes('conditional') ? 'conditional'
      : !memberOutcomes.length || memberOutcomes.includes('unknown') ? 'unknown' : 'exposed';
    outcomes.push(verdict);
  }
  if (roster.length < 6) outcomes.push('unknown');
  row.verdict = outcomes.includes('covered') ? 'covered' : outcomes.includes('conditional') ? 'conditional'
    : !outcomes.length || outcomes.includes('unknown') ? 'unknown' : 'exposed';
  row.unresolved = row.verdict === 'unknown' ? [...row.unresolved, ...reasons] : reasons;
  row.metrics = {...counts([row]), responses: roster.length};
  return row;
}

function rank(rows: MatchupRow[]): AuditProfile['bottlenecks'] {
  const groups = new Map<string, MatchupRow[]>();
  for (const row of rows.filter(row => row.verdict !== 'covered')) groups.set(row.threatId, [...(groups.get(row.threatId) ?? []), row]);
  return [...groups].map(([id, rows]) => ({id, verdict: rows.some(row => row.verdict === 'exposed') ? 'exposed' as const
    : rows.some(row => row.verdict === 'conditional') ? 'conditional' as const : 'unknown' as const,
    rowIds: rows.map(row => row.id), evidence: rows.flatMap(row => row.evidence), counts: counts(rows)}))
    .sort((a, b) => b.counts.exposed! - a.counts.exposed! || b.counts.conditional! - a.counts.conditional! ||
      b.counts.unknown! - a.counts.unknown! || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).slice(0, 5)
    .map(({counts: _, ...bottleneck}) => bottleneck);
}

function explicitScenarios(member: Member): Scenario[] {
  const scenarios: Scenario[] = [];
  for (const [moveIndex, move] of (member.moves ?? []).entries()) {
    if (dex.moves.get(move).category === 'Status') {
      scenarios.push(scenarioSchema.parse({id: `move-${moveIndex + 1}-utility`, label: `Declared utility ${move}`, threat: member, move, field: {}}));
      continue;
    }
    const base = {id: `move-${moveIndex + 1}`, label: `Declared ${move}`, threat: member, move, field: {}};
    for (const [suffix, entry, field, chip] of [
      ['switch', 'switch', {}, 0], ['revenge', 'revenge', {}, 0],
      ['hazards', 'switch', {defenderSide: {isSR: true, spikes: 1}}, 0],
      ['chip', 'switch', {}, 25], ['repeated', 'repeated', {}, 0],
    ] as const) scenarios.push(scenarioSchema.parse({...base, id: `${base.id}-${suffix}`, entry, field, chip}));
    for (const setup of member.moves ?? []) {
      const selected = dex.moves.get(setup);
      if (selected.target !== 'self' || !selected.boosts || !Object.values(selected.boosts).some(boost => boost > 0) ||
          Object.keys(selected.boosts).some(stat => !['atk', 'def', 'spa', 'spd', 'spe'].includes(stat))) continue;
      scenarios.push(scenarioSchema.parse({...base, id: `${base.id}-setup-${selected.id}`, label: `After declared ${selected.name}`,
        entry: 'switch', boosts: selected.boosts}));
    }
  }
  return scenarios;
}

async function explicitProfile(roster: Member[], opponent: (Member | null)[], profileId: string, format: string, snapshot: string, provenance: object): Promise<AuditProfile> {
  const rows: MatchupRow[] = [];
  for (let index = 0; index < 6; index++) {
    const threatId = `slot-${index + 1}`;
    const member = opponent[index];
    const scenarios = member ? explicitScenarios(member) : [];
    if (!member || !scenarios.length) rows.push(unknownRow(threatId, 'missing', 'Opponent slot or selected damaging moves are missing.', [{member: member ?? null, provenance}]));
    for (const scenario of scenarios) rows.push(await matchup(roster, threatId, scenario, format, provenance));
  }
  return {id: profileId, format, snapshot, rows, bottlenecks: rank(rows), metrics: counts(rows), unresolved: rows.flatMap(row => row.unresolved)};
}

export async function evaluateTeam(roster: Member[], scope?: Scope): Promise<TeamEvaluation> {
  rosterSchema.parse(roster);
  const ctx = await context(scope);
  const selected = ctx.scope;
  const validation = await validateTeam({roster, scope: selected});
  if (validation.status === 'unavailable') {
    return {status: 'unavailable', contextId: ctx.id, roster, legality: validation.data, profiles: [], metrics: {},
      unresolved: validation.data.unresolved, sources: validation.sources, limitations: validation.limitations};
  }
  const profiles: AuditProfile[] = [];
  const unresolved: Finding[] = [];
  const sources = [...validation.sources, engineSource, adapterSource];
  let status: TeamEvaluation['status'] = 'ok';
  if (selected?.opponent) {
    profiles.push(await explicitProfile(roster, selected.opponent, 'opponent', selected.format ?? 'explicit', hash(selected.opponent),
      {kind: 'explicit-opponent', roster: selected.opponent}));
  } else if (selected?.trainer) {
    const read = ctx.knowledge.trainers;
    const matching = read.records.filter(record => id(record.id) === id(selected.trainer));
    const parsed = matching.length === 1 ? z.object({roster: z.array(rosterSchema.element.nullable()).max(6)}).safeParse(matching[0]!.data) : undefined;
    const conflicting = selected.format && matching.some(record =>
      (record.format !== undefined && record.format !== selected.format) || (record.source.format !== undefined && record.source.format !== selected.format));
    if (!read.available || !parsed?.success || conflicting) {
      status = 'needs_context'; unresolved.push(finding('TRAINER_UNAVAILABLE', 'Trainer roster is missing, malformed, or ambiguous; no default profile substituted.'));
    } else {
      sources.push(matching[0]!.source);
      profiles.push(await explicitProfile(roster, parsed.data.roster, `trainer-${id(selected.trainer)}`, selected.format ?? 'explicit',
        read.snapshot!, {kind: 'indexed-trainer', record: matching[0], snapshot: read.snapshot}));
    }
  } else if (selected?.challenge) {
    status = 'needs_context'; unresolved.push(finding('CHALLENGE_THREATS_UNDECLARED', 'Approved challenge does not declare threat context; supply its explicit opponent or indexed trainer.'));
  } else {
    for (const format of selected?.format ? [selected.format] : formats) {
      const read = ctx.knowledge.profiles;
      const checked = ctx.engines.some(engine => engine.id === format && engine.available) ? reviewed(read, format)
        : {valid: [], unresolved: [finding('FORMAT_UNAVAILABLE', format + ': compatible pinned runtime unavailable.')]};
      const rows: MatchupRow[] = [];
      for (const {record, profile} of checked.valid) {
        sources.push(record.source);
        for (const scenario of profile.scenarios) rows.push(await matchup(roster, profile.id, scenario, format,
          {kind: 'reviewed-profile', record, snapshot: read.snapshot}));
      }
      profiles.push({id: format, format, snapshot: read.snapshot ?? 'unavailable', rows, bottlenecks: rank(rows),
        metrics: counts(rows), unresolved: [...checked.unresolved, ...rows.flatMap(row => row.unresolved)]});
      unresolved.push(...checked.unresolved);
    }
    if (profiles.every(profile => !profile.rows.length)) status = 'unavailable';
  }
  if (selected?.challenge && (!ctx.challenge?.active || ctx.challenge.error || ctx.challenge.profile.unresolved.length)) {
    status = 'needs_context'; unresolved.push(finding('CHALLENGE_UNAVAILABLE', 'Explicit challenge scope requires readable, fully resolved approved rules.'));
  }
  const metrics: Record<string, number> = {...counts(profiles.flatMap(profile => profile.rows)), profiles: profiles.length};
  for (const role of ['hazards', 'hazardControl', 'recovery', 'priority', 'setupDenial']) metrics[`declared.${role}`] = teamOptions(roster).filter(option => option.role === role).length;
  for (const profile of profiles) {
    metrics[`${profile.id}.available`] = profile.rows.length ? 1 : 0;
    for (const [key, value] of Object.entries(profile.metrics)) metrics[`${profile.id}.${key}`] = value;
    for (const row of profile.rows) for (const [key, value] of Object.entries(row.metrics)) metrics[`${profile.id}.${row.id}.${key}`] = value;
  }
  unresolved.push(...profiles.flatMap(profile => profile.unresolved).filter(item => !unresolved.some(existing => canonical(existing) === canonical(item))));
  if (status === 'ok' && (unresolved.length || profiles.some(profile => profile.rows.some(row => row.verdict === 'unknown')))) status = 'unresolved';
  return {status, contextId: ctx.id, roster, legality: validation.data, profiles, metrics,
    unresolved, sources: uniqueSources(sources), limitations: assumptions};
}
