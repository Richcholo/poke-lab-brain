import {forumCoreText, forumRecordId, forumRecordSchema, forumRoleText, postUrl, speciesForm, type ForumFormat,
  type ForumKind, type ForumRecord, type ForumSourceThread} from './forum-contracts.js';
import {classTokens, cleanText, elementChildren, isIgnoredNode, parseForumPage, textContent, type HtmlNode} from './forum-html.js';

export type CapturedPage = {page: number; url: string; sha256: string; fetchedAt: string; html: string};

export type UnresolvedEntry = {
  format: ForumFormat; kind: ForumKind; threadId: string; threadUrl: string;
  page: number; postId: string | null; author: string | null; pageHash: string;
  block: string; reason: string; missing: string[];
};
export type ThreadReport = {
  format: ForumFormat; kind: ForumKind; threadId: string; threadUrl: string; pages: number;
  counts: {accepted: number; ignored: number; duplicate: number; unresolved: number};
  unresolved: UnresolvedEntry[];
};
export type ThreadExtraction = {records: ForumRecord[]; report: ThreadReport};

type Atom = {text: string; imgs: string[]; imgAltMissing: boolean};
type ResolvedAtom = {ok: true; id: string} | {ok: false; reason: string; missing: string[]};
type PageContext = {page: CapturedPage; postId: string | null; author: string | null; source: ForumSourceThread};
type CoreCandidate = {ids: string[]; style?: string; block: string; page: CapturedPage; postId: string; author: string};
type RoleCandidate = {speciesId: string; roleId: string; roleLabel: string; block: string; page: CapturedPage; postId: string; author: string};
type Mode = 'core' | 'role';

const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

function inlineContent(node: HtmlNode): {text: string; imgs: string[]; imgAltMissing: boolean} {
  let text = '';
  const imgs: string[] = [];
  let imgAltMissing = false;
  const visit = (child: HtmlNode | string) => {
    if (typeof child === 'string') { text += child; return; }
    if (isIgnoredNode(child)) return;
    if (child.tag === 'br') { text += ' '; return; }
    if (child.tag === 'img') {
      const alt = (child.attrs.alt ?? '').trim();
      if (!alt) imgAltMissing = true; else imgs.push(alt);
      return;
    }
    for (const grandchild of child.children) visit(grandchild);
  };
  for (const child of node.children) visit(child);
  return {text: cleanText(text), imgs, imgAltMissing};
}

function extractAtoms(node: HtmlNode, mode: Mode): Atom[] {
  const atoms: Atom[] = [];
  const delimiter = mode === 'core' ? /\+/ : /[,;]/;
  const pushText = (value: string) => {
    for (const part of value.split(delimiter)) {
      const text = cleanText(part);
      if (text) atoms.push({text, imgs: [], imgAltMissing: false});
    }
  };
  const visit = (child: HtmlNode | string) => {
    if (typeof child === 'string') { pushText(child); return; }
    if (isIgnoredNode(child) || child.tag === 'br') return;
    if (child.tag === 'img') {
      const alt = (child.attrs.alt ?? '').trim();
      atoms.push({text: '', imgs: alt ? [alt] : [], imgAltMissing: !alt});
      return;
    }
    const inline = ['span', 'strong', 'em', 'a', 'code', 'b', 'i'].includes(child.tag) ||
      classTokens(child).some(token => ['member', 'species', 'sprite', 'entry', 'role-entry'].includes(token));
    if (inline) {
      const content = inlineContent(child);
      if (!content.imgs.length && !content.imgAltMissing && delimiter.test(content.text)) pushText(content.text);
      else if (content.text || content.imgs.length || content.imgAltMissing) atoms.push(content);
      return;
    }
    for (const grandchild of child.children) visit(grandchild);
  };
  for (const child of node.children) visit(child);
  return atoms;
}

function linkOnly(node: HtmlNode): boolean {
  let hasLink = false;
  let hasContent = false;
  const visit = (child: HtmlNode | string) => {
    if (typeof child === 'string') { if (child.trim()) hasContent = true; return; }
    if (isIgnoredNode(child)) return;
    if (child.tag === 'a') { hasLink = true; return; }
    if (child.tag === 'img') { hasContent = true; return; }
    for (const grandchild of child.children) visit(grandchild);
  };
  for (const child of node.children) visit(child);
  return hasLink && !hasContent;
}

