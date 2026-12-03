import type { Bid, BidInput, Escrow, Gig, GigInput, MyBid } from './types';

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
  /** Resolves to null when the ledger has no such account yet. */
  getBalance(account: string): Promise<number | null>;
}
