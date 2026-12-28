import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const cwd = fileURLToPath(new URL('../', import.meta.url));
test('generated state, indexes, archives, reports, traces and local configuration stay ignored', () => {
  const privateFiles = ['.poke-lab/state.sqlite', '.poke-lab/knowledge.sqlite', '.poke-lab/forum.sqlite', 'reports/pokebench.json',
    'reports/forum-report.json', '.local/knowledge-build/forum/run/manifest.json',
    '.local/knowledge-build/forum/run/pages/gen9ou-core-1.html', '.local/routing/raw.jsonl',
    '.local/routing/summary.json', '.local/replay/metadata.json', '.local/replay/imports/team.txt',
    'data/game.zip', 'challenge.md',
    '.env', '.mcp.json', 'opencode.json', '.opencode/opencode.json',
    '.continue/mcpServers/poke-lab-brain.yaml', '.continue/mcpServers/custom-server.json',
    '.devin/mcp_config.json', '.warp/.mcp.json', '.factory/mcp.json',
    'kilo.json', '.kilo/kilo.json', '.gemini/config/mcp_config.json'];
  const ignored = execFileSync('git', ['check-ignore', '--no-index', '--stdin'],
    {cwd, input: `${privateFiles.join('\n')}\n`, encoding: 'utf8'}).trim().split(/\r?\n/);
  assert.deepEqual(ignored, privateFiles);
  const tracked = new Set(execFileSync('git', ['ls-files'], {cwd, encoding: 'utf8'}).trim().split(/\r?\n/));
  for (const path of privateFiles) assert.equal(tracked.has(path), false, path);
});
