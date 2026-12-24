import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { fixtureToken } from '@seleto/auth';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import RankingPage from './RankingPage';
import { signInWithToken } from './test-auth';
import type { CandidateMatch } from './types';

const baseProps = { vacancyId: 'v-1', apiUrl: 'http://api.test/api/v1' };
const accessToken = fixtureToken({ sub: 'user-1', companyId: 'company-1', typ: 'access' });

// The payload as the API sends it, where a score may be a numeric string.
function candidate(
  id: string,
  matchScore: number | string,
): Omit<CandidateMatch, 'matchScore'> & { matchScore: number | string } {
  return {
    id,
    personId: `person-${id}`,
    vacancyId: 'v-1',
    matchScore,
    competenceScore: 50,
    experienceScore: 50,
    educationScore: 50,
    locationScore: 50,
    salaryScore: 50,
    matchedCompetences: 2,
    totalRequiredCompetences: 4,
    calculatedAt: '2026-11-20T12:00:00.000Z',
    displayName: id,
    applicationStatus: null,
  };
}

function rowNames() {
  return screen
    .getAllByTestId('ranking-row')
    .map((row) => within(row).getByRole('heading').textContent);
}

function mockFetchOnce(body: unknown, init: { ok?: boolean; status?: number } = {}) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: init.ok ?? true,
    status: init.status ?? 200,
    json: async () => body,
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('RankingPage', () => {
  beforeEach(async () => {
    vi.unstubAllGlobals();
    await signInWithToken(accessToken);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('lists the fixture candidates ordered by match score, highest first', () => {
    render(<RankingPage {...baseProps} useFixtures />);
    expect(rowNames()).toEqual([
      'Ana Souza',
      'Diego Alves',
      'Bruno Lima',
      'Carla Mota',
      'Elisa Prado',
    ]);
  });

  it('does not call the API in fixture mode', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    render(<RankingPage {...baseProps} useFixtures />);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sorts numeric-string scores numerically, not lexicographically', async () => {
    mockFetchOnce([candidate('low', '9.5'), candidate('high', '73.32'), candidate('mid', 58.77)]);
    render(<RankingPage {...baseProps} />);
    await screen.findAllByTestId('ranking-row');
    expect(rowNames()).toEqual(['high', 'mid', 'low']);
  });

  it('reverses the order with the sort toggle', async () => {
    const user = userEvent.setup();
    render(<RankingPage {...baseProps} useFixtures />);
    await user.click(screen.getByRole('button', { name: 'Highest score first' }));
    expect(rowNames()[0]).toBe('Elisa Prado');
    expect(screen.getByRole('button', { name: 'Lowest score first' })).toBeInTheDocument();
  });

  it('shows the per-dimension breakdown for each candidate', () => {
    render(<RankingPage {...baseProps} useFixtures />);
    const [first] = screen.getAllByTestId('ranking-row');
    for (const label of ['Competences', 'Experience', 'Education', 'Location', 'Salary']) {
      expect(within(first).getByRole('progressbar', { name: label })).toBeInTheDocument();
    }
    expect(within(first).getByRole('progressbar', { name: 'Match score' })).toHaveValue(73.32);
  });

  it('shows a loading state, then the ranking', async () => {
    mockFetchOnce([candidate('a', 10)]);
    render(<RankingPage {...baseProps} />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading candidates');
    await screen.findByTestId('ranking-row');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('requests best-candidates with the limit and the bearer token', async () => {
    const fetchMock = mockFetchOnce([]);
    render(<RankingPage {...baseProps} />);
    await screen.findByText(/No candidates/);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test/api/v1/vacancies/v-1/best-candidates?limit=20');
    expect(new Headers(init.headers).get('Authorization')).toBe(`Bearer ${accessToken}`);
  });

  it('reads the dimension scores and counts from the nested API shape', async () => {
    mockFetchOnce([
      {
        id: 'm-1',
        personId: 'person-1',
        vacancyId: 'v-1',
        matchScore: '73.32',
        scoreBreakdown: {
          competence_match: 79.55,
          experience_match: 50,
          education_match: 60,
          location_match: 100,
          salary_match: 100,
        },
        matchedCompetencesCount: 3,
        totalCompetencesCount: 5,
      },
    ]);
    render(<RankingPage {...baseProps} />);
    const row = await screen.findByTestId('ranking-row');
    expect(within(row).getByText('3/5 competences')).toBeInTheDocument();
    const scores = within(row)
      .getAllByRole('progressbar')
      .map((bar) => (bar as HTMLProgressElement).value);
    expect(scores).toEqual([73.32, 79.55, 50, 60, 100, 100]);
  });

  it('shows the candidate name and the vacancy title the API provides', async () => {
    mockFetchOnce([
      {
        id: 'm-1',
        personId: '96d33468-aaaa-bbbb-cccc-000000000000',
        vacancyId: 'v-1',
        matchScore: 70,
        candidateName: 'Ana Souza',
        vacancyTitle: 'Backend Engineer',
      },
    ]);
    render(<RankingPage {...baseProps} />);
    expect(await screen.findByRole('heading', { name: 'Ana Souza' })).toBeInTheDocument();
    expect(screen.getByText('Backend Engineer')).toBeInTheDocument();
    expect(screen.queryByText(/Candidate 96d33468/)).not.toBeInTheDocument();
  });

  it('falls back to the short id and the vacancy id when the API sends no names', async () => {
    mockFetchOnce([
      {
        id: 'm-1',
        personId: '96d33468-aaaa-bbbb-cccc-000000000000',
        vacancyId: 'v-1',
        matchScore: 70,
      },
    ]);
    render(<RankingPage {...baseProps} />);
    expect(await screen.findByRole('heading', { name: 'Candidate 96d33468' })).toBeInTheDocument();
    expect(screen.getByText('Vacancy v-1')).toBeInTheDocument();
  });

  it('shows the vacancy title in fixture mode', () => {
    render(<RankingPage {...baseProps} useFixtures />);
    expect(screen.getByText('Senior Backend Engineer')).toBeInTheDocument();
  });

  it('shows an empty state when the vacancy has no matches', async () => {
    mockFetchOnce([]);
    render(<RankingPage {...baseProps} />);
    expect(await screen.findByText(/No candidates have been matched/)).toBeInTheDocument();
    expect(screen.queryByTestId('ranking-row')).not.toBeInTheDocument();
  });

  it('shows an error with a retry that recovers', async () => {
    const user = userEvent.setup();
    mockFetchOnce({}, { ok: false, status: 500 });
    render(<RankingPage {...baseProps} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('status 500');

    mockFetchOnce([candidate('a', 10)]);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.getAllByTestId('ranking-row')).toHaveLength(1));
  });

  it('treats a non-array response as an error', async () => {
    mockFetchOnce({ message: 'nope' });
    render(<RankingPage {...baseProps} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('expected an array');
  });
});
