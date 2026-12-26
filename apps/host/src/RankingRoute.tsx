import { lazy, Suspense, useState } from 'react';
import { useParams } from 'react-router-dom';
import { config } from './config';
import { RemoteErrorBoundary } from './RemoteErrorBoundary';
import type { VacancySource } from './vacancyApi';
import { VacancyGate } from './VacancyGate';

const loadRanking = () => lazy(() => import('ranking/RankingPage'));

export function RankingRoute({ source }: { source: VacancySource }) {
  const { id = '' } = useParams();
  // A rejected React.lazy is cached forever, so a retry needs a fresh lazy component.
  const [RankingPage, setRankingPage] = useState(loadRanking);

  return (
    <VacancyGate id={id} source={source}>
      <RemoteErrorBoundary name="ranking" onRetry={() => setRankingPage(loadRanking)}>
        <Suspense fallback={<output className="notice">Loading ranking module...</output>}>
          <RankingPage
            vacancyId={id}
            apiUrl={config.apiUrl}
            useFixtures={config.useFixtures}
            notificationsSocketUrl={config.notificationsSocketUrl}
          />
        </Suspense>
      </RemoteErrorBoundary>
    </VacancyGate>
  );
}
