import { useEffect, useRef, type MouseEvent, type ReactNode } from 'react';
import type { FieldEntity, ChapterEntity, Tag } from '../../shared';
import TagEditor from './TagEditor';
import { ClearableInput } from './ClearableInput';

interface Props {
  kind: 'field' | 'chapter';
  title: string;
  items: Array<FieldEntity | ChapterEntity>;
  selectedUuid: string | null;
  filter: string;
  allTags: Tag[];
  onFilter: (value: string) => void;
  onSelect: (uuid: string) => void;
  onAdd: () => void;
  onContextMenu: (
    event: MouseEvent,
    kind: 'field' | 'chapter',
    item: FieldEntity | ChapterEntity,
  ) => void;
  onAttach: (kind: 'field' | 'chapter' | 'detail', uuid: string, name: string) => Promise<void>;
  onDetach: (kind: 'field' | 'chapter' | 'detail', uuid: string, tagUuid: string) => Promise<void>;
  onRenameTag: (tagUuid: string, name: string) => Promise<void>;
  headerAction?: ReactNode;
}

export default function EntityPanel({
  kind,
  title,
  items,
  selectedUuid,
  filter,
  allTags,
  onFilter,
  onSelect,
  onAdd,
  onContextMenu,
  onAttach,
  onDetach,
  onRenameTag,
  headerAction,
}: Props) {
  const listRef = useRef<HTMLUListElement>(null);
  const visible = items.filter((item) => {
    const query = filter.trim().toLowerCase();
    if (!query) return true;
    return (
      item.name.toLowerCase().includes(query) ||
      item.tags.some((tag) => tag.name.toLowerCase().includes(query))
    );
  });

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    if (!list.contains(document.activeElement)) return;
    const active = list.querySelector<HTMLElement>('[role="option"][aria-selected="true"]');
    active?.focus();
  }, [selectedUuid, visible.length]);

  const onListKeyDown = (event: React.KeyboardEvent) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const target = event.target as HTMLElement;
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      return;
    if (
      target.closest('.tag-editor') ||
      target.closest('input, textarea, [contenteditable="true"]')
    )
      return;
    event.preventDefault();
    if (visible.length === 0) return;
    const currentIndex = visible.findIndex((item) => item.uuid === selectedUuid);
    const delta = event.key === 'ArrowDown' ? 1 : -1;
    let nextIndex: number;
    if (currentIndex === -1) {
      nextIndex = delta === 1 ? 0 : visible.length - 1;
    } else {
      nextIndex = Math.min(visible.length - 1, Math.max(0, currentIndex + delta));
    }
    const next = visible[nextIndex];
    if (next) onSelect(next.uuid);
  };

  return (
    <section className="panel" aria-label={`${title} panel`} data-testid={`${kind}-panel`}>
      <div className="filter-wrap panel-controls">
        {headerAction}
        <ClearableInput
          className="panel-filter"
          aria-label={`Filter ${title}`}
          data-testid={`${kind}-filter`}
          value={filter}
          onChange={(event) => onFilter(event.target.value)}
          onClear={() => onFilter('')}
          placeholder={`Filter ${title.toLowerCase()}...`}
        />
        <button
          type="button"
          className="icon-button"
          aria-label={`Add ${kind}`}
          title={`Add ${kind}`}
          data-testid={`add-${kind}`}
          onClick={onAdd}
        >
          +
        </button>
      </div>
      <ul
        ref={listRef}
        id={`${kind}-panel-list`}
        className="panel-list"
        role="listbox"
        aria-label={title}
        data-testid={`${kind}-list`}
        tabIndex={0}
        onKeyDown={onListKeyDown}
      >
        {visible.map((item) => (
          <li
            key={item.uuid}
            role="option"
            aria-selected={selectedUuid === item.uuid}
            tabIndex={selectedUuid === item.uuid ? 0 : -1}
            className="entity-option"
            data-entity-uuid={item.uuid}
            onClick={() => onSelect(item.uuid)}
            onContextMenu={(event) => onContextMenu(event, kind, item)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onSelect(item.uuid);
              }
            }}
          >
            <span className="entity-name">{item.name}</span>
            <TagEditor
              tags={item.tags}
              allTags={allTags}
              entityKind={kind}
              entityUuid={item.uuid}
              onAttach={onAttach}
              onDetach={onDetach}
              onRename={onRenameTag}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
