import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, type MarketplaceGateway } from './gateway';
import { balances, bid, escrow, fakeGateway, gig, myBid, renderAt, signInAs } from './test-utils';
import type { Escrow } from './types';

const PAGE = '/marketplace/gigs/7';

/** A gateway whose escrow the test can change, as the API would after an action or a webhook. */
function stateful(initial: Partial<Escrow>, overrides: Partial<MarketplaceGateway> = {}) {
  const state = { current: escrow(initial) };
  const move = (next: Partial<Escrow>) => {
    state.current = { ...state.current, ...next };
    return state.current;
  };
  const gateway = fakeGateway({
    listBids: async () => [bid({ status: 'accepted' })],
    listMyBids: async () => [
      myBid({ status: 'accepted', gig: { id: 7, title: 'Landing page', status: 'awarded' } }),
    ],
    getEscrow: async () => state.current,
    ...overrides,
  });
  return { gateway, move };
}

const region = () => screen.findByRole('region', { name: 'Escrow' });
const click = async (name: string) => userEvent.click(await screen.findByRole('button', { name }));
const dispute: Partial<Escrow> = {
  status: 'disputed',
  disputedBy: 'candidate',
  disputedAt: '2026-03-10T15:00:00Z',
  disputeReason: 'Scope changed',
};

describe('company money screens', () => {
  beforeEach(() => signInAs('company'));

  it('asks for confirmation before releasing, and cancelling releases nothing', async () => {
    const releaseEscrow = vi.fn();
    renderAt(PAGE, stateful({ status: 'funded' }, { releaseEscrow }).gateway);

    await click('Release to candidate');
    const dialog = screen.getByRole('dialog', { name: 'Release the payment?' });
    expect(dialog).toHaveAccessibleDescription(/900,00.*cannot be undone/);
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await userEvent.keyboard('{Enter}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Release to candidate' })).toHaveFocus();
    expect(releaseEscrow).not.toHaveBeenCalled();
  });

  it('closes the dialog on Escape without acting', async () => {
    const releaseEscrow = vi.fn();
    renderAt(PAGE, stateful({ status: 'funded' }, { releaseEscrow }).gateway);

    await click('Release to candidate');
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(releaseEscrow).not.toHaveBeenCalled();
  });

  it('words the release of a disputed escrow as conceding, and settles on the ledger', async () => {
    let drained = false;
    const releaseEscrow = vi.fn(async () => {
      drained = true;
      return move({ status: 'released' });
    });
    const { gateway, move } = stateful(dispute, {
      releaseEscrow,
      getBalances: async () => balances(7, drained ? 0 : 90000, null),
    });
    renderAt(PAGE, gateway);

    const panel = await region();
    expect(panel).toHaveTextContent('Dispute opened by the candidate');
    expect(panel).toHaveTextContent('10 Mar 2026');
    expect(panel).toHaveTextContent('Scope changed');
    expect(panel).toHaveTextContent('no arbiter');
    expect(within(panel).queryByRole('button', { name: 'Open a dispute' })).not.toBeInTheDocument();

    await click('Concede and release to candidate');
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(/concede the dispute/);
    await click('Confirm release');

    await waitFor(() => expect(panel).toHaveTextContent('released to the candidate'));
    expect(releaseEscrow).toHaveBeenCalledOnce();
    expect(screen.queryByText(/taking longer/)).not.toBeInTheDocument();
    expect(panel).toHaveTextContent('Scope changed');
    expect(within(panel).getByRole('heading', { name: 'Escrow' })).toHaveFocus();
  });

  it('opens a dispute with a required reason and announces the new status', async () => {
    const disputeEscrow = vi.fn(async (_gigId: number, reason: string) =>
      move({ ...dispute, disputedBy: 'company', disputeReason: reason }),
    );
    const { gateway, move } = stateful({ status: 'funded' }, { disputeEscrow });
    renderAt(PAGE, gateway);
    const panel = await region();
    const live = within(panel).getByRole('status');
    expect(live).toHaveTextContent('funded');

    await click('Open a dispute');
    const reason = screen.getByLabelText('Reason for the dispute');
    expect(reason).toHaveFocus();
    await click('Send dispute');
    expect(reason).toHaveAttribute('aria-invalid', 'true');
    expect(reason).toHaveAccessibleDescription(/Enter a reason/);
    expect(disputeEscrow).not.toHaveBeenCalled();

    await userEvent.type(reason, '  Not delivered ');
    await click('Send dispute');

    await waitFor(() => expect(live).toHaveTextContent('disputed'));
    expect(disputeEscrow).toHaveBeenCalledWith(7, 'Not delivered');
    expect(panel).toHaveTextContent('Dispute opened by you');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it.each([
    ['refunding', 'refund is being processed'],
    ['refunded', 'refunded to you'],
  ])('shows a %s escrow without actions', async (status, text) => {
    renderAt(PAGE, stateful({ status }).gateway);
    const panel = await region();
    expect(panel).toHaveTextContent(text);
    expect(within(panel).queryByRole('button')).not.toBeInTheDocument();
  });

  it('survives a status it does not know', async () => {
    renderAt(PAGE, stateful({ status: 'constructor' }).gateway);
    const panel = await region();
    expect(panel).toHaveTextContent('does not recognize: constructor');
    expect(within(panel).queryByRole('button')).not.toBeInTheDocument();
  });

  it.each([
    ['escrow_not_funded', 'has to be funded'],
    ['already_disputed', 'already disputed'],
    ['already_released', 'already released'],
    ['refund_in_progress', 'refund is already in progress'],
    ['already_refunded', 'already refunded'],
    ['escrow_not_released', 'has not been released'],
  ])('explains the %s conflict', async (code, text) => {
    const releaseEscrow = async () => {
      throw new ApiError(409, code);
    };
    renderAt(PAGE, stateful({ status: 'funded' }, { releaseEscrow }).gateway);
    await click('Release to candidate');
    await click('Confirm release');
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
  });

  it('does not fund again when retrying an escrow that has since been disputed', async () => {
    const fundEscrow = vi.fn(async () => move(dispute));
    const { gateway, move } = stateful({ status: 'pending' }, { fundEscrow });
    renderAt(PAGE, gateway);

    await click('Fund escrow');
    await click('Retry funding');

    await screen.findByRole('alert');
    expect(fundEscrow).toHaveBeenCalledOnce();
  });
});

