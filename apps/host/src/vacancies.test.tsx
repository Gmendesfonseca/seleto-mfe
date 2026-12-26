import {
  FIXTURE_CANDIDATE_EMAIL,
  FIXTURE_COMPANY_EMAIL,
  FIXTURE_PASSWORD,
  configureAuth,
  getAuth,
} from '@seleto/auth';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { createVacancySource, VacancyRejected, type VacancySource } from './vacancyApi';
import { VacancyGate } from './VacancyGate';
import { VacancyList } from './VacancyList';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

async function signIn(email = FIXTURE_COMPANY_EMAIL) {
  configureAuth({ apiUrl: 'http://api.test/api/v1', fixtures: true, storage: memoryStorage() });
  await getAuth().signIn(email, FIXTURE_PASSWORD);
}

function Where() {
  const { pathname, search } = useLocation();
  return <p data-testid="where">{pathname + search}</p>;
}

const at = (path: string, element: React.ReactNode, route = '/vacancies') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path={route} element={element} />
      </Routes>
      <Where />
    </MemoryRouter>,
  );

const app = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
      <Where />
    </MemoryRouter>,
  );

const vacancy = (id: string, title: string, status = 'published') => ({ id, title, status });

const source = (overrides: Partial<VacancySource> = {}): VacancySource => ({
  list: async () => ({ items: [], page: 1, lastPage: 1, total: 0 }),
  get: async (id) => vacancy(id, 'Backend Engineer'),
  ...overrides,
});

