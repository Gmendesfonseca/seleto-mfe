import { getAuth } from '@seleto/auth';
import { ApiError, type MarketplaceGateway } from './gateway';
import type { Bid, Escrow, Gig, MyBid } from './types';

export const FIXTURE_SETTLE_MS = 1200;

interface FixtureEscrow extends Escrow {
  fundedAt: number | null;
  releasedAt: number | null;
  profileId: string;
}

/** In-memory stand-in for the marketplace and the ledger. It enforces the same roles and ownership as the API. */
export function createFixtureGateway(): MarketplaceGateway {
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
  let nextGig = 2;
  let nextBid = 1;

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
  const view = (e: FixtureEscrow): Escrow => {
    const settled = (at: number | null) => at !== null && Date.now() - at >= FIXTURE_SETTLE_MS;
    let status: Escrow['status'] = 'pending';
    if (e.releasedAt !== null) status = 'released';
    else if (settled(e.fundedAt)) status = 'funded';
    return {
      id: e.id,
      gigId: e.gigId,
      amountCents: e.amountCents,
      currency: e.currency,
      status,
    };
  };
  const escrowOf = (gigId: number) => {
    const escrow = escrows.find((e) => e.gigId === gigId);
    if (!escrow) throw new ApiError(409, 'gig_not_awarded');
    return escrow;
  };

  return {
    async listGigs() {
      return gigs.filter((g) => g.status === 'open').map((g) => ({ ...g }));
    },
    async listMyGigs() {
      const companyId = requireCompany();
      return gigs
        .filter((g) => g.companyId === companyId)
        .sort((a, b) => b.id - a.id)
        .map((g) => ({ ...g }));
    },
    async listMyBids() {
      const { companyId, profileId } = claims();
      if (companyId || !profileId) throw new ApiError(403, 'forbidden');
      return bids
        .filter((b) => b.profileId === profileId)
        .sort((a, b) => b.id - a.id)
        .map((b): MyBid => {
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
    async listBids(gigId) {
      const { id } = ownGig(gigId);
      return bids.filter((b) => b.gigId === id).map((b) => ({ ...b }));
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
      escrows.push({
        id: escrows.length + 1,
        gigId,
        amountCents: bid.amountCents,
        currency: 'BRL',
        status: 'pending',
        fundedAt: null,
        releasedAt: null,
        profileId: bid.profileId,
      });
      return { gig: { ...gig }, bid: { ...bid } };
    },
    async getEscrow(gigId) {
      ownGig(gigId);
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
      const { status } = view(escrow);
      if (status === 'released') throw new ApiError(409, 'already_released');
      if (status !== 'funded') throw new ApiError(409, 'escrow_not_funded');
      escrow.releasedAt = Date.now();
      return view(escrow);
    },
    async getBalances(gigId) {
      const { companyId, profileId } = claims();
      const gig = gigs.find((g) => g.id === gigId);
      const escrow = escrows.find((e) => e.gigId === gigId);
      const ownsGig = Boolean(gig && companyId && gig.companyId === companyId);
      const accepted = bids.some(
        (b) => b.gigId === gigId && b.status === 'accepted' && b.profileId === profileId,
      );
      if (!ownsGig && !accepted) throw new ApiError(404, 'not_found');
      if (!escrow) throw new ApiError(409, 'gig_not_awarded');
      const settled = (at: number | null) => at !== null && Date.now() - at >= FIXTURE_SETTLE_MS;
      const released = escrows.filter(
        (e) => e.profileId === escrow.profileId && e.releasedAt !== null && settled(e.releasedAt),
      );
      return {
        escrow: {
          account: `escrow:${gigId}`,
          balanceCents: !settled(escrow.fundedAt)
            ? null
            : settled(escrow.releasedAt)
              ? 0
              : escrow.amountCents,
        },
        candidatePayable: {
          account: `candidate_payable:${escrow.profileId}`,
          balanceCents: released.length
            ? released.reduce((sum, e) => sum + e.amountCents, 0)
            : null,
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
