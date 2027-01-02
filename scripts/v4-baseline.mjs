import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {controlledExpectation, selectResponse} from './controlled-oracle.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const digest = value => createHash('sha256').update(value).digest('hex');
const stats = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
const reasons = scenarios => ({missing_evidence: scenarios, missing_history: 0, unsupported_mechanics: 0, unavailable_format: 0, execution_limit: 0});
const counts = (records, scenarios, complete = 0) => ({records, scenarios, complete, evaluable: 0, incomplete: scenarios - complete, certified: 0, unresolved: scenarios});

export async function corpusBaseline(directory = root) {
  const source = JSON.parse(await readFile(resolve(directory, 'benchmarks/default-profiles.json'), 'utf8'));
  const replay = JSON.parse(await readFile(resolve(directory, 'benchmarks/replay.json'), 'utf8'));
  assert.equal(source.localManifest, '.local/replay/default-profiles.json', 'Unexpected frozen corpus path');
  assert.equal(source.profiles.reduce((sum, profile) => sum + profile.scenarios, 0), source.scenarios, 'Frozen scenario denominator differs');
  assert.equal(source.profiles.reduce((sum, profile) => sum + profile.records, 0), source.records, 'Frozen record denominator differs');
  const pins = {metadata: digest(JSON.stringify(source)), replay: digest(JSON.stringify(replay)),
    manifest: source.sha256, bytes: source.bytes, importables: replay.samples.map(({id, sha256, bytes}) => ({id, sha256, bytes}))};
  const audited = {basis: 'Recorded incomplete corpus; not a current execution or independent mechanics certification.',
    total: counts(source.records, source.scenarios),
    formats: source.profiles.map(({format, records, scenarios}) => ({format, ...counts(records, scenarios), unresolvedReasons: reasons(scenarios)}))};
  const unresolved = [];
  let current = null;
  try {
    const bytes = await readFile(resolve(directory, source.localManifest));
    assert.equal(bytes.length, source.bytes, 'Frozen local corpus byte length differs');
    assert.equal(digest(bytes), source.sha256, 'Frozen local corpus hash differs');
    assert.deepEqual(replay.samples.map(({id, format, sha256}) => [id, format, sha256]),
      source.samples.map(({id, format, sourceSha256}) => [id, format, sourceSha256]), 'Frozen sample identities differ');
    for (const sample of replay.samples) {
      assert.match(sample.localFile, /^imports\/[a-z0-9-]+\.txt$/, 'Invalid frozen importable path');
      const imported = await readFile(resolve(directory, '.local/replay', sample.localFile));
      assert.equal(imported.length, sample.bytes, 'Frozen importable byte length differs');
      assert.equal(digest(imported), sample.sha256, 'Frozen importable hash differs');
    }
    const manifest = JSON.parse(bytes);
    assert.equal(manifest.records.length, source.records, 'Frozen corpus record count differs');
    const formats = source.profiles.map(profile => {
      const records = manifest.records.filter(record => record.format === profile.format);
      const rows = records.flatMap(record => record.data.scenarios);
      assert.equal(records.length, profile.records, 'Frozen format record count differs');
      assert.equal(rows.length, profile.scenarios, 'Frozen format scenario count differs');
      const missingFields = {};
      const complete = rows.filter(row => {
        const missing = ['species', 'level', 'nature', 'ability', 'item'].filter(key => row.threat?.[key] == null);
        for (const key of ['evs', 'ivs']) for (const stat of stats) {
          if (!Number.isInteger(row.threat?.[key]?.[stat])) missing.push(`${key}.${stat}`);
        }
        if (!Array.isArray(row.threat?.moves) || !row.threat.moves.includes(row.move)) missing.push('moves');
        if (!row.move) missing.push('move');
        if (!row.field) missing.push('field');
        for (const field of missing) missingFields[field] = (missingFields[field] ?? 0) + 1;
        return missing.length === 0;
      }).length;
      return {format: profile.format, ...counts(records.length, rows.length, complete), missingFields, unresolvedReasons: reasons(rows.length)};
    });
    current = {execution: 'not_performed',
      total: counts(source.records, source.scenarios, formats.reduce((sum, format) => sum + format.complete, 0)), formats};
    if (!current.total.complete) unresolved.push({reason: 'missing_evidence', scope: 'competitive_corpus',
      message: 'No complete source sets are available for a measured coverage gain.'});
  } catch (error) {
    if (error?.code !== 'ENOENT' && error?.code !== 'ERR_ASSERTION' && !(error instanceof SyntaxError)) throw error;
    unresolved.push({reason: 'missing_evidence', scope: 'competitive_corpus',
      message: error?.code === 'ENOENT' ? 'Pinned local corpus/importable input is missing; audited accounting is retained.'
        : 'Pinned local corpus/importable input differs or is invalid; audited accounting is retained.'});
  }
  const report = {schemaVersion: 1, status: unresolved.length ? 'unresolved' : 'recorded', releaseReady: false, pins, audited, current, unresolved,
    limitations: ['Source completeness is measured from explicit set fields; missing EV/IV entries and other source fields are never inferred.',
      'No corpus battle execution or independent result certification is performed by this baseline; evaluable and certified counts remain zero.',
      'Unresolved reason counts use missing_evidence until independent execution establishes a more specific failure; zero other reasons does not prove support.']};
  return {...report, identity: digest(JSON.stringify(report))};
}

