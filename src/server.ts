import {Server} from '@modelcontextprotocol/sdk/server/index.js';
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {CallToolRequestSchema, ListToolsRequestSchema, ListResourcesRequestSchema, ReadResourceRequestSchema,
  ListPromptsRequestSchema, GetPromptRequestSchema, ErrorCode, McpError, type Tool} from '@modelcontextprotocol/sdk/types.js';
import {z} from 'zod';
import {readFile, readdir} from 'node:fs/promises';
import {query, limit, name, format, roster, result} from './contracts.js';
import {lookupPokemon, mechanicsSource} from './mechanics.js';
import {searchSets, searchTeams, getUsage} from './sources.js';
import {getRuleset} from './challenge.js';
import {validateTeam} from './validation.js';
import {checkTypeCoverage, evaluateMatchup} from './analysis.js';
import {damageSchema, damage, speedSchema, speed, benchmarkSchema, evBenchmark, engineSource, adapterSource} from './calculation.js';
import {knowledgeSearchSchema, searchKnowledge, knowledgeStatus} from './knowledge.js';
import {searchForum} from './forum.js';
import {forumSearchSchema} from './forum-contracts.js';
import {evaluateTeam, evaluationContext, profileStatus} from './evaluation.js';
import {slots, resolveTeam, slotStatus} from './slots.js';
import {whatIf, ablate, optimize, verify} from './sandbox.js';
import {evaluationInput, slotSchema, whatIfSchema, ablateSchema, optimizeSchema, verifySchema, type Scope} from './workbench-contracts.js';
import {evidenceResult} from './evidence.js';
import {engineProfiles} from './engine-profiles.js';

const profile = z.enum(['core', 'full']).parse(process.env.POKE_LAB_TOOL_PROFILE ?? 'core');
const {version} = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const server = new Server({name: 'poke-lab-brain', version}, {
  capabilities: {tools: {}, resources: {}, prompts: {}},
  instructions: 'Use status for engines, snapshots, profiles, and slots. search_knowledge queries the offline index; legacy sets/usage research can retrieve attributed sources only when no index exists. Evaluation never retrieves live data. validate_team applies challenge and Cobbleverse rules only through explicit scope. audit_team keeps OU and National Dex separate; unavailable profiles and unsupported scenarios remain unresolved, not exposed. Use the eight focused skills for strategic judgment and concise research/challenge guides for workflow. Discover calculations and sandbox tools with poke_module list, describe, call. Sandbox comparisons never change slots; verify previews by default and promotion needs explicit apply, current context, and pinned main/candidate heads.',
});
const tools = new Map<string, {description: string; schema: z.ZodType; core: boolean; readOnly: boolean; run: (args: never) => Promise<object>}>();
function tool<T extends z.ZodType>(name: string, description: string, schema: T, run: (args: z.infer<T>) => Promise<object>, core = true, readOnly = true) {
  tools.set(name, {description, schema, run, core, readOnly});
}
tool('status', 'Report installed versions, tool and rules profiles, available engines, index, challenge, and slot support without creating state.',
  z.strictObject({}), async () => {
    const rules = await getRuleset();
    const [knowledgeIndex, savedSlots, profiles, pinnedEngines] = await Promise.all([knowledgeStatus(), slotStatus(), profileStatus(), engineProfiles()]);
    return result({version, toolProfile: profile, availableToolProfiles: ['core', 'full'],
      engines: {mechanics: {available: true, snapshot: mechanicsSource.snapshot}, structuralAnalysis: {available: true},
        damage: {available: true, snapshot: engineSource.snapshot}, speed: {available: true, snapshot: engineSource.snapshot},
        evBenchmark: {available: true, snapshot: engineSource.snapshot}, formatValidation: {available: true, snapshot: '@pkmn/sim@0.11.3'}},
      knowledgeIndex, profiles, engineProfiles: pinnedEngines,
      rulesProfiles: {baseline: rules.data.baseline, namedFormatsEnforced: true},
      challenge: rules.data, slots: savedSlots,
    }, [...rules.sources, engineSource, adapterSource], rules.limitations, rules.status);
  });
