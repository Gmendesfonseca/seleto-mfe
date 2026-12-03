import { useAuthState } from '@seleto/auth';
import { Route, Routes } from 'react-router-dom';
import { CandidateGigDetail } from './CandidateGigDetail';
import { CandidateGigs } from './CandidateGigs';
import { CompanyGigDetail } from './CompanyGigDetail';
import { CompanyGigs } from './CompanyGigs';
import { MarketplaceProvider } from './context';
import type { MarketplaceGateway } from './gateway';
import type { PollOptions } from './polling';
import './marketplace.css';

function Screens() {
  const { session } = useAuthState();
  if (!session) return <p className="mkt-message">Sign in to use the marketplace.</p>;
  const company = session.role === 'company';
  return (
    <>
      <h2>{company ? 'Marketplace: your gigs' : 'Marketplace: open gigs'}</h2>
      <Routes>
        <Route
          index
          element={
            company ? <CompanyGigs session={session} /> : <CandidateGigs session={session} />
          }
        />
        <Route
          path="gigs/:gigId"
          element={
            company ? (
              <CompanyGigDetail session={session} />
            ) : (
              <CandidateGigDetail session={session} />
            )
          }
        />
        <Route path="*" element={<p className="mkt-message">Page not found.</p>} />
      </Routes>
    </>
  );
}

export function MarketplaceApp({
  gateway,
  polling,
}: {
  gateway: MarketplaceGateway;
  polling?: PollOptions;
}) {
  return (
    <MarketplaceProvider gateway={gateway} polling={polling}>
      <div className="mkt">
        <Screens />
      </div>
    </MarketplaceProvider>
  );
}