export function deriveCorpus(manifest, samples, pins) {
  const expansions = [];
  function expand(member, subject, sourceMember) {
    const value = structuredClone(member);
    for (const [key, fallback] of [['evs', 0], ['ivs', 31]]) {
      if (value[key] === undefined) value[key] = {};
      if (!value[key] || typeof value[key] !== 'object' || Array.isArray(value[key])) continue;
      for (const stat of stats) if (!Object.hasOwn(value[key], stat)) {
        value[key][stat] = fallback;
        expansions.push({subject, sourceMember, field: `${key}.${stat}`, value: fallback, basis: 'ADR 0003: maintainer-approved omitted stat expansion'});
      }
    }
    return value;
  }
  const rosters = samples.map(sample => ({id: sample.id, format: sample.format, sourceSha256: sample.sha256,
    sourceOnly: sample.sourceOnly, sourceAssumptions: sample.assumptions,
    roster: sample.roster.map((member, index) => expand(member, `roster/${sample.id}/${index}`, `${sample.id}/${index}`))}));
  const scenarios = manifest.records.flatMap(record => {
    const source = samples.flatMap(sample => sample.roster.map((member, index) => ({sample, member, index})))
      .find(({sample, index}) => record.id === `${sample.id}-slot-${index + 1}` && record.format === sample.format);
    return record.data.scenarios.map(scenario => {
      const id = `${record.id}/${scenario.id}`;
      const issues = [];
      if (!source) issues.push('Scenario has no matching pinned source member.');
      else for (const [key, value] of Object.entries(source.member)) {
        try { assert.deepEqual(scenario.threat?.[key], value); }
        catch { issues.push(`Scenario threat conflicts with its pinned source member: ${key}.`); }
      }
      return {id, format: record.format, sourceMember: source ? `${source.sample.id}/${source.index}` : null, issues,
        scenario: {...structuredClone(scenario), threat: expand(scenario.threat, `scenario/${id}`, source ? `${source.sample.id}/${source.index}` : null)}};
    });
  });
  const matchups = scenarios.flatMap(scenario => rosters.filter(roster => roster.format === scenario.format)
    .map(roster => ({id: `${scenario.format}/${scenario.id}/${roster.id}`, format: scenario.format, scenario: scenario.id, roster: roster.id})));
  for (const entries of [rosters, scenarios, matchups]) assert.equal(new Set(entries.map(row => row.id)).size, entries.length, 'Duplicate derived identity');
  const corpus = {schemaVersion: 1, policy: {approval: 'docs/adr/0003-derive-a-separate-competitive-corpus.md',
    omittedEV: 0, omittedIV: 31, otherDefaults: false}, sourcePins: pins,
    bounds: {maxEvents: 16, maxBranches: 4096}, rosters, scenarios, matchups, expansions};
  return {...corpus, identity: digest(JSON.stringify(corpus))};
}