function resolveAtom(atom: Atom, aliases: Record<string, string>, field: string): ResolvedAtom {
  if (atom.imgAltMissing) return {ok: false, reason: 'missing_label', missing: ['label']};
  const values = [atom.text, ...atom.imgs].map(value => value.trim()).filter(Boolean);
  if (!values.length) return {ok: false, reason: 'missing_member', missing: [field]};
  if (values.some(value => /[+/]/.test(value))) return {ok: false, reason: 'ambiguous_alternative', missing: [field]};
  const resolved: {id: string}[] = [];
  for (const value of values) {
    const species = speciesForm(value, aliases);
    if (!species) return {ok: false, reason: 'unknown_species', missing: [field]};
    resolved.push(species);
  }
  if (new Set(resolved.map(item => item.id)).size > 1) return {ok: false, reason: 'ambiguous_member', missing: [field]};
  return {ok: true, id: resolved[0]!.id};
}

function containsMarkup(node: HtmlNode, core: boolean): boolean {
  for (const child of elementChildren(node)) {
    const tokens = classTokens(child);
    if (core ? tokens.includes('core') || tokens.includes('cores') || child.attrs['data-core'] !== undefined
      : tokens.some(token => ['roles', 'role-list', 'role-entry'].includes(token)) || child.tag === 'ul' || child.tag === 'ol') return true;
    if (containsMarkup(child, core)) return true;
  }
  return false;
}

function unresolved(ctx: PageContext, block: string, reason: string, missing: string[]): UnresolvedEntry {
  return {format: ctx.source.format, kind: ctx.source.kind, threadId: ctx.source.threadId, threadUrl: ctx.source.threadUrl,
    page: ctx.page.page, postId: ctx.postId, author: ctx.author, pageHash: ctx.page.sha256,
    block, reason, missing: [...new Set(missing)].sort()};
}

function blockLocation(page: number, postId: string | null, index: number) {
  return `page-${page}/post-${postId ?? 'unknown'}/block-${index}`;
}

function coreRecord(source: ForumSourceThread, page: CapturedPage, postId: string, author: string, ids: string[], style: string | undefined): ForumRecord {
  const data = {evidence: 'forum_claim' as const, origin: source.resourcePostIds.includes(postId) ? 'resource' as const : 'submission' as const,
    threadUrl: source.threadUrl, threadId: source.threadId, postId, author, fetchedAt: page.fetchedAt, memberIds: ids,
    ...(style ? {style} : {})};
  return forumRecordSchema.parse({
    kind: 'core', id: forumRecordId(source.format, 'core', source.threadId, postId, ids),
    format: source.format, text: forumCoreText(source.format, ids, style),
    source: {url: postUrl(source.threadUrl, postId), retrievedAt: page.fetchedAt, snapshot: page.sha256, generation: 9, format: source.format},
    data,
  });
}
function roleRecord(source: ForumSourceThread, page: CapturedPage, postId: string, author: string,
  speciesId: string, roleId: string, roleLabel: string): ForumRecord {
  const data = {evidence: 'forum_claim' as const, origin: source.resourcePostIds.includes(postId) ? 'resource' as const : 'submission' as const,
    threadUrl: source.threadUrl, threadId: source.threadId, postId, author, fetchedAt: page.fetchedAt, speciesId, roleId, roleLabel};
  return forumRecordSchema.parse({
    kind: 'role_compendium', id: forumRecordId(source.format, 'role_compendium', source.threadId, postId, [speciesId, roleId]),
    format: source.format, text: forumRoleText(source.format, speciesId, roleId, roleLabel),
    source: {url: postUrl(source.threadUrl, postId), retrievedAt: page.fetchedAt, snapshot: page.sha256, generation: 9, format: source.format},
    data,
  });
}

