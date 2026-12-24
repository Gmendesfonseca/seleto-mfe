export interface CandidateMatch {
  id: string;
  personId: string;
  vacancyId: string;
  matchScore: number;
  competenceScore: number;
  experienceScore: number;
  educationScore: number;
  locationScore: number;
  salaryScore: number;
  matchedCompetences: number;
  totalRequiredCompetences: number;
  calculatedAt: string;
  /** Candidate name (the API's `candidateName`); absent when the API has none. */
  displayName?: string;
  vacancyTitle?: string;
  applicationStatus: string | null;
}

export interface RankingPageProps {
  vacancyId: string;
  apiUrl: string;
  useFixtures?: boolean;
  notificationsSocketUrl?: string;
}
