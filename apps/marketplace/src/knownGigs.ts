import type { Bid, Gig } from './types';

/**
 * The marketplace lists only open gigs and has no read endpoint for a candidate's own bids. What a
 * session has awarded or bid on is remembered here so those screens keep working; it is lost with
 * the tab.
 */
const key = (kind: 'awarded' | 'bids', owner: string) => `seleto.marketplace.${kind}.${owner}`;

function read<T>(storageKey: string): T[] {
  try {
    const raw = sessionStorage.getItem(storageKey);
    return raw ? (JSON.parse(raw) as T[]) : [];
  } catch {
    return [];
  }
}

function upsert<T extends { id: number }>(storageKey: string, item: T) {
  const rest = read<T>(storageKey).filter((existing) => existing.id !== item.id);
  sessionStorage.setItem(storageKey, JSON.stringify([...rest, item]));
}

export const awardedGigs = {
  list: (companyId: string) => read<Gig>(key('awarded', companyId)),
  add: (companyId: string, gig: Gig) => upsert(key('awarded', companyId), gig),
};

export const placedBids = {
  list: (profileId: string) => read<Bid>(key('bids', profileId)),
  add: (profileId: string, bid: Bid) => upsert(key('bids', profileId), bid),
};
