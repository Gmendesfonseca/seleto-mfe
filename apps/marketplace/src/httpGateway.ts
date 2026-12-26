import { getAuth } from '@seleto/auth';
import { ApiError, type FieldErrors, type MarketplaceGateway } from './gateway';
import type { Balances, Bid, Escrow, Gig, MyBid } from './types';

interface WireGig {
  id: number;
  company_id: string;
  title: string;
  description: string;
  budget_cents: number;
  currency: string;
  status: Gig['status'];
}

interface WireBid {
  id: number;
  gig_id: number;
  profile_id: string;
  amount_cents: number;
  message: string | null;
  status: Bid['status'];
}

interface WireMyBid extends WireBid {
  gig: Pick<WireGig, 'id' | 'title' | 'status'>;
}

interface WireBalances {
  escrow: { account: string; balance_cents: number | null };
  candidate_payable: { account: string; balance_cents: number | null };
}

interface WireEscrow {
  id: number;
  gig_id: number;
  amount_cents: number;
  currency: string;
  status: Escrow['status'];
  disputed_at?: string | null;
  dispute_reason?: string | null;
  disputed_by?: Escrow['disputedBy'];
  refunded_at?: string | null;
  payout_status?: Escrow['payoutStatus'];
}

const toGig = (g: WireGig): Gig => ({
  id: g.id,
  companyId: g.company_id,
  title: g.title,
  description: g.description,
  budgetCents: g.budget_cents,
  currency: g.currency,
  status: g.status,
});

const toBid = (b: WireBid): Bid => ({
  id: b.id,
  gigId: b.gig_id,
  profileId: b.profile_id,
  amountCents: b.amount_cents,
  message: b.message,
  status: b.status,
});

const toMyBid = (b: WireMyBid): MyBid => ({ ...toBid(b), gig: b.gig });

const toBalances = (b: WireBalances): Balances => ({
  escrow: { account: b.escrow.account, balanceCents: b.escrow.balance_cents },
  candidatePayable: {
    account: b.candidate_payable.account,
    balanceCents: b.candidate_payable.balance_cents,
  },
});

const toEscrow = (e: WireEscrow): Escrow => ({
  id: e.id,
  gigId: e.gig_id,
  amountCents: e.amount_cents,
  currency: e.currency,
  status: e.status,
  disputedAt: e.disputed_at ?? null,
  disputeReason: e.dispute_reason ?? null,
  disputedBy: e.disputed_by ?? null,
  refundedAt: e.refunded_at ?? null,
  payoutStatus: e.payout_status ?? null,
});

export function createHttpGateway(
  marketplaceBase: string,
  identityBase?: string,
): MarketplaceGateway {
  const market = marketplaceBase.replace(/\/+$/, '');
  const identity = identityBase?.replace(/\/+$/, '');

  async function request<T>(
    path: string,
    init: { method?: string; body?: unknown } = {},
    base = market,
  ) {
    const response = await getAuth().authFetch(`${base}${path}`, {
      method: init.method ?? 'GET',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    const body = (await response.json().catch(() => null)) as {
      error?: string;
      errors?: FieldErrors;
    } | null;
    if (!response.ok) throw new ApiError(response.status, body?.error ?? null, body?.errors);
    return body as T;
  }

  const cursor = (name: string, id: number | undefined, joiner = '?') =>
    id === undefined ? '' : `${joiner}${name}=${id}`;

  async function postEscrow(gigId: number, action: string, body?: unknown) {
    const path = `/gigs/${gigId}/escrow/${action}`;
    return toEscrow(await request<WireEscrow>(path, { method: 'POST', body }));
  }

  return {
    async listGigs(before) {
      return (await request<WireGig[]>(`/gigs${cursor('before', before)}`)).map(toGig);
    },
    async listMyGigs(before) {
      const path = `/gigs?mine=true${cursor('before', before, '&')}`;
      return (await request<WireGig[]>(path)).map(toGig);
    },
    async listMyBids(before) {
      return (await request<WireMyBid[]>(`/bids/mine${cursor('before', before)}`)).map(toMyBid);
    },
    async createGig({ title, description, budgetCents }) {
      const body = { title, description, budget_cents: budgetCents };
      return toGig(await request<WireGig>('/gigs', { method: 'POST', body }));
    },
    async listBids(gigId, after) {
      const path = `/gigs/${gigId}/bids${cursor('after', after)}`;
      return (await request<WireBid[]>(path)).map(toBid);
    },
    async createBid(gigId, { amountCents, message }) {
      const body = { amount_cents: amountCents, message };
      return toBid(await request<WireBid>(`/gigs/${gigId}/bids`, { method: 'POST', body }));
    },
    async acceptBid(gigId, bidId) {
      const result = await request<{ gig: WireGig; bid: WireBid }>(
        `/gigs/${gigId}/bids/${bidId}/accept`,
        { method: 'POST' },
      );
      return { gig: toGig(result.gig), bid: toBid(result.bid) };
    },
    async getEscrow(gigId) {
      try {
        return toEscrow(await request<WireEscrow>(`/gigs/${gigId}/escrow`));
      } catch (error) {
        if (error instanceof ApiError && error.code === 'gig_not_awarded') return null;
        throw error;
      }
    },
    fundEscrow: (gigId) => postEscrow(gigId, 'fund'),
    releaseEscrow: (gigId) => postEscrow(gigId, 'release'),
    disputeEscrow: (gigId, reason) => postEscrow(gigId, 'dispute', { reason }),
    refundEscrow: (gigId) => postEscrow(gigId, 'refund'),
    payoutEscrow: (gigId) => postEscrow(gigId, 'payout'),
    async getBalances(gigId) {
      return toBalances(await request<WireBalances>(`/gigs/${gigId}/balances`));
    },
    async getPersonName(profileId) {
      if (!identity) return null;
      const path = `/persons/${encodeURIComponent(profileId)}`;
      const person = await request<{ user?: { name?: string } }>(path, {}, identity);
      return person.user?.name || null;
    },
  };
}
