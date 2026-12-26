import { useEffect, useEffectEvent, useId, useRef, type ReactNode, type RefObject } from 'react';

/**
 * A modal that is open while mounted. Focus starts on the element marked `data-autofocus` and, on
 * close, goes back to what opened it, or to `fallbackFocus` when that control is gone or disabled.
 */
export function Dialog({
  title,
  describedBy,
  fallbackFocus,
  onDismiss,
  children,
}: {
  title: string;
  describedBy?: string;
  fallbackFocus: RefObject<HTMLElement | null>;
  onDismiss: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const fallback = useEffectEvent(() => fallbackFocus.current);

  useEffect(() => {
    const dialog = ref.current!;
    const opener = document.activeElement as HTMLButtonElement | null;
    dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    return () => {
      dialog.close();
      if (opener?.isConnected && !opener.disabled) opener.focus();
      else fallback()?.focus();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className="mkt-dialog"
      aria-labelledby={titleId}
      aria-describedby={describedBy}
      onCancel={(event) => {
        event.preventDefault();
        onDismiss();
      }}
      // A browser may close the dialog without a cancelable event.
      onClose={(event) => {
        if (!event.currentTarget.open) onDismiss();
      }}
    >
      <h3 id={titleId}>{title}</h3>
      {children}
    </dialog>
  );
}
