import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkRehype from 'remark-rehype';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import rehypeStringify from 'rehype-stringify';
import type { Options as RehypeSanitizeOptions } from 'rehype-sanitize';

const ALLOWED_LINK_PROTOCOLS = ['http:', 'https:', 'mailto:'];

interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

function hasControlChars(value: string): boolean {
  return /[\x00-\x1F\x7F]/.test(value);
}

export function isSafeLinkUrl(url: string): boolean {
  const trimmed = url.trim();
  if (trimmed.length === 0) return false;
  if (hasControlChars(trimmed)) return false;
  if (trimmed.startsWith('#')) return true;
  // Reject protocol-relative URLs.
  if (trimmed.startsWith('//')) return false;

  // Relative paths without a scheme are allowed.
  const colonIndex = trimmed.indexOf(':');
  const slashIndex = trimmed.indexOf('/');
  const hasScheme =
    colonIndex !== -1 &&
    (slashIndex === -1 || colonIndex < slashIndex) &&
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
  if (!hasScheme) {
    return true;
  }

  try {
    const parsed = new URL(trimmed);
    return ALLOWED_LINK_PROTOCOLS.includes(parsed.protocol);
  } catch {
    return false;
  }
}

export function isSafeImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (trimmed.length === 0) return false;
  if (hasControlChars(trimmed)) return false;
  return /^data:image\/(png|jpeg|jpg|gif|webp);base64,/i.test(trimmed);
}

function isAllowedRemoteImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (trimmed.length === 0) return false;
  if (hasControlChars(trimmed)) return false;
  if (trimmed.startsWith('//')) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function walk(node: HastNode, visitor: (node: HastNode) => void): void {
  visitor(node);
  if (node.children) {
    for (const child of node.children) {
      walk(child, visitor);
    }
  }
}

export interface RenderMarkdownOptions {
  highlightQuery?: string;
  activeMatchIndex?: number;
  allowRemoteImages?: boolean;
}

export interface RenderMarkdownResult {
  html: string;
  matchCount: number;
  blockedImages: string[];
}

function buildSanitizeSchema(): RehypeSanitizeOptions {
  const schema: RehypeSanitizeOptions = { ...defaultSchema };
  const tagNames = new Set([...(schema.tagNames ?? []), 'mark', 'input']);
  schema.tagNames = Array.from(tagNames);

  const attributes = { ...(schema.attributes ?? {}) } as Record<string, unknown[]>;
  const toArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
  attributes.mark = Array.from(
    new Set([...toArray(attributes.mark), 'className', 'dataMatchIndex', 'data-match-index']),
  );
  attributes.a = Array.from(
    new Set([...toArray(attributes.a), 'href', 'rel', 'dataExternalLink', 'data-external-link']),
  );
  attributes.img = Array.from(
    new Set([
      ...toArray(attributes.img),
      'src',
      'alt',
      'title',
      'dataBlockedSrc',
      'data-blocked-src',
      'dataImageBlocked',
      'data-image-blocked',
      'dataExternalImage',
      'data-external-image',
    ]),
  );
  attributes.input = Array.from(
    new Set([...toArray(attributes.input), 'type', 'checked', 'disabled']),
  );
  schema.attributes = attributes as unknown as RehypeSanitizeOptions['attributes'];

  // Ensure protocols remain strict.
  schema.protocols = {
    ...(schema.protocols ?? {}),
    href: ['http', 'https', 'mailto'],
    src: ['http', 'https', 'data'],
  };

  return schema;
}

