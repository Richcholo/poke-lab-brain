import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const cwd = fileURLToPath(new URL('../', import.meta.url));
test('generated state, indexes, archives, reports, traces and local configuration stay ignored', () => {
  const privateFiles = ['.poke-lab/state.sqlite', '.poke-lab/knowledge.sqlite', 'reports/pokebench.json',
    '.local/routing/raw.jsonl', '.local/routing/summary.json', 'data/game.zip', 'challenge.md',
    '.env', '.mcp.json', 'opencode.json', '.opencode/opencode.json'];
  const ignored = execFileSync('git', ['check-ignore', '--no-index', '--stdin'],
    {cwd, input: `${privateFiles.join('\n')}\n`, encoding: 'utf8'}).trim().split(/\r?\n/);
  assert.deepEqual(ignored, privateFiles);
  const tracked = new Set(execFileSync('git', ['ls-files'], {cwd, encoding: 'utf8'}).trim().split(/\r?\n/));
  for (const path of privateFiles) assert.equal(tracked.has(path), false, path);
});
