import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {createServer} from 'node:http';

export async function fixture(t, responder) {
  const server = createServer((req, res) => responder(decodeURIComponent(req.url.slice(1)), res));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  return `http://127.0.0.1:${server.address().port}`;
}

export async function connect(t, {root, upstream} = {}) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [...(upstream ? ['--import', './test/upstream.mjs'] : []), 'dist/server.js'],
    env: {...process.env, ...(root ? {POKE_LAB_ROOT: root} : {}), ...(upstream ? {TEST_UPSTREAM: upstream} : {})},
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
  if (result.isError) throw new Error(JSON.stringify(result));
  return result.structuredContent;
}
