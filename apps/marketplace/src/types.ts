export interface Gig {
  id: number;
  companyId: string;
  title: string;
  description: string;
  budgetCents: number;
  currency: string;
  status: 'open' | 'awarded';
}

export interface Bid {
  id: number;
  gigId: number;
  profileId: string;
  amountCents: number;
  message: string | null;
  status: 'pending' | 'accepted' | 'rejected';
}

export interface MyBid extends Bid {
  gig: Pick<Gig, 'id' | 'title' | 'status'>;
}

/** The API may add statuses before this screen knows them, so any string is accepted. */
export type EscrowStatus =
  | 'pending'
  | 'funded'
  | 'released'
  | 'disputed'
  | 'refunding'
  | 'refunded'
  | (string & {});

export interface Escrow {
  id: number;
  gigId: number;
  amountCents: number;
  currency: string;
  status: EscrowStatus;
  disputedAt: string | null;
  disputeReason: string | null;
  disputedBy: 'company' | 'candidate' | null;
  refundedAt: string | null;
  payoutStatus: 'pending' | 'paid' | (string & {}) | null;
}

export interface AccountBalance {
  account: string;
  /** null while the ledger has no such account yet. */
  balanceCents: number | null;
}

export interface Balances {
  escrow: AccountBalance;
  candidatePayable: AccountBalance;
}

export interface GigInput {
  title: string;
  description: string;
  budgetCents: number;
}

export interface BidInput {
  amountCents: number;
  message: string;
}

export interface MarketplaceModuleProps {
  /** Same-origin prefix that reaches the marketplace API. */
  marketplaceApiUrl?: string;
  /** Identity API, where candidate names are read. Without it bids show a short id. */
  apiUrl?: string;
  useFixtures?: boolean;
}
