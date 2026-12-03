import { createContext, useContext, type ReactNode } from 'react';
import type { MarketplaceGateway } from './gateway';
import { DEFAULT_POLL, type PollOptions } from './polling';

interface MarketplaceContext {
  gateway: MarketplaceGateway;
  polling: PollOptions;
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
  return <Context.Provider value={{ gateway, polling }}>{children}</Context.Provider>;
}

export function useMarketplace(): MarketplaceContext {
  const context = useContext(Context);
  if (!context) throw new Error('useMarketplace must be used inside MarketplaceProvider');
  return context;
}