function sanitizeLinksAndImages(
  tree: HastNode,
  allowRemoteImages: boolean,
  blockedImages: string[],
): void {
  walk(tree, (node) => {
    if (node.type !== 'element' || !node.properties) return;

    if (node.tagName === 'a') {
      const href = node.properties.href;
      if (typeof href === 'string') {
        if (!isSafeLinkUrl(href)) {
          delete node.properties.href;
          delete node.properties.rel;
          delete node.properties['data-external-link'];
        } else {
          const trimmed = href.trim();
          try {
            const parsed = new URL(trimmed);
            if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
              node.properties.rel = 'noopener noreferrer';
              node.properties['data-external-link'] = 'true';
            }
          } catch {
            // Relative/anchor/mailto without URL base parsing issues: keep href, no external attrs.
          }
        }
      }
    } else if (node.tagName === 'img') {
      const src = node.properties.src;
      if (typeof src === 'string') {
        const trimmed = src.trim();
        const allowed =
          isSafeImageUrl(trimmed) || (allowRemoteImages && isAllowedRemoteImageUrl(trimmed));
        if (!allowed) {
          blockedImages.push(src);
          node.properties.src = '';
          node.properties['data-blocked-src'] = src;
          node.properties['data-image-blocked'] = 'true';
          delete node.properties['data-external-image'];
        } else if (trimmed.startsWith('http:') || trimmed.startsWith('https:')) {
          node.properties['data-external-image'] = 'true';
        }
      }
    }
  });
}

function highlightTextNodes(
  node: HastNode,
  query: string,
  lowerQuery: string,
  activeMatchIndex: number | undefined,
  counter: { count: number },
): void {
  if (!node.children) return;

  const nextChildren: HastNode[] = [];

  for (const child of node.children) {
    if (child.type === 'text' && typeof child.value === 'string') {
      const text = child.value;
      const lower = text.toLowerCase();
      let cursor = 0;
      let found = lower.indexOf(lowerQuery, cursor);

      if (found === -1) {
        nextChildren.push(child);
        continue;
      }

      while (found !== -1) {
        if (found > cursor) {
          nextChildren.push({ type: 'text', value: text.slice(cursor, found) });
        }
        const matchText = text.slice(found, found + query.length);
        const matchIndex = counter.count;
        const classNames = ['kb-match'];
        if (matchIndex === activeMatchIndex) {
          classNames.push('kb-match-active');
        }
        nextChildren.push({
          type: 'element',
          tagName: 'mark',
          properties: {
            className: classNames,
            'data-match-index': String(matchIndex),
          },
          children: [{ type: 'text', value: matchText }],
        });
        counter.count += 1;
        cursor = found + query.length;
        found = lower.indexOf(lowerQuery, cursor);
      }

      if (cursor < text.length) {
        nextChildren.push({ type: 'text', value: text.slice(cursor) });
      }
    } else {
      // Skip highlighting inside script/style (should not exist after sanitize, but be safe).
      if (child.type === 'element' && (child.tagName === 'script' || child.tagName === 'style')) {
        nextChildren.push(child);
        continue;
      }
      highlightTextNodes(child, query, lowerQuery, activeMatchIndex, counter);
      nextChildren.push(child);
    }
  }

  node.children = nextChildren;
}

export function renderMarkdownToSafeHtml(
  markdown: string,
  options?: RenderMarkdownOptions,
): RenderMarkdownResult {
  const opts = options ?? {};
  const blockedImages: string[] = [];

  const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkRehype, { allowDangerousHtml: false })
    .use(rehypeSanitize, buildSanitizeSchema())
    .use(rehypeStringify);

  const mdast = processor.parse(markdown);
  const hast = processor.runSync(mdast) as unknown as HastNode;

  sanitizeLinksAndImages(hast, opts.allowRemoteImages ?? false, blockedImages);

  const rawQuery = opts.highlightQuery ?? '';
  const query = rawQuery.trim().length === 0 ? '' : rawQuery;
  const counter = { count: 0 };
  if (query.length > 0) {
    highlightTextNodes(hast, query, query.toLowerCase(), opts.activeMatchIndex, counter);
  }

  const html = String(processor.stringify(hast as never));
  return { html, matchCount: counter.count, blockedImages };
}

export function countDetailMatches(
  detail: { name: string; content: string; tags: Array<{ name: string }> },
  query: string,
): number {
  const trimmed = query.trim();
  if (trimmed.length === 0) return 0;
  const lowerQuery = trimmed.toLowerCase();

  const countInText = (text: string): number => {
    const lowerText = text.toLowerCase();
    let count = 0;
    let index = 0;
    while (true) {
      const found = lowerText.indexOf(lowerQuery, index);
      if (found === -1) break;
      count += 1;
      index = found + trimmed.length;
    }
    return count;
  };

  return countInText(detail.content);
}
