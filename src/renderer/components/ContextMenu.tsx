import { useEffect, useRef } from 'react';

export interface ContextMenuPosition {
  x: number;
  y: number;
  kind: 'field' | 'chapter';
  uuid: string;
  name: string;
}

interface Props {
  menu: ContextMenuPosition | null;
  onClose: () => void;
  onRename: (uuid: string, name: string) => void;
  onTags: (kind: 'field' | 'chapter', uuid: string) => void;
  onMoveUp: (kind: 'field' | 'chapter', uuid: string) => void;
  onMoveDown: (kind: 'field' | 'chapter', uuid: string) => void;
  onDelete: (kind: 'field' | 'chapter', uuid: string, name: string) => void;
}

export default function ContextMenu({
  menu,
  onClose,
  onRename,
  onTags,
  onMoveUp,
  onMoveDown,
  onDelete,
}: Props) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) onClose();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', key);
    };
  }, [onClose]);
  if (!menu) return null;
  const run = (action: () => void) => {
    action();
    onClose();
  };
  return (
    <div ref={ref} className="context-menu" role="menu" style={{ left: menu.x, top: menu.y }}>
      <button
        role="menuitem"
        type="button"
        onClick={() => run(() => onRename(menu.uuid, menu.name))}
      >
        Rename
      </button>
      <button role="menuitem" type="button" onClick={() => run(() => onTags(menu.kind, menu.uuid))}>
        Edit Tags
      </button>
      <button
        role="menuitem"
        type="button"
        onClick={() => run(() => onMoveUp(menu.kind, menu.uuid))}
      >
        Move Up
      </button>
      <button
        role="menuitem"
        type="button"
        onClick={() => run(() => onMoveDown(menu.kind, menu.uuid))}
      >
        Move Down
      </button>
      <button
        role="menuitem"
        type="button"
        onClick={() => run(() => onDelete(menu.kind, menu.uuid, menu.name))}
      >
        Delete
      </button>
    </div>
  );
}
