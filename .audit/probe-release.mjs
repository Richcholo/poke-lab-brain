import assert from 'node:assert/strict';
import {readFile, mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {admitSnapshot, readSnapshot, verifyRuntimeCopy} from '../scripts/release-certification.mjs';
import {checkCase} from '../scripts/check-events.mjs';
import {cases} from '../benchmarks/event-reference.mjs';

const report = JSON.parse(await readFile('reports/pokebench.json', 'utf8'));
assert.equal(report.releaseReady, true);
assert.equal(report.admission.status, 'admitted');
const store = resolve('.local/releases');
const pointer = await readFile(resolve(store, 'latest.json'));
const id = JSON.parse(pointer).id;
assert.equal(id, report.admission.id);
const snapshot = await readSnapshot(store, id);
assert.deepEqual(snapshot.receipt, report.release);
const runtime = report.derivedCorpus.runtimes.find(row => row.kind === 'candidate');
await verifyRuntimeCopy(resolve(snapshot.directory, 'runtime'), {...runtime, profiles: report.release.profiles});
assert.equal(snapshot.receipt.priorDifferential.passed, true);
assert.deepEqual(snapshot.receipt.priorDifferential.regressions, []);
assert.ok(snapshot.receipt.priorDifferential.mandatoryAssessed > 0);
assert.ok(snapshot.receipt.priorDifferential.matchupsAssessed > 0);
const row = cases.find(row => row.format === 'gen9ou' && row.tool === 'damage');
const observations = [];
for (const selection of [[], [id]]) for (const profile of ['full', 'core']) {
  const workspace = await mkdtemp(resolve(tmpdir(), 'verified-release-probe-'));
  const client = new Client({name: 'verified-release-final-probe', version: '1'});
  const transport = new StdioClientTransport({command: process.execPath,
    args: [resolve('scripts/release-certification.mjs'), '--start', ...selection],
    cwd: process.cwd(), env: {...process.env, POKE_LAB_TOOL_PROFILE: profile, POKE_LAB_ROOT: workspace}, stderr: 'pipe'});
  let diagnostics = '';
  transport.stderr.on('data', bytes => { diagnostics += bytes; });
  try {
    await client.connect(transport);
    const {tools} = await client.listTools();
    assert.equal(tools.length, profile === 'full' ? 14 : 6);
    const status = await client.callTool({name: 'status', arguments: {}});
    assert.ok(!status.isError, diagnostics);
    for (const profile of report.release.profiles) assert.equal(
      status.structuredContent.data.engineProfiles.profiles.find(item => item.id === profile.id).identity, profile.profileIdentity);
    const toolList = await client.callTool({name: 'poke_module', arguments: {action: 'list'}});
    assert.ok(toolList.structuredContent.data.tools.some(tool => tool.name === row.tool));
    const described = await client.callTool({name: 'poke_module', arguments: {action: 'describe', name: row.tool}});
    assert.ok(!described.isError, diagnostics);
    const damage = await client.callTool(profile === 'full' ? {name: row.tool, arguments: row.input}
      : {name: 'poke_module', arguments: {action: 'call', name: row.tool, args: row.input}});
    assert.ok(!damage.isError, diagnostics);
    checkCase(row, damage.structuredContent);
    const gateway = await client.callTool({name: 'poke_module', arguments: {action: 'call', name: row.tool, args: row.input}});
    assert.deepEqual(gateway.structuredContent, damage.structuredContent);
    observations.push({selection: selection.length ? 'explicit' : 'latest', profile, tools: tools.length, independentLiteral: row.id, gatewayParity: true});
  } finally { await client.close(); await rm(workspace, {recursive: true, force: true}); }
  await assert.rejects(admitSnapshot(store, {receipt: {releaseReady: false}}), /Unverified candidate/);
  assert.deepEqual(await readFile(resolve(store, 'latest.json')), pointer);
}
const guard = pathToFileURL(resolve(snapshot.directory, 'evidence/offline.mjs')).href;
const offline = spawnSync(process.execPath, ['--import', guard, '--input-type=module', '-e',
  "try { await fetch('http://127.0.0.1:9'); process.exitCode = 1; } catch (error) { console.log(error.message); process.exitCode = error.message === 'External network access is forbidden in the offline benchmark' ? 0 : 1; }"], {encoding: 'utf8'});
assert.equal(offline.status, 0, offline.stdout + offline.stderr);
console.log(JSON.stringify({snapshot: id, releaseReady: true, observations, copiedRuntimeVerified: true,
  priorDifferential: snapshot.receipt.priorDifferential, rejectedCandidatePreservedLatest: true, archivedGuardDeniedNetwork: true}, null, 2));
