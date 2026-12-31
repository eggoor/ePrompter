import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { buildLiveDecorations } from '../../src/renderer/components/markdownLiveDecorations';
import { countDetailMatches, renderMarkdownToSafeHtml } from '../../src/shared';

describe('Markdown live editor state', () => {
  it('hides parsed markers only on lines outside the selection', () => {
    const source =
      '# Heading\n\n**bold** and `code` and ~~gone~~\n\n```\n*literal*\n```\nEditing *here*';
    const state = EditorState.create({
      doc: source,
      selection: { anchor: source.length },
      extensions: [markdown({ base: markdownLanguage })],
    });
    const decorations = buildLiveDecorations(state);
    const hidden: string[] = [];
    const cursor = decorations.iter();
    while (cursor.value) {
      if (cursor.from < cursor.to) hidden.push(state.sliceDoc(cursor.from, cursor.to));
      cursor.next();
    }
    expect(hidden).toEqual(['# ', '**', '**', '`', '`', '~~', '~~']);
    expect(state.doc.toString()).toBe(source);
  });

  it('reveals markers on the current line and preserves literal punctuation', () => {
    const source = '**editing**\n\nplain # text and unmatched **';
    const state = EditorState.create({ doc: source, extensions: [markdown()] });
    const cursor = buildLiveDecorations(state).iter();
    expect(cursor.value).toBeNull();
  });

  it('preserves exact Markdown source in the CodeMirror document', () => {
    const markdown = '# Heading\n\n**bold** and *italic*\n\n- [ ] task\n';
    const state = EditorState.create({ doc: markdown });
    expect(state.doc.toString()).toBe(markdown);
  });

  it('renders GFM and search highlights without changing the source', () => {
    const markdown = '# Hook\n\nUse **useEffect** and useEffect.';
    const rendered = renderMarkdownToSafeHtml(markdown, {
      highlightQuery: 'useEffect',
      activeMatchIndex: 1,
    });
    expect(rendered.matchCount).toBe(2);
    expect(rendered.html).toContain('<mark');
    expect(rendered.html).toContain('kb-match-active');
    expect(markdown).toBe('# Hook\n\nUse **useEffect** and useEffect.');
  });

  it('counts elaboration content matches without chapter names or tags', () => {
    const detail = {
      name: 'Effect',
      content: 'useEffect useEffect',
      tags: [{ name: 'Effect' }],
    };
    expect(countDetailMatches(detail, 'effect')).toBe(2);
  });
});
