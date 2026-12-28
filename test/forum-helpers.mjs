import {createHash} from 'node:crypto';
import {cp, mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const rootDir = fileURLToPath(new URL('../', import.meta.url));
const forumFixture = new URL('./fixtures/forum/', import.meta.url);
const offlineImport = new URL('./offline.mjs', import.meta.url).href;
const upstreamImport = new URL('./upstream.mjs', import.meta.url).href;

export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') return `{${Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([key, child]) => `${JSON.stringify(key)}:${canonical(child)}`).join(',')}}`;
  return JSON.stringify(value);
}

export function recordId(format, kind, threadId, postId, key) {
  return `sha256:${createHash('sha256').update(canonical([format, kind, threadId, postId, key])).digest('hex')}`;
}

export function pageUrl(threadUrl, page) {
  return page === 1 ? threadUrl : `${threadUrl.replace(/\/$/, '')}/page-${page}`;
}

export async function setupWorkspace(t, {capture = true} = {}) {
  const root = await mkdtemp(join(tmpdir(), 'poke-forum-'));
  t.after(() => rm(root, {recursive: true, force: true}));
  await cp(forumFixture, root, {recursive: true});
  if (!capture) await rm(join(root, 'capture'), {recursive: true, force: true});
  return root;
}

export async function copyKnowledgeFixture(root) {
  await cp(new URL('./fixtures/knowledge/manifest.json', import.meta.url), join(root, 'manifest.json'));
}

export function forumCli(root, args, {offline = false, upstream, env = {}} = {}) {
  const imports = [];
  if (offline) imports.push('--import', offlineImport);
  if (upstream) imports.push('--import', upstreamImport);
  return spawnSync(process.execPath, [...imports, 'dist/forum.js', ...args], {
    cwd: rootDir,
    env: {...process.env, ...(upstream ? {TEST_UPSTREAM: upstream} : {}), POKE_LAB_ROOT: root, POKE_LAB_INDEX: '', ...env},
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
}

export function knowledgeCli(root, args = ['--input', 'manifest.json'], env = {}) {
  return spawnSync(process.execPath, ['dist/knowledge.js', ...args], {
    cwd: rootDir,
    env: {...process.env, POKE_LAB_ROOT: root, POKE_LAB_INDEX: '', ...env},
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
}

export async function loadFixtureCapture() {
  const manifest = JSON.parse(await readFile(new URL('capture/manifest.json', forumFixture), 'utf8'));
  const pages = {};
  for (const thread of manifest.threads) {
    for (const page of thread.pages) {
      pages[page.file] = await readFile(new URL(`capture/${page.file}`, forumFixture));
    }
  }
  return {manifest, pages};
}

export async function writeCapture(root, name, manifest, pages) {
  const dir = join(root, name);
  await mkdir(join(dir, 'pages'), {recursive: true});
  const written = {schemaVersion: 1, threads: manifest.threads.map(thread => ({
    ...thread,
    pages: thread.pages.map(page => {
      const bytes = pages[page.file];
      if (!bytes) throw new Error(`Missing fixture page bytes for ${page.file}`);
      return {...page, bytes: bytes.length, sha256: `sha256:${createHash('sha256').update(bytes).digest('hex')}`};
    }),
  }))};
  for (const thread of written.threads) {
    for (const page of thread.pages) await writeFile(join(dir, page.file), pages[page.file]);
  }
  await writeFile(join(dir, 'manifest.json'), `${JSON.stringify(written, null, 2)}\n`);
  return {dir: name, manifest: written};
}

export async function rebuildCapture(root, name, mutate) {
  const {manifest, pages} = await loadFixtureCapture();
  await mutate({manifest, pages});
  return writeCapture(root, name, manifest, pages);
}

export function coreText(format, ids, style, nameOf) {
  return `Core: ${ids.map(id => nameOf[id]).join(' + ')} (${ids.join(', ')})${style ? `, ${style}` : ''} — ${format} forum claim.`;
}

export function roleText(format, speciesId, roleId, roleLabel, nameOf) {
  return `Role: ${nameOf[speciesId]} (${speciesId}) — ${roleLabel} [${roleId}], ${format} forum claim.`;
}

export const fixtureThreads = {
  'gen9ou/core': {threadId: '900001', threadUrl: 'https://www.smogon.com/forums/threads/fixture-ou-cores.900001/', resourcePostIds: ['100']},
  'gen9ou/role_compendium': {threadId: '900002', threadUrl: 'https://www.smogon.com/forums/threads/fixture-ou-roles.900002/', resourcePostIds: ['200']},
  'gen9nationaldex/core': {threadId: '900003', threadUrl: 'https://www.smogon.com/forums/threads/fixture-nd-cores.900003/', resourcePostIds: ['300']},
  'gen9nationaldex/role_compendium': {threadId: '900004', threadUrl: 'https://www.smogon.com/forums/threads/fixture-nd-roles.900004/', resourcePostIds: ['400']},
};