describe('choosing a vacancy', () => {
  beforeEach(() => signIn());

  it('lists title and status page by page, keeping the page in the URL', async () => {
    app('/vacancies');
    const link = await screen.findByRole('link', { name: 'Senior Backend Engineer published' });
    expect(link).toHaveAttribute('href', '/vacancies/demo/ranking');
    const list = screen.getByRole('list', { name: 'Your vacancies' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(10);
    expect(screen.queryByRole('link', { name: 'Previous page' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('link', { name: 'Next page' }));

    expect(await screen.findByText('Page 2 of 2, 12 vacancies')).toBeInTheDocument();
    expect(screen.getByTestId('where')).toHaveTextContent('/vacancies?page=2');
    expect(within(screen.getByRole('list')).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByRole('heading', { name: 'Your vacancies' })).toHaveFocus();
    expect(screen.queryByRole('link', { name: 'Next page' })).not.toBeInTheDocument();
  });

  it('opens the ranking of the chosen vacancy under its own URL', async () => {
    app('/vacancies');
    await userEvent.click(await screen.findByRole('link', { name: /Product Designer/ }));

    expect(
      await screen.findByText('Ranking remote for fixture-vacancy-2'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('where')).toHaveTextContent('/vacancies/fixture-vacancy-2/ranking');
    expect(screen.getByText(/Product Designer/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Choose another vacancy' })).toHaveAttribute(
      'href',
      '/vacancies',
    );
  });

  it('keeps a default vacancy in the sidebar next to the list', async () => {
    app('/');
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('link', { name: 'Vacancies' })).toHaveAttribute(
      'href',
      '/vacancies',
    );
    expect(within(nav).getByRole('link', { name: 'Vacancy ranking' })).toHaveAttribute(
      'href',
      '/vacancies/demo/ranking',
    );
  });

  it('says so for a vacancy that is not available, without loading its ranking', async () => {
    app('/vacancies/someone-elses/ranking');
    expect(await screen.findByRole('alert')).toHaveTextContent('This vacancy is not available');
    expect(screen.queryByText(/Ranking remote/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Choose another vacancy' })).toBeInTheDocument();
  });

  it('shows a loading state and then an empty one', async () => {
    at('/vacancies', <VacancyList source={source()} />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading your vacancies');
    expect(await screen.findByText('You have no vacancies yet.')).toBeInTheDocument();
  });

  it('offers a retry when the list cannot be loaded', async () => {
    const list = vi
      .fn()
      .mockRejectedValueOnce(new Error('Request failed with status 500'))
      .mockResolvedValue({ items: [vacancy('v1', 'QA')], page: 1, lastPage: 1, total: 1 });
    at('/vacancies', <VacancyList source={source({ list })} />);

    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('link', { name: 'QA published' })).toBeInTheDocument();
  });

  it('offers the first page when the page in the URL has nothing', async () => {
    at('/vacancies?page=9', <VacancyList source={createVacancySource({ useFixtures: true })} />);
    expect(await screen.findByRole('link', { name: 'Go to the first page' })).toBeInTheDocument();
  });

  it('offers a retry when the vacancy cannot be checked, then shows it', async () => {
    const get = vi
      .fn()
      .mockRejectedValueOnce(new Error('Request failed with status 500'))
      .mockResolvedValue(vacancy('v1', 'QA', 'closed'));
    at(
      '/vacancies/v1',
      <VacancyGate id="v1" source={source({ get })}>
        <p>the ranking</p>
      </VacancyGate>,
      '/vacancies/:id',
    );

    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('the ranking')).toBeInTheDocument();
    expect(screen.getByText('closed')).toBeInTheDocument();
  });

  it('shows the rejection message for a vacancy the source rejects', async () => {
    const get = vi.fn().mockRejectedValue(new VacancyRejected());
    at(
      '/vacancies/v1',
      <VacancyGate id="v1" source={source({ get })}>
        <p>the ranking</p>
      </VacancyGate>,
      '/vacancies/:id',
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('This vacancy is not available');
  });
});

describe('vacancy API', () => {
  const answers: Response[] = [];
  const requests: string[] = [];

  beforeEach(async () => {
    requests.length = 0;
    configureAuth({
      apiUrl: 'http://api.test/api/v1',
      storage: memoryStorage(),
      fetch: async (input) => {
        const url = String(input);
        if (url.endsWith('/auth/signin')) {
          const { fixtureToken } = await import('@seleto/auth');
          return Response.json({
            accessToken: fixtureToken({ sub: 'u', companyId: 'c' }),
            refreshToken: 'r',
          });
        }
        requests.push(url);
        return answers.shift()!;
      },
    });
    await getAuth().signIn('a', 'b');
  });

  const api = () => createVacancySource({ apiUrl: 'http://api.test/api/v1/', useFixtures: false });

  it('asks for one page of the company vacancies and reads data and meta', async () => {
    answers.push(
      Response.json({
        data: [{ ...vacancy('v1', 'QA'), description: 'x' }],
        meta: { total: 31, currentPage: 2, lastPage: 4, perPage: 10 },
      }),
    );

    await expect(api().list(2)).resolves.toEqual({
      items: [vacancy('v1', 'QA')],
      page: 2,
      lastPage: 4,
      total: 31,
    });
    expect(requests).toEqual(['http://api.test/api/v1/vacancies?page=2&limit=10']);
  });

  it.each([400, 403, 404])('rejects a vacancy the API answers %i for', async (status) => {
    answers.push(new Response(null, { status }));
    await expect(api().get('a/b')).rejects.toBeInstanceOf(VacancyRejected);
    expect(requests).toEqual(['http://api.test/api/v1/vacancies/a%2Fb']);
  });

  it('keeps other failures retryable', async () => {
    answers.push(new Response(null, { status: 500 }));
    await expect(api().get('v1')).rejects.not.toBeInstanceOf(VacancyRejected);
  });
});

describe('a session that could not be restored', () => {
  const stored = () => memoryStorage({ 'seleto.auth.refreshToken': 'r-1' });

  it('offers a retry instead of the sign-in form', async () => {
    let failing = true;
    const storage = stored();
    configureAuth({
      apiUrl: 'http://api.test/api/v1',
      storage,
      fetch: async () => {
        if (failing) return new Response(null, { status: 503 });
        const { fixtureToken } = await import('@seleto/auth');
        return Response.json({
          accessToken: fixtureToken({ sub: 'u', companyId: 'c' }),
          refreshToken: 'r-2',
        });
      },
    });
    app('/signin');

    expect(await screen.findByRole('alert')).toHaveTextContent('could not be renewed');
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();
    failing = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('button', { name: 'Sign out' })).toBeInTheDocument();
  });

  it('can be abandoned by signing out', async () => {
    const storage = stored();
    configureAuth({
      apiUrl: 'http://api.test/api/v1',
      storage,
      fetch: async () => new Response(null, { status: 503 }),
    });
    app('/');

    await userEvent.click(await screen.findByRole('button', { name: 'Sign out' }));

    expect(await screen.findByLabelText('Password')).toBeInTheDocument();
    expect(storage.getItem('seleto.auth.refreshToken')).toBeNull();
  });
});

describe('the marketplace remote', () => {
  it('is given the identity API to read names from', async () => {
    await signIn(FIXTURE_CANDIDATE_EMAIL);
    app('/marketplace');
    expect(
      await screen.findByText(/identity API http:\/\/localhost:3000\/api\/v1/),
    ).toBeInTheDocument();
  });
});
