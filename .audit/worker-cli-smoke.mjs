import assert from 'node:assert/strict';
import {readFile, writeFile, mkdtemp} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';

const report = JSON.parse(await readFile('reports/v4-corpus.json'));
const corpus = JSON.parse(await readFile(report.corpusFile));
const matchup = corpus.matchups[0];
const claims = Object.fromEntries(matchup.requiredClaims.map(({claim}) => [claim, corpus.claims[claim]]));
const subset = {...corpus, matchups: [{...matchup, allClaims: matchup.requiredClaims}], claims};
delete subset.identity;
const identity = createHash('sha256').update(JSON.stringify(subset)).digest('hex');
const workspace = await mkdtemp(resolve('.audit/worker-cli-smoke-'));
const file = resolve(workspace, 'corpus.json');
const output = resolve(workspace, 'attempts.json');
await writeFile(file, JSON.stringify({...subset, identity}));
const runtime = report.runtimes.find(row => row.kind === 'candidate');
const child = spawnSync(process.execPath, ['--import', './test/offline.mjs', 'scripts/pokebench-cli.mjs', '--corpus-worker',
  resolve('.local/replay/v4-corpus/runtimes', runtime.sourceIdentity), file, output],
{env: {...process.env, POKE_LAB_ROOT: workspace, POKE_LAB_TOOL_PROFILE: 'full'}, encoding: 'utf8', timeout: 30_000});
assert.equal(child.status, 0, child.stderr);
assert.equal(child.stdout, '');
const result = JSON.parse(await readFile(output));
assert.equal(result.corpusIdentity, identity);
assert.equal(result.evidence.length, Object.keys(claims).length);
assert.equal(result.rows.length, 1);
assert.equal(result.rows[0].status, 'passed');
console.log(JSON.stringify({exitCode: child.status, publicToolClaims: result.evidence.length, rows: result.rows.length,
  verdict: result.rows[0].verdict, workerExitedCleanly: true}));
