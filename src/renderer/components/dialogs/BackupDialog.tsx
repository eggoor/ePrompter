import { useEffect, useState } from 'react';
import type { BackupEntry } from '../../../shared';
import { useAppStore } from '../../store/useAppStore';

interface Props {
  open: boolean;
  onClose: () => void;
}

export default function BackupDialog({ open, onClose }: Props) {
  const initialize = useAppStore((state) => state.initialize);
  const settings = useAppStore((state) => state.settings);
  const requestAction = useAppStore((state) => state.requestAction);
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const refresh = async () => {
    const result = await window.kbase.backupList();
    if (result.ok) setBackups(result.data);
  };
  useEffect(() => {
    if (open) void refresh();
  }, [open]);
  if (!open) return null;
  return (
    <div className="dialog-backdrop" role="presentation">
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="backup-title"
        data-testid="backup-dialog"
      >
        <div className="dialog-header">
          <h2 id="backup-title" className="dialog-title">
            Backups
          </h2>
          <button type="button" className="icon-button" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="dialog-body">
          <span>
            Backup location: {settings.backupDirectory || 'Default application backup directory'}
          </span>
          <button
            type="button"
            className="primary-button"
            onClick={async () => {
              const result = await window.kbase.backupCreate();
              if (result.ok) await refresh();
            }}
          >
            Create backup
          </button>
          <div className="backup-list">
            {backups.map((backup) => (
              <div className="backup-row" key={backup.filePath}>
                <span>
                  <strong>{backup.fileName}</strong>
                  <br />
                  <small>
                    {backup.createdAt} - {backup.sizeBytes} bytes
                  </small>
                </span>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => {
                    if (
                      window.confirm(
                        'Restore this backup? Current database contents will be replaced.',
                      )
                    )
                      requestAction(() => {
                        void window.kbase.backupRestore(backup.filePath).then(async (result) => {
                          if (result.ok) {
                            await initialize();
                            onClose();
                          } else useAppStore.getState().addToast(result.error.message, 'error');
                        });
                      });
                  }}
                >
                  Restore
                </button>
                <button
                  type="button"
                  className="icon-button"
                  onClick={async () => {
                    await window.kbase.backupDelete(backup.filePath);
                    await refresh();
                  }}
                >
                  Delete
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
