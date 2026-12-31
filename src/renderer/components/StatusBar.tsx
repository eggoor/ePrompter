import { useAppStore } from '../store/useAppStore';

export default function StatusBar() {
  const activeDb = useAppStore((state) => state.activeDb);
  const dirty = useAppStore((state) => state.dirty);
  const detail = useAppStore((state) => state.selectedDetail);
  return (
    <footer className="status-bar" data-testid="status-bar">
      <span>{activeDb ? activeDb.metadata.name : 'No database open'}</span>
      <span className="status-spacer" />
      {dirty ? (
        <span className="dirty-indicator" data-testid="dirty-indicator">
          Unsaved changes
        </span>
      ) : (
        <span data-testid="saved-indicator">Saved</span>
      )}
      {detail && <span>{detail.content.length} chars</span>}
    </footer>
  );
}
