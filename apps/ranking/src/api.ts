import { getAuth } from '@seleto/auth';
import { toScore } from './score';
import type { CandidateMatch } from './types';

export const BEST_CANDIDATES_LIMIT = 20;

type WireScore = number | string | null;

// The API nests the dimension scores under scoreBreakdown and names the counts differently; the flat
// spelling is accepted too. Decimals may arrive as strings.
interface ApiCandidateMatch {
  id: string;
  personId: string;
  vacancyId: string;
  calculatedAt: string;
  matchScore?: WireScore;
  competenceScore?: WireScore;
  experienceScore?: WireScore;
  educationScore?: WireScore;
  locationScore?: WireScore;
  salaryScore?: WireScore;
  scoreBreakdown?: {
    competence_match?: WireScore;
    experience_match?: WireScore;
    education_match?: WireScore;
    location_match?: WireScore;
    salary_match?: WireScore;
  };
  matchedCompetences?: number;
  totalRequiredCompetences?: number;
  matchedCompetencesCount?: number;
  totalCompetencesCount?: number;
  displayName?: string;
  candidateName?: string | null;
  vacancyTitle?: string | null;
  applicationStatus?: string | null;
}

export function toCandidateMatch(match: ApiCandidateMatch): CandidateMatch {
  const breakdown = match.scoreBreakdown;
  return {
    id: match.id,
    personId: match.personId,
    vacancyId: match.vacancyId,
    calculatedAt: match.calculatedAt,
    matchScore: toScore(match.matchScore),
    competenceScore: toScore(match.competenceScore ?? breakdown?.competence_match),
    experienceScore: toScore(match.experienceScore ?? breakdown?.experience_match),
    educationScore: toScore(match.educationScore ?? breakdown?.education_match),
    locationScore: toScore(match.locationScore ?? breakdown?.location_match),
    salaryScore: toScore(match.salaryScore ?? breakdown?.salary_match),
    matchedCompetences: match.matchedCompetences ?? match.matchedCompetencesCount ?? 0,
    totalRequiredCompetences: match.totalRequiredCompetences ?? match.totalCompetencesCount ?? 0,
    displayName: match.displayName ?? match.candidateName ?? undefined,
    vacancyTitle: match.vacancyTitle ?? undefined,
    applicationStatus: match.applicationStatus ?? null,
  };
}

export async function fetchBestCandidates(
  { apiUrl, vacancyId }: { apiUrl: string; vacancyId: string },
  signal?: AbortSignal,
): Promise<CandidateMatch[]> {
  const url = `${apiUrl.replace(/\/+$/, '')}/vacancies/${encodeURIComponent(vacancyId)}/best-candidates?limit=${BEST_CANDIDATES_LIMIT}`;
  const response = await getAuth().authFetch(url, {
    headers: { Accept: 'application/json' },
    signal,
  });
  if (!response.ok) {
    throw new Error(`Request failed with status ${response.status}`);
  }
  const body: unknown = await response.json();
  if (!Array.isArray(body)) {
    throw new Error('Unexpected response: expected an array of candidates');
  }
  return (body as ApiCandidateMatch[]).map(toCandidateMatch);
}
