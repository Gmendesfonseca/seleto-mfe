import type { CandidateMatch } from './types';

export const BEST_CANDIDATES_LIMIT = 20;

export async function fetchBestCandidates(
  { apiUrl, vacancyId, token }: { apiUrl: string; vacancyId: string; token: string },
  signal?: AbortSignal,
): Promise<CandidateMatch[]> {
  const url = `${apiUrl.replace(/\/+$/, '')}/vacancies/${encodeURIComponent(vacancyId)}/best-candidates?limit=${BEST_CANDIDATES_LIMIT}`;
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    signal,
  });
  if (!response.ok) {
    throw new Error(`Request failed with status ${response.status}`);
  }
  const body: unknown = await response.json();
  if (!Array.isArray(body)) {
    throw new Error('Unexpected response: expected an array of candidates');
  }
  return body as CandidateMatch[];
}
