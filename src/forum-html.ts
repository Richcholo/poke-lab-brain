export type HtmlNode = {tag: string; attrs: Record<string, string>; children: (HtmlNode | string)[]};

const voidTags = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const entities: Record<string, string> = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' '};
const decode = (text: string) => text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (raw, value: string) => {
  if (value[0] === '#') {
    const code = value[1]?.toLowerCase() === 'x' ? parseInt(value.slice(2), 16) : parseInt(value.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : raw;
  }
  return entities[value.toLowerCase()] ?? raw;
});

function attributes(source: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const pattern = /([a-zA-Z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  for (const match of source.matchAll(pattern)) {
    const key = match[1]!.toLowerCase();
    if (!Object.hasOwn(attrs, key)) attrs[key] = decode(match[2] ?? match[3] ?? match[4] ?? '');
  }
  return attrs;
}

export function parseHtml(input: string): HtmlNode {
  const root: HtmlNode = {tag: '#document', attrs: {}, children: []};
  const stack: HtmlNode[] = [root];
  const pattern = /<!--[\s\S]*?-->|<![^>]*>|<\/([a-zA-Z][\w:-]*)\s*>|<([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|([^<]+)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(input))) {
    const [raw, closing, opening, attrsSource, text] = match;
    if (closing) {
      const tag = closing.toLowerCase();
      const index = stack.findLastIndex(node => node.tag === tag);
      if (index > 0) stack.length = index;
      continue;
    }
    if (opening) {
      const tag = opening.toLowerCase();
      const selfClosing = attrsSource?.trim().endsWith('/') ?? false;
      const node: HtmlNode = {tag, attrs: attributes((attrsSource ?? '').replace(/\/\s*$/, '')), children: []};
      stack.at(-1)!.children.push(node);
      if (tag === 'script' || tag === 'style') {
        const close = new RegExp(`</${tag}\\s*>`, 'gi');
        close.lastIndex = pattern.lastIndex;
        const end = close.exec(input);
        pattern.lastIndex = end ? end.index + end[0].length : input.length;
        continue;
      }
      if (!voidTags.has(tag) && !selfClosing) {
        stack.push(node);
        if (stack.length > 512) throw new Error('Forum HTML exceeds nesting limit');
      }
      continue;
    }
    if (text) stack.at(-1)!.children.push(decode(text));
    void raw;
  }
  return root;
}

export const classTokens = (node: HtmlNode) => (node.attrs.class ?? '').split(/\s+/).filter(Boolean).map(token => token.toLowerCase());
export const hasClass = (node: HtmlNode, names: string[]) => classTokens(node).some(token => names.includes(token));
export const isIgnoredNode = (node: HtmlNode) => ['blockquote', 'aside', 'script', 'style', 'nav'].includes(node.tag) ||
  classTokens(node).some(token => /quote|signature|reaction|question/i.test(token));
export function textContent(node: HtmlNode | string): string {
  if (typeof node === 'string') return node;
  if (node.tag === 'br') return ' ';
  return node.children.map(textContent).join('');
}
export const cleanText = (value: string) => value.replace(/\s+/g, ' ').trim();
export function elementChildren(node: HtmlNode): HtmlNode[] { return node.children.filter((child): child is HtmlNode => typeof child !== 'string'); }
export function findFirst(node: HtmlNode, predicate: (node: HtmlNode) => boolean, skip?: (node: HtmlNode) => boolean): HtmlNode | undefined {
  for (const child of elementChildren(node)) {
    if (skip?.(child)) continue;
    if (predicate(child)) return child;
    const found = findFirst(child, predicate, skip);
    if (found) return found;
  }
  return undefined;
}
export function findAll(node: HtmlNode, predicate: (node: HtmlNode) => boolean, skip?: (node: HtmlNode) => boolean): HtmlNode[] {
  const found: HtmlNode[] = [];
  const visit = (current: HtmlNode) => {
    for (const child of elementChildren(current)) {
      if (skip?.(child)) continue;
      if (predicate(child)) found.push(child);
      visit(child);
    }
  };
  visit(node);
  return found;
}

export type ParsedPost = {postId: string | null; author: string | null; body: HtmlNode | null};
export type ParsedPage = {threadId: string; page: number; layout: 'fixture' | 'xenforo'; posts: ParsedPost[]};

const isPost = (node: HtmlNode) => hasClass(node, ['forum-post']) || node.attrs['data-post-id'] !== undefined;
const isXenforoPost = (node: HtmlNode) => node.tag === 'article' && hasClass(node, ['message']) &&
  (hasClass(node, ['js-post']) || /^js-post-\d+$/.test(node.attrs.id ?? ''));

function parseXenforoPage(doc: HtmlNode, expected: {threadId: string; page: number}): ParsedPage {
  const canonical = findFirst(doc, node => node.tag === 'link' &&
    (node.attrs.rel ?? '').toLowerCase().split(/\s+/).includes('canonical'));
  const href = canonical?.attrs.href ?? '';
  const match = /^https:\/\/www\.smogon\.com\/forums\/threads\/([a-z0-9][a-z0-9-]*)\.(\d+)\/(?:page-(\d+))?$/.exec(href);
  if (!match) throw new Error(`Unrecognized forum page layout: missing forum-thread container (thread ${expected.threadId}, page ${expected.page})`);
  const threadId = match[2]!;
  if (threadId !== expected.threadId) throw new Error(`Forum page thread identity mismatch: expected ${expected.threadId}, found ${threadId}`);
  const page = match[3] ? Number(match[3]) : 1;
  if (page !== expected.page) throw new Error(`Forum page number mismatch: expected ${expected.page}, found ${page}`);
  const postNodes: HtmlNode[] = [];
  const collect = (node: HtmlNode) => {
    for (const child of elementChildren(node)) {
      if (isXenforoPost(child)) { postNodes.push(child); continue; }
      if (isIgnoredNode(child) && child.tag !== 'nav') continue;
      collect(child);
    }
  };
  collect(doc);
  if (!postNodes.length) throw new Error(`Unrecognized forum page layout: no forum posts (thread ${expected.threadId}, page ${expected.page})`);
  return {threadId, page, layout: 'xenforo', posts: postNodes.map(post => {
    const postId = /^js-post-((?:0|[1-9]\d*))$/.exec(post.attrs.id ?? '')?.[1] ?? null;
    const authorNode = findFirst(post, node => node.tag === 'h4' && hasClass(node, ['message-name']), isIgnoredNode);
    const author = cleanText(authorNode ? textContent(authorNode) : '') || null;
    const body = findFirst(post, node => hasClass(node, ['bbwrapper']), isIgnoredNode);
    if (!body) throw new Error(`Unrecognized forum page layout: post missing bbWrapper (thread ${expected.threadId}, page ${expected.page})`);
    return {postId, author, body};
  })};
}

export function parseForumPage(html: string, expected: {threadId: string; page: number}): ParsedPage {
  const doc = parseHtml(html);
  const container = findFirst(doc, node => hasClass(node, ['forum-thread']) || node.attrs['data-thread-id'] !== undefined);
  if (!container) return parseXenforoPage(doc, expected);
  const threadId = container.attrs['data-thread-id'];
  if (threadId !== expected.threadId) throw new Error(`Forum page thread identity mismatch: expected ${expected.threadId}, found ${threadId ?? 'none'}`);
  const page = container.attrs['data-page'];
  if (page !== String(expected.page)) throw new Error(`Forum page number mismatch: expected ${expected.page}, found ${page ?? 'none'}`);
  const postNodes: HtmlNode[] = [];
  const collect = (node: HtmlNode) => {
    for (const child of elementChildren(node)) {
      if (isIgnoredNode(child)) continue;
      if (isPost(child)) { postNodes.push(child); continue; }
      collect(child);
    }
  };
  collect(container);
  if (!postNodes.length) throw new Error(`Unrecognized forum page layout: no forum posts (thread ${expected.threadId}, page ${expected.page})`);
  return {threadId, page: expected.page, layout: 'fixture', posts: postNodes.map(post => {
    const authorAttr = post.attrs['data-author']?.trim();
    const authorNode = findFirst(post, node => hasClass(node, ['post-author']), isIgnoredNode);
    const author = authorAttr || cleanText(authorNode ? textContent(authorNode) : '') || null;
    const body = findFirst(post, node => hasClass(node, ['post-body']), isIgnoredNode);
    if (!body) throw new Error(`Unrecognized forum page layout: post missing post-body (thread ${expected.threadId}, page ${expected.page})`);
    const postIdValue = post.attrs['data-post-id']?.trim();
    const postId = postIdValue && /^(0|[1-9]\d*)$/.test(postIdValue) ? postIdValue : null;
    return {postId, author, body};
  })};
}

const isPaginationNode = (node: HtmlNode) => hasClass(node, ['pagination', 'pager']) ||
  classTokens(node).some(token => token.startsWith('pagenav'));

export function parsePaginationLinks(html: string): {href: string; rel: string}[] {
  const doc = parseHtml(html);
  const links: {href: string; rel: string}[] = [];
  const visit = (node: HtmlNode, inPagination: boolean) => {
    for (const child of elementChildren(node)) {
      if (isIgnoredNode(child) && child.tag !== 'nav') continue;
      const pagination = inPagination || isPaginationNode(child);
      if (child.tag === 'a') {
        const rel = (child.attrs.rel ?? '').toLowerCase();
        if (pagination || rel.split(/\s+/).includes('next')) links.push({href: child.attrs.href ?? '', rel});
      }
      visit(child, pagination);
    }
  };
  visit(doc, false);
  return links;
}
