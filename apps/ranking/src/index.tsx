import {
  FIXTURE_COMPANY_EMAIL,
  FIXTURE_PASSWORD,
  configureAuth,
  getAuth,
  useAuthState,
} from '@seleto/auth';
import { createRoot } from 'react-dom/client';
import RankingPage from './RankingPage';

// Standalone harness: the remote can be developed without the host, signed in as the fixture company.
function Harness() {
  const { status } = useAuthState();
  if (status !== 'signedIn') return <p>Signing in...</p>;
  return <RankingPage vacancyId="demo" apiUrl="http://localhost:3000/api/v1" useFixtures />;
}

configureAuth({ apiUrl: 'http://localhost:3000/api/v1', fixtures: true });
void getAuth().signIn(FIXTURE_COMPANY_EMAIL, FIXTURE_PASSWORD);
createRoot(document.getElementById('root')!).render(<Harness />);
