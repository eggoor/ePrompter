import type { EditorState, Range } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';

export function searchRanges(
  state: EditorState,
  query: string,
): Array<{ from: number; to: number }> {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const text = state.doc.toString().toLowerCase();
  const matches: Array<{ from: number; to: number }> = [];
  for (let start = 0; start < text.length;) {
    const from = text.indexOf(needle, start);
    if (from < 0) break;
    matches.push({ from, to: from + needle.length });
    start = from + needle.length;
  }
  return matches;
}

export function markdownSearch(query: string, active: number) {
  const decorations = (state: EditorState): DecorationSet => {
    const ranges: Range<Decoration>[] = searchRanges(state, query).map(({ from, to }, index) =>
      Decoration.mark({ class: index === active ? 'kb-match kb-match-active' : 'kb-match' }).range(
        from,
        to,
      ),
    );
    return Decoration.set(ranges);
  };
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = decorations(view.state);
      }
      update(update: ViewUpdate) {
        if (update.docChanged) this.decorations = decorations(update.state);
      }
    },
    { decorations: (plugin) => plugin.decorations },
  );
}