tool('search_knowledge', 'Search the attributed offline knowledge index by bounded kind, text, identifier, format, month, or rating. Without an index, pokemon/ruleset and legacy sets/usage research retain their canonical v1 behavior; evaluations never use live research.',
  z.union([knowledgeSearchSchema, forumSearchSchema,
    z.strictObject({kind: z.literal('pokemon'), query, limit}),
    z.strictObject({kind: z.literal('sets'), species: name, format: format.optional(), query: query.optional(), limit}),
    z.strictObject({kind: z.literal('usage'), format, month: z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/).optional(), rating: z.number().int().min(0).max(3000).optional(), limit}),
    z.strictObject({kind: z.literal('ruleset')}),
  ]), async args => {
    if (args.kind === 'core' || args.kind === 'role_compendium') return searchForum(args);
    if (args.kind !== 'ruleset' && (await knowledgeStatus()).available) {
      const indexed = args.kind === 'sets' && 'species' in args ? {...args, query: [args.species, args.query].filter(Boolean).join(' ')} : args;
      const {species: _, ...filters} = {...indexed, species: undefined};
      return searchKnowledge(knowledgeSearchSchema.parse(filters));
    }
    const exactFilters = ['id', 'format', 'month', 'rating'].some(key => key in args);
    switch (args.kind) {
      case 'pokemon': if (!exactFilters && 'query' in args && args.query) return lookupPokemon({query: args.query, limit: args.limit}); break;
      case 'sets': if ('species' in args) return searchSets(args); break;
      case 'usage': if (args.format && !('id' in args && args.id) && !('query' in args && args.query)) return getUsage({...args, format: args.format}); break;
      case 'ruleset': return getRuleset();
    }
    return searchKnowledge(knowledgeSearchSchema.parse(args));
  });
async function resolveEvaluation(args: z.infer<typeof evaluationInput>) {
  const team = await resolveTeam(args.roster ?? args.team!);
  const scope: Scope | undefined = args.opponent ? {...args.scope, challenge: args.scope?.challenge ?? false, opponent: args.opponent} : args.scope;
  return {team, scope};
}
tool('validate_team', 'Validate a roster or pinned slot under explicitly selected format, challenge, or Cobbleverse rules. Proven violations override unresolved checks; a pass states its verified scope.',
  evaluationInput, async args => {
    const {team, scope} = await resolveEvaluation(args);
    const output = await validateTeam({roster: team, scope});
    return {...output, data: {...output.data, contextId: await evaluationContext(scope)}};
  });
tool('audit_team', 'Evaluate a roster or pinned slot with exact supported scenarios. No scope selects separate OU and National Dex profiles; explicit opponents/trainers replace defaults. Missing evidence stays unknown. Full detail retains every row; summary retains ranked evidence.',
  evaluationInput, async args => {
    const {team, scope} = await resolveEvaluation(args);
    const evaluation = await evaluateTeam(team, scope);
    const structural = evaluation.legality.unresolved.some(reason => reason.code === 'FORMAT_UNAVAILABLE')
      ? {data: null, limitations: []} : scope?.opponent ? await evaluateMatchup({player: team, opponent: scope.opponent}) : await checkTypeCoverage({roster: team});
    const profiles = evaluation.profiles.map(({rows, ...profile}) => ({...profile, rowCount: rows.length, ...(args.detail === 'full' ? {rows} : {})}));
    return evidenceResult({...evaluation, profiles, structural: structural.data, analysis: 'scenario_audit'}, evaluation.sources,
      [...evaluation.limitations, ...structural.limitations], evaluation.status);
  });
tool('search_teams', 'Find structured sample teams or source references; no forum crawling or invented fields.',
  z.strictObject({query, format: format.optional(), limit}), searchTeams);

function describe(name: string): Tool {
  const entry = tools.get(name);
  if (!entry) throw new Error('Unknown tool');
  return {name, description: entry.description,
    inputSchema: {type: 'object', ...z.toJSONSchema(entry.schema, {target: 'draft-7'})} as Tool['inputSchema'],
    annotations: {readOnlyHint: entry.readOnly, destructiveHint: !entry.readOnly, openWorldHint: ['search_knowledge', 'search_teams'].includes(name)}};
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
  }, true, false);