// This is authored benchmark state, separate from the preserved source scenarios.
export function authorControlledCorpus(corpus, oracle) {
  const neutral = {atk: 0, def: 0, spa: 0, spd: 0, spe: 0};
  const current = member => ({...structuredClone(member), health: 'full', status: '', gender: member.gender ?? 'N',
    boosts: {...neutral}, abilityOn: false, teraActive: false, isDynamaxed: false, alliesFainted: 0, boostedStat: 'auto'});
  const history = (member, format) => {
    const mega = member.species.includes('-Mega');
    return {ability: 'active', item: member.item ? {state: 'held', name: member.item} : {state: 'none'},
      entry: {boost: 'none', onceUsed: /^(Dauntless Shield|Intrepid Sword)$/.test(member.ability)},
      activations: mega ? ['mega'] : [], resources: {tera: format === 'gen9ou' ? 'available' : 'forbidden',
        z: format === 'gen9nationaldex' ? 'available' : 'forbidden',
        mega: mega ? 'spent' : format === 'gen9nationaldex' ? 'available' : 'forbidden'},
      completed: {healing: 0, residualTicks: 0}};
  };
  const rosters = new Map(corpus.rosters.map(row => [row.id, row]));
  const scenarios = new Map(corpus.scenarios.map(row => [row.id, row]));
  const claims = {};
  const matchups = corpus.matchups.map(matchup => {
    const source = scenarios.get(matchup.scenario), roster = rosters.get(matchup.roster);
    const requiredClaims = roster.roster.map((member, memberIndex) => {
      const attacker = current(source.scenario.threat), defender = current(member);
      const response = selectResponse(member) ?? member.moves[0];
      const attack = {event: 'action', side: 'attacker', move: source.scenario.move};
      const horizon = [attack, ...(source.scenario.entry === 'repeated' ? [structuredClone(attack)] : []),
        {event: 'action', side: 'defender', move: response}];
      const input = {attacker, defender, move: source.scenario.move, field: {}, isCrit: false, useZ: false,
        context: {format: matchup.format, attacker: history(attacker, matchup.format), defender: history(defender, matchup.format),
          horizon, maxBranches: 4096}};
      const id = digest(JSON.stringify(input));
      claims[id] ??= {id, input, expected: controlledExpectation(input)};
      return {memberIndex, claim: id};
    });
    // A guaranteed covered response is an existential witness; exposure still needs all six members.
    const witness = requiredClaims.find(({claim}) => {
      const expected = claims[claim].expected;
      return expected.status === 'exact' && expected.outcome.branches.every(branch =>
        !branch.failure && branch.state.defender.hp > 0 && branch.state.attacker.hp === 0);
    });
    return {...matchup, allClaims: requiredClaims, requiredClaims: witness ? [witness] : requiredClaims};
  });
  const authored = {schemaVersion: 1, derivedIdentity: corpus.identity, sourcePins: corpus.sourcePins,
    policy: {basis: 'calc.pokemonshowdown.com / smogon/damage-calc controlled starting state',
      originalState: 'Preserved in the separately pinned derived corpus; no source-authored battle history is asserted.',
      current: 'Full HP, neutral stages, no status, clear field, intact items and active unsuppressed abilities.',
      abilityOn: 'False is the calculator conditional activation flag; ability history remains active.',
      entry: 'Already active. Once-per-battle entry effects were previously used and stages reset. No entry event is implied.',
      mega: 'Source Mega species is already Mega with the side resource spent. Other available transformations are not activated.',
      response: 'First declared oracle-supported damaging move, otherwise first damaging move or first declared move. One incoming action, two for repeated, then selected response.',
      verdict: 'A guaranteed surviving KO response witnesses covered. Otherwise all six declared response sequences are required. Every member is attempted.',
      conditioning: 'Moves hit without critical hits. Random secondary effects are not silently removed. Unrepresentable oracle transitions stay unresolved.',
      overrides: ['health', 'status', 'gender if omitted', 'boosts', 'field', 'chip', 'history', 'horizon'],
      scope: 'Authored selected-response benchmark, not exhaustive strategic play or proof of format legality.'},
    oracle, bounds: corpus.bounds, rosters: corpus.rosters, scenarios: corpus.scenarios.map(({id, format}) => ({id, format})), matchups, claims};
  return {...authored, identity: digest(JSON.stringify(authored))};
}

