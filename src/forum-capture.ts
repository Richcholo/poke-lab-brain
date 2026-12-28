import {createHash, randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {lstat, mkdir, rename, rm, writeFile} from 'node:fs/promises';
import {dirname, isAbsolute, join, relative} from 'node:path';
import {z} from 'zod';
import {boundedJson, canonical, hash, localPath, maxInputBytes, noSymlinks, readBoundedFile} from './index-store.js';
import {decimalId, forumFormatSchema, forumFormats, forumKindSchema, forumKinds, forumRecordSchema, forumSourcesSchema,
  forumVersion, pageUrl, sha256Schema, speciesForm, threadUrlSchema, utcTime,
  type ForumRecord, type ForumSourceThread, type ForumSources} from './forum-contracts.js';
import {extractThread, type CapturedPage, type ThreadReport} from './forum-extract.js';
import {parseForumPage, parsePaginationLinks, type ParsedPage} from './forum-html.js';

export const maxPageBytes = 1024 * 1024;
export const pacingMs = 5000;
export const requestTimeoutMs = 5000;
export const maxRedirects = 3;
export const maxAttempts = 3;
const {dependencies} = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {dependencies: Record<string, string>};
export const forumDexVersion = `@pkmn/dex@${dependencies['@pkmn/dex']}`;

const capturePageSchema = z.strictObject({
  page: z.number().int().min(1).max(1000), url: z.string().max(2000),
  file: z.string().regex(/^pages\/[a-z0-9][a-z0-9._-]*\.html$/),
  bytes: z.number().int().min(1).max(maxPageBytes), sha256: sha256Schema, fetchedAt: utcTime,
  postIds: z.array(decimalId).max(1000),
});
const captureThreadSchema = z.strictObject({
  format: forumFormatSchema, kind: forumKindSchema, threadUrl: threadUrlSchema, threadId: decimalId,
  lastPage: z.number().int().min(1).max(1000), pages: z.array(capturePageSchema).min(1).max(1000),
});
export const captureManifestSchema = z.strictObject({
  schemaVersion: z.literal(1), threads: z.array(captureThreadSchema).length(4),
}).superRefine((capture, ctx) => {
  const seen = new Set<string>();
  for (const [index, thread] of capture.threads.entries()) {
    const key = `${thread.format}/${thread.kind}`;
    if (seen.has(key)) ctx.addIssue({code: 'custom', message: `Duplicate capture thread ${key}`, path: ['threads', index]});
    seen.add(key);
  }
  for (const formatValue of forumFormats) for (const kind of forumKinds) {
    if (!seen.has(`${formatValue}/${kind}`)) ctx.addIssue({code: 'custom', message: `Missing capture thread ${formatValue}/${kind}`, path: ['threads']});
  }
});
export type CaptureManifest = z.infer<typeof captureManifestSchema>;

export const forumSlots = forumFormats.flatMap(formatValue => forumKinds.map(kind => ({format: formatValue, kind})));
const slotOrder = (a: {format: string; kind: string}, b: {format: string; kind: string}) =>
  forumFormats.indexOf(a.format as typeof forumFormats[number]) - forumFormats.indexOf(b.format as typeof forumFormats[number]) ||
  forumKinds.indexOf(a.kind as typeof forumKinds[number]) - forumKinds.indexOf(b.kind as typeof forumKinds[number]);

function normalizeManifest(manifest: CaptureManifest): CaptureManifest {
  return {schemaVersion: 1, threads: [...manifest.threads].sort(slotOrder).map(thread => ({
    ...thread, pages: [...thread.pages].sort((a, b) => a.page - b.page),
  }))};
}

export async function loadForumSources(root: string, sourcesPath: string): Promise<{path: string; sources: ForumSources}> {
  const {path, bytes} = await readBoundedFile(root, sourcesPath);
  const text = new TextDecoder('utf-8', {fatal: true}).decode(bytes);
  const sources = forumSourcesSchema.parse(boundedJson(text));
  for (const thread of sources.threads) {
    for (const [alias, value] of Object.entries(thread.aliases)) {
      if (!speciesForm(value)) throw new Error(`Forum source ${thread.format}/${thread.kind} has invalid alias ${alias} -> ${value}`);
    }
  }
  return {path, sources};
}

export type ValidatedCaptureThread = {
  source: ForumSourceThread; threadId: string; threadUrl: string; lastPage: number;
  pages: (CapturedPage & {bytes: number; file: string; parsed: ParsedPage})[];
};
export type ValidatedCapture = {
  captureDir: string; manifestPath: string; manifestHash: string; normalized: CaptureManifest;
  threads: ValidatedCaptureThread[]; sources: ForumSources;
};

export async function readForumCapture(root: string, sources: ForumSources, captureDirInput: string): Promise<ValidatedCapture> {
  const captureDir = localPath(root, captureDirInput);
  await noSymlinks(root, captureDir);
  const manifestPath = join(captureDir, 'manifest.json');
  const manifestRelative = relative(root, manifestPath).split(/[\\/]/).join('/');
  const {bytes: manifestBytes} = await readBoundedFile(root, manifestRelative);
  const manifest = captureManifestSchema.parse(boundedJson(new TextDecoder('utf-8', {fatal: true}).decode(manifestBytes)));
  const normalized = normalizeManifest(manifest);
  const manifestHash = hash(canonical(normalized));
  const files = new Set<string>();
  let totalBytes = manifestBytes.length;
  const threads: ValidatedCaptureThread[] = [];
  for (const slot of forumSlots) {
    const thread = normalized.threads.find(entry => entry.format === slot.format && entry.kind === slot.kind);
    if (!thread) throw new Error(`Forum capture missing ${slot.format}/${slot.kind}`);
    const source = sources.threads.find(entry => entry.format === slot.format && entry.kind === slot.kind);
    if (!source) throw new Error(`Forum sources missing ${slot.format}/${slot.kind}`);
    if (thread.threadUrl !== source.threadUrl || thread.threadId !== source.threadId) {
      throw new Error(`Forum capture thread identity does not match reviewed source for ${slot.format}/${slot.kind}`);
    }
    if (thread.pages.length !== thread.lastPage) throw new Error(`Forum capture ${slot.format}/${slot.kind} has ${thread.pages.length} pages, expected ${thread.lastPage}`);
    const pages: ValidatedCaptureThread['pages'] = [];
    for (let index = 0; index < thread.pages.length; index++) {
      const page = thread.pages[index]!;
      if (page.page !== index + 1) throw new Error(`Forum capture ${slot.format}/${slot.kind} pages must be contiguous from 1 (found ${page.page})`);
      const expectedUrl = pageUrl(source.threadUrl, page.page);
      if (page.url !== expectedUrl) throw new Error(`Forum capture ${slot.format}/${slot.kind} page ${page.page} URL is outside the reviewed thread boundary`);
      if (files.has(page.file)) throw new Error(`Forum capture reuses page file ${page.file}`);
      files.add(page.file);
      const fileRelative = join(captureDirInput, page.file).split(/[\\/]/).join('/');
      const {path: pagePath, bytes} = await readBoundedFile(root, fileRelative);
      const inside = relative(captureDir, pagePath);
      if (!inside || inside.startsWith('..') || isAbsolute(inside)) {
        throw new Error(`Forum capture page file escapes the capture directory: ${page.file}`);
      }
      if (bytes.length > maxPageBytes) throw new Error(`Forum capture page exceeds 1 MiB: ${page.file}`);
      if (bytes.length !== page.bytes) throw new Error(`Forum capture page size mismatch for ${page.file}`);
      if (`sha256:${createHash('sha256').update(bytes).digest('hex')}` !== page.sha256) {
        throw new Error(`Forum capture page hash mismatch for ${page.file}`);
      }
      totalBytes += bytes.length;
      if (totalBytes > maxInputBytes) throw new Error('Forum capture exceeds 8 MiB');
      const html = new TextDecoder('utf-8', {fatal: true}).decode(bytes);
      const parsed = parseForumPage(html, {threadId: source.threadId, page: page.page});
      const parsedPostIds = new Set(parsed.posts.map(post => post.postId).filter((id): id is string => id !== null));
      if (parsedPostIds.size !== page.postIds.length || page.postIds.some(id => !parsedPostIds.has(id))) {
        throw new Error(`Forum capture page post IDs do not match ${page.file}`);
      }
      pages.push({page: page.page, url: page.url, sha256: page.sha256, fetchedAt: page.fetchedAt, html, bytes: bytes.length, file: page.file, parsed});
    }
    const postIds = new Set(pages.flatMap(page => page.parsed.posts.map(post => post.postId).filter((id): id is string => id !== null)));
    const missingResources = source.resourcePostIds.filter(id => !postIds.has(id));
    if (missingResources.length) {
      throw new Error(`Forum capture ${slot.format}/${slot.kind} is missing designated resource post(s): ${missingResources.join(', ')}`);
    }
    threads.push({source, threadId: source.threadId, threadUrl: source.threadUrl, lastPage: thread.lastPage, pages});
  }
  return {captureDir, manifestPath, manifestHash, normalized, threads, sources};
}

export type ForumReport = {
  schemaVersion: 1; versions: {parser: string; dex: string; mapping: string}; capture: {manifestHash: string};
  threads: ThreadReport[]; totals: {accepted: number; ignored: number; duplicate: number; unresolved: number}; records: number;
};
export type ForumValidation = {
  sources: ForumSources; capture: ValidatedCapture; records: ForumRecord[]; report: ForumReport;
};

export async function validateForumCapture(root: string, sourcesPath: string, captureDir: string): Promise<ForumValidation> {
  const {sources} = await loadForumSources(root, sourcesPath);
  const capture = await readForumCapture(root, sources, captureDir);
  const records: ForumRecord[] = [];
  const reports: ThreadReport[] = [];
  const pageIndex = new Map<string, {postIds: Set<string>; fetchedAt: string; resourcePostIds: string[]; format: string; kind: string}>();
  for (const thread of capture.threads) {
    for (const page of thread.pages) {
      pageIndex.set(page.sha256, {postIds: new Set(page.parsed.posts.map(post => post.postId).filter((id): id is string => id !== null)),
        fetchedAt: page.fetchedAt, resourcePostIds: thread.source.resourcePostIds, format: thread.source.format, kind: thread.source.kind});
    }
    const extracted = extractThread(thread.source, thread.pages);
    for (const record of extracted.records) {
      const page = pageIndex.get(record.source.snapshot);
      if (!page || page.format !== record.format || page.kind !== record.kind || !page.postIds.has(record.data.postId) ||
        page.fetchedAt !== record.source.retrievedAt || page.fetchedAt !== record.data.fetchedAt ||
        page.resourcePostIds.includes(record.data.postId) !== (record.data.origin === 'resource')) {
        throw new Error(`Forum record ${record.id} does not match its captured page and attribution`);
      }
    }
    records.push(...extracted.records);
    reports.push(extracted.report);
  }
  const sortedRecords = [...records].sort((a, b) => canonical(a) < canonical(b) ? -1 : canonical(a) > canonical(b) ? 1 : 0);
  const payloads = sortedRecords.map(canonical);
  if (new Set(payloads).size !== payloads.length) throw new Error('Duplicate forum record');
  if (sortedRecords.length > 20000) throw new Error('Forum records exceed 20000');
  boundedJson(`[${payloads.join(',')}]`);
  const totals = reports.reduce((sum, report) => ({accepted: sum.accepted + report.counts.accepted, ignored: sum.ignored + report.counts.ignored,
    duplicate: sum.duplicate + report.counts.duplicate, unresolved: sum.unresolved + report.counts.unresolved}),
  {accepted: 0, ignored: 0, duplicate: 0, unresolved: 0});
  return {sources, capture, records: sortedRecords, report: {
    schemaVersion: 1, versions: {parser: forumVersion, dex: forumDexVersion, mapping: sources.mappingVersion},
    capture: {manifestHash: capture.manifestHash}, threads: reports, totals, records: sortedRecords.length,
  }};
}

function threadSlotsOrdered(sources: ForumSources) {
  return [...sources.threads].sort(slotOrder);
}

const sleep = (ms: number) => new Promise(resolveSleep => setTimeout(resolveSleep, ms));

function parseRetryAfter(value: string | null): number {
  if (!value) return 0;
  const seconds = Number(value.trim());
  if (Number.isFinite(seconds) && seconds >= 0) return Math.round(seconds * 1000);
  const date = Date.parse(value);
  return Number.isNaN(date) ? 0 : Math.max(0, date - Date.now());
}

export async function captureForum(root: string, sourcesPath: string, outInput: string) {
  const {sources} = await loadForumSources(root, sourcesPath);
  const forumRoot = localPath(root, '.local/knowledge-build/forum');
  const out = localPath(root, outInput);
  const rest = relative(forumRoot, out);
  if (!rest || rest.startsWith('..') || isAbsolute(rest)) {
    throw new Error('Forum capture destination must stay under .local/knowledge-build/forum/');
  }
  try {
    await lstat(out);
    throw new Error('Forum capture destination already exists; previous captures are immutable');
  } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  await noSymlinks(root, out, true);
  await mkdir(dirname(out), {recursive: true});
  await noSymlinks(root, out, true);
  const partial = `${out}.partial-${randomUUID()}`;
  await mkdir(join(partial, 'pages'), {recursive: true});
  let lastRequestAt: number | null = null;
  let notBefore = 0;
  const pace = async () => {
    const target = Math.max(notBefore, lastRequestAt === null ? 0 : lastRequestAt + pacingMs);
    const wait = target - Date.now();
    if (wait > 0) await sleep(wait);
  };
  const allowedPageUrl = (thread: ForumSourceThread, raw: string, base?: string) => {
    let url: URL;
    try { url = new URL(raw, base); } catch { throw new Error(`Broken forum pagination link: ${raw}`); }
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
      throw new Error(`Forum navigation rejected outside reviewed thread: ${url.toString()}`);
    }
    const canonicalUrl = url.toString();
    if (canonicalUrl === pageUrl(thread.threadUrl, 1)) return {page: 1, url: canonicalUrl};
    for (let page = 2; page <= 1000; page++) {
      if (canonicalUrl === pageUrl(thread.threadUrl, page)) return {page, url: canonicalUrl};
    }
    throw new Error(`Forum navigation rejected outside reviewed thread: ${url.toString()}`);
  };
  const requestPage = async (thread: ForumSourceThread, pageNumber: number) => {
    let url = pageUrl(thread.threadUrl, pageNumber);
    let redirects = 0;
    let attempts = 0;
    for (;;) {
      await pace();
      let response: Response;
      try {
        response = await fetch(url, {redirect: 'manual', signal: AbortSignal.timeout(requestTimeoutMs),
          headers: {accept: 'text/html', 'user-agent': 'poke-lab-brain-forum-capture/1'}});
      } catch (error) {
        lastRequestAt = Date.now();
        throw new Error(`Forum request failed: ${url} (${error instanceof Error ? error.message : 'network error'})`);
      }
      const status = response.status;
      if ([301, 302, 303, 307, 308].includes(status)) {
        await response.body?.cancel().catch(() => undefined);
        lastRequestAt = Date.now();
        const location = response.headers.get('location');
        if (!location) throw new Error(`Forum redirect missing location: ${url}`);
        if (redirects >= maxRedirects) throw new Error(`Forum redirect limit exceeded: ${url}`);
        redirects++;
        url = allowedPageUrl(thread, location, url).url;
        continue;
      }
      if (status === 429 || status === 503) {
        const retryAfter = parseRetryAfter(response.headers.get('retry-after'));
        await response.body?.cancel().catch(() => undefined);
        lastRequestAt = Date.now();
        if (retryAfter > 120000) throw new Error(`Forum Retry-After exceeds bounded wait: ${url}`);
        if (status !== 429 && retryAfter === 0) throw new Error(`Forum request failed (${status}): ${url}`);
        if (attempts >= maxAttempts - 1) throw new Error(`Forum throttled after ${maxAttempts} attempts (${status}): ${url}`);
        attempts++;
        notBefore = Date.now() + retryAfter;
        continue;
      }
      if (status === 401 || status === 403) {
        await response.body?.cancel().catch(() => undefined);
        lastRequestAt = Date.now();
        throw new Error(`Forum access denied (${status}): ${url}`);
      }
      if (status !== 200) {
        await response.body?.cancel().catch(() => undefined);
        lastRequestAt = Date.now();
        throw new Error(`Forum request failed (${status}): ${url}`);
      }
      const length = Number(response.headers.get('content-length'));
      if (Number.isFinite(length) && length > maxPageBytes) {
        await response.body?.cancel().catch(() => undefined);
        lastRequestAt = Date.now();
        throw new Error(`Forum response exceeds ${maxPageBytes} bytes: ${url}`);
      }
      const chunks: Uint8Array[] = [];
      let size = 0;
      if (response.body) {
        const reader = response.body.getReader();
        for (;;) {
          const {done, value} = await reader.read();
          if (done) break;
          size += value.length;
          if (size > maxPageBytes) {
            await reader.cancel().catch(() => undefined);
            lastRequestAt = Date.now();
            throw new Error(`Forum response exceeds ${maxPageBytes} bytes: ${url}`);
          }
          chunks.push(value);
        }
      }
      lastRequestAt = Date.now();
      if (!size) throw new Error(`Forum page is empty: ${url}`);
      return {bytes: Buffer.concat(chunks), fetchedAt: new Date().toISOString()};
    }
  };
  const manifestThreads: {format: string; kind: string; threadUrl: string; threadId: string; lastPage: number;
    pages: {page: number; url: string; file: string; bytes: number; sha256: string; fetchedAt: string; postIds: string[]}[]}[] = [];
  try {
    for (const thread of threadSlotsOrdered(sources)) {
      const pages: typeof manifestThreads[number]['pages'] = [];
      let current = 1;
      for (;;) {
        const {bytes, fetchedAt} = await requestPage(thread, current);
        const html = new TextDecoder('utf-8', {fatal: true}).decode(bytes);
        const parsed = parseForumPage(html, {threadId: thread.threadId, page: current});
        const file = `pages/${thread.format}-${thread.kind}-${current}.html`;
        await writeFile(join(partial, file), bytes, {flag: 'wx'});
        const url = pageUrl(thread.threadUrl, current);
        const pageRecord = {page: current, url, file, bytes: bytes.length,
          sha256: `sha256:${createHash('sha256').update(bytes).digest('hex')}`, fetchedAt,
          postIds: parsed.posts.map(post => post.postId).filter((id): id is string => id !== null)};
        pages.push(pageRecord);
        const links = parsePaginationLinks(html);
        const targets = links.map(link => ({...allowedPageUrl(thread, link.href, url), rel: link.rel.split(/\s+/)}));
        const nextLinks = targets.filter(target => target.rel.includes('next'));
        if (nextLinks.length && new Set(nextLinks.map(target => target.page)).size > 1) {
          throw new Error(`Broken forum pagination: conflicting next links on ${url}`);
        }
        const forward = targets.filter(target => target.page > current);
        const nextPage = nextLinks.length ? nextLinks[0]!.page : forward.length ? Math.min(...forward.map(target => target.page)) : null;
        if (nextPage === null) break;
        if (nextPage !== current + 1) throw new Error(`Broken forum pagination: expected page ${current + 1}, found ${nextPage} on ${url}`);
        if (nextPage > 1000) throw new Error(`Broken forum pagination: page ${nextPage} exceeds bound`);
        current = nextPage;
      }
      manifestThreads.push({format: thread.format, kind: thread.kind, threadUrl: thread.threadUrl, threadId: thread.threadId,
        lastPage: pages.length, pages});
    }
    const manifest = captureManifestSchema.parse({schemaVersion: 1, threads: manifestThreads});
    await writeFile(join(partial, 'manifest.json'), JSON.stringify(manifest, null, 2), {flag: 'wx'});
    await rename(partial, out);
    return {capture: relative(root, out).split(/[\\/]/).join('/'), manifestHash: hash(canonical(normalizeManifest(manifest))),
      threads: manifest.threads.map(thread => ({format: thread.format, kind: thread.kind, threadId: thread.threadId,
        lastPage: thread.lastPage, pages: thread.pages.length}))};
  } catch (error) {
    await rm(partial, {recursive: true, force: true}).catch(() => undefined);
    throw error;
  }
}
