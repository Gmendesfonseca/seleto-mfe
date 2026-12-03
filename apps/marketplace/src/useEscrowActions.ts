import { useCallback, useEffect, useRef, useState } from 'react';
import { useMarketplace } from './context';
import { ApiError } from './gateway';
import { pollUntil } from './polling';
import { messageOf } from './useRequest';

export type Operation =
  | { kind: 'idle' }
  | { kind: 'working'; action: 'fund' | 'release' }
  | { kind: 'timeout'; action: 'fund' | 'release' }
  | { kind: 'error'; message: string };

const IDLE: Operation = { kind: 'idle' };

const CONFLICTS: Record<string, string> = {
  already_released: 'This escrow was already released.',
  escrow_not_funded: 'The escrow has to be funded before it can be released.',
  gig_not_awarded: 'Accept a bid first: the escrow exists once a bid is accepted.',
  ledger_unavailable: 'The ledger is unavailable. Try again in a moment.',
  psp_unavailable: 'The payment provider is unavailable. Try again in a moment.',
};

/**
 * Fund and release are accepted at once but settle later (payment provider, then ledger), so each
 * one polls for a bounded time and then hands the user a retry instead of waiting forever.
 */
export function useEscrowActions({
  gigId,
  amountCents,
  onSettled,
}: {
  gigId: number;
  amountCents: number;
  onSettled: () => void;
}) {
  const { gateway, polling } = useMarketplace();
  const [operation, setOperation] = useState<Operation>(IDLE);
  const abort = useRef<AbortController | null>(null);
  const releaseBaseline = useRef(0);

  useEffect(() => () => abort.current?.abort(), []);

  const settle = useCallback(
    async (action: 'fund' | 'release', check: () => Promise<boolean>) => {
      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;
      const result = await pollUntil(check, { ...polling, signal: controller.signal });
      if (result === 'aborted') return;
      setOperation(result === 'timeout' ? { kind: 'timeout', action } : IDLE);
      onSettled();
    },
    [polling, onSettled],
  );

  const run = useCallback(
    async (
      action: 'fund' | 'release',
      start: () => Promise<void>,
      check: () => Promise<boolean>,
    ) => {
      setOperation({ kind: 'working', action });
      try {
        await start();
        await settle(action, check);
      } catch (error) {
        const code = error instanceof ApiError ? error.code : null;
        setOperation({ kind: 'error', message: (code && CONFLICTS[code]) || messageOf(error) });
        onSettled();
      }
    },
    [settle, onSettled],
  );

  const fundedInLedger = useCallback(async () => {
    const escrow = await gateway.getEscrow(gigId);
    if (escrow?.status !== 'funded') return false;
    return ((await gateway.getBalances(gigId)).escrow.balanceCents ?? 0) >= amountCents;
  }, [gateway, gigId, amountCents]);

  const releasedInLedger = useCallback(
    async () =>
      ((await gateway.getBalances(gigId)).candidatePayable.balanceCents ?? 0) >=
      releaseBaseline.current + amountCents,
    [gateway, gigId, amountCents],
  );

  return {
    operation,
    fund: () => run('fund', async () => void (await gateway.fundEscrow(gigId)), fundedInLedger),
    release: () =>
      run(
        'release',
        async () => {
          releaseBaseline.current =
            (await gateway.getBalances(gigId)).candidatePayable.balanceCents ?? 0;
          await gateway.releaseEscrow(gigId);
        },
        releasedInLedger,
      ),
    /** After a timeout a release only waits again; a fund is requested again unless the escrow is already funded. */
    retry: (action: 'fund' | 'release') =>
      action === 'fund'
        ? run(
            'fund',
            async () => {
              if ((await gateway.getEscrow(gigId))?.status !== 'funded') {
                await gateway.fundEscrow(gigId);
              }
            },
            fundedInLedger,
          )
        : run('release', async () => {}, releasedInLedger),
  };
}
