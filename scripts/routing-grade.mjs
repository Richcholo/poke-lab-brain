import {scenarios} from './routing-scenarios.mjs';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const token = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,99}$/;
const isToken = value => typeof value === 'string' && token.test(value);
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

function exactKeys(value, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(key => !keys.includes(key))) throw new Error('Invalid observation fields');
}

function validateEvent(event) {
  exactKeys(event, event?.type === 'skill' ? ['type', 'id', 'success'] : ['type', 'name', 'success', 'action', 'target']);
  if (typeof event.success !== 'boolean') throw new Error('Observation needs an explicit success value');
  if (event.type === 'skill' && isToken(event.id)) return;
  if (event.type !== 'tool' || !isToken(event.name)) throw new Error('Invalid observation type or name');
  if (event.name === 'poke_module') {
    if (!['list', 'describe', 'call'].includes(event.action) ||
        (event.action === 'list' ? event.target !== undefined : !isToken(event.target))) {
      throw new Error('Invalid gateway observation');
    }
  } else if (event.action !== undefined || event.target !== undefined) throw new Error('Only gateway observations have action/target');
}

export function gradeScenario(id, events) {
  const scenario = scenarios.find(scenario => scenario.id === id);
  if (!scenario) throw new Error('Unknown routing scenario');
  if (!Array.isArray(events) || events.length > 1000) throw new Error('Invalid observation list');
  events.forEach(validateEvent);
  const skillLoads = [...new Set(events.filter(event => event.type === 'skill' && event.success).map(event => event.id))];
  const unexpectedLoads = skillLoads.filter(id => id !== scenario.expectedSkill);
  const tools = new Set();
  for (const event of events.filter(event => event.type === 'tool' && event.success)) {
    if (event.name !== 'poke_module') tools.add(event.name);
    else if (event.action === 'list') tools.add('poke_module:list');
    else if (tools.has('poke_module:list') && (event.action === 'describe' || tools.has(`poke_module:describe:${event.target}`))) {
      tools.add(`poke_module:${event.action}:${event.target}`);
      if (event.action === 'call') tools.add(event.target);
    }
  }
  const missingTools = scenario.requiredTools.filter(name => !tools.has(name));
  const expectedLoaded = skillLoads.includes(scenario.expectedSkill);
  return {id, expectedSkill: scenario.expectedSkill, expectedLoaded, skillLoads, unexpectedLoads,
    missingTools, pass: expectedLoaded && !unexpectedLoads.length && !missingTools.length,
    observations: events.map(event => ({...event}))};
}

export function gradeRun(input) {
  exactKeys(input, ['schemaVersion', 'evidenceKind', 'environment', 'runs']);
  if (input.schemaVersion !== 1 || !['fixture', 'live-observation'].includes(input.evidenceKind)) throw new Error('Invalid evidence kind/version');
  const env = input.environment;
  exactKeys(env, ['model', 'toolProfile', 'opencodeVersion', 'serverVersion', 'repoCommit', 'skillDigest',
    'coreConfigDigest', 'evidenceDigest', 'scenarioDigest', 'platform', 'recordedAt']);
  if (typeof env.model !== 'string' || !/^[\w.-]+(?:\/[\w.-]+)+(?:#[\w.-]+)?$/.test(env.model) ||
      env.model.length > 200 || env.toolProfile !== 'core' ||
      !['opencodeVersion', 'serverVersion', 'platform'].every(key => isToken(env[key])) ||
      typeof env.repoCommit !== 'string' || !/^[a-f0-9]{40}$/.test(env.repoCommit) ||
      !['skillDigest', 'coreConfigDigest', 'evidenceDigest', 'scenarioDigest'].every(key => digest(env[key])) ||
      typeof env.recordedAt !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(env.recordedAt) ||
      !Number.isFinite(Date.parse(env.recordedAt)) || new Date(env.recordedAt).toISOString() !== env.recordedAt) {
    throw new Error('Record the pinned model, core profile and reproducible environment');
  }
  if (!Array.isArray(input.runs) || input.runs.length > 8) throw new Error('Expected at most eight isolated sessions');
  const seenScenarios = new Set();
  const seenSessions = new Set();
  const results = input.runs.map(run => {
    exactKeys(run, ['scenarioId', 'sessionDigest', 'isolated', 'completed', 'events']);
    if (!digest(run.sessionDigest) || seenSessions.has(run.sessionDigest) || seenScenarios.has(run.scenarioId) ||
        run.isolated !== true || typeof run.completed !== 'boolean') throw new Error('Routing sessions must be fresh, unique and explicitly completed');
    seenScenarios.add(run.scenarioId);
    seenSessions.add(run.sessionDigest);
    const result = gradeScenario(run.scenarioId, run.events);
    return {...result, sessionDigest: run.sessionDigest, completed: run.completed, pass: run.completed && result.pass};
  });
  const passed = results.filter(result => result.pass).length;
  return {schemaVersion: 1, evidenceKind: input.evidenceKind, environment: {...env}, target: 8,
    executed: results.length, passed, unrun: 8 - results.length,
    targetMet: input.evidenceKind === 'live-observation' && passed === 8,
    results: scenarios.map(scenario => results.find(result => result.id === scenario.id) ??
      {id: scenario.id, expectedSkill: scenario.expectedSkill, status: 'unrun', pass: false})};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 3) throw new Error('Input required');
    const input = JSON.parse(await readFile(process.argv[2], 'utf8'));
    const summary = gradeRun(input);
    console.log(JSON.stringify(summary, null, 2));
    if (!summary.targetMet) process.exitCode = 1;
  } catch {
    console.error('Invalid routing observations. See docs/skill-scenarios.md for the input contract.');
    process.exitCode = 1;
  }
}
