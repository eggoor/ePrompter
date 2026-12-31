import { useEffect, useState } from 'react';
import type { RecentDatabaseEntry } from '../../../shared';
import { useAppStore } from '../../store/useAppStore';
import { ClearableInput, ClearableTextarea } from '../ClearableInput';

interface Props {
  open: boolean;
  onClose: () => void;
  createOnly?: boolean;
}

export default function DatabaseDialog({ open, onClose, createOnly = false }: Props) {
  const active = useAppStore((state) => state.activeDb);
  const recents = useAppStore((state) => state.recents);
  const initialize = useAppStore((state) => state.initialize);
  const requestAction = useAppStore((state) => state.requestAction);
  const [name, setName] = useState(active?.metadata.name ?? '');
  const [description, setDescription] = useState(active?.metadata.description ?? '');

  useEffect(() => {
    setName(active?.metadata.name ?? '');
    setDescription(active?.metadata.description ?? '');
  }, [active]);
  if (!open) return null;

  const openSelected = (path: string) => {
    requestAction(() => {
      void (async () => {
        const result = await window.kbase.dbOpenPath(path);
        if (result.ok) {
          await initialize();
          onClose();
        }
      })();
    });
  };
  const createDatabase = async () => {
    const pathResult = await window.kbase.dbPickSavePath(`${name || 'Knowledge Base'}.kbase`);
    if (!pathResult.ok || !pathResult.data) return;
    const result = await window.kbase.dbCreate({
      filePath: pathResult.data,
      name: name || 'Knowledge Base',
      description,
    });
    if (result.ok) {
      await initialize();
      onClose();
    }
  };
  const create = () => requestAction(() => void createDatabase());

  return (
    <div className="dialog-backdrop" role="presentation">
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="database-title"
        data-testid="database-dialog"
      >
        <div className="dialog-header">
          <h2 id="database-title" className="dialog-title">
            {createOnly ? 'Create database' : 'Database'}
          </h2>
          <button type="button" className="icon-button" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="dialog-body">
          <label className="form-row">
            Name
            <ClearableInput
              value={name}
              onChange={(event) => setName(event.target.value)}
              onClear={() => setName('')}
            />
          </label>
          <label className="form-row">
            Description
            <ClearableTextarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              onClear={() => setDescription('')}
            />
          </label>
          {active && !createOnly && (
            <button
              type="button"
              className="primary-button"
              onClick={async () => {
                const result = await window.kbase.dbUpdateMeta({ name, description });
                if (result.ok) {
                  await useAppStore.getState().refreshActive();
                }
              }}
            >
              Save metadata
            </button>
          )}
          <div className="welcome-actions">
            <button type="button" className="primary-button" onClick={create}>
              Create
            </button>
            {!createOnly && (
              <button
                type="button"
                className="secondary-button"
                onClick={() =>
                  requestAction(() => {
                    void (async () => {
                      const result = await window.kbase.dbOpen();
                      if (result.ok && result.data) {
                        await initialize();
                        onClose();
                      }
                    })();
                  })
                }
              >
                Open...
              </button>
            )}
            {!createOnly && (
              <button
                type="button"
                className="secondary-button"
                disabled={!active}
                onClick={() =>
                  requestAction(() => {
                    void (async () => {
                      const result = await window.kbase.dbClose();
                      if (result.ok) {
                        await initialize();
                        onClose();
                      }
                    })();
                  })
                }
              >
                Close database
              </button>
            )}
          </div>
          {!createOnly && (
            <div className="recent-list" aria-label="Recent databases">
              {recents.map((recent: RecentDatabaseEntry) => (
                <div className="recent-row" key={recent.filePath}>
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={recent.exists === false}
                    onClick={() => void openSelected(recent.filePath)}
                  >
                    {recent.displayName ?? recent.filePath}
                  </button>
                  {recent.exists === false && <span>Missing file</span>}
                  <button
                    type="button"
                    className="icon-button"
                    onClick={() => void window.kbase.dbRevealInFolder(recent.filePath)}
                  >
                    Reveal
                  </button>
                  <button
                    type="button"
                    className="icon-button"
                    onClick={async () => {
                      const result = await window.kbase.dbRemoveRecent(recent.filePath);
                      if (result.ok) await initialize();
                    }}
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
