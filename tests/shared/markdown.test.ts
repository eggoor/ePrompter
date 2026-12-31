import { describe, expect, it } from 'vitest';
import {
  countDetailMatches,
  isSafeImageUrl,
  isSafeLinkUrl,
  renderMarkdownToSafeHtml,
} from '../../src/shared/markdown';

describe('isSafeLinkUrl', () => {
  it('allows http, https, mailto, anchors, and relative paths', () => {
    expect(isSafeLinkUrl('https://example.com')).toBe(true);
    expect(isSafeLinkUrl('http://example.com/path?q=1')).toBe(true);
    expect(isSafeLinkUrl('mailto:test@example.com')).toBe(true);
    expect(isSafeLinkUrl('#section')).toBe(true);
    expect(isSafeLinkUrl('/docs/page')).toBe(true);
    expect(isSafeLinkUrl('./foo.md')).toBe(true);
    expect(isSafeLinkUrl('../bar')).toBe(true);
    expect(isSafeLinkUrl('foo/bar')).toBe(true);
  });

  it('rejects dangerous or unsupported schemes and protocol-relative URLs', () => {
    expect(isSafeLinkUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeLinkUrl('vbscript:msgbox(1)')).toBe(false);
    expect(isSafeLinkUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeLinkUrl('file:///etc/passwd')).toBe(false);
    expect(isSafeLinkUrl('//evil.example.com')).toBe(false);
    expect(isSafeLinkUrl('   javascript:alert(1)')).toBe(false);
  });

  it('rejects empty and control-char URLs', () => {
    expect(isSafeLinkUrl('')).toBe(false);
    expect(isSafeLinkUrl('   ')).toBe(false);
    expect(isSafeLinkUrl('http://example.com/\u0000x')).toBe(false);
  });
});

describe('isSafeImageUrl', () => {
  it('allows only safe data:image base64 URLs', () => {
    expect(isSafeImageUrl('data:image/png;base64,AAAA')).toBe(true);
    expect(isSafeImageUrl('data:image/jpeg;base64,AAAA')).toBe(true);
    expect(isSafeImageUrl('data:image/jpg;base64,AAAA')).toBe(true);
    expect(isSafeImageUrl('data:image/gif;base64,AAAA')).toBe(true);
    expect(isSafeImageUrl('data:image/webp;base64,AAAA')).toBe(true);
  });

  it('rejects remote and unsafe image URLs', () => {
    expect(isSafeImageUrl('https://example.com/a.png')).toBe(false);
    expect(isSafeImageUrl('http://example.com/a.png')).toBe(false);
    expect(isSafeImageUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeImageUrl('data:image/svg+xml;base64,AAAA')).toBe(false);
    expect(isSafeImageUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeImageUrl('file:///a.png')).toBe(false);
  });
});

