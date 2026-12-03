import { lazy, Suspense, useState } from 'react';
import { config } from './config';
import { RemoteErrorBoundary } from './RemoteErrorBoundary';

const loadMarketplace = () => lazy(() => import('marketplace/MarketplaceModule'));

export function MarketplaceRoute() {
  // A rejected React.lazy is cached forever, so a retry needs a fresh lazy component.
  const [Marketplace, setMarketplace] = useState(loadMarketplace);

  return (
    <RemoteErrorBoundary name="marketplace" onRetry={() => setMarketplace(loadMarketplace)}>
      <Suspense fallback={<output className="notice">Loading marketplace module...</output>}>
        <Marketplace
          marketplaceApiUrl={config.marketplaceApiUrl}
          ledgerApiUrl={config.ledgerApiUrl}
          useFixtures={config.useFixtures}
        />
      </Suspense>
    </RemoteErrorBoundary>
  );
}