function extractCorePage(source: ForumSourceThread, page: CapturedPage, parsed: ReturnType<typeof parseForumPage>,
  records: ForumRecord[], unresolvedEntries: UnresolvedEntry[], counters: {ignored: number; duplicate: number}) {
  for (const post of parsed.posts) {
    const heading = {value: null as string | null};
    const ctxBase = {source, page};
    const candidates: CoreCandidate[] = [];
    let blockIndex = 0;
    const processGroup = (group: HtmlNode, container: HtmlNode | undefined) => {
      blockIndex++;
      const location = blockLocation(page.page, post.postId, blockIndex);
      const ctx: PageContext = {...ctxBase, postId: post.postId, author: post.author};
      const rawText = cleanText(textContent(group));
      if (rawText.includes('?') || linkOnly(group)) { counters.ignored++; return; }
      const atoms = extractAtoms(group, 'core');
      if (!atoms.length) { counters.ignored++; return; }
      if (atoms.length !== 2 && atoms.length !== 3) { counters.ignored++; return; }
      const headingValue = heading.value;
      if (!headingValue || !Object.hasOwn(source.headings, headingValue)) { counters.ignored++; return; }
      if (post.postId === null || post.author === null) {
        const missing = [...(post.postId === null ? ['postId'] : []), ...(post.author === null ? ['author'] : [])];
        unresolvedEntries.push(unresolved(ctx, location, 'missing_attribution', missing));
        return;
      }
      const resolved: string[] = [];
      for (const atom of atoms) {
        const item = resolveAtom(atom, source.aliases, 'memberIds');
        if (!item.ok) { unresolvedEntries.push(unresolved(ctx, location, item.reason, item.missing)); return; }
        resolved.push(item.id);
      }
      if (new Set(resolved).size !== resolved.length) {
        unresolvedEntries.push(unresolved(ctx, location, 'duplicate_member', ['memberIds']));
        return;
      }
      const ids = [...resolved].sort();
      const headingStyle = source.headings[headingValue];
      const styles: string[] = [];
      for (const node of [group, container]) {
        const raw = node?.attrs['data-style'];
        if (raw !== undefined) {
          const value = raw.trim().toLowerCase();
          styles.push(value || '<invalid>');
        }
      }
      const uniqueStyles = [...new Set(styles)];
      if (uniqueStyles.length > 1) {
        unresolvedEntries.push(unresolved(ctx, location, 'conflicting_style', ['style']));
        return;
      }
      const explicit = uniqueStyles[0];
      if (explicit !== undefined && !['offensive', 'defensive', 'balanced'].includes(explicit)) {
        unresolvedEntries.push(unresolved(ctx, location, 'invalid_style', ['style']));
        return;
      }
      if (explicit !== undefined && headingStyle !== null && explicit !== headingStyle) {
        unresolvedEntries.push(unresolved(ctx, location, 'conflicting_style', ['style']));
        return;
      }
      const style = explicit ?? headingStyle ?? undefined;
      candidates.push({ids, ...(style ? {style} : {}), block: location, page, postId: post.postId, author: post.author});
    };
    const visit = (node: HtmlNode) => {
      for (const child of elementChildren(node)) {
        if (isIgnoredNode(child)) {
          if (containsMarkup(child, true)) counters.ignored++;
          continue;
        }
        if (/^h[1-6]$/.test(child.tag)) { heading.value = cleanText(textContent(child)) || null; continue; }
        const tokens = classTokens(child);
        if ((child.tag === 'ul' || child.tag === 'ol') && (tokens.includes('cores') || tokens.includes('core-list'))) {
          for (const item of elementChildren(child).filter(entry => entry.tag === 'li')) processGroup(item, child);
          continue;
        }
        if (tokens.includes('core') || child.attrs['data-core'] !== undefined) { processGroup(child, undefined); continue; }
        visit(child);
      }
    };
    if (post.body) visit(post.body);
    const groups = new Map<string, CoreCandidate[]>();
    for (const candidate of candidates) {
      const key = candidate.ids.join('|');
      groups.set(key, [...(groups.get(key) ?? []), candidate]);
    }
    for (const group of groups.values()) {
      const labels = new Set(group.map(candidate => candidate.style ?? 'none'));
      if (labels.size > 1) {
        for (const candidate of group) {
          unresolvedEntries.push(unresolved({source, page, postId: candidate.postId, author: candidate.author},
            candidate.block, 'conflicting_style', ['style']));
        }
        continue;
      }
      const [first, ...rest] = group;
      if (!first) continue;
      records.push(coreRecord(source, first.page, first.postId, first.author, first.ids, first.style));
      counters.duplicate += rest.length;
    }
  }
}

