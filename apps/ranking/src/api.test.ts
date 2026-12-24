import { describe, expect, it } from 'vitest';
import { toCandidateMatch } from './api';

const identity = {
  id: 'm-1',
  personId: 'person-1',
  vacancyId: 'v-1',
  calculatedAt: '2026-11-20T12:00:00.000Z',
};

const domain = {
  ...identity,
  matchScore: 73.32,
  competenceScore: 79.55,
  experienceScore: 50,
  educationScore: 60,
  locationScore: 100,
  salaryScore: 0,
  matchedCompetences: 3,
  totalRequiredCompetences: 5,
  displayName: 'Ana Souza',
  vacancyTitle: 'Backend Engineer',
  applicationStatus: null,
};

describe('toCandidateMatch', () => {
  it('reads the nested API spelling into numeric domain fields', () => {
    const match = toCandidateMatch({
      ...identity,
      matchScore: '73.32',
      scoreBreakdown: {
        competence_match: '79.55',
        experience_match: 50,
        education_match: '60',
        location_match: 100,
        salary_match: 'n/a',
      },
      matchedCompetencesCount: 3,
      totalCompetencesCount: 5,
      candidateName: 'Ana Souza',
      vacancyTitle: 'Backend Engineer',
    });

    expect(match).toStrictEqual(domain);
  });

  it('reads the flat spelling into the same domain fields', () => {
    const match = toCandidateMatch({
      ...identity,
      matchScore: 73.32,
      competenceScore: '79.55',
      experienceScore: '50',
      educationScore: 60,
      locationScore: '100',
      salaryScore: null,
      matchedCompetences: 3,
      totalRequiredCompetences: 5,
      displayName: 'Ana Souza',
      vacancyTitle: 'Backend Engineer',
    });

    expect(match).toStrictEqual(domain);
  });
});