export function attemptCorpus(corpus, {rosterSchema, scenarioSchema}) {
  const rosters = new Map(corpus.rosters.map(row => [row.id, row]));
  const scenarios = new Map(corpus.scenarios.map(row => [row.id, row]));
  return corpus.matchups.map(matchup => {
    const player = rosters.get(matchup.roster), threat = scenarios.get(matchup.scenario);
    const reasons = [];
    const reject = (code, message) => reasons.push({code, message});
    const members = [...(player?.roster ?? []), threat?.scenario.threat];
    const complete = player?.roster.length === 6 && members.every(member => member &&
      ['species', 'level', 'nature', 'ability', 'item', 'moves'].every(key => member[key] != null) &&
      ['evs', 'ivs'].every(key => stats.every(stat => Number.isInteger(member[key]?.[stat]))));
    if (!player || !threat || player.format !== matchup.format || threat.format !== matchup.format || threat.issues.length) {
      reject('missing_evidence', 'Missing, conflicting or ambiguous source scenario/roster identity.');
    } else if (!complete || !rosterSchema.safeParse(player.roster).success || !scenarioSchema.safeParse(threat.scenario).success) {
      reject('missing_evidence', 'Incomplete or invalid materialized set/scenario fields.');
    } else if (!threat.scenario.context) {
      reject('missing_history', 'Source scenario declares no calculation context or finite event horizon; no history was inferred.');
    } else if (threat.scenario.context.format !== matchup.format || !threat.scenario.context.horizon?.length) {
      reject('missing_history', 'Source scenario has a missing or conflicting format/horizon.');
    } else {
      // shortcut: no independently worked corpus verdicts exist, admit execution only after those fixtures are pinned.
      reject('missing_evidence', 'No independent literal matchup expectation and complete required-claim evidence are pinned for this state/horizon.');
    }
    return {id: matchup.id, format: matchup.format, complete: !!complete, status: 'unresolved', verdict: 'unknown',
      certified: false, phase: 'input_validation', mechanicsExecuted: false, reasons};
  });
}

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort()
    .filter(key => value[key] !== undefined).map(key => [key, canonical(value[key])]));
  return value;
}

export function checkControlledOutcome(expected, output, input, runtimePins) {
  assert.equal(expected.status, 'exact', 'Missing independent expectation');
  const {claims, calc_breakdown, ...outcome} = output.data;
  const claim = claims?.at(-1);
  assert.ok(claim && ['exact', 'proved_failure'].includes(claim.status), 'No exact full-horizon claim');
  assert.equal(claim.claim, 'damage', 'Foreign claim');
  assert.equal(claim.format, input.context.format, 'Foreign format');
  assert.equal(claim.status, outcome.failure ? 'proved_failure' : 'exact', 'Changed failure status');
  assert.deepEqual(canonical(claim.state), canonical(calc_breakdown.inputs), 'Reported inputs differ');
  assert.deepEqual(claim.horizon, input.context.horizon, 'Partial horizon cannot certify a matchup');
  for (const side of ['attacker', 'defender']) for (const [key, value] of Object.entries(input[side])) {
    assert.deepEqual(canonical(claim.state[side][key]), canonical(value), 'Changed combatant: ' + side + '.' + key);
  }
  for (const key of ['move', 'isCrit', 'useZ', 'context']) {
    assert.deepEqual(canonical(claim.state[key]), canonical(input[key]), 'Changed calculation conditioning: ' + key);
  }
  assert.ok(!Object.values(claim.state.field).some(value => value &&
    (typeof value !== 'object' || Object.values(value).some(Boolean))), 'Changed clear field');
  for (const key of ['profileIdentity', 'adapterIdentity', 'fixtureIdentity']) assert.match(claim.evidence[key], /^[a-f0-9]{64}$/);
  assert.ok(runtimePins, 'Missing runtime pins');
  {
    const profile = runtimePins.profiles.find(row => row.id === input.context.format);
    assert.ok(profile?.available, 'Runtime format unavailable');
    assert.equal(claim.evidence.profileIdentity, profile.identity, 'Stale runtime profile');
    assert.equal(claim.evidence.adapterIdentity, runtimePins.adapter.identity, 'Stale runtime adapter');
    assert.equal(claim.evidence.fixtureIdentity, profile.fixtureIdentity, 'Stale runtime fixtures');
  }
  const normalized = value => {
    const result = canonical(value);
    if (result.branches) result.branches.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
    return result;
  };
  assert.deepEqual(normalized(outcome), normalized(expected.outcome), 'Independent oracle mismatch');
  return {claim, outcome};
}

function controlledVerdict(outcomes) {
  const members = outcomes.map(({branches}) => branches.every(({state}) => state.defender.hp === 0) ? 'exposed'
    : branches.some(branch => branch.failure) ? 'unknown'
      : branches.every(({state}) => state.defender.hp > 0 && state.attacker.hp === 0) ? 'covered' : 'conditional');
  return members.includes('covered') ? 'covered' : members.includes('conditional') ? 'conditional'
    : members.includes('unknown') ? 'unknown' : 'exposed';
}

