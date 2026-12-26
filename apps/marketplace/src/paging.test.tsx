import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './gateway';
import { bid, escrow, fakeGateway, gig, myBid, renderAt, signInAs } from './test-utils';
import type { Bid, Gig, MyBid } from './types';

const PAGE = 100;

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => from + index);

/** Keyset pages as the API serves them: gigs and own bids newest first, a gig's bids oldest first. */
const newestFirst = <T extends { id: number }>(items: T[]) =>
  vi.fn(async (before?: number) =>
    items
      .filter((item) => before === undefined || item.id < before)
      .sort((a, b) => b.id - a.id)
      .slice(0, PAGE),
  );
const oldestFirst = (items: Bid[]) =>
  vi.fn(async (_gigId: number, after?: number) =>
    items
      .filter((item) => after === undefined || item.id > after)
      .sort((a, b) => a.id - b.id)
      .slice(0, PAGE),
  );

const gigs = (from: number, to: number, overrides: Partial<Gig> = {}) =>
  range(from, to).map((id) => gig({ id, title: `Gig ${id}.`, ...overrides }));

const titles = () =>
  screen.queryAllByRole('heading', { name: /^Gig \d+\.$/ }).map((h) => h.textContent);
const button = (name: string) => screen.queryByRole('button', { name });
const press = async (name: string) => userEvent.click(await screen.findByRole('button', { name }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

describe('paging the open gigs', () => {
  beforeEach(() => signInAs('candidate'));

  it('adds the next page after the last one, focuses it and announces it', async () => {
    const items = gigs(1, 130);
    const listGigs = newestFirst(items);
    renderAt('/marketplace', fakeGateway({ listGigs }));
    await screen.findByRole('heading', { name: 'Gig 130.' });
    expect(titles()).toHaveLength(100);
    // A gig posted meanwhile must not shift the next page.
    items.push(...gigs(131, 131));

    await press('Load more open gigs');

    await screen.findByRole('heading', { name: 'Gig 1.' });
    expect(listGigs).toHaveBeenLastCalledWith(31);
    expect(titles()).toHaveLength(130);
    expect(new Set(titles()).size).toBe(130);
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Gig 30.' }).closest('li')).toHaveFocus(),
    );
    expect(screen.getByText('30 more open gigs loaded')).toHaveAttribute('aria-live', 'polite');
    expect(button('Load more open gigs')).not.toBeInTheDocument();
  });

  it('shows an item once even when two pages carry it', async () => {
    const listGigs = vi
      .fn()
      .mockResolvedValueOnce(gigs(2, 101).reverse())
      .mockResolvedValue(gigs(1, 2).reverse());
    renderAt('/marketplace', fakeGateway({ listGigs }));

    await press('Load more open gigs');

    await screen.findByRole('heading', { name: 'Gig 1.' });
    expect(titles().filter((title) => title === 'Gig 2.')).toHaveLength(1);
    expect(titles()).toHaveLength(101);
  });

  it('offers no button when the page was not full', async () => {
    renderAt('/marketplace', fakeGateway({ listGigs: newestFirst(gigs(1, 99)) }));
    await screen.findByRole('heading', { name: 'Gig 1.' });
    expect(button('Load more open gigs')).not.toBeInTheDocument();
  });

  it('keeps the items and offers a retry when a page fails', async () => {
    const serve = newestFirst(gigs(1, 101));
    const listGigs = vi.fn(serve);
    renderAt('/marketplace', fakeGateway({ listGigs }));
    await screen.findByRole('button', { name: 'Load more open gigs' });
    listGigs.mockRejectedValueOnce(new ApiError(500, null));

    await press('Load more open gigs');

    const retry = await screen.findByRole('button', { name: 'Try again loading open gigs' });
    expect(retry).toHaveFocus();
    expect(screen.getByRole('alert')).toHaveTextContent('The server answered 500');
    expect(titles()).toHaveLength(100);
    await userEvent.click(retry);
    expect(await screen.findByRole('heading', { name: 'Gig 1.' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps the loaded pages after bidding on a gig and going back', async () => {
    const items = gigs(1, 130);
    const bids: MyBid[] = [];
    const gateway = fakeGateway({
      listGigs: newestFirst(items),
      listMyBids: newestFirst(bids),
      createBid: async (gigId) => {
        const placed = myBid({ id: 1, gigId, gig: { id: gigId, title: 'Mine', status: 'open' } });
        bids.push(placed);
        return placed;
      },
    });
    renderAt('/marketplace', gateway);
    await press('Load more open gigs');
    await screen.findByRole('heading', { name: 'Gig 1.' });

    // Gig 5 is beyond the first page, so the gig page has to ask for it by cursor.
    await userEvent.click(screen.getByRole('link', { name: 'View and bid on Gig 5.' }));
    await userEvent.type(await screen.findByLabelText('Your price (cents, BRL)'), '90000');
    await userEvent.click(screen.getByRole('button', { name: 'Send bid' }));
    await screen.findByRole('status');
    await userEvent.click(screen.getByRole('link', { name: 'Back to open gigs' }));

    expect(await screen.findByRole('link', { name: 'View your bid on Gig 5.' })).toBeVisible();
    expect(titles()).toHaveLength(130);
  });

  it('finds the own bid on a gig page even when it is not among the newest bids', async () => {
    const bids = range(1, 101).map((id) => myBid({ id, gigId: id }));
    renderAt(
      '/marketplace/gigs/1',
      fakeGateway({ listGigs: newestFirst(gigs(1, 1)), listMyBids: newestFirst(bids) }),
    );
    expect(await screen.findByText(/Your bid/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send bid' })).not.toBeInTheDocument();
  });

  it('pages my bids separately', async () => {
    const bids = range(1, 101).map((id) =>
      myBid({ id, gigId: id, gig: { id, title: `Bid on ${id}.`, status: 'open' } }),
    );
    renderAt('/marketplace', fakeGateway({ listMyBids: newestFirst(bids) }));

    await press('Load more of my bids');

    expect(await screen.findByRole('heading', { name: 'Bid on 1.' })).toBeInTheDocument();
    expect(button('Load more of my bids')).not.toBeInTheDocument();
  });
});

describe('paging the company lists', () => {
  beforeEach(() => signInAs('company'));

  async function post(title: string) {
    await userEvent.type(screen.getByLabelText('Title'), title);
    await userEvent.type(screen.getByLabelText('Description'), 'd');
    await userEvent.type(screen.getByLabelText('Budget (cents, BRL)'), '100');
    await userEvent.click(screen.getByRole('button', { name: 'Post gig' }));
  }

  it('keeps every loaded page after posting a gig', async () => {
    const items = gigs(1, 130);
    const gateway = fakeGateway({
      listMyGigs: newestFirst(items),
      createGig: async () => {
        const created = gig({ id: 131, title: 'Gig 131.' });
        items.push(created);
        return created;
      },
    });
    renderAt('/marketplace', gateway);
    await press('Load more my gigs');
    await screen.findByRole('heading', { name: 'Gig 1.' });

    await post('Gig 131.');

    await screen.findByRole('heading', { name: 'Gig 131.' });
    expect(titles()).toHaveLength(131);
    expect(new Set(titles()).size).toBe(131);
  });

  it('does not let a page that arrives after an action bring stale data back', async () => {
    const items = gigs(1, 101);
    const serve = newestFirst(items);
    const listMyGigs = vi.fn(serve);
    const gateway = fakeGateway({
      listMyGigs,
      createGig: async () => {
        items[0] = { ...items[0]!, status: 'awarded' };
        const created = gig({ id: 102, title: 'Gig 102.' });
        items.push(created);
        return created;
      },
    });
    renderAt('/marketplace', gateway);
    await screen.findByRole('button', { name: 'Load more my gigs' });
    const late = deferred<Gig[]>();
    const before = await serve(2);
    listMyGigs.mockImplementationOnce(() => late.promise);
    await press('Load more my gigs');

    await post('Gig 102.');
    late.resolve(before);

    await screen.findByRole('heading', { name: 'Gig 102.' });
    const first = screen.getByRole('heading', { name: 'Gig 1.' }).closest('li')!;
    await waitFor(() => expect(first).toHaveTextContent('awarded'));
    expect(titles()).toHaveLength(102);
    expect(new Set(titles()).size).toBe(102);
  });

  const manyBids = () =>
    range(1, 130).map((id) =>
      bid({ id, profileId: `${id}`.padStart(8, '0'), message: `Offer ${id}.` }),
    );

  it('pages the bids of a gig oldest first and keeps them current after accepting one', async () => {
    const bids = manyBids();
    let awarded = false;
    const listBids = oldestFirst(bids);
    const gateway = fakeGateway({
      listBids,
      listMyGigs: async () => [gig({ status: awarded ? 'awarded' : 'open' })],
      getEscrow: async () => (awarded ? escrow() : null),
      acceptBid: async (_gigId, bidId) => {
        awarded = true;
        for (const item of bids) item.status = item.id === bidId ? 'accepted' : 'rejected';
        return { gig: gig(), bid: bids[bidId - 1]! };
      },
    });
    renderAt('/marketplace/gigs/7', gateway);
    await press('Load more bids');
    expect(await screen.findByText('Offer 130.')).toBeInTheDocument();
    expect(listBids).toHaveBeenLastCalledWith(7, 100);

    await userEvent.click(
      screen.getByRole('button', { name: 'Accept bid from Candidate 00000120' }),
    );

    await waitFor(() =>
      expect(screen.getByText('Offer 120.').closest('li')).toHaveTextContent('accepted'),
    );
    expect(screen.getAllByText(/^Offer \d+\.$/)).toHaveLength(130);
    expect(screen.queryByRole('button', { name: /Accept bid/ })).not.toBeInTheDocument();
  });

  it('offers no accept button when the accepted bid is on a page not loaded yet', async () => {
    renderAt(
      '/marketplace/gigs/7',
      fakeGateway({
        listBids: oldestFirst(manyBids()),
        listMyGigs: async () => [gig({ status: 'awarded' })],
        getEscrow: async () => escrow(),
      }),
    );
    expect(await screen.findByText('Offer 1.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Accept bid/ })).not.toBeInTheDocument();
  });
});
