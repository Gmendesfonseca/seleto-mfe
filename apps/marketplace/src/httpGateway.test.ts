import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './gateway';
import { createHttpGateway } from './httpGateway';

const authFetch = vi.fn();
vi.mock('@seleto/auth', () => ({ getAuth: () => ({ authFetch }) }));

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => authFetch.mockReset());

describe('http gateway reads', () => {
  const gateway = createHttpGateway('/marketplace-api/');

  it('asks for the company gigs with mine=true', async () => {
    authFetch.mockResolvedValue(
      reply(200, [
        {
          id: 4,
          company_id: 'c1',
          title: 'T',
          description: 'D',
          budget_cents: 500,
          currency: 'BRL',
          status: 'awarded',
        },
      ]),
    );
    const gigs = await gateway.listMyGigs();
    expect(authFetch.mock.calls[0]![0]).toBe('/marketplace-api/gigs?mine=true');
    expect(gigs[0]).toMatchObject({ id: 4, companyId: 'c1', status: 'awarded', budgetCents: 500 });
  });

  it('maps the candidate bids with their gig', async () => {
    authFetch.mockResolvedValue(
      reply(200, [
        {
          id: 2,
          gig_id: 4,
          profile_id: 'p1',
          amount_cents: 300,
          message: null,
          status: 'accepted',
          gig: { id: 4, title: 'T', status: 'awarded' },
        },
      ]),
    );
    const bids = await gateway.listMyBids();
    expect(authFetch.mock.calls[0]![0]).toBe('/marketplace-api/bids/mine');
    expect(bids[0]).toMatchObject({
      gigId: 4,
      profileId: 'p1',
      amountCents: 300,
      gig: { id: 4, title: 'T', status: 'awarded' },
    });
  });

  it('maps the balances of both accounts, keeping null for a missing ledger account', async () => {
    authFetch.mockResolvedValue(
      reply(200, {
        escrow: { account: 'escrow:4', balance_cents: 900 },
        candidate_payable: { account: 'candidate_payable:p1', balance_cents: null },
      }),
    );
    expect(await gateway.getBalances(4)).toEqual({
      escrow: { account: 'escrow:4', balanceCents: 900 },
      candidatePayable: { account: 'candidate_payable:p1', balanceCents: null },
    });
    expect(authFetch.mock.calls[0]![0]).toBe('/marketplace-api/gigs/4/balances');
  });

  it.each([
    [409, 'gig_not_awarded'],
    [502, 'ledger_unavailable'],
  ])('rejects with the API error code on %i', async (status, error) => {
    authFetch.mockResolvedValue(reply(status, { error }));
    await expect(gateway.getBalances(4)).rejects.toMatchObject({
      constructor: ApiError,
      status,
      code: error,
    });
  });
});

describe('http gateway escrow', () => {
  const gateway = createHttpGateway('/marketplace-api');
  const wire = {
    id: 1,
    gig_id: 4,
    amount_cents: 900,
    currency: 'BRL',
    status: 'disputed',
    disputed_at: '2026-03-10T15:00:00Z',
    dispute_reason: 'Late',
    disputed_by: 'company',
    refunded_at: null,
    payout_status: null,
  };

  it('posts the dispute reason and maps the dispute fields', async () => {
    authFetch.mockResolvedValue(reply(200, wire));
    const result = await gateway.disputeEscrow(4, 'Late');
    const [url, init] = authFetch.mock.calls[0]!;
    expect(url).toBe('/marketplace-api/gigs/4/escrow/dispute');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ reason: 'Late' });
    expect(result).toMatchObject({
      disputedAt: '2026-03-10T15:00:00Z',
      disputeReason: 'Late',
      disputedBy: 'company',
      refundedAt: null,
      payoutStatus: null,
    });
  });

  it.each([
    ['refundEscrow', 'refund'],
    ['payoutEscrow', 'payout'],
  ] as const)('%s posts to the %s route', async (method, route) => {
    authFetch.mockResolvedValue(reply(201, { ...wire, payout_status: 'pending' }));
    const result = await gateway[method](4);
    expect(authFetch.mock.calls[0]![0]).toBe(`/marketplace-api/gigs/4/escrow/${route}`);
    expect(authFetch.mock.calls[0]![1].method).toBe('POST');
    expect(result.payoutStatus).toBe('pending');
  });
});

describe('http gateway cursors and names', () => {
  const gateway = createHttpGateway('/marketplace-api', 'http://api.test/api/v1/');
  const urls = () => authFetch.mock.calls.map((call) => call[0]);

  beforeEach(() => authFetch.mockImplementation(async () => reply(200, [])));

  it('sends the cursor the API expects for each list', async () => {
    await gateway.listGigs(9);
    await gateway.listMyGigs(8);
    await gateway.listMyBids(7);
    await gateway.listBids(4, 6);

    expect(urls()).toEqual([
      '/marketplace-api/gigs?before=9',
      '/marketplace-api/gigs?mine=true&before=8',
      '/marketplace-api/bids/mine?before=7',
      '/marketplace-api/gigs/4/bids?after=6',
    ]);
  });

  it('reads a name from the identity API', async () => {
    authFetch.mockResolvedValue(reply(200, { id: 'p 1', user: { name: 'Ana Souza' } }));
    await expect(gateway.getPersonName('p 1')).resolves.toBe('Ana Souza');
    expect(urls()).toEqual(['http://api.test/api/v1/persons/p%201']);
  });

  it('reports a refusal as a forbidden API error', async () => {
    authFetch.mockResolvedValue(reply(403, { message: 'no' }));
    await expect(gateway.getPersonName('p1')).rejects.toMatchObject({ status: 403 });
  });

  it('asks nothing when no identity API is configured', async () => {
    await expect(createHttpGateway('/marketplace-api').getPersonName('p1')).resolves.toBeNull();
    expect(authFetch).not.toHaveBeenCalled();
  });
});
