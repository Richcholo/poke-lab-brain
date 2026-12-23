import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {gradeScenario, gradeRun} from '../scripts/routing-grade.mjs';
import {scenarios, renderPrompt} from '../scripts/routing-scenarios.mjs';

test('routing grades observed skill loads and completed tools, not answer text', async () => {
  const fixtures = JSON.parse(await readFile(new URL('./fixtures/routing/observations.json', import.meta.url), 'utf8'));
  for (const fixture of fixtures) {
    const result = gradeScenario(fixture.scenarioId, fixture.events);
    assert.equal(result.pass, fixture.expected.pass, fixture.label);
    assert.deepEqual(result.unexpectedLoads, fixture.expected.unexpectedLoads, fixture.label);
    assert.deepEqual(result.missingTools, fixture.expected.missingTools, fixture.label);
  }
  assert.equal(scenarios.length, 8);
  assert.equal(new Set(scenarios.map(scenario => scenario.expectedSkill)).size, 8);
  for (const scenario of scenarios) {
    assert.ok(!scenario.prompt.includes(scenario.expectedSkill), 'prompt does not name the expected skill');
  }
});

const numericEvents = [
  {type: 'skill', id: 'stat-benchmarks', success: true},
  {type: 'tool', name: 'status', success: true},
  {type: 'tool', name: 'search_knowledge', success: true},
  {type: 'tool', name: 'poke_module', action: 'list', success: true},
  {type: 'tool', name: 'poke_module', action: 'describe', target: 'speed', success: true},
  {type: 'tool', name: 'poke_module', action: 'call', target: 'speed', success: true},
  {type: 'tool', name: 'poke_module', action: 'describe', target: 'ev_benchmark', success: true},
  {type: 'tool', name: 'poke_module', action: 'call', target: 'ev_benchmark', success: true},
];

test('core calculator routing requires successful list, matching describe, then call', () => {
  assert.equal(gradeScenario('r05', numericEvents).pass, true);
  const failed = numericEvents.map(event => event.target === 'ev_benchmark' && event.action === 'call' ? {...event, success: false} : event);
  assert.deepEqual(gradeScenario('r05', failed).missingTools, ['poke_module:call:ev_benchmark']);
  const wrongOrder = [...numericEvents];
  [wrongOrder[4], wrongOrder[5]] = [wrongOrder[5], wrongOrder[4]];
  assert.deepEqual(gradeScenario('r05', wrongOrder).missingTools, ['poke_module:call:speed']);
  const wrongTarget = numericEvents.map(event => event.target === 'speed' ? {...event, target: 'damage'} : event);
  assert.deepEqual(gradeScenario('r05', wrongTarget).missingTools, ['poke_module:describe:speed', 'poke_module:call:speed']);
});

const environment = {model: 'fixture/model', toolProfile: 'core', opencodeVersion: 'fixture', serverVersion: 'fixture',
  repoCommit: 'a'.repeat(40), skillDigest: 'b'.repeat(64), coreConfigDigest: 'c'.repeat(64),
  evidenceDigest: 'd'.repeat(64), scenarioDigest: 'e'.repeat(64), platform: 'fixture', recordedAt: '2026-12-23T00:00:00.000Z'};
const run = {scenarioId: 'r05', sessionDigest: 'f'.repeat(64), isolated: true, completed: true, events: numericEvents};
const input = {schemaVersion: 1, evidenceKind: 'fixture', environment, runs: [run]};

test('summaries separate the eight-case live target from fixtures and unrun sessions', () => {
  const result = gradeRun(input);
  assert.equal(result.evidenceKind, 'fixture');
  assert.equal(result.target, 8);
  assert.equal(result.executed, 1);
  assert.equal(result.passed, 1);
  assert.equal(result.unrun, 7);
  assert.equal(result.targetMet, false);
  assert.equal(gradeRun({...input, runs: []}).passed, 0);
  assert.equal(gradeRun({...input, runs: [{...run, completed: false}]}).passed, 0);
});

test('observation boundaries reject raw data, missing model/core pins and reused sessions', () => {
  for (const event of [{type: 'text', text: 'loaded stat-benchmarks'},
    {type: 'skill', success: true}, {type: 'tool', success: true},
    {type: 'skill', id: 'philosophy', success: true, transcript: 'private'},
    {type: 'tool', name: 'status', success: true, args: {token: 'private'}},
    {type: 'tool', name: 'poke_module', action: 'call', success: true},
    {type: 'tool', name: 'status', success: true, target: 'damage'},
  ]) assert.throws(() => gradeScenario('r01', [event]));
  for (const change of [{environment: {...environment, model: ''}},
    {environment: {...environment, toolProfile: 'full'}},
    {environment: {...environment, configPath: 'private'}},
    {environment: {...environment, coreConfigDigest: 'not-pinned'}},
    {runs: [run, {...run, scenarioId: 'r01'}]}, {runs: [run, {...run, sessionDigest: '0'.repeat(64)}]},
    {runs: [{...run, isolated: false}]}, {rawTrace: 'private'},
  ]) assert.throws(() => gradeRun({...input, ...change}));
  assert.throws(() => gradeScenario('unknown', []));
});

test('the rendered session input contains context but no skill-selection answer key', async () => {
  for (const scenario of scenarios) {
    const prompt = await renderPrompt(scenario.id);
    assert.ok(prompt.includes('"roster"'));
    assert.ok(!prompt.includes('expectedSkill'));
    assert.ok(!prompt.includes(scenario.expectedSkill));
  }
  await assert.rejects(renderPrompt('unknown'));
});
