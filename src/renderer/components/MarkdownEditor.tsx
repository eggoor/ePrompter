import { useEffect, useRef } from 'react';
import { EditorState, Compartment } from '@codemirror/state';
import {
  EditorView,
  ViewPlugin,
  keymap,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  undo,
  redo,
} from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { lineNumbers, highlightActiveLineGutter, highlightActiveLine } from '@codemirror/view';
import {
  bracketMatching,
  foldGutter,
  syntaxHighlighting,
  HighlightStyle,
  syntaxTree,
} from '@codemirror/language';
import { buildLiveDecorations } from './markdownLiveDecorations';
import { markdownSearch, searchRanges } from './markdownSearch';
import { tags } from '@lezer/highlight';
import type { EditorMode, ThemeMode } from '../../shared';

interface Props {
  value: string;
  mode: Extract<EditorMode, 'live' | 'raw'>;
  theme: ThemeMode;
  fontSize: number;
  lineSpacing: number;
  onChange: (value: string) => void;
  onSave: () => void;
  findQuery: string;
  activeMatchIndex: number;
  onNext: () => void;
  onPrev: () => void;
}

const themeCompartment = new Compartment();
const fontCompartment = new Compartment();
const searchCompartment = new Compartment();

export default function MarkdownEditor({
  value,
  mode,
  theme,
  fontSize,
  lineSpacing,
  onChange,
  onSave,
  findQuery,
  activeMatchIndex,
  onNext,
  onPrev,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const cursorRef = useRef(0);
  const navigationRef = useRef({ onNext, onPrev });
  navigationRef.current = { onNext, onPrev };

  useEffect(() => {
    if (!host.current) return;
    const livePlugin =
      mode === 'live'
        ? [
            ViewPlugin.fromClass(
              class {
                decorations: DecorationSet;
                constructor(view: EditorView) {
                  this.decorations = buildLiveDecorations(view.state);
                }
                update(update: ViewUpdate) {
                  if (
                    update.docChanged ||
                    update.selectionSet ||
                    syntaxTree(update.startState) !== syntaxTree(update.state)
                  )
                    this.decorations = buildLiveDecorations(update.state);
                }
              },
              { decorations: (plugin) => plugin.decorations },
            ),
          ]
        : [];

    const markStyle = HighlightStyle.define([
      { tag: tags.heading, fontWeight: '700', textDecoration: 'none' },
      { tag: tags.strong, fontWeight: '700' },
      { tag: tags.emphasis, fontStyle: 'italic' },
      { tag: tags.strikethrough, textDecoration: 'line-through' },
      { tag: tags.monospace, fontFamily: 'var(--font-mono)' },
      { tag: tags.link, color: 'var(--accent)' },
    ]);

    const state = EditorState.create({
      doc: value,
      selection: { anchor: Math.min(cursorRef.current, value.length) },
      extensions: [
        markdown({ base: markdownLanguage }),
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        history(),
        bracketMatching(),
        foldGutter(),
        searchCompartment.of(markdownSearch(findQuery, activeMatchIndex)),
        ...(mode === 'live' ? [syntaxHighlighting(markStyle)] : []),
        ...livePlugin,
        themeCompartment.of(createTheme(theme, fontSize, lineSpacing)),
        fontCompartment.of([]),
        keymap.of([
          {
            key: 'Mod-s',
            run: () => {
              onSave();
              return true;
            },
          },
          {
            key: 'Mod-b',
            run: (view) => {
              toggleWrap(view, '**', '**');
              return true;
            },
          },
          {
            key: 'Mod-i',
            run: (view) => {
              toggleWrap(view, '*', '*');
              return true;
            },
          },
          {
            key: 'Mod-k',
            run: (view) => {
              toggleWrap(view, '[', '](https://)');
              return true;
            },
          },
          {
            key: 'Mod-`',
            run: (view) => {
              toggleWrap(view, '`', '`');
              return true;
            },
          },
          {
            key: 'F3',
            run: () => {
              navigationRef.current.onNext();
              return true;
            },
          },
          {
            key: 'Shift-F3',
            run: () => {
              navigationRef.current.onPrev();
              return true;
            },
          },
          // CodeMirror binds this key to "delete line", but the app uses it for global search.
          ...defaultKeymap.filter((binding) => binding.key !== 'Shift-Mod-k'),
          ...historyKeymap,
          indentWithTab,
        ]),
        EditorView.updateListener.of((update) => {
          cursorRef.current = update.state.selection.main.head;
          if (update.docChanged) onChange(update.state.doc.toString());
        }),
      ],
    });
    const view = new EditorView({ state, parent: host.current });
    viewRef.current = view;
    return () => view.destroy();
  }, [mode]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    if (view.state.doc.toString() !== value) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } });
    }
  }, [value]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: themeCompartment.reconfigure(createTheme(theme, fontSize, lineSpacing)),
    });
  }, [theme, fontSize, lineSpacing]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const ranges = searchRanges(view.state, findQuery);
    const active = ranges[activeMatchIndex];
    view.dispatch({
      effects: [
        searchCompartment.reconfigure(markdownSearch(findQuery, activeMatchIndex)),
        ...(active ? [EditorView.scrollIntoView(active.from, { y: 'nearest' })] : []),
      ],
    });
  }, [findQuery, activeMatchIndex, mode]);

  return (
    <div className="editor-root" data-testid="markdown-editor">
      <div ref={host} style={{ height: '100%' }} />
    </div>
  );
}

function createTheme(theme: ThemeMode, fontSize: number, lineSpacing: number) {
  const dark = theme === 'dark';
  return EditorView.theme({
    '&': {
      height: '100%',
      backgroundColor: 'var(--panel)',
      color: 'var(--text)',
      fontSize: `${fontSize}px`,
      lineHeight: `${lineSpacing}`,
    },
    '.cm-scroller': { fontFamily: 'var(--font-mono)', overflow: 'auto' },
    '.cm-gutters': {
      backgroundColor: 'var(--panel-strong)',
      color: 'var(--text-faint)',
      border: 'none',
    },
    '.cm-activeLine': { backgroundColor: dark ? '#ffffff08' : '#00000008' },
    '.cm-live-heading-1': { fontSize: '1.8em', fontWeight: '700' },
    '.cm-live-heading-2': { fontSize: '1.5em', fontWeight: '700' },
    '.cm-live-heading-3': { fontSize: '1.3em', fontWeight: '700' },
    '.cm-live-heading-4': { fontSize: '1.15em', fontWeight: '700' },
    '.cm-live-heading-5': { fontSize: '1.05em', fontWeight: '700' },
    '.cm-live-heading-6': { fontWeight: '700' },
  });
}

function toggleWrap(view: EditorView, before: string, after: string) {
  const range = view.state.selection.main;
  const selected = view.state.sliceDoc(range.from, range.to);
  view.dispatch({
    changes: { from: range.from, to: range.to, insert: `${before}${selected}${after}` },
  });
  view.focus();
}