describe('renderMarkdownToSafeHtml', () => {
  it('renders basic markdown safely', () => {
    const result = renderMarkdownToSafeHtml('# Hello\n\nThis is **bold**.');
    expect(result.html).toContain('<h1>');
    expect(result.html).toContain('Hello');
    expect(result.html).toContain('<strong>bold</strong>');
    expect(result.matchCount).toBe(0);
    expect(result.blockedImages).toEqual([]);
  });

  it('does not execute or render raw HTML/scripts', () => {
    const result = renderMarkdownToSafeHtml(
      'Hello<script>alert(1)</script>\n\n<div onclick="x()">x</div>',
    );
    expect(result.html).not.toContain('<script');
    expect(result.html).not.toContain('onclick');
    expect(result.html).toContain('Hello');
  });

  it('sanitizes unsafe links and annotates safe external links', () => {
    const md = [
      '[ok](https://example.com)',
      '[mail](mailto:test@example.com)',
      '[bad](javascript:alert(1))',
      '[file](file:///etc/passwd)',
      '[rel](./local.md)',
      '[anchor](#part)',
    ].join('\n\n');
    const result = renderMarkdownToSafeHtml(md);

    expect(result.html).toContain('href="https://example.com"');
    expect(result.html).toContain('data-external-link="true"');
    expect(result.html).toContain('rel="noopener noreferrer"');
    expect(result.html).toContain('href="mailto:test@example.com"');
    expect(result.html).toContain('href="./local.md"');
    expect(result.html).toContain('href="#part"');

    // Unsafe links should not keep dangerous hrefs.
    expect(result.html).not.toContain('javascript:');
    expect(result.html).not.toContain('file:///etc/passwd');
    // The link text should remain.
    expect(result.html).toContain('bad');
    expect(result.html).toContain('file');
  });

  it('blocks remote images by default and never leaks remote src into img src', () => {
    const md = '![remote](https://evil.example.com/image.png)';
    const result = renderMarkdownToSafeHtml(md);
    expect(result.blockedImages).toEqual(['https://evil.example.com/image.png']);
    expect(result.html).toContain('data-image-blocked="true"');
    expect(result.html).toContain('data-blocked-src="https://evil.example.com/image.png"');
    // Must not keep the remote URL as a loadable src.
    expect(result.html).toContain('src=""');
    expect(result.html).not.toMatch(/\ssrc="https?:\/\/evil\.example\.com/);
  });

  it('allows safe data images', () => {
    const md = '![ok](data:image/png;base64,AAAA)';
    const result = renderMarkdownToSafeHtml(md);
    expect(result.blockedImages).toEqual([]);
    expect(result.html).toContain('src="data:image/png;base64,AAAA"');
    expect(result.html).not.toContain('data-image-blocked="true"');
  });

  it('allows remote images only when allowRemoteImages is true', () => {
    const md = '![remote](https://example.com/image.png)';
    const blocked = renderMarkdownToSafeHtml(md, { allowRemoteImages: false });
    expect(blocked.blockedImages).toHaveLength(1);

    const allowed = renderMarkdownToSafeHtml(md, { allowRemoteImages: true });
    expect(allowed.blockedImages).toEqual([]);
    expect(allowed.html).toContain('src="https://example.com/image.png"');
  });

  it('wraps literal case-insensitive matches with mark tags and active index', () => {
    const md = 'Hello world. Hello again.';
    const result = renderMarkdownToSafeHtml(md, { highlightQuery: 'hello', activeMatchIndex: 1 });
    expect(result.matchCount).toBe(2);
    expect(result.html).toContain('<mark');
    expect(result.html).toContain('data-match-index="0"');
    expect(result.html).toContain('data-match-index="1"');
    // active match gets active class
    expect(result.html).toMatch(
      /class="[^"]*kb-match-active[^"]*"[^>]*data-match-index="1"|data-match-index="1"[^>]*class="[^"]*kb-match-active[^"]*"/,
    );
  });

  it('returns zero matches and no marks for empty highlight query', () => {
    const result = renderMarkdownToSafeHtml('Hello world', { highlightQuery: '   ' });
    expect(result.matchCount).toBe(0);
    expect(result.html).not.toContain('<mark');
  });

  it('highlights literal regex-special characters safely', () => {
    const result = renderMarkdownToSafeHtml('a+b and a+b', { highlightQuery: 'a+b' });
    expect(result.matchCount).toBe(2);
    expect(result.html).toContain('data-match-index="0"');
    expect(result.html).toContain('data-match-index="1"');
  });

  it('preserves task list checkboxes as disabled inputs', () => {
    const md = '- [x] done\n- [ ] todo';
    const result = renderMarkdownToSafeHtml(md);
    expect(result.html).toContain('type="checkbox"');
    expect(result.html).toContain('disabled');
    expect(result.html.toLowerCase()).toContain('checked');
  });
});

describe('countDetailMatches', () => {
  it('counts literal case-insensitive occurrences in elaboration content only', () => {
    const detail = {
      name: 'Hello world',
      content: 'hello there, hello!',
      tags: [{ name: 'HELLO' }, { name: 'misc' }],
    };
    expect(countDetailMatches(detail, 'hello')).toBe(2);
  });

  it('returns 0 for empty or whitespace query', () => {
    const detail = { name: 'Hello', content: 'Hello', tags: [{ name: 'Hello' }] };
    expect(countDetailMatches(detail, '')).toBe(0);
    expect(countDetailMatches(detail, '   ')).toBe(0);
  });

  it('treats regex special chars literally', () => {
    const detail = { name: 'a+b', content: 'a+b a+b', tags: [{ name: 'a+b' }] };
    expect(countDetailMatches(detail, 'a+b')).toBe(2);
  });
});
