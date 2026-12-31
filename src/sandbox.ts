import type {z} from 'zod';
import {result, type Member} from './contracts.js';
import {evidenceResult as output} from './evidence.js';
import {evaluateTeam, evaluationContext} from './evaluation.js';
import {resolveTeam, promote} from './slots.js';
import {whatIfSchema, ablateSchema, optimizeSchema, verifySchema, type Edit, type Scope, type TeamEvaluation, type MatchupRow} from './workbench-contracts.js';

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') return `{${Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([key, child]) => `${JSON.stringify(key)}:${canonical(child)}`).join(',')}}`;
  return JSON.stringify(value)!;
}
function edited(base: Member[], edit: Edit): Member[] | undefined {
  const roster = structuredClone(base), member = roster[edit.memberIndex];
  if (!member) return;
  if (edit.kind === 'member') roster[edit.memberIndex] = structuredClone(edit.member);
  else if (edit.kind === 'item') member.item = edit.item;
  else if (edit.kind === 'evs') member.evs = {...edit.evs};
  else {
    if (!member.moves || edit.moveIndex >= member.moves.length) return;
    member.moves[edit.moveIndex] = edit.move;
  }
  return roster;
}
function rows(evaluation: TeamEvaluation) {
  const entries = evaluation.profiles.flatMap(profile => profile.rows.map(row =>
    [JSON.stringify([profile.id, row.threatId, row.scenarioId]), {profileId: profile.id, ...row}] as const));
  return {map: new Map(entries), duplicate: new Set(entries.map(([key]) => key)).size !== entries.length};
}
function changes(before: Record<string, number>, after: Record<string, number>) {
  return Object.fromEntries(Object.keys(before).sort().filter(key => Number.isFinite(before[key]) && Number.isFinite(after[key]))
    .map(key => [key, {before: before[key]!, after: after[key]!, change: after[key]! - before[key]!}]));
}
function unresolved(evaluation: TeamEvaluation) {
  return evaluation.status !== 'ok' || evaluation.legality.status !== 'pass' || evaluation.legality.unresolved.length > 0 || evaluation.unresolved.length > 0 ||
    !evaluation.profiles.length || evaluation.profiles.some(profile => !profile.rows.length || profile.unresolved.length > 0 ||
      profile.rows.some(row => row.verdict === 'unknown' || row.unresolved.length > 0) || profile.bottlenecks.some(row => row.verdict === 'unknown'));
}
function mechanics(row?: MatchupRow, memberIndices?: number[]) {
  const metrics: Record<string, number> = {};
  for (const entry of row?.evidence ?? []) {
    const member = entry as {memberIndex?: number; evidence?: {kind: string; move?: string; calculation?: {status: string; data: {margin?: number; hpAfterHit?: number[]; hpAfterSecondHit?: number[];
      claims?: {status: string}[]; branches?: {failure?: string; state: {defender: {hp: number; team?: {hp: number}[]}}}[]}};
      order?: {status: string; data: {margin?: number}}}[]};
    if (member.memberIndex === undefined || !member.evidence) continue;
    for (const evidence of member.evidence) {
      const key = `member-${memberIndices?.[member.memberIndex] ?? member.memberIndex}.${evidence.kind.startsWith('response') ? `response-${evidence.move}` : evidence.kind}`;
      if (evidence.order?.status === 'ok' && Number.isFinite(evidence.order.data.margin)) metrics[`${key}.speedMargin`] = evidence.order.data.margin!;
      if (evidence.kind === 'response-order' && evidence.calculation?.status === 'ok' && Number.isFinite(evidence.calculation.data.margin)) metrics[`${key}.speedMargin`] = evidence.calculation.data.margin!;
      if (evidence.kind.startsWith('response') || !evidence.calculation) continue;
      const {data, status} = evidence.calculation;
      const horizon = evidence.kind === 'horizon';
      if (horizon ? data.claims?.at(-1)?.status !== 'exact' || data.branches?.some(branch => branch.failure) : status !== 'ok') continue;
      const survivalHP = horizon ? data.branches?.map(({state: {defender}}) => defender.team?.[0]?.hp ?? defender.hp) : data.hpAfterHit;
      for (const [name, values] of Object.entries({survivalHP, twoHitSurvivalHP: data.hpAfterSecondHit})) {
        if (!values?.length || !values.every(Number.isFinite)) continue;
        const minimum = Math.min(...values);
        metrics[`${key}.${name}`] = Math.min(metrics[`${key}.${name}`] ?? minimum, minimum);
      }
    }
  }
  return metrics;
}
function comparison(base: TeamEvaluation, proposed: TeamEvaluation, memberIndices?: number[]) {
  const before = rows(base), after = rows(proposed);
  const identitiesMatch = !before.duplicate && !after.duplicate && before.map.size === after.map.size && [...before.map.keys()].every(key => after.map.has(key));
  const rowChanges = [...new Set([...before.map.keys(), ...after.map.keys()])].sort().map(id => {
    const a = before.map.get(id), b = after.map.get(id);
    const mechanical = Object.fromEntries(Object.entries(changes(mechanics(a), mechanics(b, memberIndices))).filter(([, value]) => value.change !== 0));
    return {id, profileId: b?.profileId ?? a!.profileId, threatId: b?.threatId ?? a!.threatId, scenarioId: b?.scenarioId ?? a!.scenarioId,
      before: a ? {verdict: a.verdict, metrics: a.metrics} : null, after: b ? {verdict: b.verdict, metrics: b.metrics} : null,
      verdictChanged: a?.verdict !== b?.verdict, metrics: changes(a?.metrics ?? {}, b?.metrics ?? {}), mechanics: mechanical,
      speedCrossings: Object.entries(mechanical).filter(([name, value]) => name.endsWith('.speedMargin') && Math.sign(value.before) !== Math.sign(value.after))
        .map(([metric, value]) => ({metric, ...value})),
      survivalCrossings: Object.entries(mechanical).filter(([name, value]) => name.endsWith('SurvivalHP') || name.endsWith('.survivalHP'))
        .filter(([, value]) => (value.before > 0) !== (value.after > 0)).map(([metric, value]) => ({metric, ...value}))};
  });
  const newExposures = rowChanges.filter(row => row.after?.verdict === 'exposed' && row.before?.verdict !== 'exposed');
  const resolvedExposures = rowChanges.filter(row => row.before?.verdict === 'exposed' && ['covered', 'conditional'].includes(row.after?.verdict ?? ''));
  const uncertain = !identitiesMatch || unresolved(base) || unresolved(proposed);
  const verdict = (row: typeof rowChanges[number]) => ({id: row.id, profileId: row.profileId, threatId: row.threatId,
    scenarioId: row.scenarioId, before: row.before?.verdict ?? null, after: row.after?.verdict ?? null});
  return {metrics: changes(base.metrics, proposed.metrics), profiles: base.profiles.map(profile => ({id: profile.id,
    metrics: changes(profile.metrics, proposed.profiles.find(other => other.id === profile.id)?.metrics ?? {})})),
    rows: rowChanges, verdictChanges: rowChanges.filter(row => row.verdictChanged).map(verdict), newExposures: newExposures.map(verdict), resolvedExposures: resolvedExposures.map(verdict),
    thresholds: rowChanges.filter(row => row.verdictChanged || row.speedCrossings.length || row.survivalCrossings.length)
      .map(row => ({...verdict(row), speedCrossings: row.speedCrossings, survivalCrossings: row.survivalCrossings})),
    legality: {before: base.legality, after: proposed.legality}, identitiesMatch, unresolved: uncertain,
    certified: !uncertain && proposed.legality.status === 'pass' && !newExposures.length};
}
async function session(base: Member[], scope?: Scope) {
  const contextId = await evaluationContext(scope);
  const evaluate = async (roster: Member[]) => {
    const evaluation = await evaluateTeam(roster, scope);
    if (evaluation.contextId !== contextId || await evaluationContext(scope) !== contextId) throw new Error('Stale evaluation context');
    return evaluation;
  };
  return {contextId, evaluate, baseline: await evaluate(base)};
}

