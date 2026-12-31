import { useMemo, useState, type KeyboardEvent } from 'react';
import type { Tag } from '../../shared';
import { ClearableInput } from './ClearableInput';

interface Props {
  tags: Tag[];
  allTags: Tag[];
  entityKind: 'field' | 'chapter' | 'detail';
  entityUuid: string;
  onAttach: (kind: 'field' | 'chapter' | 'detail', uuid: string, name: string) => Promise<void>;
  onDetach: (kind: 'field' | 'chapter' | 'detail', uuid: string, tagUuid: string) => Promise<void>;
  onRename: (tagUuid: string, name: string) => Promise<void>;
}

export default function TagEditor({
  tags,
  allTags,
  entityKind,
  entityUuid,
  onAttach,
  onDetach,
  onRename,
}: Props) {
  const [value, setValue] = useState('');
  const [adding, setAdding] = useState(false);
  const [editingTagUuid, setEditingTagUuid] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  const suggestions = useMemo(() => {
    const current = new Set(tags.map((tag) => tag.normalizedName));
    const query = value.trim().toLowerCase();
    return allTags.filter(
      (tag) =>
        !current.has(tag.normalizedName) && (!query || tag.name.toLowerCase().includes(query)),
    );
  }, [allTags, tags, value]);

  const add = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    void onAttach(entityKind, entityUuid, trimmed);
    setValue('');
    setAdding(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      add(value);
    } else if (event.key === 'Backspace' && value === '' && tags.length > 0) {
      const last = tags[tags.length - 1];
      if (last) void onDetach(entityKind, entityUuid, last.uuid);
    } else if (event.key === 'Escape') {
      setValue('');
      setAdding(false);
    }
  };

  const commitRename = (tag: Tag) => {
    const trimmed = editingName.trim();
    setEditingTagUuid(null);
    if (!trimmed) {
      void onDetach(entityKind, entityUuid, tag.uuid);
      return;
    }
    if (trimmed !== tag.name) void onRename(tag.uuid, trimmed);
  };

  return (
    <div className="tag-editor" aria-label="Tags" onClick={(event) => event.stopPropagation()}>
      {tags.map((tag) => (
        <span key={tag.uuid} className="tag-chip-wrap">
          {editingTagUuid === tag.uuid ? (
            <ClearableInput
              wrapperClassName="tag-clearable"
              className="tag-input tag-rename-input"
              aria-label={`Rename tag ${tag.name}`}
              value={editingName}
              onChange={(event) => setEditingName(event.target.value)}
              onClear={() => setEditingName('')}
              onBlur={() => commitRename(tag)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  commitRename(tag);
                } else if (event.key === 'Escape') {
                  event.preventDefault();
                  setEditingTagUuid(null);
                }
              }}
              autoFocus
            />
          ) : (
            <button
              type="button"
              className="tag-chip"
              title="Rename tag"
              onClick={() => {
                setEditingTagUuid(tag.uuid);
                setEditingName(tag.name);
              }}
            >
              {tag.name}
            </button>
          )}
          <button
            type="button"
            className="tag-remove"
            aria-label={`Remove tag ${tag.name}`}
            onClick={() => void onDetach(entityKind, entityUuid, tag.uuid)}
          >
            ×
          </button>
        </span>
      ))}
      {!adding && (
        <button
          type="button"
          className="tag-add"
          title="Add tag"
          aria-label="Add tag"
          onClick={(event) => {
            event.stopPropagation();
            setAdding(true);
          }}
        >
          +
        </button>
      )}
      {adding && (
        <div
          style={{ position: 'relative' }}
          onClick={(event) => event.stopPropagation()}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) {
              setAdding(false);
              setValue('');
            }
          }}
        >
          <ClearableInput
            wrapperClassName="tag-clearable"
            className="tag-input"
            aria-label="Add tag"
            placeholder="Tag name"
            autoFocus
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onClear={() => setValue('')}
            onKeyDown={onKeyDown}
          />
          {value && suggestions.length > 0 && (
            <div className="tag-autocomplete" role="listbox" aria-label="Tag suggestions">
              {suggestions.slice(0, 8).map((tag) => (
                <button
                  key={tag.uuid}
                  type="button"
                  className="tag-suggestion"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => add(tag.name)}
                >
                  {tag.name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
