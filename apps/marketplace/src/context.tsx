import { createContext, useContext, useState, type ReactNode } from 'react';
import type { MarketplaceGateway } from './gateway';
import type { PagedList } from './pagedList';
import { DEFAULT_POLL, type PollOptions } from './polling';

interface MarketplaceContext {
  gateway: MarketplaceGateway;
  polling: PollOptions;
  /** Paged lists by name, kept while the marketplace is mounted. */
  lists: Map<string, PagedList<{ id: number }>>;
}

const Context = createContext<MarketplaceContext | null>(null);

export function MarketplaceProvider({
  gateway,
  polling = DEFAULT_POLL,
  children,
}: {
  gateway: MarketplaceGateway;
  polling?: PollOptions;
  children: ReactNode;
}) {
  const [lists] = useState(() => new Map<string, PagedList<{ id: number }>>());
  return <Context.Provider value={{ gateway, polling, lists }}>{children}</Context.Provider>;
}

export function useMarketplace(): MarketplaceContext {
  const context = useContext(Context);
  if (!context) throw new Error('useMarketplace must be used inside MarketplaceProvider');
  return context;
}