function extractRolePage(source: ForumSourceThread, page: CapturedPage, parsed: ReturnType<typeof parseForumPage>,
  records: ForumRecord[], unresolvedEntries: UnresolvedEntry[], counters: {ignored: number; duplicate: number}) {
  for (const post of parsed.posts) {
    const heading = {value: null as string | null};
    const candidates: RoleCandidate[] = [];
    let blockIndex = 0;
    const processEntry = (entry: HtmlNode) => {
      const ctx: PageContext = {source, page, postId: post.postId, author: post.author};
      const rawText = cleanText(textContent(entry));
      if (rawText.includes('?') || linkOnly(entry)) { blockIndex++; counters.ignored++; return; }
      const atoms = extractAtoms(entry, 'role');
      if (!atoms.length) { blockIndex++; counters.ignored++; return; }
      for (const atom of atoms) {
        const location = blockLocation(page.page, post.postId, ++blockIndex);
        const headingValue = heading.value;
        if (!headingValue) { counters.ignored++; continue; }
        if (!Object.hasOwn(source.headings, headingValue)) {
          unresolvedEntries.push(unresolved(ctx, location, 'unknown_heading', ['roleId']));
          continue;
        }
        const roleId = source.headings[headingValue];
        if (typeof roleId !== 'string' || !roleId) {
          unresolvedEntries.push(unresolved(ctx, location, 'unknown_heading', ['roleId']));
          continue;
        }
        if (post.postId === null || post.author === null) {
          const missing = [...(post.postId === null ? ['postId'] : []), ...(post.author === null ? ['author'] : [])];
          unresolvedEntries.push(unresolved(ctx, location, 'missing_attribution', missing));
          continue;
        }
        const item = resolveAtom(atom, source.aliases, 'speciesId');
        if (!item.ok) { unresolvedEntries.push(unresolved(ctx, location, item.reason, item.missing)); continue; }
        candidates.push({speciesId: item.id, roleId, roleLabel: headingValue, block: location, page, postId: post.postId, author: post.author});
      }
    };
    const visit = (node: HtmlNode) => {
      for (const child of elementChildren(node)) {
        if (isIgnoredNode(child)) {
          if (containsMarkup(child, false)) counters.ignored++;
          continue;
        }
        if (/^h[1-6]$/.test(child.tag)) { heading.value = cleanText(textContent(child)) || null; continue; }
        const tokens = classTokens(child);
        if (child.tag === 'ul' || child.tag === 'ol' || tokens.includes('roles') || tokens.includes('role-list')) {
          const lists = elementChildren(child).filter(entry => entry.tag === 'li');
          const entries = lists.length ? lists : elementChildren(child);
          if (!heading.value) {
            counters.ignored += entries.length || 1;
            continue;
          }
          for (const entry of entries) if (!isIgnoredNode(entry)) processEntry(entry);
          continue;
        }
        if (tokens.includes('role-entry')) { processEntry(child); continue; }
        visit(child);
      }
    };
    if (post.body) visit(post.body);
    const groups = new Map<string, RoleCandidate[]>();
    for (const candidate of candidates) {
      const key = `${candidate.speciesId}|${candidate.roleId}`;
      groups.set(key, [...(groups.get(key) ?? []), candidate]);
    }
    for (const group of groups.values()) {
      const labels = new Set(group.map(candidate => candidate.roleLabel));
      if (labels.size > 1) {
        for (const candidate of group) {
          unresolvedEntries.push(unresolved({source, page, postId: candidate.postId, author: candidate.author},
            candidate.block, 'conflicting_role_label', ['roleLabel']));
        }
        continue;
      }
      const [first, ...rest] = group;
      if (!first) continue;
      records.push(roleRecord(source, first.page, first.postId, first.author, first.speciesId, first.roleId, first.roleLabel));
      counters.duplicate += rest.length;
    }
  }
}

export function extractThread(source: ForumSourceThread, pages: CapturedPage[]): ThreadExtraction {
  const sorted = [...pages].sort((a, b) => a.page - b.page);
  const records: ForumRecord[] = [];
  const unresolvedEntries: UnresolvedEntry[] = [];
  const counters = {ignored: 0, duplicate: 0};
  for (const page of sorted) {
    const parsed = parseForumPage(page.html, {threadId: source.threadId, page: page.page});
    if (source.kind === 'core') extractCorePage(source, page, parsed, records, unresolvedEntries, counters);
    else extractRolePage(source, page, parsed, records, unresolvedEntries, counters);
  }
  const blockNumber = (block: string) => Number(/block-(\d+)$/.exec(block)?.[1] ?? 0);
  const unresolvedSorted = [...unresolvedEntries].sort((a, b) =>
    a.page - b.page || compare(a.postId ?? '', b.postId ?? '') || blockNumber(a.block) - blockNumber(b.block) ||
    compare(a.block, b.block) || compare(a.reason, b.reason));
  const report: ThreadReport = {format: source.format, kind: source.kind, threadId: source.threadId, threadUrl: source.threadUrl,
    pages: sorted.length,
    counts: {accepted: records.length, ignored: counters.ignored, duplicate: counters.duplicate, unresolved: unresolvedSorted.length},
    unresolved: unresolvedSorted};
  return {records, report};
}
