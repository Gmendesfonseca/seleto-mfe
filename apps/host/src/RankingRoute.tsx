import { lazy, Suspense, useState } from 'react';
import { useParams } from 'react-router-dom';
import { config } from './config';
import { RemoteErrorBoundary } from './RemoteErrorBoundary';

const loadRanking = () => lazy(() => import('ranking/RankingPage'));

export function RankingRoute() {
  const { id = '' } = useParams();
  // A rejected React.lazy is cached forever, so a retry needs a fresh lazy component.
  const [RankingPage, setRankingPage] = useState(loadRanking);

  return (
    <RemoteErrorBoundary onRetry={() => setRankingPage(loadRanking)}>
      <Suspense fallback={<output className="notice">Loading ranking module...</output>}>
        <RankingPage
          vacancyId={id}
          apiUrl={config.apiUrl}
          token={config.token}
          useFixtures={config.useFixtures}
          notificationsSocketUrl={config.notificationsSocketUrl || undefined}
        />
      </Suspense>
    </RemoteErrorBoundary>
  );
}
