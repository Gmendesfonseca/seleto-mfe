import { useMemo } from 'react';
import { MarketplaceApp } from './MarketplaceApp';
import { sharedFixtureGateway } from './fixtureGateway';
import { createHttpGateway } from './httpGateway';
import type { MarketplaceModuleProps } from './types';

/** Mount under `/marketplace/*`; the routes inside are relative to that. */
export default function MarketplaceModule({
  marketplaceApiUrl = '/marketplace-api',
  apiUrl,
  useFixtures = false,
}: MarketplaceModuleProps) {
  const gateway = useMemo(
    () => (useFixtures ? sharedFixtureGateway() : createHttpGateway(marketplaceApiUrl, apiUrl)),
    [useFixtures, marketplaceApiUrl, apiUrl],
  );
  return <MarketplaceApp gateway={gateway} />;
}
