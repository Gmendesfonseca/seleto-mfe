import type { CandidateMatch } from './types';

export function toScore(value: number | string | null | undefined): number {
  const parsed = typeof value === 'number' ? value : Number.parseFloat(value ?? '');
  return Number.isFinite(parsed) ? parsed : 0;
}

export function clampPercent(score: number): number {
  return Math.min(100, Math.max(0, score));
}

export function sortByScore(
  candidates: readonly CandidateMatch[],
  direction: 'desc' | 'asc' = 'desc',
): CandidateMatch[] {
  const sign = direction === 'desc' ? -1 : 1;
  return [...candidates].sort((a, b) => sign * (toScore(a.matchScore) - toScore(b.matchScore)));
}

export const DIMENSIONS = [
  { key: 'competenceScore', label: 'Competences' },
  { key: 'experienceScore', label: 'Experience' },
  { key: 'educationScore', label: 'Education' },
  { key: 'locationScore', label: 'Location' },
  { key: 'salaryScore', label: 'Salary' },
] as const;
