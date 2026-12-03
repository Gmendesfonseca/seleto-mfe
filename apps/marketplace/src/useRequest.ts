import { useCallback, useEffect, useEffectEvent, useState } from 'react';
import { ApiError } from './gateway';

export type RequestState<T> =
  | { status: 'loading' }
  | { status: 'ready'; data: T }
  | { status: 'forbidden' }
  | { status: 'error'; message: string };

const MESSAGES: Record<string, string> = {
  gig_not_awarded: 'Balances appear once a bid is accepted.',
  ledger_unavailable: 'The ledger could not be reached, so balances are unavailable. Try again.',
};

export function messageOf(error: unknown): string {
  if (error instanceof ApiError) {
    return (
      (error.code && MESSAGES[error.code]) || (error.code ?? `The server answered ${error.status}`)
    );
  }
  return error instanceof Error ? error.message : 'Something went wrong';
}

/**
 * Runs `load` on mount and whenever `deps` change. `reload` runs it again and keeps showing the
 * previous result meanwhile, so a refresh does not unmount what the user is working in.
 */
export function useRequest<T>(load: () => Promise<T>, deps: unknown[]) {
  const [attempt, setAttempt] = useState(0);
  const [settled, setSettled] = useState<{
    deps: string;
    attempt: number;
    state: RequestState<T>;
  } | null>(null);
  const depsKey = JSON.stringify(deps);
  const run = useEffectEvent(load);

  useEffect(() => {
    let cancelled = false;
    run().then(
      (data) =>
        !cancelled && setSettled({ deps: depsKey, attempt, state: { status: 'ready', data } }),
      (error: unknown) => {
        if (cancelled) return;
        const state: RequestState<T> =
          error instanceof ApiError && error.isForbidden
            ? { status: 'forbidden' }
            : { status: 'error', message: messageOf(error) };
        setSettled({ deps: depsKey, attempt, state });
      },
    );
    return () => {
      cancelled = true;
    };
    // depsKey stands in for whatever `load` closes over.
  }, [depsKey, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const state: RequestState<T> = settled?.deps === depsKey ? settled.state : { status: 'loading' };
  return { state, reload };
}