tool('damage', 'Exact supported Gen 9 singles damage and conditional KO fractions. Supply complete sets, health (full or HP), status, gender, and field ({} for clear). Unsupported or missing state stays unresolved.',
  damageSchema, damage, false);
tool('speed', 'Final Gen 9 Speed and selected move order, including ties and supported priority, field, status, item, and ability effects. Unsupported timing stays unresolved.',
  speedSchema, speed, false);
tool('ev_benchmark', 'Find the minimum investment in one stat within 252/510 EVs or 32/66 Champions stat points for outspeed, guaranteed OHKO/two-hit KO, or guaranteed one/two-hit survival. Survival varies defender; other targets vary attacker.',
  benchmarkSchema, evBenchmark, false);
tool('slots', 'List, read, initialize, stage, checkpoint, restore, undo, or redo immutable workspace team revisions with expected-head checks. Reference is immutable after initialization; staging never writes main.', slotSchema, slots, false, false);
tool('ablate', 'Independently remove components, optionally pairs, under a bounded evaluation budget without changing saved state. Pair interactions are joint deltas minus individual deltas.', ablateSchema, ablate, false);
tool('what_if', 'Compare independent explicit edits against the same pinned baseline with full-profile evidence and a distinct-candidate budget. Never changes slots.', whatIfSchema, whatIf, false);
tool('optimize', 'Deterministic best-improvement search for an explicit metric/direction over a candidate pool. Legality, new exposures, and unresolved evidence gate eligibility; output remains scratch.', optimizeSchema, optimize, false);
tool('verify', 'Verify a proposed metric change across all selected evidence, including exposures outside the top five. Preview by default; explicit apply requires unchanged context and pinned main/candidate heads, atomically.', verifySchema, verify, false, false);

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
const skillsDirectory = new URL('../.agents/skills/', import.meta.url);
async function loadSkills() {
  const entries = await readdir(skillsDirectory, {withFileTypes: true});
  return Promise.all(entries
    .filter(entry => entry.isFile() && /^[\w-]+\.md$/.test(entry.name))
    .map(async entry => {
      const slug = entry.name.slice(0, -3);
      const text = await readFile(new URL(entry.name, skillsDirectory), 'utf8');
      const frontmatter = /^---\r?\nname: ([\w-]+)\r?\ndescription: ([^\r\n]+?)\r?\n---(?:\r?\n|$)/.exec(text);
      if (frontmatter?.[1] !== slug || !frontmatter[2]) throw new Error(`Invalid skill frontmatter: ${entry.name}`);
      return {slug, description: frontmatter[2], text};
    }));
}
async function findSkill(match: (skill: {slug: string}) => boolean, label: string) {
  const skill = (await loadSkills()).find(match);
  if (!skill) throw new McpError(ErrorCode.InvalidParams, `Unknown skill ${label}`);
  return skill;
}
server.setRequestHandler(ListResourcesRequestSchema, async () => ({resources: (await loadSkills()).map(({slug, description}) => ({
  uri: `skill://${slug}`, name: slug, description, mimeType: 'text/markdown',
}))}));
server.setRequestHandler(ReadResourceRequestSchema, async request => {
  const skill = await findSkill(({slug}) => request.params.uri === `skill://${slug}`, 'resource');
  return {contents: [{uri: `skill://${skill.slug}`, mimeType: 'text/markdown', text: skill.text}]};
});
server.setRequestHandler(ListPromptsRequestSchema, async () => ({prompts: (await loadSkills()).map(({slug, description}) => ({
  name: slug, description,
}))}));
server.setRequestHandler(GetPromptRequestSchema, async request => {
  const skill = await findSkill(({slug}) => request.params.name === slug, 'prompt');
  return {description: skill.description, messages: [{role: 'user', content: {type: 'text', text: skill.text}}]};
});
await server.connect(new StdioServerTransport());
