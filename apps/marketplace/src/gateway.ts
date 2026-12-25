import type { Balances, Bid, BidInput, Escrow, Gig, GigInput, MyBid } from './types';

export type FieldErrors = Record<string, string[]>;

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string | null,
    public readonly fields: FieldErrors = {},
  ) {
    super(code ?? `Request failed with status ${status}`);
    this.name = 'ApiError';
  }

  /** A 404 is what the API answers for another company's gig, so both read as "not yours". */
  get isForbidden() {
    return this.status === 403 || this.status === 404;
  }
}

export interface MarketplaceGateway {
  listGigs(): Promise<Gig[]>;
  listMyGigs(): Promise<Gig[]>;
  listMyBids(): Promise<MyBid[]>;
  createGig(input: GigInput): Promise<Gig>;
  listBids(gigId: number): Promise<Bid[]>;
  createBid(gigId: number, input: BidInput): Promise<Bid>;
  acceptBid(gigId: number, bidId: number): Promise<{ gig: Gig; bid: Bid }>;
  /** Resolves to null while the gig has no escrow (not awarded yet). */
  getEscrow(gigId: number): Promise<Escrow | null>;
  fundEscrow(gigId: number): Promise<Escrow>;
  releaseEscrow(gigId: number): Promise<Escrow>;
  disputeEscrow(gigId: number, reason: string): Promise<Escrow>;
  refundEscrow(gigId: number): Promise<Escrow>;
  payoutEscrow(gigId: number): Promise<Escrow>;
  /** Rejects with `gig_not_awarded` (409) before a bid is accepted and `ledger_unavailable` (502) when the ledger cannot be reached. */
  getBalances(gigId: number): Promise<Balances>;
}
