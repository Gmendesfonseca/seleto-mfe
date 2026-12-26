import {
  FIXTURE_CANDIDATE_EMAIL,
  FIXTURE_COMPANY_EMAIL,
  FIXTURE_PASSWORD,
  configureAuth,
  getAuth,
} from '@seleto/auth';
import { render } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { MarketplaceApp } from './MarketplaceApp';
import type { MarketplaceGateway } from './gateway';
import type { PollOptions } from './polling';
import type { Balances, Bid, Escrow, Gig, MyBid } from './types';

export async function signInAs(role: 'company' | 'candidate') {
  const data = new Map<string, string>();
  configureAuth({
    apiUrl: 'http://api.test/api/v1',
    fixtures: true,
    storage: {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => void data.set(key, value),
      removeItem: (key) => void data.delete(key),
    },
  });
  const email = role === 'company' ? FIXTURE_COMPANY_EMAIL : FIXTURE_CANDIDATE_EMAIL;
  await getAuth().signIn(email, FIXTURE_PASSWORD);
}

export const FAST_POLL: PollOptions = {
  timeoutMs: 80,
  initialDelayMs: 10,
  factor: 1.5,
  maxDelayMs: 20,
};

export function fakeGateway(overrides: Partial<MarketplaceGateway> = {}): MarketplaceGateway {
  return {
    listGigs: async () => [],
    listMyGigs: async () => [],
    listMyBids: async () => [],
    createGig: async () => {
      throw new Error('createGig not stubbed');
    },
    listBids: async () => [],
    createBid: async () => {
      throw new Error('createBid not stubbed');
    },
    acceptBid: async () => {
      throw new Error('acceptBid not stubbed');
    },
    getEscrow: async () => null,
    fundEscrow: async () => {
      throw new Error('fundEscrow not stubbed');
    },
    releaseEscrow: async () => {
      throw new Error('releaseEscrow not stubbed');
    },
    disputeEscrow: async () => {
      throw new Error('disputeEscrow not stubbed');
    },
    refundEscrow: async () => {
      throw new Error('refundEscrow not stubbed');
    },
    payoutEscrow: async () => {
      throw new Error('payoutEscrow not stubbed');
    },
    getBalances: async (gigId) => balances(gigId),
    getPersonName: async () => null,
    ...overrides,
  };
}

export const gig = (overrides: Partial<Gig> = {}): Gig => ({
  id: 7,
  companyId: 'fixture-company',
  title: 'Landing page',
  description: 'Build it',
  budgetCents: 100000,
  currency: 'BRL',
  status: 'open',
  ...overrides,
});

export const bid = (overrides: Partial<Bid> = {}): Bid => ({
  id: 3,
  gigId: 7,
  profileId: 'fixture-candidate',
  amountCents: 90000,
  message: 'I can do it',
  status: 'pending',
  ...overrides,
});

export const myBid = (overrides: Partial<MyBid> = {}): MyBid => ({
  ...bid(),
  gig: { id: 7, title: 'Landing page', status: 'open' },
  ...overrides,
});

export const balances = (
  gigId = 7,
  escrowCents: number | null = null,
  payableCents: number | null = null,
): Balances => ({
  escrow: { account: `escrow:${gigId}`, balanceCents: escrowCents },
  candidatePayable: { account: 'candidate_payable:fixture-candidate', balanceCents: payableCents },
});

export const escrow = (overrides: Partial<Escrow> = {}): Escrow => ({
  id: 1,
  gigId: 7,
  amountCents: 90000,
  currency: 'BRL',
  status: 'pending',
  disputedAt: null,
  disputeReason: null,
  disputedBy: null,
  refundedAt: null,
  payoutStatus: null,
  ...overrides,
});

export function renderAt(
  path: string,
  gateway: MarketplaceGateway,
  polling: PollOptions = FAST_POLL,
) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="/marketplace/*"
          element={<MarketplaceApp gateway={gateway} polling={polling} />}
        />
      </Routes>
    </MemoryRouter>,
  );
}
