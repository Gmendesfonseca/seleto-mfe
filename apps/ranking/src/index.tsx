import { createRoot } from 'react-dom/client';
import RankingPage from './RankingPage';

// Standalone harness: the remote can be developed without the host.
createRoot(document.getElementById('root')!).render(
  <RankingPage vacancyId="demo" apiUrl="http://localhost:3000/api/v1" token="" useFixtures />,
);