describe('candidate money screens', () => {
  beforeEach(() => signInAs('candidate'));

  it('links an accepted bid to its gig, where the escrow is shown', async () => {
    renderAt('/marketplace', stateful({ status: 'funded' }).gateway);
    await userEvent.click(await screen.findByRole('link', { name: /View payment/ }));
    expect(await region()).toHaveTextContent('funded');
    expect(screen.getByRole('heading', { name: 'Landing page' })).toBeInTheDocument();
  });

  it('does not ask for the escrow of a bid that was not accepted', async () => {
    const getEscrow = vi.fn();
    renderAt(PAGE, fakeGateway({ listMyBids: async () => [myBid()], getEscrow }));
    await screen.findByText(/not open anymore/);
    expect(getEscrow).not.toHaveBeenCalled();
  });

  it('refunds only after confirming that the amount leaves them', async () => {
    const refundEscrow = vi.fn(async () => {
      setTimeout(() => move({ status: 'refunded' }), 20);
      return move({ status: 'refunding' });
    });
    const { gateway, move } = stateful({ status: 'funded' }, { refundEscrow });
    renderAt(PAGE, gateway);

    await click('Refund the company');
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(
      /900,00 leaves you.*cannot be undone/,
    );
    expect(refundEscrow).not.toHaveBeenCalled();
    await click('Confirm refund');

    const panel = await region();
    await waitFor(() => expect(panel).toHaveTextContent('refunded to the company'));
    expect(refundEscrow).toHaveBeenCalledOnce();
  });

  it('only checks again after a refund times out', async () => {
    const refundEscrow = vi.fn(async () => move({ status: 'refunding' }));
    const { gateway, move } = stateful({ status: 'funded' }, { refundEscrow });
    renderAt(PAGE, gateway);

    await click('Refund the company');
    await click('Confirm refund');
    expect(await screen.findByRole('alert')).toHaveTextContent('refund may still complete');
    await click('Check again');

    await screen.findByRole('alert');
    expect(refundEscrow).toHaveBeenCalledOnce();
  });

  it('can send the refund request again when the payment provider was down', async () => {
    const refundEscrow = vi
      .fn()
      .mockImplementationOnce(async () => {
        move({ status: 'refunding' });
        throw new ApiError(502, 'psp_unavailable');
      })
      .mockImplementationOnce(async () => move({ status: 'refunded' }));
    const { gateway, move } = stateful({ status: 'funded' }, { refundEscrow });
    renderAt(PAGE, gateway);

    await click('Refund the company');
    await click('Confirm refund');
    expect(await screen.findByRole('alert')).toHaveTextContent('payment provider is unavailable');
    await click('Send the refund request again');

    const panel = await region();
    await waitFor(() => expect(panel).toHaveTextContent('refunded to the company'));
    expect(refundEscrow).toHaveBeenCalledTimes(2);
  });

  it('words the refund of a disputed escrow as conceding', async () => {
    renderAt(PAGE, stateful({ ...dispute, disputedBy: 'company' }).gateway);
    await click('Concede and refund the company');
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(/concede the dispute/);
    expect(await region()).toHaveTextContent('Dispute opened by the company');
  });

  it('opens a dispute and reports a rejected reason', async () => {
    const disputeEscrow = vi.fn(async () => {
      throw new ApiError(422, null, { dispute_reason: ['is too long'] });
    });
    renderAt(PAGE, stateful({ status: 'funded' }, { disputeEscrow }).gateway);

    await click('Open a dispute');
    await userEvent.type(screen.getByLabelText('Reason for the dispute'), 'Late');
    await click('Send dispute');

    expect(await screen.findByRole('alert')).toHaveTextContent('Reason is too long');
    await click('Open a dispute');
    expect(screen.getByLabelText('Reason for the dispute')).toHaveValue('Late');
  });

  it('collects the payout and shows it pending, then paid', async () => {
    const payoutEscrow = vi.fn(async () => {
      setTimeout(() => move({ payoutStatus: 'paid' }), 30);
      return move({ payoutStatus: 'pending' });
    });
    const { gateway, move } = stateful({ status: 'released' }, { payoutEscrow });
    renderAt(PAGE, gateway);
    const panel = await region();

    await click('Collect payout');

    await waitFor(() => expect(panel).toHaveTextContent('Payout paid'));
    expect(payoutEscrow).toHaveBeenCalledOnce();
    expect(within(panel).queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows a pending payout and only checks again after a timeout', async () => {
    const payoutEscrow = vi.fn(async () => move({ payoutStatus: 'pending' }));
    const { gateway, move } = stateful({ status: 'released' }, { payoutEscrow });
    renderAt(PAGE, gateway);

    await click('Collect payout');
    expect(await screen.findByRole('alert')).toHaveTextContent('payout may still complete');
    await click('Check again');
    await screen.findByRole('alert');

    expect(await region()).toHaveTextContent('Payout pending');
    expect(payoutEscrow).toHaveBeenCalledOnce();
  });

  it('survives a payout status it does not know', async () => {
    renderAt(PAGE, stateful({ status: 'released', payoutStatus: 'reversed' }).gateway);
    const panel = await region();
    expect(panel).toHaveTextContent('Payout status: reversed');
    expect(within(panel).queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows an awarded gig whose escrow is not funded yet', async () => {
    renderAt(PAGE, stateful({ status: 'pending' }, { listGigs: async () => [gig()] }).gateway);
    const panel = await region();
    expect(panel).toHaveTextContent('has not funded the escrow yet');
    expect(within(panel).queryByRole('button')).not.toBeInTheDocument();
  });
});
