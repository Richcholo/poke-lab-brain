import {Server} from '@modelcontextprotocol/sdk/server/index.js';
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {CallToolRequestSchema, ListToolsRequestSchema, type Tool} from '@modelcontextprotocol/sdk/types.js';
import {z} from 'zod';
import {readFile} from 'node:fs/promises';
import {query, limit, name, format, roster, result} from './contracts.js';
import {lookupPokemon, mechanicsSource} from './mechanics.js';
import {searchSets, searchTeams, getUsage} from './sources.js';
import {getRuleset} from './challenge.js';
import {validateTeam} from './validation.js';
import {checkTypeCoverage, evaluateMatchup} from './analysis.js';
import {damageSchema, damage, speedSchema, speed, benchmarkSchema, evBenchmark, engineSource, adapterSource} from './calculation.js';

const profile = z.enum(['core', 'full']).parse(process.env.POKE_LAB_TOOL_PROFILE ?? 'core');
const {version} = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const server = new Server({name: 'poke-lab-brain', version}, {
  capabilities: {tools: {}},
  instructions: 'Use status for capabilities and evidence. search_knowledge selects pokemon, sets, usage, or ruleset research. audit_team currently provides structural type-chart checks only, not realistic threat audits. Source formats do not enforce legality. Active challenge rules still apply to validation. Registered damage, speed, and ev_benchmark cover certified Gen 9 singles calculations through poke_module; unsupported or missing state stays unresolved. Use poke_module list, describe, then call for registered capabilities; unavailable future engines are not registered.',
});
const tools = new Map<string, {description: string; schema: z.ZodType; core: boolean; run: (args: never) => Promise<object>}>();
function tool<T extends z.ZodType>(name: string, description: string, schema: T, run: (args: z.infer<T>) => Promise<object>, core = true) {
  tools.set(name, {description, schema, run, core});
}
tool('status', 'Report installed versions, tool and rules profiles, available engines, index, challenge, and slot support without creating state.',
  z.strictObject({}), async () => {
    const rules = await getRuleset();
    return result({version, toolProfile: profile, availableToolProfiles: ['core', 'full'],
      engines: {mechanics: {available: true, snapshot: mechanicsSource.snapshot}, structuralAnalysis: {available: true},
        damage: {available: true, snapshot: engineSource.snapshot}, speed: {available: true, snapshot: engineSource.snapshot},
        evBenchmark: {available: true, snapshot: engineSource.snapshot}, formatValidation: {available: false}},
      knowledgeIndex: {available: false, snapshot: null},
      rulesProfiles: {baseline: rules.data.baseline, namedFormatsEnforced: false},
      challenge: rules.data, slots: {available: false, exists: false},
    }, [...rules.sources, engineSource, adapterSource], [...rules.limitations, 'Knowledge indexing and persistent slots are not implemented.'], rules.status);
  });
tool('search_knowledge', 'Research kind pokemon (query), sets (species, source format), usage (format, optional month/rating), or ruleset. Sets and usage retain attributed live retrieval; no SQLite index yet.',
  z.discriminatedUnion('kind', [
    z.strictObject({kind: z.literal('pokemon'), query, limit}),
    z.strictObject({kind: z.literal('sets'), species: name, format: format.optional(), query: query.optional(), limit}),
    z.strictObject({kind: z.literal('usage'), format, month: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/).optional(), rating: z.number().int().min(0).max(3000).optional(), limit}),
    z.strictObject({kind: z.literal('ruleset')}),
  ]), async args => {
    switch (args.kind) {
      case 'pokemon': return lookupPokemon(args);
      case 'sets': return searchSets(args);
      case 'usage': return getUsage(args);
      case 'ruleset': return getRuleset();
    }
  });
tool('validate_team', 'Validate six-member structure, supported set compatibility, and active challenge rules; missing or unsupported checks remain unknown.',
  z.strictObject({roster}), validateTeam);
tool('audit_team', 'Structural checks only: base defensive coverage for roster, or chart comparison with an explicitly supplied opponent. No default threat profiles, damage, speed, counters, or victory claims.',
  z.strictObject({roster, opponent: roster.optional()}), async ({roster, opponent}) => {
    const output = opponent === undefined ? await checkTypeCoverage({roster}) : await evaluateMatchup({player: roster, opponent});
    return {...output, data: {...output.data, analysis: opponent === undefined ? 'structural_coverage' : 'structural_matchup'}};
  });
tool('search_teams', 'Find structured sample teams or source references; no forum crawling or invented fields.',
  z.strictObject({query, format: format.optional(), limit}), searchTeams);

function describe(name: string): Tool {
  const entry = tools.get(name);
  if (!entry) throw new Error('Unknown tool');
  return {name, description: entry.description,
    inputSchema: {type: 'object', ...z.toJSONSchema(entry.schema, {target: 'draft-7'})} as Tool['inputSchema'],
    annotations: {readOnlyHint: true, destructiveHint: false, openWorldHint: true}};
}
async function dispatch(name: string, args: unknown) {
  const entry = tools.get(name);
  if (!entry) throw new Error('Unknown tool');
  return entry.run(entry.schema.parse(args) as never);
}
tool('poke_module', 'Discover registered tools without loading all schemas: list names/descriptions, describe one schema, or call with validated arguments. Recursive gateway access is rejected.',
  z.discriminatedUnion('action', [
    z.strictObject({action: z.literal('list')}),
    z.strictObject({action: z.literal('describe'), name}),
    z.strictObject({action: z.literal('call'), name, args: z.record(z.string().max(100), z.unknown()).default({})}),
  ]), async args => {
    if (args.action === 'list') return result({tools: [...tools].filter(([name]) => name !== 'poke_module')
      .map(([name, entry]) => ({name, description: entry.description}))}, []);
    if (args.name === 'poke_module') throw new Error('Recursive gateway access is not allowed');
    if (args.action === 'describe') return result({tool: describe(args.name)}, []);
    return dispatch(args.name, args.args);
  });

tool('damage', 'Exact supported Gen 9 singles damage and conditional KO fractions. Supply complete sets, health (full or HP), status, gender, and field ({} for clear). Unsupported or missing state stays unresolved.',
  damageSchema, damage, false);
tool('speed', 'Final Gen 9 Speed and selected move order, including ties and supported priority, field, status, item, and ability effects. Unsupported timing stays unresolved.',
  speedSchema, speed, false);
tool('ev_benchmark', 'Find the minimum investment in one stat within the 252/510 EV budgets for outspeed, guaranteed OHKO/two-hit KO, or guaranteed one/two-hit survival. Survival varies defender; other targets vary attacker.',
  benchmarkSchema, evBenchmark, false);

server.setRequestHandler(ListToolsRequestSchema, async () => ({tools: [...tools]
  .filter(([, entry]) => profile === 'full' || entry.core).map(([name]) => describe(name))}));
server.setRequestHandler(CallToolRequestSchema, async request => {
  try {
    const structuredContent = await dispatch(request.params.name, request.params.arguments ?? {});
    const text = JSON.stringify(structuredContent);
    if (Buffer.byteLength(text) > 2_000_000) throw new Error('Response exceeds 2 MB; narrow the query');
    return {content: [{type: 'text', text}], structuredContent};
  } catch (error) {
    return {isError: true, content: [{type: 'text', text: (error instanceof Error ? error.message : 'Tool failed').slice(0, 2000)}]};
  }
});
await server.connect(new StdioServerTransport());