export async function whatIf(input: z.infer<typeof whatIfSchema>): Promise<object> {
  const args = whatIfSchema.parse(input), base = await resolveTeam(args.base);
  const run = await session(base, args.scope);
  const seen = new Set([canonical(base)]), candidates = [], ignored = [], distinct = [];
  for (const [index, edit] of args.proposals.entries()) {
    const roster = edited(base, edit);
    if (!roster) { ignored.push({index, reason: 'invalid_target'}); continue; }
    const key = canonical(roster);
    if (seen.has(key)) { ignored.push({index, reason: 'duplicate_or_unchanged'}); continue; }
    seen.add(key);
    distinct.push({index, edit, roster});
  }
  for (const candidate of distinct.slice(0, args.max_evals)) {
    const evaluation = await run.evaluate(candidate.roster), delta = comparison(run.baseline, evaluation);
    candidates.push({...candidate, evaluation, delta, certified: delta.certified});
  }
  const stoppingReason = distinct.length > args.max_evals ? 'budget_exhausted' : 'complete';
  return output({contextId: run.contextId, baseline: run.baseline, candidates, ignored, evaluationCount: candidates.length,
    max_evals: args.max_evals, stoppingReason, complete: stoppingReason === 'complete'}, run.baseline.sources);
}

type Component = {kind: 'member' | 'move' | 'item' | 'ev'; memberIndex: number; moveIndex?: number; stat?: string};
function removed(base: Member[], components: Component[]) {
  return base.flatMap((original, memberIndex) => {
    const selected = components.filter(component => component.memberIndex === memberIndex);
    if (selected.some(component => component.kind === 'member')) return [];
    const member = structuredClone(original);
    if (member.moves) member.moves = member.moves.filter((_, index) => !selected.some(component => component.kind === 'move' && component.moveIndex === index));
    for (const component of selected) {
      if (component.kind === 'item') member.item = '';
      if (component.kind === 'ev' && member.evs) member.evs = {...member.evs, [component.stat!]: 0};
    }
    return [member];
  });
}
export async function ablate(input: z.infer<typeof ablateSchema>): Promise<object> {
  const args = ablateSchema.parse(input), base = await resolveTeam(args.base);
  const run = await session(base, args.scope);
  const compare = (evaluation: TeamEvaluation, selected: Component[]) => comparison(run.baseline, evaluation,
    base.flatMap((_, index) => selected.some(component => component.kind === 'member' && component.memberIndex === index) ? [] : [index]));
  const components: Component[] = [];
  for (const [memberIndex, member] of base.entries()) {
    if (args.components.includes('members')) components.push({kind: 'member', memberIndex});
    if (args.components.includes('moves')) for (const moveIndex of (member.moves ?? []).keys()) components.push({kind: 'move', memberIndex, moveIndex});
    if (args.components.includes('items') && member.item) components.push({kind: 'item', memberIndex});
    if (args.components.includes('evs')) for (const stat of Object.keys(member.evs ?? {}).sort()) {
      if (member.evs![stat as keyof typeof member.evs]! > 0) components.push({kind: 'ev', memberIndex, stat});
    }
  }
  const requests = components.map(component => [component]);
  if (args.pairwise) for (let i = 0; i < components.length; i++) for (let j = i + 1; j < components.length; j++) requests.push([components[i]!, components[j]!]);
  const cache = new Map<string, TeamEvaluation>([[canonical(base), run.baseline]]), probes = [], ignored = [];
  let evaluationCount = 0, stoppingReason = 'complete';
  for (const selected of requests) {
    const roster = removed(base, selected), key = canonical(roster);
    if (cache.has(key)) { ignored.push({components: selected, reason: 'duplicate_or_unchanged'}); continue; }
    if (evaluationCount === args.max_evals) { stoppingReason = 'budget_exhausted'; break; }
    const evaluation = await run.evaluate(roster);
    cache.set(key, evaluation);
    evaluationCount++;
    const delta = compare(evaluation, selected);
    let interaction: object | undefined;
    if (selected.length === 2) {
      const singles = selected.map(component => cache.get(canonical(removed(base, [component]))));
      const [first, second] = singles;
      if (first && second) {
        const a = compare(first, [selected[0]!]), b = compare(second, [selected[1]!]);
        interaction = {metrics: Object.fromEntries(Object.entries(delta.metrics).filter(([name]) => a.metrics[name] && b.metrics[name])
          .map(([name, value]) => [name, value.change - a.metrics[name]!.change - b.metrics[name]!.change])),
          rows: delta.rows.flatMap(row => {
            const one = a.rows.find(other => other.id === row.id), two = b.rows.find(other => other.id === row.id);
            if (!one || !two) return [];
            const metrics = Object.fromEntries(Object.entries(row.metrics).filter(([name]) => one.metrics[name] && two.metrics[name])
              .map(([name, value]) => [name, value.change - one.metrics[name]!.change - two.metrics[name]!.change]));
            return row.verdictChanged || one.verdictChanged || two.verdictChanged || Object.values(metrics).some(value => value !== 0)
              ? [{id: row.id, profileId: row.profileId, threatId: row.threatId, scenarioId: row.scenarioId, metrics,
                baseline: row.before?.verdict, joint: row.after?.verdict, singles: [one.after?.verdict, two.after?.verdict]}] : [];
          })};
      }
    }
    probes.push({components: selected, roster, evaluation, delta, interaction, diagnostic: true, promotable: false});
  }
  return output({contextId: run.contextId, baseline: run.baseline, probes, ignored, evaluationCount, max_evals: args.max_evals,
    stoppingReason, complete: stoppingReason === 'complete', diagnostic: true, promotable: false}, run.baseline.sources,
  ['Ablations are attribution probes, not finished teams; no globally weakest component is inferred.']);
}

