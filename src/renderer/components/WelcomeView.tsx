import type { RecentDatabaseEntry } from '../../shared';

interface Props {
  recents: RecentDatabaseEntry[];
  onCreate: () => void;
  onOpen: () => void;
  onOpenPath: (path: string) => void;
  onRemove: (path: string) => void;
  onReveal: (path: string) => void;
}

export default function WelcomeView({
  recents,
  onCreate,
  onOpen,
  onOpenPath,
  onRemove,
  onReveal,
}: Props) {
  return (
    <main className="welcome-view" data-testid="welcome-view">
      <h1>ePrompter Knowledge Base</h1>
      <p>Open a knowledge base or create a new one.</p>
      <div className="welcome-actions">
        <button
          type="button"
          className="primary-button"
          data-testid="welcome-create"
          onClick={onCreate}
        >
          Create
        </button>
        <button
          type="button"
          className="secondary-button"
          data-testid="welcome-open"
          onClick={onOpen}
        >
          Open
        </button>
      </div>
      {recents.length > 0 && (
        <div className="recent-list" aria-label="Recent databases" data-testid="recent-databases">
          {recents.map((recent) => (
            <div className="recent-row" key={recent.filePath}>
              <button
                type="button"
                className="secondary-button"
                onClick={() => onOpenPath(recent.filePath)}
              >
                {recent.displayName ?? recent.filePath}
              </button>
              {recent.exists === false && <span role="status">Missing file</span>}
              <button
                type="button"
                className="icon-button"
                onClick={() => onReveal(recent.filePath)}
              >
                Reveal
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label="Remove from recent databases"
                onClick={() => onRemove(recent.filePath)}
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
