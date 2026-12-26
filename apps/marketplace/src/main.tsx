import {
  FIXTURE_CANDIDATE_EMAIL,
  FIXTURE_COMPANY_EMAIL,
  FIXTURE_PASSWORD,
  configureAuth,
  getAuth,
  useAuthState,
} from '@seleto/auth';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { MarketplaceApp } from './MarketplaceApp';
import { createFixtureGateway } from './fixtureGateway';

// Standalone harness: the module can be developed without the host. It signs in as the fixture
// company, or as the candidate with `?as=candidate`, over one example gig per escrow state.
const gateway = createFixtureGateway({ seeded: true, bulk: true });

function Harness() {
  const { status } = useAuthState();
  if (status !== 'signedIn') return <p>Signing in...</p>;
  return (
    <MemoryRouter initialEntries={['/marketplace']}>
      <Routes>
        <Route path="/marketplace/*" element={<MarketplaceApp gateway={gateway} />} />
      </Routes>
    </MemoryRouter>
  );
}

const candidate = new URLSearchParams(window.location.search).get('as') === 'candidate';
configureAuth({ apiUrl: 'http://localhost:3000/api/v1', fixtures: true });
void getAuth().signIn(
  candidate ? FIXTURE_CANDIDATE_EMAIL : FIXTURE_COMPANY_EMAIL,
  FIXTURE_PASSWORD,
);
createRoot(document.getElementById('root')!).render(<Harness />);
