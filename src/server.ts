import {Server} from '@modelcontextprotocol/sdk/server/index.js';
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {CallToolRequestSchema, ListToolsRequestSchema, type Tool} from '@modelcontextprotocol/sdk/types.js';
import {z} from 'zod';
import {query, limit, name, format, roster} from './contracts.js';
import {lookupPokemon} from './mechanics.js';
import {searchSets, searchTeams, getUsage} from './sources.js';
import {getRuleset} from './challenge.js';
import {validateTeam} from './validation.js';
import {checkTypeCoverage, evaluateMatchup} from './analysis.js';

const server = new Server({name: 'poke-lab-brain', version: '0.1.0'}, {capabilities: {tools: {}}});
const tools = new Map<string, {description: string; schema: z.ZodType; run: (args: never) => Promise<object>}>();
function tool<T extends z.ZodType>(name: string, description: string, schema: T, run: (args: z.infer<T>) => Promise<object>) {
  tools.set(name, {description, schema, run});
}
tool('lookup_pokemon', 'Look up pinned Gen 9 National Dex-style mechanics and historical learnset evidence.',
  z.strictObject({query, limit}), lookupPokemon);
tool('search_sets', 'Retrieve attributed sets in an explicitly chosen source format, keeping slash options separate.',
  z.strictObject({species: name, format: format.optional(), query: query.optional(), limit}), searchSets);
tool('search_teams', 'Find structured sample teams or source references; no forum crawling or invented fields.',
  z.strictObject({query, format: format.optional(), limit}), searchTeams);
tool('get_usage', 'Read a bounded usage table. Defaults to the previous UTC month and rating 0; never substitutes periods.',
  z.strictObject({format, month: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/).optional(), rating: z.number().int().min(0).max(3000).optional(), limit}), getUsage);
tool('get_ruleset', 'Inspect the active approved challenge or unrestricted baseline; never silently replace malformed rules.',
  z.strictObject({}), getRuleset);
tool('validate_team', 'Validate six-member structure, supported set compatibility, and active challenge rules; missing or unsupported checks remain unknown.',
  z.strictObject({roster}), validateTeam);
tool('check_type_coverage', 'Inspect base defensive chart relationships and fixed damaging-move types; conditional effects stay explicit.',
  z.strictObject({roster}), checkTypeCoverage);
tool('evaluate_matchup', 'Compare two supplied rosters structurally, without damage, speed, counter, or victory guarantees.',
  z.strictObject({player: roster, opponent: roster}), evaluateMatchup);

server.setRequestHandler(ListToolsRequestSchema, async () => ({tools: [...tools].map(([name, tool]) => ({
  name, description: tool.description,
  inputSchema: z.toJSONSchema(tool.schema, {target: 'draft-7'}) as Tool['inputSchema'],
  annotations: {readOnlyHint: true, destructiveHint: false, openWorldHint: true},
}))}));
server.setRequestHandler(CallToolRequestSchema, async request => {
  try {
    const tool = tools.get(request.params.name);
    if (!tool) throw new Error('Unknown tool');
    const args = tool.schema.parse(request.params.arguments ?? {});
    const structuredContent = await tool.run(args as never);
    const text = JSON.stringify(structuredContent);
    if (Buffer.byteLength(text) > 2_000_000) throw new Error('Response exceeds 2 MB; narrow the query');
    return {content: [{type: 'text', text}], structuredContent};
  } catch (error) {
    return {isError: true, content: [{type: 'text', text: (error instanceof Error ? error.message : 'Tool failed').slice(0, 2000)}]};
  }
});
await server.connect(new StdioServerTransport());