function improves(before: number, after: number, direction: 'up' | 'down' | 'flat') {
  return direction === 'up' ? after > before : direction === 'down' ? after < before : after === before;
}
export async function optimize(input: z.infer<typeof optimizeSchema>): Promise<object> {
  const args = optimizeSchema.parse(input), base = await resolveTeam(args.base);
  const run = await session(base, args.scope), metric = args.goal.metric;
  const cache = new Map<string, TeamEvaluation>([[canonical(base), run.baseline]]);
  const selectedEdits: Edit[] = [], accepted = [], candidates = [], ignored = [];
  let roster = base, active = run.baseline, evaluationCount = 0, stoppingReason = 'local_optimum';
  if (unresolved(active) || !Number.isFinite(active.metrics[metric])) stoppingReason = 'unresolved_evidence';
  else search: while (true) {
    const neighbors = new Map<string, {roster: Member[]; edit: Edit}>();
    for (const [index, edit] of args.candidates.entries()) {
      const next = edited(roster, edit);
      if (!next) { ignored.push({step: selectedEdits.length, index, reason: 'invalid_target'}); continue; }
      const key = canonical(next);
      if (key === canonical(roster) || neighbors.has(key)) { ignored.push({step: selectedEdits.length, index, reason: 'duplicate_or_unchanged'}); continue; }
      neighbors.set(key, {roster: next, edit});
    }
    let best: {roster: Member[]; edit: Edit; evaluation: TeamEvaluation; delta: ReturnType<typeof comparison>} | undefined;
    for (const [key, neighbor] of [...neighbors].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) {
      let evaluation = cache.get(key);
      if (!evaluation) {
        if (evaluationCount === args.max_evals) { stoppingReason = 'budget_exhausted'; break search; }
        evaluation = await run.evaluate(neighbor.roster);
        cache.set(key, evaluation);
        evaluationCount++;
      }
      const delta = comparison(active, evaluation), baselineDelta = comparison(run.baseline, evaluation);
      const rejection = evaluation.legality.status === 'fail' ? 'illegal' : delta.newExposures.length || baselineDelta.newExposures.length ? 'new_exposure'
        : delta.unresolved || !Number.isFinite(evaluation.metrics[metric]) ? 'unresolved_evidence' : undefined;
      candidates.push({step: selectedEdits.length, edit: neighbor.edit, roster: neighbor.roster, evaluation, delta, rejection, certified: !rejection});
      if (rejection === 'unresolved_evidence') { stoppingReason = 'unresolved_evidence'; break search; }
      if (rejection || !improves(active.metrics[metric]!, evaluation.metrics[metric]!, args.goal.direction)) continue;
      if (!best || improves(best.evaluation.metrics[metric]!, evaluation.metrics[metric]!, args.goal.direction)) best = {...neighbor, evaluation, delta};
    }
    if (!best) break;
    selectedEdits.push(best.edit);
    accepted.push({edit: best.edit, delta: best.delta});
    roster = best.roster;
    active = best.evaluation;
  }
  return output({contextId: run.contextId, baseline: run.baseline, goal: args.goal, selectedEdits, roster, evaluation: active, accepted, candidates, ignored,
    evaluationCount, max_evals: args.max_evals, stoppingReason, certified: stoppingReason !== 'unresolved_evidence' && !unresolved(active), applied: false}, run.baseline.sources);
}

