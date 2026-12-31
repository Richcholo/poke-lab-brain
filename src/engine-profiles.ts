import {createHash} from 'node:crypto';
import {readFile, readdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {calculationContextSchema, calculationContract} from './calculation-context.js';
import type {Scope} from './workbench-contracts.js';
import type {Source} from './contracts.js';

const require = createRequire(import.meta.url);
export const championsSource = {url: 'https://www.npmjs.com/package/@pkmn/mods/v/0.11.3',
  retrievedAt: '2026-12-31T00:00:00.000Z', snapshot: '@pkmn/mods@0.11.3', generation: 9} satisfies Source;
let championsDex: typeof import('@pkmn/sim').Dex;
export function formatValidator(format: NonNullable<Scope['format']>) {
  try {
    const metadata = JSON.parse(readFileSync(resolve(dirname(require.resolve('@pkmn/sim')), '../../../package.json'), 'utf8'));
    if (metadata.version !== '0.11.3') throw new Error('Pinned @pkmn/sim@0.11.3 is not installed');
    const engine = require('@pkmn/sim') as typeof import('@pkmn/sim');
    const dex = format.startsWith('gen9champions')
      ? championsDex ??= engine.Dex.mod('champions', require('@pkmn/mods/champions')) : engine.Dex;
    const definition = dex.formats.get(format);
    if (!definition.exists) throw new Error('Pinned format unavailable');
    const validator = engine.TeamValidator.get(definition);
    if (validator.format.id !== format) throw new Error('Pinned format unavailable');
    return {validator, source: {url: 'https://www.npmjs.com/package/@pkmn/sim/v/0.11.3',
      retrievedAt: '2026-12-23T00:00:00.000Z', snapshot: '@pkmn/sim@0.11.3', generation: 9, format} satisfies Source};
  } catch (error) { return {error: error instanceof Error ? error.message : 'Pinned validator unavailable'}; }
}

const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const claimIdentity = (profile: string, claim: string, state: object, status: string, outcome: object) =>
  hash([profile, claim, state, status, outcome]);
const root = new URL('../', import.meta.url);
const dataPackages = ['@pkmn/dex', '@pkmn/data', '@pkmn/sim'];
const dependencies = ['@pkmn/sets', '@pkmn/streams', 'ts-chacha20'];

async function runtimeFiles(directory: URL) {
  const entries = (await readdir(directory, {recursive: true})).map(file => file.replaceAll('\\', '/'))
    .filter(file => file.endsWith('.js') && !file.startsWith('test/')).sort();
  return Promise.all(entries.map(async file => ({file,
    sha256: createHash('sha256').update(await readFile(new URL(file, directory))).digest('hex')})));
}

async function fileIdentity(files: string[]) {
  const identities = await Promise.all(files.map(async file => {
    const source = await readFile(new URL(file, root), 'utf8').catch(() => null);
    return {file, sha256: source && createHash('sha256').update(source.replaceAll('\r\n', '\n')).digest('hex')};
  }));
  return {identity: identities.every(entry => entry.sha256) ? hash(identities) : null, files: identities};
}

let snapshot: ReturnType<typeof profileSnapshot>;
export function engineProfiles() { return snapshot ??= profileSnapshot(); }

async function profileSnapshot() {
  const lock = JSON.parse(await readFile(new URL('package-lock.json', root), 'utf8'));
  const pins = await readFile(new URL('benchmarks/engine-pins.json', root), 'utf8').then(JSON.parse).catch(() => null);
  const packages = await Promise.all([...dataPackages, '@smogon/calc', ...dependencies, '@pkmn/mods'].map(async name => {
    const pinned = lock.packages['node_modules/' + name];
    const expected = pins?.packages?.[name];
    let installedVersion: string | null = null;
    const upstreamRevision: string | null = expected?.upstreamRevision ?? null;
    let runtimeIdentity: string | null = null;
    let files = 0;
    const unresolved: string[] = [];
    try {
      const directory = new URL('node_modules/' + name + '/', root);
      const metadata = JSON.parse(await readFile(new URL('package.json', directory), 'utf8'));
      installedVersion = metadata.version;
      const loader = dependencies.includes(name) ? createRequire(require.resolve('@pkmn/sim')) : require;
      if (loader.resolve(name) !== fileURLToPath(new URL(metadata.main, directory))) unresolved.push('Runtime entry differs from the package pin.');
      if (installedVersion !== pinned?.version) unresolved.push('Installed version differs from the lockfile pin.');
      const runtime = await runtimeFiles(new URL(name === '@pkmn/sim' ? 'build/cjs/' : name === '@smogon/calc' ? 'dist/' : 'build/', directory));
      files = runtime.length;
      runtimeIdentity = hash({metadata, files: runtime});
      if (!files) unresolved.push('No installed runtime files were found.');
    } catch { unresolved.push('Installed artifact unavailable.'); }
    if (!pinned?.integrity || !upstreamRevision || expected?.version !== pinned.version ||
        expected.integrity !== pinned.integrity || expected.runtimeIdentity !== runtimeIdentity) {
      unresolved.push('Package or installed runtime differs from the frozen snapshot.');
    }
    return {name, version: pinned?.version ?? null, integrity: pinned?.integrity ?? null,
      integrityBasis: 'lockfile package archive SRI; installed runtime bytes are identified separately',
      installedVersion, upstreamRevision, runtimeIdentity, files, available: unresolved.length === 0, unresolved};
  }));
  const adapter = await fileIdentity(['dist/calculation.js', 'dist/calculation-context.js', 'dist/battle-events.js',
    'dist/mechanics.js', 'dist/validation.js', 'dist/engine-profiles.js', 'dist/contracts.js']);
  const fixtures = await fileIdentity(['benchmarks/calculation-reference.json', 'benchmarks/workbench-reference.json',
    'benchmarks/event-reference.mjs', 'scripts/check-events.mjs', 'test/battle-events.test.mjs']);
  const championsFixtures = await fileIdentity(['benchmarks/champions-reference.mjs', 'scripts/check-events.mjs', 'test/champions.test.mjs',
    'test/scoped-validation.test.mjs', 'test/audit.test.mjs']);
  const proofs = await readFile(new URL('benchmarks/event-evidence.json', root), 'utf8').then(JSON.parse).catch(() => null);
  const bounds = {battleType: 'singles', maxTeamSize: 6, maxLegacyDamageUses: 2,
    maxEventActions: calculationContract.bounds.maxEvents, maxEventBranches: calculationContract.bounds.maxBranches};
  const upstream = {showdown: pins?.showdown ?? null, client: pins?.client ?? null};
  const profiles = calculationContextSchema.shape.format.options.map(id => {
    const champions = id === 'gen9championsou' || id === 'gen9championsnationaldex';
    const required = packages.filter(entry => champions || entry.name !== '@pkmn/mods');
    const engine = required.every(entry => entry.available) ? formatValidator(id) : undefined;
    const definition = engine?.validator ? {...engine.validator.format, ruleTable: undefined} : null;
    const ruleTable = engine?.validator ? [...engine.validator.ruleTable] : null;
    const simulator = packages.find(entry => entry.name === '@pkmn/sim')!;
    const runtime = champions ? required.filter(entry => ['@pkmn/mods', '@pkmn/sim'].includes(entry.name)).map(entry => entry.runtimeIdentity) : simulator.runtimeIdentity;
    const format = {id, identity: definition ? hash({definition, runtime}) : null, definition};
    const rules = {identity: ruleTable ? hash({ruleTable, runtime}) : null, ruleTable};
    const mod = {id: champions ? 'champions' : engine?.validator?.format.mod ?? 'gen9',
      identity: definition ? hash({mod: definition.mod, runtime}) : null};
    const data = {identity: definition ? hash(required.filter(entry => dataPackages.includes(entry.name) || entry.name === '@pkmn/mods').map(entry => entry.runtimeIdentity)) : null};
    const expected = pins?.profiles?.[id];
    const available = Boolean(definition && expected &&
      expected.format === format.identity && expected.rules === rules.identity && expected.mod === mod.identity && expected.data === data.identity);
    const training = champions ? {unit: 'stat point', perStat: 32, total: 66} : {unit: 'EV', perStat: 252, total: 510};
    const numericCompatibility = champions ? {verified: false, calcMode: 0, calcLevelAssumption: 50,
      levelClauseMod: id === 'gen9championsnationaldex',
      reason: 'Champions calc assumes level 50. Other levels require verified simulator outcomes under Level Clause Mod.'} :
      {verified: false, calcMode: 9, reason: 'Installed Gen 9 integration is not V4 claim certification.'};
    const unresolved = available ? [] : [{code: 'FORMAT_UNAVAILABLE', message: engine?.error ?? 'Pinned engine artifacts are unavailable or mismatched.'}];
    const profile = {id, available, format, rules, mod, data, training, numericCompatibility};
    const references = champions ? championsFixtures : fixtures;
    const identity = hash({profile, packages: required, upstream, adapter, fixtures: references, bounds});
    const proof = proofs?.[id];
    const reviewed = !champions || (proof && expected?.evidence === hash(proof));
    const certifiedScopes = available && adapter.identity && references.identity && reviewed && proof?.profileIdentity === identity
      ? Object.entries(proof.scopes ?? {}).flatMap(([caseId, digest]) => typeof digest === 'string' && /^[a-f0-9]{64}$/.test(digest)
        && caseId.startsWith(id + '-') ? [{caseId, digest}] : []) : [];
    if (available && !certifiedScopes.length) unresolved.push({code: 'MISSING_EVIDENCE', message: 'No matching verified PokeBench event cases.'});
    const admitted = champions && certifiedScopes.length > 0;
    const benchmark = champions ? id === 'gen9championsou' ? 'PB14' : 'PB15' : 'PB13';
    return {...profile, available: champions ? admitted : available, identity, certified: false, certifiedScopes, unresolved,
      benchmark, fixtureIdentity: references.identity, numericCompatibility: {...numericCompatibility, verified: admitted}};
  });
  const snapshot = {schemaVersion: 1, releaseReady: false, lockfileIdentity: hash(lock), pinsIdentity: hash(pins),
    packages, upstream, adapter, fixtures, bounds, contract: calculationContract, profiles};
  return {...snapshot, identity: hash(snapshot)};
}
