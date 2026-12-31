import type { DeleteSummary } from '../../shared';

interface DeleteProps {
  kind: 'field' | 'chapter';
  summary: DeleteSummary | null;
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function DeleteConfirmDialog({ kind, summary, open, onCancel, onConfirm }: DeleteProps) {
  if (!open) return null;
  return (
    <div className="dialog-backdrop" role="presentation">
      <div
        className="dialog dialog-small"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-title"
        data-testid="delete-confirm-dialog"
      >
        <div className="dialog-header">
          <h2 id="delete-title" className="dialog-title">
            Delete {kind}
          </h2>
        </div>
        <div className="dialog-body">
          <strong>{summary?.name ?? 'This item'}</strong>
          <span>
            {summary
              ? kind === 'chapter'
                ? 'Its elaboration will be deleted with the chapter.'
                : `${summary.childChapters} chapters and their elaborations will be deleted.`
              : 'This item and its descendants will be deleted.'}
          </span>
        </div>
        <div className="dialog-footer">
          <button className="secondary-button" type="button" onClick={onCancel}>
            Cancel
          </button>
          <button className="danger-button" type="button" onClick={onConfirm}>
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}

interface UnsavedProps {
  open: boolean;
  onSave: () => void;
  onDiscard: () => void;
  onCancel: () => void;
}

export function UnsavedDialog({ open, onSave, onDiscard, onCancel }: UnsavedProps) {
  if (!open) return null;
  return (
    <div className="dialog-backdrop" role="presentation">
      <div
        className="dialog dialog-small"
        role="dialog"
        aria-modal="true"
        aria-labelledby="unsaved-title"
        data-testid="unsaved-dialog"
      >
        <div className="dialog-header">
          <h2 id="unsaved-title" className="dialog-title">
            Unsaved changes
          </h2>
        </div>
        <div className="dialog-body">
          <span>Save changes before continuing?</span>
        </div>
        <div className="dialog-footer">
          <button className="secondary-button" type="button" onClick={onCancel}>
            Cancel
          </button>
          <button className="secondary-button" type="button" onClick={onDiscard}>
            Discard
          </button>
          <button className="primary-button" type="button" onClick={onSave}>
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
