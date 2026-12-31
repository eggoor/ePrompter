import { useState } from 'react';
import type { ArchivePreview, ImportPolicy } from '../../../shared';
import { useAppStore } from '../../store/useAppStore';
import { ClearableInput } from '../ClearableInput';

interface Props {
  open: boolean;
  onClose: () => void;
}

export default function ImportDialog({ open, onClose }: Props) {
  const initialize = useAppStore((state) => state.initialize);
  const [archivePath, setArchivePath] = useState('');
  const addToast = useAppStore((state) => state.addToast);
  const requestAction = useAppStore((state) => state.requestAction);
  const [policy, setPolicy] = useState<ImportPolicy>('merge');
  const [preview, setPreview] = useState<ArchivePreview | null>(null);

  if (!open) return null;
  const pick = async () => {
    const picked = await window.kbase.archivePickImportPath();
    if (picked.ok && picked.data) {
      setArchivePath(picked.data);
      setPreview(null);
    }
  };
  const getPreview = async () => {
    if (!archivePath) return;
    const result = await window.kbase.archivePreviewImport({
      archivePath,
      policy,
    });
    if (result.ok) setPreview(result.data);
    else addToast(result.error.message, 'error');
  };
  const apply = async () => {
    if (!archivePath || !preview) return;
    const result = await window.kbase.archiveApplyImport({
      archivePath,
      policy,
    });
    if (result.ok) {
      await initialize();
      onClose();
    } else addToast(result.error.message, 'error');
  };

  return (
    <div className="dialog-backdrop" role="presentation">
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="import-title"
        data-testid="import-dialog"
      >
        <div className="dialog-header">
          <h2 id="import-title" className="dialog-title">
            Import
          </h2>
          <button type="button" className="icon-button" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="dialog-body">
          <div className="welcome-actions">
            <ClearableInput
              aria-label="Import archive path"
              value={archivePath}
              readOnly
              onClear={() => {
                setArchivePath('');
                setPreview(null);
              }}
            />
            <button type="button" className="secondary-button" onClick={() => void pick()}>
              Choose .kbase
            </button>
          </div>
          <small>Password-protected archives are currently unavailable.</small>
          <label className="form-row">
            Policy
            <select
              value={policy}
              onChange={(event) => setPolicy(event.target.value as ImportPolicy)}
            >
              <option value="merge">Merge</option>
              <option value="skip">Skip existing</option>
              <option value="replace">Replace</option>
            </select>
          </label>
          <button
            type="button"
            className="secondary-button"
            disabled={!archivePath}
            onClick={() => void getPreview()}
          >
            Preview import
          </button>
          {preview && (
            <div className="preview-list" aria-label="Import preview">
              <strong>
                {preview.sourceDatabaseName ?? 'Archive'} - {preview.counts.fields} fields,{' '}
                {preview.counts.chapters} chapters, {preview.counts.details} elaborations,{' '}
                {preview.counts.tags} tags
              </strong>
              {preview.items.fields.map((item) => (
                <div className="preview-row" key={item.uuid}>
                  <strong>{item.status}</strong>
                  <span>{item.name}</span>
                  {item.reason && <small>{item.reason}</small>}
                </div>
              ))}
              {preview.items.chapters.map((item) => (
                <div className="preview-row" key={item.uuid}>
                  <strong>{item.status}</strong>
                  <span>{item.name}</span>
                  {item.reason && <small>{item.reason}</small>}
                </div>
              ))}
              {preview.items.details.map((item) => (
                <div className="preview-row" key={item.uuid}>
                  <strong>{item.status}</strong>
                  <span>{item.name}</span>
                  {item.reason && <small>{item.reason}</small>}
                </div>
              ))}
              <span>Potential deletions: {preview.potentialDeletions}</span>
              {preview.conflicts.length > 0 && <span>{preview.conflicts.join('; ')}</span>}
            </div>
          )}
        </div>
        <div className="dialog-footer">
          <button type="button" className="secondary-button" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="primary-button"
            disabled={!preview}
            onClick={() => requestAction(() => void apply())}
          >
            Apply import
          </button>
        </div>
      </div>
    </div>
  );
}
