import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './gateway';
import { balances, bid, escrow, fakeGateway, gig, myBid, renderAt, signInAs } from './test-utils';

describe('company screens', () => {
  beforeEach(() => signInAs('company'));

  it('lists every gig the company owns, awarded ones included, after a reload', async () => {
    const listMyGigs = vi
      .fn()
      .mockResolvedValue([
        gig({ id: 9, title: 'Awarded one', status: 'awarded' }),
        gig({ title: 'Open one' }),
      ]);
    renderAt('/marketplace', fakeGateway({ listMyGigs }));
    expect(await screen.findByText('Awarded one')).toBeInTheDocument();
    expect(screen.getByText('awarded')).toBeInTheDocument();
    expect(screen.getByText('Open one')).toBeInTheDocument();
  });

  it('shows the empty state', async () => {
    renderAt('/marketplace', fakeGateway());
    expect(await screen.findByText(/You have not posted a gig yet/)).toBeInTheDocument();
  });

  it('shows the error state with a retry', async () => {
    const listMyGigs = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(500, null))
      .mockResolvedValueOnce([gig()]);
    renderAt('/marketplace', fakeGateway({ listMyGigs }));
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Landing page')).toBeInTheDocument();
  });

  it.each([404, 403])(
    'shows a forbidden message for another company gig (API %i)',
    async (status) => {
      const listBids = vi.fn().mockRejectedValue(new ApiError(status, 'not_found'));
      renderAt('/marketplace/gigs/99', fakeGateway({ listBids }));
      expect(await screen.findByRole('alert')).toHaveTextContent('You cannot open this gig');
    },
  );

  it('accepts a bid and then shows the escrow', async () => {
    const listBids = vi
      .fn()
      .mockResolvedValueOnce([bid()])
      .mockResolvedValue([bid({ status: 'accepted' })]);
    const getEscrow = vi.fn().mockResolvedValueOnce(null).mockResolvedValue(escrow());
    const acceptBid = vi.fn().mockResolvedValue({ gig: gig({ status: 'awarded' }), bid: bid() });
    renderAt(
      '/marketplace/gigs/7',
      fakeGateway({ listBids, getEscrow, acceptBid, listMyGigs: async () => [gig()] }),
    );

    await userEvent.click(await screen.findByRole('button', { name: /Accept bid/ }));

    expect(acceptBid).toHaveBeenCalledWith(7, 3);
    expect(await screen.findByRole('heading', { name: 'Escrow' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fund escrow' })).toBeInTheDocument();
  });

  it('funds the escrow and waits until it is funded in the ledger', async () => {
    let funded = false;
    const fundEscrow = vi.fn(async () => {
      funded = true;
      return escrow();
    });
    renderAt(
      '/marketplace/gigs/7',
      fakeGateway({
        listBids: async () => [bid({ status: 'accepted' })],
        getEscrow: async () => escrow({ status: funded ? 'funded' : 'pending' }),
        getBalances: async () => balances(7, funded ? 90000 : null),
        fundEscrow,
      }),
    );

    await userEvent.click(await screen.findByRole('button', { name: 'Fund escrow' }));

    expect(await screen.findByRole('button', { name: 'Release to candidate' })).toBeInTheDocument();
    expect(screen.queryByText(/taking longer/)).not.toBeInTheDocument();
    expect(
      await screen.findByText(/R\$\s?900,00/, { selector: '.mkt-balances dd *' }),
    ).toBeInTheDocument();
  });

  it('times out with a clear message and retries the funding', async () => {
    const fundEscrow = vi.fn().mockResolvedValue(escrow());
    renderAt(
      '/marketplace/gigs/7',
      fakeGateway({
        listBids: async () => [bid({ status: 'accepted' })],
        getEscrow: async () => escrow({ status: 'pending' }),
        fundEscrow,
      }),
    );

    await userEvent.click(await screen.findByRole('button', { name: 'Fund escrow' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('taking longer than expected');
    await userEvent.click(screen.getByRole('button', { name: 'Retry funding' }));
    await waitFor(() => expect(fundEscrow).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole('button', { name: 'Retry funding' })).toBeInTheDocument();
  });

  describe('when the escrow is funded but the ledger still lags', () => {
    function lagging() {
      let funded = false;
      const fundEscrow = vi.fn(async () => {
        funded = true;
        return escrow({ status: 'funded' });
      });
      const gateway = fakeGateway({
        listBids: async () => [bid({ status: 'accepted' })],
        getEscrow: async () => escrow({ status: funded ? 'funded' : 'pending' }),
        getBalances: async () => balances(),
        fundEscrow,
      });
      return { fundEscrow, gateway };
    }

    it('keeps the timeout alert when the escrow status changes', async () => {
      const { gateway } = lagging();
      renderAt('/marketplace/gigs/7', gateway);

      await userEvent.click(await screen.findByRole('button', { name: 'Fund escrow' }));

      expect(await screen.findByRole('alert')).toHaveTextContent('taking longer than expected');
      expect(await screen.findByRole('button', { name: 'Release to candidate' })).toBeVisible();
      expect(screen.getByRole('alert')).toHaveTextContent('taking longer than expected');
      expect(screen.getByRole('button', { name: 'Retry funding' })).toBeVisible();
    });

    it('does not fund again when retrying an escrow that is already funded', async () => {
      const { fundEscrow, gateway } = lagging();
      renderAt('/marketplace/gigs/7', gateway);

      await userEvent.click(await screen.findByRole('button', { name: 'Fund escrow' }));
      await screen.findByRole('button', { name: 'Release to candidate' });
      await userEvent.click(await screen.findByRole('button', { name: 'Retry funding' }));

      expect(await screen.findByRole('alert')).toHaveTextContent('taking longer than expected');
      expect(fundEscrow).toHaveBeenCalledOnce();
    });
  });

  it('times out waiting for the ledger after a release and offers to check again', async () => {
    const releaseEscrow = vi.fn().mockResolvedValue(escrow({ status: 'released' }));
    renderAt(
      '/marketplace/gigs/7',
      fakeGateway({
        listBids: async () => [bid({ status: 'accepted' })],
        getEscrow: async () => escrow({ status: 'funded' }),
        getBalances: async () => balances(),
        releaseEscrow,
      }),
    );

    await userEvent.click(await screen.findByRole('button', { name: 'Release to candidate' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm release' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('taking longer than expected');
    expect(releaseEscrow).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }));
    await screen.findByRole('alert');
    expect(releaseEscrow).toHaveBeenCalledOnce();
  });

  it('explains a release that conflicts with the escrow state', async () => {
    renderAt(
      '/marketplace/gigs/7',
      fakeGateway({
        listBids: async () => [bid({ status: 'accepted' })],
        getEscrow: async () => escrow({ status: 'funded' }),
        releaseEscrow: async () => {
          throw new ApiError(409, 'already_released');
        },
      }),
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Release to candidate' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm release' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('already released');
  });

  describe('ledger balances', () => {
    const awarded = {
      listBids: async () => [bid({ status: 'accepted' })],
      getEscrow: async () => escrow(),
    };

    it('shows "No entries yet" for accounts the ledger does not have', async () => {
      renderAt(
        '/marketplace/gigs/7',
        fakeGateway({ ...awarded, getBalances: async () => balances() }),
      );
      expect(await screen.findAllByText('No entries yet')).toHaveLength(2);
      expect(screen.getByText('escrow:7')).toBeInTheDocument();
      expect(screen.getByText('candidate_payable:fixture-candidate')).toBeInTheDocument();
    });

    it('says the balances are unavailable on a ledger failure and recovers on retry', async () => {
      const getBalances = vi
        .fn()
        .mockRejectedValueOnce(new ApiError(502, 'ledger_unavailable'))
        .mockResolvedValueOnce(balances(7, 90000));
      renderAt('/marketplace/gigs/7', fakeGateway({ ...awarded, getBalances }));

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('balances are unavailable');
      expect(screen.queryByText(/R\$\s?0,00/)).not.toBeInTheDocument();
      expect(screen.queryByText('No entries yet')).not.toBeInTheDocument();

      await userEvent.click(within(alert).getByRole('button', { name: 'Try again' }));
      expect(
        await screen.findByText(/R\$\s?900,00/, { selector: '.mkt-balances dd *' }),
      ).toBeInTheDocument();
    });

    it('explains that balances wait for an accepted bid', async () => {
      const getBalances = vi.fn().mockRejectedValue(new ApiError(409, 'gig_not_awarded'));
      renderAt('/marketplace/gigs/7', fakeGateway({ ...awarded, getBalances }));
      expect(await screen.findByRole('alert')).toHaveTextContent('once a bid is accepted');
    });

    it.each([403, 404])('reuses the forbidden state when the API answers %i', async (status) => {
      const getBalances = vi.fn().mockRejectedValue(new ApiError(status, 'not_found'));
      renderAt('/marketplace/gigs/7', fakeGateway({ ...awarded, getBalances }));
      expect(await screen.findByRole('alert')).toHaveTextContent('You cannot open this ledger');
    });

    it('reports a ledger failure while waiting for a funding to settle', async () => {
      let funded = false;
      const getBalances = vi.fn().mockRejectedValue(new ApiError(502, 'ledger_unavailable'));
      renderAt(
        '/marketplace/gigs/7',
        fakeGateway({
          listBids: async () => [bid({ status: 'accepted' })],
          getEscrow: async () => escrow({ status: funded ? 'funded' : 'pending' }),
          fundEscrow: async () => {
            funded = true;
            return escrow({ status: 'funded' });
          },
          getBalances,
        }),
      );
      await userEvent.click(await screen.findByRole('button', { name: 'Fund escrow' }));
      expect(await screen.findByText(/The ledger is unavailable/)).toBeInTheDocument();
    });
  });
});

describe('candidate screens', () => {
  beforeEach(() => signInAs('candidate'));

  it('lists open gigs, with an empty state', async () => {
    renderAt('/marketplace', fakeGateway({ listGigs: async () => [gig({ title: 'Open one' })] }));
    expect(await screen.findByText('Open one')).toBeInTheDocument();
  });

  it('shows the empty state when no gig is open', async () => {
    renderAt('/marketplace', fakeGateway());
    expect(await screen.findByText(/No gigs are open/)).toBeInTheDocument();
  });

  it('lists the candidate bids, including those on gigs that are no longer open', async () => {
    renderAt(
      '/marketplace',
      fakeGateway({
        listMyBids: async () => [
          myBid({ gig: { id: 7, title: 'Landing page', status: 'awarded' }, status: 'accepted' }),
        ],
      }),
    );
    expect(await screen.findByRole('heading', { name: 'Landing page' })).toBeInTheDocument();
    expect(screen.getByText('accepted')).toBeInTheDocument();
    expect(screen.getByText('Gig awarded')).toBeInTheDocument();
  });

  it('shows the empty state when the candidate has not bid', async () => {
    renderAt('/marketplace', fakeGateway());
    expect(await screen.findByText(/You have not placed a bid yet/)).toBeInTheDocument();
  });

  it('shows the live status of an existing bid on the gig page', async () => {
    renderAt(
      '/marketplace/gigs/7',
      fakeGateway({
        listGigs: async () => [gig()],
        listMyBids: async () => [myBid({ status: 'accepted' })],
      }),
    );
    expect(await screen.findByText(/Your bid/)).toHaveTextContent('accepted');
    expect(screen.queryByRole('button', { name: 'Send bid' })).not.toBeInTheDocument();
  });

  it('places a bid and then shows its status instead of the form', async () => {
    const createBid = vi.fn().mockResolvedValue(bid());
    renderAt('/marketplace/gigs/7', fakeGateway({ listGigs: async () => [gig()], createBid }));

    await userEvent.type(await screen.findByLabelText('Your price (cents, BRL)'), '90000');
    await userEvent.click(screen.getByRole('button', { name: 'Send bid' }));

    expect(await screen.findByRole('status')).toHaveTextContent('pending');
    expect(screen.queryByRole('button', { name: 'Send bid' })).not.toBeInTheDocument();
  });

  it('says so when the gig is no longer open and still shows the bid', async () => {
    renderAt('/marketplace/gigs/7', fakeGateway({ listMyBids: async () => [myBid()] }));
    expect(await screen.findByText(/not open anymore/)).toHaveTextContent('R$');
  });
});
