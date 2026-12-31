import { useEffect, useMemo, useRef } from 'react';
import { countDetailMatches, renderMarkdownToSafeHtml } from '../../shared';
import type { DetailEntity } from '../../shared';

interface Props {
  detail: DetailEntity | null;
  content: string;
  highlightQuery: string;
  activeMatchIndex: number;
  allowRemoteImages?: boolean;
}

export default function MarkdownPreview({
  detail,
  content,
  highlightQuery,
  activeMatchIndex,
  allowRemoteImages = false,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const rendered = useMemo(
    () =>
      renderMarkdownToSafeHtml(content, {
        highlightQuery,
        activeMatchIndex,
        allowRemoteImages,
      }),
    [content, highlightQuery, activeMatchIndex, allowRemoteImages],
  );
  const count = detail
    ? countDetailMatches({ ...detail, content }, highlightQuery)
    : rendered.matchCount;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const active = container.querySelector<HTMLElement>('.kb-match-active');
    if (active && typeof active.scrollIntoView === 'function') {
      active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, [rendered.html, activeMatchIndex, highlightQuery]);

  return (
    <div className="markdown-preview" ref={containerRef}>
      {rendered.blockedImages.length > 0 && (
        <div className="blocked-image-placeholder" role="note" title="External images are blocked">
          External image blocked; enable remote images in settings or use a data image.
        </div>
      )}
      <div
        className="kb-markdown"
        data-match-count={count}
        onClick={(event) => {
          const target = event.target as HTMLElement;
          const link = target.closest('a[data-external-link="true"]');
          if (link instanceof HTMLAnchorElement) {
            event.preventDefault();
            void window.kbase.shellOpenExternal(link.href);
          }
        }}
        dangerouslySetInnerHTML={{ __html: rendered.html }}
      />
    </div>
  );
}
