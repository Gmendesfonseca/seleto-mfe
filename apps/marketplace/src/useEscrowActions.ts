import { useCallback, useEffect, useRef, useState } from 'react';
import { useMarketplace } from './context';
import { ApiError } from './gateway';
import { pollUntil } from './polling';
import { messageOf } from './useRequest';

export type Action = 'fund' | 'release' | 'refund' | 'payout' | 'dispute';

export type Operation =
  | { kind: 'idle' }
  | { kind: 'working'; action: Action }
  | { kind: 'timeout'; action: Action }
  | { kind: 'error'; message: string };

const IDLE: Operation = { kind: 'idle' };

const CONFLICTS: Record<string, string> = {
  already_disputed: 'This escrow is already disputed.',
  already_released: 'This escrow was already released.',
  already_refunded: 'This escrow was already refunded.',
  refund_in_progress: 'A refund is already in progress for this escrow.',
  escrow_not_funded: 'The escrow has to be funded first.',
  escrow_not_released: 'The payment has not been released, so there is nothing to pay out yet.',
  gig_not_awarded: 'Accept a bid first: the escrow exists once a bid is accepted.',
  ledger_unavailable: 'The ledger is unavailable. Try again in a moment.',
  psp_unavailable: 'The payment provider is unavailable. Try again in a moment.',
};

function describe(error: unknown): string {
  if (error instanceof ApiError) {
    const reason = error.fields.dispute_reason?.[0];
    if (reason) return `Reason ${reason}`;
    if (error.code && CONFLICTS[error.code]) return CONFLICTS[error.code]!;
  }
  return messageOf(error);
}

/**
 * The money actions are accepted at once but settle later (payment provider, then ledger), so each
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

  useEffect(() => () => abort.current?.abort(), []);

  const run = useCallback(
    async (action: Action, start: () => Promise<unknown>, check: () => Promise<boolean>) => {
      setOperation({ kind: 'working', action });
      try {
        await start();
        abort.current?.abort();
        const controller = new AbortController();
        abort.current = controller;
        const result = await pollUntil(check, { ...polling, signal: controller.signal });
        if (result === 'aborted') return;
        setOperation(result === 'timeout' ? { kind: 'timeout', action } : IDLE);
      } catch (error) {
        setOperation({ kind: 'error', message: describe(error) });
      }
      onSettled();
    },
    [polling, onSettled],
  );

  const funded = useCallback(async () => {
    const status = (await gateway.getEscrow(gigId))?.status;
    if (!status || status === 'pending') return false;
    if (status === 'released' || status === 'refunded') return true;
    return ((await gateway.getBalances(gigId)).escrow.balanceCents ?? 0) >= amountCents;
  }, [gateway, gigId, amountCents]);

  // This gig's own account, because a payout can empty the candidate's account at any moment.
  const released = useCallback(
    async () => (await gateway.getBalances(gigId)).escrow.balanceCents === 0,
    [gateway, gigId],
  );

  const refunded = useCallback(
    async () => (await gateway.getEscrow(gigId))?.status === 'refunded',
    [gateway, gigId],
  );

  const paid = useCallback(
    async () => (await gateway.getEscrow(gigId))?.payoutStatus === 'paid',
    [gateway, gigId],
  );

  const checks = { fund: funded, release: released, refund: refunded, payout: paid };
  const nothing = async () => {};

  return {
    operation,
    fund: () => run('fund', () => gateway.fundEscrow(gigId), funded),
    release: () => run('release', () => gateway.releaseEscrow(gigId), released),
    refund: () => run('refund', () => gateway.refundEscrow(gigId), refunded),
    payout: () => run('payout', () => gateway.payoutEscrow(gigId), paid),
    dispute: (reason: string) =>
      run(
        'dispute',
        () => gateway.disputeEscrow(gigId, reason),
        async () => true,
      ),
    /** After a timeout only the wait starts again, except for a funding that never left `pending`. */
    retry: (action: Exclude<Action, 'dispute'>) =>
      run(
        action,
        action === 'fund'
          ? async () => {
              if ((await gateway.getEscrow(gigId))?.status === 'pending') {
                await gateway.fundEscrow(gigId);
              }
            }
          : nothing,
        checks[action],
      ),
  };
}
