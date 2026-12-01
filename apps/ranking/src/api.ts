import type { CandidateMatch } from './types';

export const BEST_CANDIDATES_LIMIT = 20;

// The API nests the dimension scores under scoreBreakdown and names the counts differently.
interface ApiCandidateMatch extends Partial<Omit<CandidateMatch, 'vacancyTitle'>> {
  scoreBreakdown?: Record<
    'competence_match' | 'experience_match' | 'education_match' | 'location_match' | 'salary_match',
    number | string
  >;
  matchedCompetencesCount?: number;
  totalCompetencesCount?: number;
  candidateName?: string | null;
  vacancyTitle?: string | null;
}

export function toCandidateMatch(match: ApiCandidateMatch): CandidateMatch {
  const {
    scoreBreakdown: breakdown,
    matchedCompetencesCount,
    totalCompetencesCount,
    candidateName,
    vacancyTitle,
  } = match;
  return {
    ...match,
    displayName: match.displayName ?? candidateName ?? undefined,
    vacancyTitle: vacancyTitle ?? undefined,
    applicationStatus: match.applicationStatus ?? null,
    competenceScore: match.competenceScore ?? breakdown?.competence_match ?? 0,
    experienceScore: match.experienceScore ?? breakdown?.experience_match ?? 0,
    educationScore: match.educationScore ?? breakdown?.education_match ?? 0,
    locationScore: match.locationScore ?? breakdown?.location_match ?? 0,
    salaryScore: match.salaryScore ?? breakdown?.salary_match ?? 0,
    matchedCompetences: match.matchedCompetences ?? matchedCompetencesCount ?? 0,
    totalRequiredCompetences: match.totalRequiredCompetences ?? totalCompetencesCount ?? 0,
  } as CandidateMatch;
}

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
  return (body as ApiCandidateMatch[]).map(toCandidateMatch);
}
