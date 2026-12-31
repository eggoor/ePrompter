import { useAppStore } from '../../store/useAppStore';

interface Props {
  open: boolean;
  onClose: () => void;
}

export default function SettingsDialog({ open, onClose }: Props) {
  const settings = useAppStore((state) => state.settings);
  const setSettings = useAppStore((state) => state.setSettings);
  if (!open) return null;
  const patch = (partial: Partial<typeof settings>) => void setSettings(partial);
  const browseDirectory = async (key: 'backupDirectory' | 'defaultDatabaseDirectory') => {
    const result = await window.kbase.dbPickDirectory();
    if (result.ok && result.data) patch({ [key]: result.data });
  };
  return (
    <div className="dialog-backdrop" role="presentation">
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        data-testid="settings-dialog"
      >
        <div className="dialog-header">
          <h2 id="settings-title" className="dialog-title">
            Settings
          </h2>
          <button type="button" className="icon-button" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="dialog-body">
          <label className="form-row">
            Theme
            <select
              value={settings.theme}
              onChange={(event) => patch({ theme: event.target.value as typeof settings.theme })}
            >
              <option value="system">System</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>
          <label className="form-row">
            Editor font size
            <input
              type="number"
              min="10"
              max="24"
              value={settings.editorFontSize}
              onChange={(event) => patch({ editorFontSize: Number(event.target.value) })}
            />
          </label>
          <label className="form-row">
            Line spacing
            <input
              type="number"
              min="1"
              max="2.5"
              step="0.1"
              value={settings.editorLineSpacing}
              onChange={(event) => patch({ editorLineSpacing: Number(event.target.value) })}
            />
          </label>
          <label className="form-row">
            Default editor mode
            <select
              value={settings.defaultEditorMode}
              onChange={(event) =>
                patch({
                  defaultEditorMode: event.target.value as typeof settings.defaultEditorMode,
                })
              }
            >
              <option value="rendered">Rendered</option>
              <option value="live">Live</option>
              <option value="raw">Raw</option>
            </select>
          </label>
          <label>
            <input
              type="checkbox"
              checked={settings.autoSaveEnabled}
              onChange={(event) => patch({ autoSaveEnabled: event.target.checked })}
            />{' '}
            Autosave
          </label>
          <label className="form-row">
            Autosave delay (ms)
            <input
              type="number"
              min="100"
              value={settings.autoSaveDelayMs}
              onChange={(event) => patch({ autoSaveDelayMs: Number(event.target.value) })}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={settings.autoBackupEnabled}
              onChange={(event) => patch({ autoBackupEnabled: event.target.checked })}
            />{' '}
            Auto backup
          </label>
          <label className="form-row">
            Backup retention
            <input
              type="number"
              min="1"
              value={settings.backupRetentionCount}
              onChange={(event) => patch({ backupRetentionCount: Number(event.target.value) })}
            />
          </label>
          <label className="form-row">
            Backup directory
            <ClearableInput
              value={settings.backupDirectory}
              onChange={(event) => patch({ backupDirectory: event.target.value })}
              onClear={() => patch({ backupDirectory: '' })}
            />
          </label>
          <button
            type="button"
            className="secondary-button"
            onClick={() => void browseDirectory('backupDirectory')}
          >
            Browse backup directory
          </button>
          <label className="form-row">
            Default database directory
            <ClearableInput
              value={settings.defaultDatabaseDirectory}
              onChange={(event) => patch({ defaultDatabaseDirectory: event.target.value })}
              onClear={() => patch({ defaultDatabaseDirectory: '' })}
            />
          </label>
          <button
            type="button"
            className="secondary-button"
            onClick={() => void browseDirectory('defaultDatabaseDirectory')}
          >
            Browse database directory
          </button>
          <label>
            <input
              type="checkbox"
              checked={settings.confirmDeletes}
              onChange={(event) => patch({ confirmDeletes: event.target.checked })}
            />{' '}
            Confirm deletes
          </label>
        </div>
      </div>
    </div>
  );
}
import { ClearableInput } from '../ClearableInput';
