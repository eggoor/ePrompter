import type { EditorState, Range } from '@codemirror/state';
import { syntaxTree } from '@codemirror/language';
import { Decoration, type DecorationSet } from '@codemirror/view';

const hiddenMarker = Decoration.replace({});

export function buildLiveDecorations(state: EditorState): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  const selections = state.selection.ranges;
  const isEditingLine = (from: number) => {
    const line = state.doc.lineAt(from);
    return selections.some((selection) => selection.from <= line.to && selection.to >= line.from);
  };

  syntaxTree(state).iterate({
    enter(node) {
      const heading = /^ATXHeading([1-6])$/.exec(node.name);
      if (heading && !isEditingLine(node.from)) {
        ranges.push(
          Decoration.line({ class: `cm-live-heading-${heading[1]}` }).range(
            state.doc.lineAt(node.from).from,
          ),
        );
      }
      const isMarker =
        (node.name === 'HeaderMark' && /^ATXHeading[1-6]$/.test(node.node.parent?.name ?? '')) ||
        (node.name === 'EmphasisMark' &&
          ['Emphasis', 'StrongEmphasis'].includes(node.node.parent?.name ?? '')) ||
        (node.name === 'StrikethroughMark' && node.node.parent?.name === 'Strikethrough') ||
        (node.name === 'CodeMark' && node.node.parent?.name === 'InlineCode');
      if (!isMarker || isEditingLine(node.from)) return;
      let to = node.to;
      if (node.name === 'HeaderMark' && state.sliceDoc(to, to + 1) === ' ') to += 1;
      ranges.push(hiddenMarker.range(node.from, to));
    },
  });
  return Decoration.set(ranges, true);
}
