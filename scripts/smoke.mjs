import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';

const client = new Client({name: 'live-smoke', version: '1'});
try {
  await client.connect(new StdioClientTransport({command: process.execPath, args: ['dist/server.js'], env: process.env, stderr: 'inherit'}));
  for (const [name, args] of [
    ['search_knowledge', {kind: 'pokemon', query: 'Rotom-Wash', limit: 1}],
    ['search_knowledge', {kind: 'sets', species: 'Garchomp', format: 'gen9nationaldex', limit: 1}],
    ['search_knowledge', {kind: 'usage', format: 'gen9nationaldex', limit: 1}],
    ['search_teams', {query: 'Zamazenta', format: 'gen9nationaldex', limit: 1}],
  ]) {
    const response = await client.callTool({name, arguments: args});
    const output = response.structuredContent;
    const successful = !response.isError && output?.status === 'ok';
    if (!successful) process.exitCode = 1;
    console.log(JSON.stringify({tool: name, successful, status: output?.status, sources: output?.sources,
      ...(successful ? {} : {details: output?.limitations ?? response.content})}));
  }
} finally { await client.close(); }
