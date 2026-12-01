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
  /** Candidate name (the API's `candidateName`); absent when the API has none. */
  displayName?: string;
  vacancyTitle?: string;
  /** Status of the person's application to this vacancy; null when there is none. */
  applicationStatus: string | null;
}

export interface RankingPageProps {
  vacancyId: string;
  apiUrl: string;
  token: string;
  useFixtures?: boolean;
  /** Phoenix socket endpoint for live status updates; no socket is opened without it. */
  notificationsSocketUrl?: string;
}
