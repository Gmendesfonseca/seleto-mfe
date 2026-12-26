import { getAuth } from '@seleto/auth';
import { ApiError, type MarketplaceGateway } from './gateway';
import { PAGE_SIZE } from './pagedList';
import type { Bid, Escrow, Gig, MyBid } from './types';

export const FIXTURE_SETTLE_MS = 1200;

interface FixtureEscrow {
  id: number;
  gigId: number;
  amountCents: number;
  currency: string;
  profileId: string;
  fundedAt: number | null;
  releasedAt: number | null;
  refundRequestedAt: number | null;
  payoutRequestedAt: number | null;
  dispute: { at: number; reason: string; by: 'company' | 'candidate' } | null;
}

const settled = (at: number | null) => at !== null && Date.now() - at >= FIXTURE_SETTLE_MS;

function statusOf(e: FixtureEscrow): Escrow['status'] {
  if (e.refundRequestedAt !== null) return settled(e.refundRequestedAt) ? 'refunded' : 'refunding';
  if (e.releasedAt !== null) return 'released';
  if (e.dispute) return 'disputed';
  return settled(e.fundedAt) ? 'funded' : 'pending';
}

function view(e: FixtureEscrow): Escrow {
  let payoutStatus: Escrow['payoutStatus'] = null;
  if (e.payoutRequestedAt !== null) {
    payoutStatus = settled(e.payoutRequestedAt) ? 'paid' : 'pending';
  }
  return {
    id: e.id,
    gigId: e.gigId,
    amountCents: e.amountCents,
    currency: e.currency,
    status: statusOf(e),
    disputedAt: e.dispute && new Date(e.dispute.at).toISOString(),
    disputeReason: e.dispute?.reason ?? null,
    disputedBy: e.dispute?.by ?? null,
    refundedAt: settled(e.refundRequestedAt)
      ? new Date(e.refundRequestedAt! + FIXTURE_SETTLE_MS).toISOString()
      : null,
    payoutStatus,
  };
}

const CONFLICTS: Partial<Record<string, string>> = {
  pending: 'escrow_not_funded',
  disputed: 'already_disputed',
  released: 'already_released',
  refunding: 'refund_in_progress',
  refunded: 'already_refunded',
};

function requireStatus(e: FixtureEscrow, ...allowed: string[]) {
  const status = statusOf(e);
  if (!allowed.includes(status)) throw new ApiError(409, CONFLICTS[status]!);
}

const newEscrow = (
  id: number,
  gigId: number,
  amountCents: number,
  profileId: string,
): FixtureEscrow => ({
  id,
  gigId,
  amountCents,
  currency: 'BRL',
  profileId,
  fundedAt: null,
  releasedAt: null,
  refundRequestedAt: null,
  payoutRequestedAt: null,
  dispute: null,
});

/** One awarded gig per escrow state, between the two fixture accounts, for the standalone harness. */
function seedStates(gigs: Gig[], bids: Bid[], escrows: FixtureEscrow[]) {
  const past = Date.now() - 86_400_000;
  // A request made "never long enough ago": it stays unconfirmed, which also shows the timeout.
  const stuck = Number.MAX_SAFE_INTEGER;
  const funded = { fundedAt: past };
  const released = { ...funded, releasedAt: past };
  const states: [string, Partial<FixtureEscrow>][] = [
    ['Awaiting funding', {}],
    ['Funded', funded],
    ['Disputed', { ...funded, dispute: { at: past, reason: 'Scope changed', by: 'candidate' } }],
    ['Refund in progress', { ...funded, refundRequestedAt: stuck }],
    ['Refunded', { ...funded, refundRequestedAt: past }],
    ['Released', released],
    ['Payout in progress', { ...released, payoutRequestedAt: stuck }],
    ['Paid out', { ...released, payoutRequestedAt: past }],
  ];
  states.forEach(([title, state], index) => {
    const id = index + 2;
    gigs.push({
      id,
      companyId: 'fixture-company',
      title,
      description: `An example gig: ${title.toLowerCase()}.`,
      budgetCents: 100000,
      currency: 'BRL',
      status: 'awarded',
    });
    bids.push({
      id: index + 1,
      gigId: id,
      profileId: 'fixture-candidate',
      amountCents: 90000,
      message: null,
      status: 'accepted',
    });
    escrows.push({ ...newEscrow(index + 1, id, 90000, 'fixture-candidate'), ...state });
  });
}

const profile = (n: number) => `${n.toString(16).padStart(8, '0')}-0000-4000-8000-000000000000`;

/**
 * More than a page of every list, and candidates whose names the company may and may not read: only
 * those who applied to one of its vacancies are readable.
 */
