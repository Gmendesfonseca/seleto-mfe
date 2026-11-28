export interface CandidateMatch {
  id: string;
  personId: string;
  vacancyId: string;
  /** The API may serialize decimals as strings. */
  matchScore: number | string;
  competenceScore: number | string;
  experienceScore: number | string;
  educationScore: number | string;
  locationScore: number | string;
  salaryScore: number | string;
  matchedCompetences: number;
  totalRequiredCompetences: number;
  calculatedAt: string;
  /** Fixture-only convenience; the API exposes just `personId`. */
  displayName?: string;
}

export interface RankingPageProps {
  vacancyId: string;
  apiUrl: string;
  token: string;
  useFixtures?: boolean;
}