export async function verify(input: z.infer<typeof verifySchema>): Promise<object> {
  const args = verifySchema.parse(input);
  const reject = (reason: string) => result({verdict: 'rejected', certified: false, applied: false, reasons: [reason], contextId: args.contextId}, [], [], 'rejected');
  if (await evaluationContext(args.scope) !== args.contextId) return reject('stale_context');
  if (args.apply && (Array.isArray(args.base) || Array.isArray(args.proposed) || args.base.slot !== 'main' || args.proposed.slot !== 'candidate' ||
    !args.expectedMain || !args.expectedCandidate || args.base.head !== args.expectedMain || args.proposed.head !== args.expectedCandidate)) return reject('apply_requires_pinned_main_and_candidate');
  const base = await resolveTeam(args.base), proposed = await resolveTeam(args.proposed);
  const run = await session(base, args.scope);
  if (run.contextId !== args.contextId) return reject('stale_context');
  const evaluation = await run.evaluate(proposed), delta = comparison(run.baseline, evaluation), reasons: string[] = [];
  const before = run.baseline.metrics[args.goal.metric], after = evaluation.metrics[args.goal.metric];
  const measurable = Number.isFinite(before) && Number.isFinite(after);
  const assertion = measurable ? improves(before!, after!, args.goal.direction) : undefined;
  if (evaluation.legality.status === 'fail') reasons.push('legality_failure');
  if (delta.newExposures.length) reasons.push('new_exposure');
  if (assertion === false) reasons.push('failed_target');
  const uncertain = delta.unresolved || !measurable;
  if (uncertain) reasons.push('unresolved_evidence');
  const verdict = reasons.some(reason => reason !== 'unresolved_evidence') ? 'rejected' : uncertain ? 'uncertified' : 'verified';
  const response = output({verdict, certified: verdict === 'verified', applied: false, reasons, contextId: run.contextId,
    baseline: run.baseline, proposed: evaluation, delta, goal: args.goal, assertion: {before, after, passed: assertion ?? null},
    promotion: undefined as Awaited<ReturnType<typeof promote>> | undefined},
  [...run.baseline.sources, ...evaluation.sources], [...new Set([...run.baseline.limitations, ...evaluation.limitations])], verdict);
  if (verdict === 'verified' && args.apply) {
    // Reserve head metadata before committing so the server's response limit cannot hide a successful write.
    if (Buffer.byteLength(JSON.stringify(response)) > 1_998_000) throw new Error('Verification response exceeds 2 MB; narrow the scope before applying');
    response.data.promotion = await promote({main: args.expectedMain!, candidate: args.expectedCandidate!, contextId: args.contextId,
      context: () => evaluationContext(args.scope)});
    response.data.applied = true;
  }
  return response;
}