function seedPages(gigs: Gig[], bids: Bid[], names: Map<string, string>) {
  const count = PAGE_SIZE + 5;
  let gigId = Math.max(...gigs.map((g) => g.id));
  let bidId = Math.max(0, ...bids.map((b) => b.id));
  const add = (companyId: string, title: string) => {
    gigs.push({
      id: ++gigId,
      companyId,
      title,
      description: `An example gig: ${title.toLowerCase()}.`,
      budgetCents: 100000,
      currency: 'BRL',
      status: 'open',
    });
    return gigId;
  };
  const bidOn = (gig: number, profileId: string) =>
    bids.push({
      id: ++bidId,
      gigId: gig,
      profileId,
      amountCents: 90000,
      message: null,
      status: 'pending',
    });

  for (let n = 1; n <= count; n++)
    bidOn(add('other-company', `Open task ${n}`), 'fixture-candidate');
  for (let n = 1; n <= count; n++) add('fixture-company', `Own task ${n}`);
  const popular = add('fixture-company', 'Popular gig');
  bidOn(popular, 'fixture-candidate');
  for (let n = 1; n <= count; n++) {
    bidOn(popular, profile(n));
    if (n % 2 === 0) names.set(profile(n), `Applicant ${n}`);
  }
}

/** In-memory stand-in for the marketplace and the ledger. It enforces the same roles and ownership as the API. */
export function createFixtureGateway({ seeded = false, bulk = false } = {}): MarketplaceGateway {
  const gigs: Gig[] = [
    {
      id: 1,
      companyId: 'other-company',
      title: 'Logo redesign',
      description: 'Refresh the logo and deliver the source files.',
      budgetCents: 150000,
      currency: 'BRL',
      status: 'open',
    },
  ];
  const bids: Bid[] = [];
  const escrows: FixtureEscrow[] = [];
  if (seeded) seedStates(gigs, bids, escrows);
  const names = new Map([['fixture-candidate', 'Camila Rocha']]);
  if (bulk) seedPages(gigs, bids, names);
  let nextGig = gigs.length + 1;
  let nextBid = bids.length + 1;
  const newestFirst = <T extends { id: number }>(items: T[], before?: number) =>
    items
      .filter((item) => before === undefined || item.id < before)
      .sort((a, b) => b.id - a.id)
      .slice(0, PAGE_SIZE);

  const claims = () => {
    const session = getAuth().getState().session;
    if (!session) throw new ApiError(401, 'unauthorized');
    return session.claims;
  };
  const requireCompany = () => {
    const { companyId } = claims();
    if (!companyId) throw new ApiError(403, 'forbidden');
    return companyId;
  };
  const ownGig = (gigId: number) => {
    const companyId = requireCompany();
    const gig = gigs.find((g) => g.id === gigId && g.companyId === companyId);
    if (!gig) throw new ApiError(404, 'not_found');
    return gig;
  };
  const escrowOf = (gigId: number) => {
    const escrow = escrows.find((e) => e.gigId === gigId);
    if (!escrow) throw new ApiError(409, 'gig_not_awarded');
    return escrow;
  };
  const isAccepted = (gigId: number, profileId: string | null | undefined) =>
    bids.some((b) => b.gigId === gigId && b.status === 'accepted' && b.profileId === profileId);
  /** The gig's company or the accepted candidate; anyone else learns nothing about it. */
  const asParty = (gigId: number) => {
    const { companyId, profileId } = claims();
    if (companyId) ownGig(gigId);
    else if (!isAccepted(gigId, profileId)) throw new ApiError(404, 'not_found');
    return { escrow: escrowOf(gigId), opener: companyId ? 'company' : 'candidate' } as const;
  };
  const asCandidate = (gigId: number) => {
    if (claims().companyId) throw new ApiError(403, 'forbidden');
    return asParty(gigId).escrow;
  };

  return {
    async listGigs(before) {
      const open = gigs.filter((g) => g.status === 'open');
      return newestFirst(open, before).map((g) => ({ ...g }));
    },
    async listMyGigs(before) {
      const companyId = requireCompany();
      const own = gigs.filter((g) => g.companyId === companyId);
      return newestFirst(own, before).map((g) => ({ ...g }));
    },
    async listMyBids(before) {
      const { companyId, profileId } = claims();
      if (companyId || !profileId) throw new ApiError(403, 'forbidden');
      const own = bids.filter((b) => b.profileId === profileId);
      return newestFirst(own, before).map((b): MyBid => {
        const { id, title, status } = gigs.find((g) => g.id === b.gigId)!;
        return { ...b, gig: { id, title, status } };
      });
    },
    async createGig({ title, description, budgetCents }) {
      const gig: Gig = {
        id: nextGig++,
        companyId: requireCompany(),
        title,
        description,
        budgetCents,
        currency: 'BRL',
        status: 'open',
      };
      gigs.push(gig);
      return { ...gig };
    },
    async listBids(gigId, after) {
      const { id } = ownGig(gigId);
      return bids
        .filter((b) => b.gigId === id && (after === undefined || b.id > after))
        .sort((a, b) => a.id - b.id)
        .slice(0, PAGE_SIZE)
        .map((b) => ({ ...b }));
    },
    async getPersonName(profileId) {
      requireCompany();
      const name = names.get(profileId);
      if (!name) throw new ApiError(403, 'forbidden');
      return name;
    },
    async createBid(gigId, { amountCents, message }) {
      const { companyId, profileId } = claims();
      if (companyId || !profileId) throw new ApiError(403, 'forbidden');
      const gig = gigs.find((g) => g.id === gigId);
      if (!gig) throw new ApiError(404, 'not_found');
      if (gig.status !== 'open') throw new ApiError(409, 'gig_not_open');
      if (bids.some((b) => b.gigId === gigId && b.profileId === profileId)) {
        throw new ApiError(422, null, { profile_id: ['has already been taken'] });
      }
      const bid: Bid = {
        id: nextBid++,
        gigId,
        profileId,
        amountCents,
        message: message || null,
        status: 'pending',
      };
      bids.push(bid);
      return { ...bid };
    },
    async acceptBid(gigId, bidId) {
      const gig = ownGig(gigId);
      if (gig.status !== 'open') throw new ApiError(409, 'gig_already_awarded');
      const bid = bids.find((b) => b.id === bidId && b.gigId === gigId);
      if (!bid) throw new ApiError(404, 'not_found');
      for (const other of bids) if (other.gigId === gigId) other.status = 'rejected';
      bid.status = 'accepted';
      gig.status = 'awarded';
      escrows.push(newEscrow(escrows.length + 1, gigId, bid.amountCents, bid.profileId));
      return { gig: { ...gig }, bid: { ...bid } };
    },
    async getEscrow(gigId) {
      const { companyId, profileId } = claims();
      if (companyId) ownGig(gigId);
      else if (!isAccepted(gigId, profileId)) throw new ApiError(403, 'forbidden');
      const escrow = escrows.find((e) => e.gigId === gigId);
      return escrow ? view(escrow) : null;
    },
    async fundEscrow(gigId) {
      ownGig(gigId);
      const escrow = escrowOf(gigId);
      escrow.fundedAt ??= Date.now();
      return view(escrow);
    },
    async releaseEscrow(gigId) {
      ownGig(gigId);
      const escrow = escrowOf(gigId);
      requireStatus(escrow, 'funded', 'disputed');
      escrow.releasedAt = Date.now();
      return view(escrow);
    },
    async disputeEscrow(gigId, reason) {
      const { escrow, opener } = asParty(gigId);
      requireStatus(escrow, 'funded');
      if (!reason.trim()) {
        throw new ApiError(422, null, { dispute_reason: ["can't be blank"] });
      }
      escrow.dispute = { at: Date.now(), reason, by: opener };
      return view(escrow);
    },
    async refundEscrow(gigId) {
      const escrow = asCandidate(gigId);
      if (statusOf(escrow) !== 'refunding') {
        requireStatus(escrow, 'funded', 'disputed');
        escrow.refundRequestedAt = Date.now();
      }
      return view(escrow);
    },
    async payoutEscrow(gigId) {
      const escrow = asCandidate(gigId);
      if (statusOf(escrow) !== 'released') throw new ApiError(409, 'escrow_not_released');
      escrow.payoutRequestedAt ??= Date.now();
      return view(escrow);
    },
    async getBalances(gigId) {
      const { companyId, profileId } = claims();
      const gig = gigs.find((g) => g.id === gigId);
      const escrow = escrows.find((e) => e.gigId === gigId);
      const ownsGig = Boolean(gig && companyId && gig.companyId === companyId);
      if (!ownsGig && !isAccepted(gigId, profileId)) throw new ApiError(404, 'not_found');
      if (!escrow) throw new ApiError(409, 'gig_not_awarded');
      const released = escrows.filter(
        (e) => e.profileId === escrow.profileId && settled(e.releasedAt),
      );
      const unpaid = released.filter((e) => !settled(e.payoutRequestedAt));
      let held: number | null = escrow.amountCents;
      if (!settled(escrow.fundedAt)) held = null;
      else if (settled(escrow.releasedAt) || settled(escrow.refundRequestedAt)) held = 0;
      return {
        escrow: { account: `escrow:${gigId}`, balanceCents: held },
        candidatePayable: {
          account: `candidate_payable:${escrow.profileId}`,
          balanceCents: released.length ? unpaid.reduce((sum, e) => sum + e.amountCents, 0) : null,
        },
      };
    },
  };
}

let shared: MarketplaceGateway | null = null;

/** One store per page load, so the data survives the module being unmounted by a sign-out. */
export function sharedFixtureGateway(): MarketplaceGateway {
  shared ??= createFixtureGateway();
  return shared;
}