export async function executeControlledCorpus(corpus, {callTool, runtimePins, capture = async () => {}}) {
  const cache = new Map();
  const rows = [];
  for (const matchup of corpus.matchups) {
    const results = [];
    for (const {claim: id} of matchup.allClaims ?? matchup.requiredClaims) {
      if (!cache.has(id)) {
        const {input, expected} = corpus.claims[id];
        let output;
        try { output = await callTool('damage', input); }
        catch (error) { output = {isError: true, message: error.message}; }
        await capture(id, output);
        const claim = output.data?.claims?.at(-1);
        const computed = ['exact', 'proved_failure'].includes(claim?.status) && claim.horizon?.length === input.context.horizon.length;
        let status = 'unresolved', reasons = [], proof = null;
        if (output.isError) reasons.push({code: 'unsupported_mechanics', message: 'Runtime cannot accept or execute this explicit context: ' + output.message});
        else if (expected.status !== 'exact') reasons.push(...expected.reasons);
        else if (!runtimePins) reasons.push({code: 'missing_evidence', message: 'Runtime supplied no independently pinned profile status.'});
        else if (!computed) reasons.push(...(claim?.reasons?.length ? claim.reasons : [{code: 'missing_evidence', message: 'Runtime returned no exact full-horizon evidence.'}]));
        else {
          try {
            const verified = checkControlledOutcome(expected, output, input, runtimePins);
            status = 'passed';
            proof = {inputIdentity: id, expectationIdentity: digest(JSON.stringify(expected)),
              outcomeIdentity: digest(JSON.stringify(canonical(verified.outcome))),
              evidence: claim.evidence, toolCertified: claim.certified};
          } catch (error) { status = 'failed'; reasons.push({code: 'oracle_mismatch', message: error.message.slice(0, 1500)}); }
        }
        const scopes = output.data?.claims?.map(({status, horizon, certified, reasons}) => ({status, horizon, certified, reasons})) ?? [];
        cache.set(id, {id, status, mechanicsExecuted: !!output.data?.branches?.length, computed, scopes, reasons, proof,
          evidenceIdentity: digest(JSON.stringify(output))});
      }
      results.push(cache.get(id));
    }
    const required = matchup.requiredClaims.map(({claim}) => cache.get(claim));
    const failed = results.some(row => row.status === 'failed');
    const passed = !failed && required.every(row => row.status === 'passed');
    const verdict = passed ? controlledVerdict(matchup.requiredClaims.map(({claim}) => corpus.claims[claim].expected.outcome)) : 'unknown';
    const certified = passed && verdict !== 'unknown';
    rows.push({id: matchup.id, format: matchup.format, complete: true,
      status: failed ? 'failed' : certified ? 'passed' : 'unresolved', verdict, certified,
      phase: 'mechanics_execution', mechanicsExecuted: results.some(row => row.mechanicsExecuted),
      requiredClaims: required.map(({id, status, proof, scopes, evidenceIdentity}) => ({id, status, proof, scopes, evidenceIdentity})),
      attemptedClaims: results.map(({id, status, proof, scopes, evidenceIdentity}) => ({id, status, proof, scopes, evidenceIdentity})),
      reasons: [...new Map(results.flatMap(row => row.reasons).map(row => [JSON.stringify(row), row])).values()],
      ...(passed && !certified ? {reasons: [{code: 'unsupported_mechanics', message: 'Exact selected sequence contains a blocked response and cannot establish a complete matchup verdict.'}]} : {})});
  }
  return rows;
}

