import { useEffect, useEffectEvent, useState } from 'react';

export type Loaded<T> =
  | { status: 'loading' }
  | { status: 'ready'; data: T }
  | { status: 'error'; error: Error };

/** Loads again whenever `key` changes or `retry` is called; a stale answer is dropped. */
export function useLoad<T>(key: string, load: (signal: AbortSignal) => Promise<T>) {
  const [attempt, setAttempt] = useState(0);
  const request = `${attempt}:${key}`;
  const [settled, setSettled] = useState<{ request: string; value: Loaded<T> } | null>(null);
  const run = useEffectEvent(load);

  useEffect(() => {
    const controller = new AbortController();
    const settle = (value: Loaded<T>) => {
      if (!controller.signal.aborted) setSettled({ request, value });
    };
    run(controller.signal).then(
      (data) => settle({ status: 'ready', data }),
      (error: Error) => settle({ status: 'error', error }),
    );
    return () => controller.abort();
  }, [request]);

  const state: Loaded<T> = settled?.request === request ? settled.value : { status: 'loading' };
  return { state, retry: () => setAttempt((n) => n + 1) };
}

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="notice notice--error">
      <p>{message}</p>
      <button type="button" className="button" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}
