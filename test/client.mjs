import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {createServer} from 'node:http';
import {appendFile, mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

export async function fixture(t, responder) {
  const server = createServer((req, res) => responder(decodeURIComponent(req.url.slice(1)), res));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  return `http://127.0.0.1:${server.address().port}`;
}

export async function connect(t, {root, upstream, profile, cwd} = {}) {
  if (root === undefined) {
    root = await mkdtemp(join(tmpdir(), 'poke-client-'));
    t.after(() => rm(root, {recursive: true, force: true}));
  }
  // root: null omits POKE_LAB_ROOT so the package-root fallback is exercised from cwd.
  const env = {...process.env, ...(root === null ? {} : {POKE_LAB_ROOT: root}), ...(upstream ? {TEST_UPSTREAM: upstream} : {})};
  delete env.POKE_LAB_TOOL_PROFILE;
  if (root === null) {
    delete env.POKE_LAB_ROOT;
    delete env.POKE_LAB_INDEX;
  }
  if (profile !== undefined) env.POKE_LAB_TOOL_PROFILE = profile;
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [...(upstream ? ['--import', new URL('./upstream.mjs', import.meta.url).href] : []),
      fileURLToPath(new URL('../dist/server.js', import.meta.url))],
    env,
    cwd,
    stderr: 'pipe',
  });
  let diagnostics = '';
  transport.stderr.on('data', chunk => { diagnostics += chunk; });
  const client = new Client({name: 'acceptance', version: '1'});
  t.after(async () => { await client.close(); });
  try { await client.connect(transport); } catch (error) {
    throw new Error(`${error.message}\n${diagnostics}`);
  }
  return client;
}

export async function call(client, name, args = {}) {
  const result = await client.callTool({name, arguments: args});
  if (process.env.POKEBENCH_CAPTURE) await appendFile(process.env.POKEBENCH_CAPTURE,
    `${JSON.stringify({name, result})}\n`, {mode: 0o600});
  if (result.isError) throw new Error(JSON.stringify(result));
  return result.structuredContent;
}

export function expandEvidence(value, table, visiting = new Set()) {
  if (Array.isArray(value)) return value.map(entry => expandEvidence(entry, table, visiting));
  if (value === null || typeof value !== 'object') return value;
  if (Object.hasOwn(value, 'evidenceRef')) {
    const key = value.evidenceRef;
    if (Object.keys(value).length !== 1 || typeof key !== 'string' || !Object.hasOwn(table, key) || visiting.has(key)) {
      throw new Error('Invalid or cyclic evidence reference');
    }
    return expandEvidence(table[key], table, new Set([...visiting, key]));
  }
  return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, expandEvidence(child, table, visiting)]));
}
