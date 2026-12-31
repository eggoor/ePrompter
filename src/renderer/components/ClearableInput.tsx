import type { InputHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { X } from 'lucide-react';

type ClearProps = { onClear: () => void; wrapperClassName?: string };

export function ClearableInput({
  onClear,
  wrapperClassName = '',
  ...props
}: InputHTMLAttributes<HTMLInputElement> & ClearProps) {
  return (
    <span className={`clearable-input ${wrapperClassName}`}>
      <input {...props} />
      {Boolean(props.value) && !props.disabled && (
        <button
          type="button"
          className="clear-input-button"
          aria-label="Clear input"
          title="Clear input"
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onClear();
          }}
        >
          <X size={13} />
        </button>
      )}
    </span>
  );
}

export function ClearableTextarea({
  onClear,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & ClearProps) {
  return (
    <span className="clearable-input clearable-textarea">
      <textarea {...props} />
      {Boolean(props.value) && !props.disabled && (
        <button
          type="button"
          className="clear-input-button"
          aria-label="Clear input"
          title="Clear input"
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onClear();
          }}
        >
          <X size={13} />
        </button>
      )}
    </span>
  );
}
