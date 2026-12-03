import { useId, type ReactNode } from 'react';
import { formatBrl } from './money';
import type { RequestState } from './useRequest';

export function Loading({ children }: { children: ReactNode }) {
  return <output className="mkt-message">{children}</output>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="mkt-message">{children}</p>;
}

export function Forbidden({ subject }: { subject: string }) {
  return (
    <div role="alert" className="mkt-message mkt-message--error">
      <h3>You cannot open this {subject}</h3>
      <p>It does not exist, or it belongs to another account.</p>
    </div>
  );
}

export function ErrorMessage({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="mkt-message mkt-message--error">
      <p>{message}</p>
      {onRetry && (
        <button type="button" className="mkt-button" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

export function Resolved<T>({
  state,
  subject,
  loading,
  onRetry,
  children,
}: {
  state: RequestState<T>;
  subject: string;
  loading: string;
  onRetry: () => void;
  children: (data: T) => ReactNode;
}) {
  if (state.status === 'loading') return <Loading>{loading}</Loading>;
  if (state.status === 'forbidden') return <Forbidden subject={subject} />;
  if (state.status === 'error') return <ErrorMessage message={state.message} onRetry={onRetry} />;
  return <>{children(state.data)}</>;
}

export function Field({
  label,
  error,
  hint,
  children,
}: {
  label: string;
  error?: string;
  hint?: string;
  children: (props: {
    id: string;
    'aria-invalid': boolean;
    'aria-describedby'?: string;
  }) => ReactNode;
}) {
  const id = useId();
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ');
  return (
    <div className="mkt-field">
      <label htmlFor={id}>{label}</label>
      {children({
        id,
        'aria-invalid': Boolean(error),
        'aria-describedby': describedBy || undefined,
      })}
      {hint && (
        <p id={`${id}-hint`} className="mkt-hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="mkt-error">
          {error}
        </p>
      )}
    </div>
  );
}

export function Money({ cents }: { cents: number }) {
  return <span className="mkt-money">{formatBrl(cents)}</span>;
}

export function StatusBadge({ status }: { status: string }) {
  return <span className={`mkt-badge mkt-badge--${status}`}>{status}</span>;
}
