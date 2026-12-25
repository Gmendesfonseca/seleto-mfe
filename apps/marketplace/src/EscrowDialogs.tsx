import { useId, useState, type FormEvent, type RefObject } from 'react';
import { Field } from './components';
import { Dialog } from './Dialog';
import { useFocusInvalid } from './useFocusInvalid';

const MAX_REASON = 1000;

interface DialogProps {
  fallbackFocus: RefObject<HTMLElement | null>;
  onDismiss: () => void;
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  onConfirm,
  ...dialog
}: DialogProps & {
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
}) {
  const messageId = useId();
  return (
    <Dialog title={title} describedBy={messageId} {...dialog}>
      <p id={messageId}>{message}</p>
      <div className="mkt-actions">
        <button type="button" className="mkt-button" data-autofocus onClick={dialog.onDismiss}>
          Cancel
        </button>
        <button type="button" className="mkt-button mkt-button--primary" onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </Dialog>
  );
}

/** The reason is held by the caller, so it survives closing the dialog or a failed request. */
export function DisputeDialog({
  reason,
  onReason,
  onSubmit,
  ...dialog
}: DialogProps & {
  reason: string;
  onReason: (reason: string) => void;
  onSubmit: (reason: string) => void;
}) {
  const [error, setError] = useState<string>();
  const { formRef, focusFirstInvalid } = useFocusInvalid();

  function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = reason.trim();
    if (!trimmed) {
      setError('Enter a reason for the dispute');
      focusFirstInvalid();
      return;
    }
    onSubmit(trimmed);
  }

  return (
    <Dialog title="Open a dispute" {...dialog}>
      <form ref={formRef} onSubmit={submit} noValidate>
        <Field
          label="Reason for the dispute"
          error={error}
          hint="The other side will see it. The money stays held until one side concedes."
        >
          {(props) => (
            <textarea
              {...props}
              data-autofocus
              rows={4}
              maxLength={MAX_REASON}
              value={reason}
              onChange={(e) => onReason(e.target.value)}
            />
          )}
        </Field>
        <div className="mkt-actions">
          <button type="button" className="mkt-button" onClick={dialog.onDismiss}>
            Cancel
          </button>
          <button type="submit" className="mkt-button mkt-button--primary">
            Send dispute
          </button>
        </div>
      </form>
    </Dialog>
  );
}
