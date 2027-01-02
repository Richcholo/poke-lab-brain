import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
const {files} = JSON.parse(await readFile('.audit/compatibility-final.json'));
const env = {...process.env};
for (const key of ['NODE_TEST_CONTEXT', 'POKEBENCH_CAPTURE', 'TEST_UPSTREAM', 'POKE_LAB_INDEX']) delete env[key];
const child = spawnSync(process.execPath, ['--test', '--test-reporter=tap', '--test-concurrency=1', ...files],
  {env, encoding: 'utf8', timeout: 240_000, maxBuffer: 8_000_000});
const output = child.stdout + child.stderr;
await writeFile('.audit/compatibility-exact.tap', output);
const counts = Object.fromEntries(['tests', 'pass', 'fail', 'cancelled', 'skipped', 'todo'].map(key => {
  const match = output.match(new RegExp('^# ' + key + ' ([0-9]+)', 'm'));
  assert.ok(match, 'Missing compatibility counter: ' + key);
  return [key, Number(match[1])];
}));
await writeFile('.audit/compatibility-exact.json', JSON.stringify({exitCode: child.status, files, counts}, null, 2));
assert.equal(child.status, 0, output);
assert.equal(counts.tests, counts.pass);
for (const key of ['fail', 'cancelled', 'skipped', 'todo']) assert.equal(counts[key], 0);
console.log(JSON.stringify({exitCode: child.status, ...counts}));
