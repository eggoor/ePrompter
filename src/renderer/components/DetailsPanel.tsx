import { useEffect, useRef, useState } from 'react';
import { Eye, PencilLine, Code2, ChevronLeft, ChevronRight, Replace, Save } from 'lucide-react';
import { countDetailMatches } from '../../shared';
import type { DetailEntity, EditorMode } from '../../shared';
import { ClearableInput } from './ClearableInput';
import MarkdownPreview from './MarkdownPreview';
import MarkdownEditor from './MarkdownEditor';

interface Props {
  selected: DetailEntity | null;
  draftContent: string;
  dirty: boolean;
  mode: EditorMode;
  filter: string;
  activeMatchIndex: number;
  settingsTheme: 'system' | 'light' | 'dark';
  fontSize: number;
  lineSpacing: number;
  onFilter: (value: string) => void;
  onMode: (mode: EditorMode) => void;
  onDraft: (value: string) => void;
  onSave: () => void;
  onNext: (count: number) => void;
  onPrev: (count: number) => void;
}

const modes = [
  { mode: 'rendered', label: 'Rendered', icon: Eye },
  { mode: 'live', label: 'Live', icon: PencilLine },
  { mode: 'raw', label: 'Raw', icon: Code2 },
] as const;

export default function DetailsPanel(props: Props) {
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [replacement, setReplacement] = useState('');
  const panel = useRef<HTMLElement>(null);
  const searchArea = useRef<HTMLDivElement>(null);
  const replacementArea = useRef<HTMLDivElement>(null);
  const focusReplacement = useRef(false);
  const matchCount = props.selected
    ? countDetailMatches({ ...props.selected, content: props.draftContent }, props.filter)
    : 0;
  const index = matchCount ? ((props.activeMatchIndex % matchCount) + matchCount) % matchCount : 0;

  useEffect(() => {
    if (props.selected && props.mode !== 'rendered') {
      panel.current?.querySelector<HTMLElement>('.cm-content')?.focus({ preventScroll: true });
    }
  }, [props.selected?.uuid, props.mode]);

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (
        !props.selected ||
        !(event.ctrlKey || event.metaKey) ||
        event.altKey ||
        event.shiftKey ||
        document.querySelector('[data-testid="help-dialog"]')
      )
        return;
      if (event.key.toLowerCase() === 'h') {
        event.preventDefault();
        focusReplacement.current = true;
        if (props.mode === 'rendered') props.onMode('live');
        setReplaceOpen(true);
        const input = replacementArea.current?.querySelector('input');
        if (input) {
          input.focus();
          focusReplacement.current = false;
        }
        return;
      }
      if (event.key.toLowerCase() !== 'f') return;
      event.preventDefault();
      const input = searchArea.current?.querySelector('input');
      input?.focus();
      input?.select();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [props.selected, props.mode, props.onMode]);

  useEffect(() => {
    if (replaceOpen && props.mode !== 'rendered' && focusReplacement.current) {
      replacementArea.current?.querySelector('input')?.focus();
      focusReplacement.current = false;
    }
  }, [replaceOpen, props.mode]);

  const replaceCurrent = () => {
    const query = props.filter.trim().toLowerCase();
    if (!query || !matchCount) return;
    const source = props.draftContent.toLowerCase();
    let start = 0;
    for (let i = 0; i <= index; i++) {
      const found = source.indexOf(query, start);
      if (found < 0) return;
      if (i === index) {
        props.onDraft(
          props.draftContent.slice(0, found) +
            replacement +
            props.draftContent.slice(found + query.length),
        );
        return;
      }
      start = found + query.length;
    }
  };

  return (
    <section
      ref={panel}
      className="panel details-panel"
      aria-label="Elaboration panel"
      data-testid="elaboration-panel"
      tabIndex={-1}
      id="elaboration-panel"
    >
      <div className="details-tools" ref={searchArea} role="toolbar" aria-label="Elaboration tools">
        <div className="mode-switch" role="group" aria-label="Editor mode">
          {modes.map(({ mode, label, icon: Icon }) => (
            <button
              key={mode}
              type="button"
              className={`mode-button ${props.mode === mode ? 'active' : ''}`}
              data-testid={`mode-${mode}`}
              aria-label={label}
              title={`${label} mode`}
              aria-pressed={props.mode === mode}
              onClick={() => props.onMode(mode)}
            >
              <Icon size={16} />
            </button>
          ))}
        </div>
        {props.selected && (
          <>
            <ClearableInput
              className="detail-filter"
              aria-label="Find in elaboration"
              data-testid="detail-filter"
              value={props.filter}
              onChange={(event) => props.onFilter(event.target.value)}
              onClear={() => props.onFilter('')}
              placeholder="Search elaboration..."
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  if (event.shiftKey) props.onPrev(matchCount);
                  else props.onNext(matchCount);
                }
              }}
            />
            <span className="match-count" data-testid="match-count">
              {matchCount ? `${index + 1} / ${matchCount}` : '0 / 0'}
            </span>
            <button
              type="button"
              className="icon-button"
              aria-label="Previous match"
              title="Previous match (Shift+Enter)"
              disabled={!matchCount}
              onClick={() => props.onPrev(matchCount)}
            >
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label="Next match"
              title="Next match (Enter)"
              disabled={!matchCount}
              onClick={() => props.onNext(matchCount)}
            >
              <ChevronRight size={16} />
            </button>
            {props.mode !== 'rendered' && (
              <button
                type="button"
                className={`icon-button ${replaceOpen ? 'active' : ''}`}
                aria-label="Replace"
                title="Replace match"
                aria-pressed={replaceOpen}
                onClick={() => setReplaceOpen(!replaceOpen)}
              >
                <Replace size={16} />
              </button>
            )}
            <button
              type="button"
              className="icon-button"
              aria-label="Save elaboration"
              title="Save elaboration (Ctrl+S)"
              data-testid="save-detail"
              disabled={!props.dirty}
              onClick={props.onSave}
            >
              <Save size={16} />
            </button>
          </>
        )}
      </div>
      {props.selected && replaceOpen && props.mode !== 'rendered' && (
        <div className="replace-tools" ref={replacementArea}>
          <ClearableInput
            aria-label="Replacement text"
            placeholder="Replacement text..."
            value={replacement}
            onChange={(event) => setReplacement(event.target.value)}
            onClear={() => setReplacement('')}
          />
          <button
            type="button"
            className="icon-button"
            title="Replace current match"
            aria-label="Replace current match"
            disabled={!matchCount}
            onClick={replaceCurrent}
          >
            <Replace size={16} />
          </button>
        </div>
      )}
      {props.selected ? (
        <div className="details-content">
          {props.mode === 'rendered' ? (
            <MarkdownPreview
              detail={props.selected}
              content={props.draftContent}
              highlightQuery={props.filter}
              activeMatchIndex={index}
            />
          ) : (
            <MarkdownEditor
              key={props.selected.uuid}
              value={props.draftContent}
              mode={props.mode}
              theme={props.settingsTheme}
              fontSize={props.fontSize}
              lineSpacing={props.lineSpacing}
              onChange={props.onDraft}
              onSave={props.onSave}
              findQuery={props.filter}
              activeMatchIndex={index}
              onNext={() => props.onNext(matchCount)}
              onPrev={() => props.onPrev(matchCount)}
            />
          )}
        </div>
      ) : (
        <div className="empty-state">Select a chapter to edit its elaboration</div>
      )}
    </section>
  );
}
