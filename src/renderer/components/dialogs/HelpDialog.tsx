import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { SHORTCUTS } from '../../../shared';

interface Props {
  open: boolean;
  onClose: () => void;
}

export default function HelpDialog({ open, onClose }: Props) {
  const closeButton = useRef<HTMLButtonElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    closeButton.current?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeRef.current();
      }
    };
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('keydown', key, true);
      previous?.focus();
    };
  }, [open]);

  if (!open) return null;
  const categories = [...new Set(SHORTCUTS.map((shortcut) => shortcut.category))];
  const mac = navigator.platform.includes('Mac');
  return (
    <div className="dialog-backdrop" role="presentation">
      <div
        className="dialog help-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-title"
        data-testid="help-dialog"
      >
        <div className="dialog-header">
          <h2 id="help-title" className="dialog-title">
            Help
          </h2>
          <button
            ref={closeButton}
            type="button"
            className="icon-button"
            title="Close help"
            aria-label="Close help"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>
        <div className="dialog-body">
          <h3>Keyboard shortcuts</h3>
          <div className="help-shortcuts">
            {categories.map((category) => (
              <section key={category} className="help-shortcut-group">
                <h4>{category}</h4>
                <dl>
                  {SHORTCUTS.filter((shortcut) => shortcut.category === category).map(
                    (shortcut) => (
                      <div key={shortcut.id}>
                        <dt>{shortcut.label}</dt>
                        <dd>
                          <kbd>{mac ? shortcut.macKeys : shortcut.keys}</kbd>
                        </dd>
                      </div>
                    ),
                  )}
                </dl>
              </section>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
