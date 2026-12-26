import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFixtureGateway, FIXTURE_SETTLE_MS } from './fixtureGateway';
import { signInAs } from './test-utils';

describe('fixture escrow', () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'] }));
  afterEach(() => void vi.useRealTimers());
  const later = () => vi.setSystemTime(Date.now() + FIXTURE_SETTLE_MS);

  async function funded() {
    const gateway = createFixtureGateway();
    await signInAs('company');
    const gig = await gateway.createGig({ title: 'T', description: 'D', budgetCents: 500 });
    await signInAs('candidate');
    const bid = await gateway.createBid(gig.id, { amountCents: 400, message: '' });
    await signInAs('company');
    await gateway.acceptBid(gig.id, bid.id);
    await gateway.fundEscrow(gig.id);
    later();
    return { gateway, id: gig.id };
  }

  it('records a dispute and lets the company concede it', async () => {
    const { gateway, id } = await funded();
    await expect(gateway.disputeEscrow(id, '  ')).rejects.toMatchObject({ status: 422 });
    expect(await gateway.disputeEscrow(id, 'Late')).toMatchObject({
      status: 'disputed',
      disputedBy: 'company',
      disputeReason: 'Late',
    });
    await expect(gateway.disputeEscrow(id, 'Again')).rejects.toMatchObject({
      code: 'already_disputed',
    });
    expect((await gateway.releaseEscrow(id)).status).toBe('released');
  });

  it('lets only the candidate refund, and shuts out the release', async () => {
    const { gateway, id } = await funded();
    await expect(gateway.refundEscrow(id)).rejects.toMatchObject({ status: 403 });
    await signInAs('candidate');
    expect((await gateway.refundEscrow(id)).status).toBe('refunding');
    await signInAs('company');
    await expect(gateway.releaseEscrow(id)).rejects.toMatchObject({ code: 'refund_in_progress' });
    later();
    expect((await gateway.getEscrow(id))?.status).toBe('refunded');
    expect((await gateway.getBalances(id)).escrow.balanceCents).toBe(0);
  });

  it('pays out a released escrow once', async () => {
    const { gateway, id } = await funded();
    await signInAs('candidate');
    await expect(gateway.payoutEscrow(id)).rejects.toMatchObject({ code: 'escrow_not_released' });
    await signInAs('company');
    await gateway.releaseEscrow(id);
    later();
    await signInAs('candidate');
    expect((await gateway.payoutEscrow(id)).payoutStatus).toBe('pending');
    later();
    expect((await gateway.payoutEscrow(id)).payoutStatus).toBe('paid');
    expect((await gateway.getBalances(id)).candidatePayable.balanceCents).toBe(0);
  });

  it('seeds one gig per escrow state for the standalone harness', async () => {
    const gateway = createFixtureGateway({ seeded: true });
    await signInAs('company');
    const gigs = await gateway.listMyGigs();
    const states = await Promise.all(
      gigs.map(async (g) => {
        const escrow = await gateway.getEscrow(g.id);
        return escrow && `${escrow.status}:${escrow.payoutStatus}`;
      }),
    );
    expect(states.sort()).toEqual(
      [
        'disputed:null',
        'funded:null',
        'pending:null',
        'refunded:null',
        'refunding:null',
        'released:null',
        'released:paid',
        'released:pending',
      ].sort(),
    );
    await signInAs('candidate');
    expect((await gateway.listMyBids()).map((b) => b.status)).toEqual(Array(8).fill('accepted'));
  });
});

describe('standalone harness examples', () => {
  it('fill more than one page of every list, with names to read and names refused', async () => {
    const gateway = createFixtureGateway({ seeded: true, bulk: true });
    await signInAs('company');
    const own = await gateway.listMyGigs();
    expect(own).toHaveLength(100);
    expect(await gateway.listMyGigs(own.at(-1)!.id)).not.toHaveLength(0);
    const popular = own.find((g) => g.title === 'Popular gig')!;
    const bids = await gateway.listBids(popular.id);
    expect(bids).toHaveLength(100);
    expect(await gateway.listBids(popular.id, bids.at(-1)!.id)).not.toHaveLength(0);
    const names = await Promise.allSettled(
      bids.slice(0, 4).map((b) => gateway.getPersonName(b.profileId)),
    );
    expect(new Set(names.map((n) => n.status))).toEqual(new Set(['fulfilled', 'rejected']));

    await signInAs('candidate');
    for (const list of [gateway.listGigs, gateway.listMyBids]) {
      const first = await list();
      expect(first).toHaveLength(100);
      expect(await list(first.at(-1)!.id)).not.toHaveLength(0);
    }
  });
});
