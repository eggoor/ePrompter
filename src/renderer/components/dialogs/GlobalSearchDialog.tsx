import { useEffect, useState } from 'react';
import type { SearchResult } from '../../../shared';
import { useAppStore } from '../../store/useAppStore';
import { ClearableInput } from '../ClearableInput';

interface Props {
  open: boolean;
  onClose: () => void;
}

export default function GlobalSearchDialog({ open, onClose }: Props) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const setSelection = useAppStore((state) => state.setSelection);
  useEffect(() => {
    if (!open) return;
    const run = async () => {
      if (!query.trim()) {
        setResults([]);
        return;
      }
      const result = await window.kbase.searchGlobal(query);
      if (result.ok) setResults(result.data);
    };
    const timer = window.setTimeout(() => void run(), 200);
    return () => window.clearTimeout(timer);
  }, [query, open]);
  if (!open) return null;
  return (
    <div className="dialog-backdrop" role="presentation">
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="search-title"
        data-testid="global-search-dialog"
      >
        <div className="dialog-header">
          <h2 id="search-title" className="dialog-title">
            Global Search
          </h2>
          <button type="button" className="icon-button" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="dialog-body">
          <ClearableInput
            aria-label="Search query"
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onClear={() => setQuery('')}
          />
          <div className="recent-list">
            {results.map((result) => (
              <button
                type="button"
                className="recent-row"
                key={result.detailUuid}
                onClick={() => {
                  useAppStore.getState().requestAction(() => {
                    void setSelection({
                      fieldUuid: result.fieldUuid,
                      chapterUuid: result.chapterUuid,
                      detailUuid: result.detailUuid,
                    });
                    onClose();
                  });
                }}
              >
                <span>
                  <strong>
                    {result.fieldName} / {result.chapterName}
                  </strong>
                  <br />
                  {result.snippet}
                  <br />
                  <small>{result.matchSources.join(', ')}</small>
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
