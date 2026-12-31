import { useState } from 'react';
import type { ExportScope } from '../../../shared';
import { useAppStore } from '../../store/useAppStore';

interface Props {
  open: boolean;
  onClose: () => void;
}

export default function ExportDialog({ open, onClose }: Props) {
  const selected = useAppStore((state) => state.selected);
  const [scope, setScope] = useState<'full' | 'field' | 'chapter'>('full');
  const addToast = useAppStore((state) => state.addToast);
  if (!open) return null;

  const exportArchive = async () => {
    const picked = await window.kbase.archivePickExportPath('eprompter.kbase');
    if (!picked.ok || !picked.data) return;
    let exportScope: ExportScope = { kind: 'full' };
    if (scope === 'field' && selected.fieldUuid)
      exportScope = { kind: 'fields', fieldUuids: [selected.fieldUuid] };
    if (scope === 'chapter' && selected.chapterUuid)
      exportScope = { kind: 'chapters', chapterUuids: [selected.chapterUuid] };
    const result = await window.kbase.archiveExport({
      outputPath: picked.data,
      scope: exportScope,
    });
    if (result.ok) onClose();
    else addToast(result.error.message, 'error');
  };

  return (
    <div className="dialog-backdrop" role="presentation">
      <div
        className="dialog dialog-small"
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-title"
        data-testid="export-dialog"
      >
        <div className="dialog-header">
          <h2 id="export-title" className="dialog-title">
            Export
          </h2>
          <button type="button" className="icon-button" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="dialog-body">
          <label className="form-row">
            Scope
            <select
              value={scope}
              onChange={(event) => setScope(event.target.value as typeof scope)}
            >
              <option value="full">Full database</option>
              <option value="field" disabled={!selected.fieldUuid}>
                Selected field
              </option>
              <option value="chapter" disabled={!selected.chapterUuid}>
                Selected chapter
              </option>
            </select>
          </label>
          <small>Password-protected archives are currently unavailable.</small>
        </div>
        <div className="dialog-footer">
          <button type="button" className="secondary-button" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="primary-button" onClick={() => void exportArchive()}>
            Export
          </button>
        </div>
      </div>
    </div>
  );
}
