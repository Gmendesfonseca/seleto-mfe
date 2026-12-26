import { getAuth } from '@seleto/auth';

export const VACANCY_PAGE_SIZE = 10;

export interface VacancySummary {
  id: string;
  title: string;
  status: string;
}

export interface VacancyPage {
  items: VacancySummary[];
  page: number;
  lastPage: number;
  total: number;
}

/** The vacancy is not one this company can open: unknown, malformed or someone else's. */
export class VacancyRejected extends Error {}

export interface VacancySource {
  list(page: number, signal?: AbortSignal): Promise<VacancyPage>;
  get(id: string, signal?: AbortSignal): Promise<VacancySummary>;
}

const summary = ({ id, title, status }: VacancySummary) => ({ id, title, status });

const TITLES: [string, string][] = [
  ['Senior Backend Engineer', 'published'],
  ['Product Designer', 'published'],
  ['Data Analyst', 'draft'],
  ['QA Engineer', 'closed'],
  ['Frontend Engineer', 'published'],
  ['Engineering Manager', 'paused'],
  ['Support Specialist', 'published'],
  ['DevOps Engineer', 'expired'],
  ['Technical Writer', 'draft'],
  ['Account Executive', 'published'],
  ['Recruiter', 'published'],
  ['Security Analyst', 'closed'],
];

/** More than one page of vacancies; `demo` is the one the ranking fixtures belong to. */
export const FIXTURE_VACANCIES: VacancySummary[] = TITLES.map(([title, status], index) => ({
  id: index === 0 ? 'demo' : `fixture-vacancy-${index + 1}`,
  title,
  status,
}));

const fixtureSource: VacancySource = {
  async list(page) {
    const start = (page - 1) * VACANCY_PAGE_SIZE;
    return {
      items: FIXTURE_VACANCIES.slice(start, start + VACANCY_PAGE_SIZE),
      page,
      lastPage: Math.ceil(FIXTURE_VACANCIES.length / VACANCY_PAGE_SIZE),
      total: FIXTURE_VACANCIES.length,
    };
  },
  async get(id) {
    const found = FIXTURE_VACANCIES.find((vacancy) => vacancy.id === id);
    if (!found) throw new VacancyRejected();
    return found;
  },
};

export function createVacancySource({
  apiUrl = '',
  useFixtures,
}: {
  apiUrl?: string;
  useFixtures: boolean;
}): VacancySource {
  if (useFixtures) return fixtureSource;
  const base = `${apiUrl.replace(/\/+$/, '')}/vacancies`;
  const request = (url: string, signal?: AbortSignal) =>
    getAuth().authFetch(url, { headers: { Accept: 'application/json' }, signal });
  const failed = (response: Response) => new Error(`Request failed with status ${response.status}`);

  return {
    async list(page, signal) {
      const response = await request(`${base}?page=${page}&limit=${VACANCY_PAGE_SIZE}`, signal);
      if (!response.ok) throw failed(response);
      const { data, meta } = (await response.json()) as {
        data: VacancySummary[];
        meta: { total: number; lastPage: number };
      };
      return { items: data.map(summary), page, lastPage: meta.lastPage, total: meta.total };
    },
    async get(id, signal) {
      const response = await request(`${base}/${encodeURIComponent(id)}`, signal);
      // The API answers 404 for another company's vacancy and 400 for an id that is not one.
      if ([400, 403, 404].includes(response.status)) throw new VacancyRejected();
      if (!response.ok) throw failed(response);
      return summary((await response.json()) as VacancySummary);
    },
  };
}
