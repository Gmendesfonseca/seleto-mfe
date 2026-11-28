import { useEffect, useState } from 'react';
import { fetchBestCandidates } from './api';
import { fixtureCandidates } from './fixtures';
import type { CandidateMatch, RankingPageProps } from './types';

export type CandidatesState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'success'; candidates: CandidateMatch[] };

const FIXTURE_STATE: CandidatesState = { status: 'success', candidates: fixtureCandidates };

export function useCandidates({ vacancyId, apiUrl, token, useFixtures }: RankingPageProps) {
  const [attempt, setAttempt] = useState(0);
  // A result only counts for the request that produced it, so a change of vacancy or a retry
  // shows "loading" again without resetting state inside the effect.
  const requestKey = JSON.stringify([apiUrl, vacancyId, token, attempt]);
  const [settled, setSettled] = useState<{ key: string; state: CandidatesState } | null>(null);

  useEffect(() => {
    if (useFixtures) return;
    const controller = new AbortController();
    fetchBestCandidates({ apiUrl, vacancyId, token }, controller.signal)
      .then((candidates) =>
        setSettled({ key: requestKey, state: { status: 'success', candidates } }),
      )
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        const message = error instanceof Error ? error.message : 'Unknown error';
        setSettled({ key: requestKey, state: { status: 'error', message } });
      });
    return () => controller.abort();
  }, [apiUrl, vacancyId, token, useFixtures, requestKey]);

  let state: CandidatesState = { status: 'loading' };
  if (useFixtures) state = FIXTURE_STATE;
  else if (settled?.key === requestKey) state = settled.state;

  return { state, retry: () => setAttempt((n) => n + 1) };
}