export function corpusComparison(corpus, baseline, candidate) {
  if (corpus.claims) return controlledComparison(corpus, baseline, candidate);
  for (const rows of [baseline, candidate]) {
    assert.deepEqual(rows.map(row => [row.id, row.format]), corpus.matchups.map(row => [row.id, row.format]), 'Missing, reordered or foreign corpus attempts');
    assert.ok(rows.every(row => row.status === 'unresolved' && row.certified === false && row.verdict === 'unknown' &&
      row.mechanicsExecuted === false && row.phase === 'input_validation' && row.reasons.length), 'Input validation cannot certify a verdict');
  }
  const counts = rows => ({attempted: rows.length, complete: rows.filter(row => row.complete).length,
    incomplete: rows.filter(row => !row.complete).length, mechanicsExecuted: 0, evaluable: 0, passed: 0, failed: 0, certified: 0, unresolved: rows.length,
    unresolvedReasons: Object.fromEntries(['missing_evidence', 'missing_history', 'unsupported_mechanics', 'unavailable_format', 'execution_limit']
      .map(reason => [reason, rows.filter(row => row.status === 'unresolved' && row.reasons.some(row => row.code === reason)).length]))});
  const formats = [...new Set(corpus.matchups.map(row => row.format))].map(format => {
    const before = baseline.filter(row => row.format === format), after = candidate.filter(row => row.format === format);
    return {format, scenarios: corpus.scenarios.filter(row => row.format === format).length, matchups: after.length,
      baseline: counts(before), candidate: counts(after), gain: {numerator: 0, denominator: after.length},
      regressions: {known: 0, assessed: 0}, changedVerdicts: []};
  });
  return {status: 'unresolved', releaseReady: false, closureReady: false, formats, baseline: counts(baseline), candidate: counts(candidate),
    limitations: ['Paired runs stopped at input validation. No battle mechanics or independent matchup expectations were evaluated.',
      'Zero observed regressions with zero assessed certified matchups does not establish absence of regressions.',
      'Stat completeness and repeated input validation do not establish certified gains; #36 remains blocked and #38 is unresolved.']};
}

function controlledComparison(corpus, baseline, candidate) {
  for (const rows of [baseline, candidate]) {
    assert.deepEqual(rows.map(row => [row.id, row.format]), corpus.matchups.map(row => [row.id, row.format]), 'Missing, reordered or foreign corpus attempts');
    for (const [index, row] of rows.entries()) {
      assert.ok(['passed', 'failed', 'unresolved'].includes(row.status));
      assert.equal(row.certified, row.status === 'passed', 'Only independently passed verdicts are certified');
      assert.deepEqual(row.requiredClaims.map(row => row.id), corpus.matchups[index].requiredClaims.map(row => row.claim));
      if (row.certified) assert.ok(row.requiredClaims.every(row => row.status === 'passed' && row.proof), 'Missing independent required claim proof');
    }
  }
  const counts = rows => ({attempted: rows.length, complete: rows.filter(row => row.complete).length, incomplete: rows.filter(row => !row.complete).length,
    mechanicsExecuted: rows.filter(row => row.mechanicsExecuted).length,
    evaluable: rows.filter(row => row.status !== 'unresolved').length, passed: rows.filter(row => row.status === 'passed').length,
    failed: rows.filter(row => row.status === 'failed').length, certified: rows.filter(row => row.certified).length, unresolved: rows.filter(row => row.status === 'unresolved').length,
    unresolvedReasons: Object.fromEntries(['missing_evidence', 'missing_history', 'conflicting_context', 'unsupported_mechanics', 'unavailable_format', 'execution_limit', 'budget_limit', 'oracle_mismatch']
      .map(reason => [reason, rows.filter(row => row.status === 'unresolved' && row.reasons.some(row => row.code === reason)).length]))});
  const formats = [...new Set(corpus.matchups.map(row => row.format))].map(format => {
    const before = baseline.filter(row => row.format === format), after = candidate.filter(row => row.format === format);
    return {format, scenarios: corpus.scenarios.filter(row => row.format === format).length, matchups: after.length, baseline: counts(before), candidate: counts(after),
      gain: {numerator: after.filter(row => row.certified).length - before.filter(row => row.certified).length, denominator: after.length},
      regressions: {known: after.filter((row, i) => before[i].certified && (!row.certified || row.verdict !== before[i].verdict)).length,
        assessed: before.filter(row => row.certified).length},
      changedVerdicts: after.flatMap((row, i) => before[i].verdict !== row.verdict ? [{id: row.id, before: before[i].verdict, after: row.verdict}] : [])};
  });
  const coverageGainReady = formats.every(row => row.gain.numerator > 0 && !row.candidate.failed && !row.regressions.known);
  return {status: coverageGainReady ? 'measured' : 'unresolved', releaseReady: false, closureReady: false, coverageGainReady, formats, baseline: counts(baseline), candidate: counts(candidate),
    limitations: ['Authored controlled selected-response sequences do not recover source-authored battle histories or prove exhaustive strategic coverage.',
      'Certification here records the independent oracle/PokeBench comparison for every required claim; it does not promote a production snapshot.',
      'Unresolved transitions and oracle failures are retained. Release admission is reported separately by the snapshot gate.']};
}
