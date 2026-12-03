import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthError, REFRESH_TOKEN_KEY, createAuthClient } from './client';
import {
  FIXTURE_CANDIDATE_EMAIL,
  FIXTURE_COMPANY_EMAIL,
  FIXTURE_PASSWORD,
  createFixtureIdentityFetch,
  fixtureToken,
} from './fixtures';

const API = 'http://api.test/api/v1';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
    has: (key: string) => data.has(key),
    values: () => [...data.values()],
  };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const companyToken = (n = 1) =>
  fixtureToken({ sub: 'u1', profileId: 'p1', companyId: 'c1', typ: 'access', n });
const candidateToken = () =>
  fixtureToken({ sub: 'u2', profileId: 'p2', companyId: null, typ: 'access' });

interface Call {
  url: string;
  init: RequestInit;
}

function fakeApi(routes: Record<string, Response | ((call: Call) => Response)>) {
  const calls: Call[] = [];
  const fetchFn = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    calls.push({ url, init });
    const key = `${init.method ?? 'GET'} ${new URL(url).pathname}`;
    const route = routes[key];
    if (!route) throw new Error(`unexpected request ${key}`);
    return typeof route === 'function' ? route({ url, init }) : route.clone();
  }) as unknown as typeof fetch;
  const count = (key: string) =>
    calls.filter((c) => `${c.init.method ?? 'GET'} ${new URL(c.url).pathname}` === key).length;
  return { fetchFn, calls, count };
}

const authHeader = (call: Call) => new Headers(call.init.headers).get('Authorization');

describe('sign-in', () => {
  it('keeps the refresh token in storage and the access token only in memory', async () => {
    const storage = memoryStorage();
    const access = companyToken();
    const api = fakeApi({
      'POST /api/v1/auth/signin': json(200, { accessToken: access, refreshToken: 'r-1' }),
    });
    const auth = createAuthClient({ apiUrl: API, storage, fetch: api.fetchFn });

    await auth.signIn('a@b.c', 'pw');

    expect(storage.getItem(REFRESH_TOKEN_KEY)).toBe('r-1');
    expect(auth.getState().session?.accessToken).toBe(access);
    expect(storage.values()).toEqual(['r-1']);
  });

  it('derives the role from the token: companyId present means company', async () => {
    const company = createAuthClient({
      apiUrl: API,
      storage: memoryStorage(),
      fetch: fakeApi({
        'POST /api/v1/auth/signin': json(200, { accessToken: companyToken(), refreshToken: 'r' }),
      }).fetchFn,
    });
    const candidate = createAuthClient({
      apiUrl: API,
      storage: memoryStorage(),
      fetch: fakeApi({
        'POST /api/v1/auth/signin': json(200, {
          accessToken: candidateToken(),
          refreshToken: 'r',
        }),
      }).fetchFn,
    });

    expect((await company.signIn('a', 'b')).role).toBe('company');
    expect((await candidate.signIn('a', 'b')).role).toBe('candidate');
  });

  it.each([
    [401, 'invalid_credentials'],
    [400, 'invalid_credentials'],
    [429, 'rate_limited'],
    [503, 'unavailable'],
  ])('maps status %i to %s and stays signed out', async (status, code) => {
    const storage = memoryStorage();
    const auth = createAuthClient({
      apiUrl: API,
      storage,
      fetch: fakeApi({ 'POST /api/v1/auth/signin': json(status, {}) }).fetchFn,
    });

    await expect(auth.signIn('a', 'b')).rejects.toMatchObject({ code });
    expect(auth.getState().status).toBe('signedOut');
    expect(storage.has(REFRESH_TOKEN_KEY)).toBe(false);
  });

  it('reports a network failure as unavailable', async () => {
    const auth = createAuthClient({
      apiUrl: API,
      storage: memoryStorage(),
      fetch: vi.fn().mockRejectedValue(new TypeError('fetch failed')),
    });
    await expect(auth.signIn('a', 'b')).rejects.toBeInstanceOf(AuthError);
  });
});

describe('authFetch', () => {
  let storage: ReturnType<typeof memoryStorage>;
  beforeEach(() => {
    storage = memoryStorage();
  });

  async function signedIn(extra: Record<string, Response | ((c: Call) => Response)>) {
    const api = fakeApi({
      'POST /api/v1/auth/signin': json(200, { accessToken: companyToken(1), refreshToken: 'r-1' }),
      ...extra,
    });
    const auth = createAuthClient({ apiUrl: API, storage, fetch: api.fetchFn });
    await auth.signIn('a', 'b');
    return { auth, api };
  }

  it('sends the bearer token', async () => {
    const { auth, api } = await signedIn({ 'GET /data': json(200, { ok: true }) });
    await auth.authFetch('http://svc.test/data');
    expect(authHeader(api.calls.at(-1)!)).toBe(`Bearer ${companyToken(1)}`);
  });

  it('on 401 refreshes once and retries the request with the new token', async () => {
    let served = 0;
    const { auth, api } = await signedIn({
      'GET /data': ({ init }) => {
        served += 1;
        return new Headers(init.headers).get('Authorization') === `Bearer ${companyToken(2)}`
          ? json(200, { ok: true })
          : json(401, {});
      },
      'POST /api/v1/auth/refresh': json(200, { accessToken: companyToken(2), refreshToken: 'r-2' }),
    });

    const response = await auth.authFetch('http://svc.test/data');

    expect(response.status).toBe(200);
    expect(api.count('POST /api/v1/auth/refresh')).toBe(1);
    expect(served).toBe(2);
    expect(
      JSON.parse(api.calls.find((c) => c.url.endsWith('/auth/refresh'))!.init.body as string),
    ).toEqual({ refreshToken: 'r-1' });
    expect(storage.getItem(REFRESH_TOKEN_KEY)).toBe('r-2');
    expect(auth.getState().status).toBe('signedIn');
  });

  it('refreshes once, then signs out when the retry is still 401', async () => {
    const { auth, api } = await signedIn({
      'GET /data': json(401, {}),
      'POST /api/v1/auth/refresh': json(200, { accessToken: companyToken(2), refreshToken: 'r-2' }),
    });

    const response = await auth.authFetch('http://svc.test/data');

    expect(response.status).toBe(401);
    expect(api.count('GET /data')).toBe(2);
    expect(api.count('POST /api/v1/auth/refresh')).toBe(1);
    expect(auth.getState().status).toBe('signedOut');
    expect(storage.has(REFRESH_TOKEN_KEY)).toBe(false);
  });

  it('signs out without retrying when the refresh token is refused', async () => {
    const { auth, api } = await signedIn({
      'GET /data': json(401, {}),
      'POST /api/v1/auth/refresh': json(401, {}),
    });

    const response = await auth.authFetch('http://svc.test/data');

    expect(response.status).toBe(401);
    expect(api.count('GET /data')).toBe(1);
    expect(auth.getState().status).toBe('signedOut');
    expect(storage.has(REFRESH_TOKEN_KEY)).toBe(false);
  });

  it('shares one refresh between concurrent 401s', async () => {
    const { auth, api } = await signedIn({
      'GET /data': ({ init }) =>
        new Headers(init.headers).get('Authorization') === `Bearer ${companyToken(2)}`
          ? json(200, {})
          : json(401, {}),
      'POST /api/v1/auth/refresh': json(200, { accessToken: companyToken(2), refreshToken: 'r-2' }),
    });

    const responses = await Promise.all([
      auth.authFetch('http://svc.test/data'),
      auth.authFetch('http://svc.test/data'),
      auth.authFetch('http://svc.test/data'),
    ]);

    expect(responses.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(api.count('POST /api/v1/auth/refresh')).toBe(1);
  });

  it('refuses to send a request while signed out', async () => {
    const auth = createAuthClient({ apiUrl: API, storage, fetch: fakeApi({}).fetchFn });
    await expect(auth.authFetch('http://svc.test/data')).rejects.toMatchObject({
      code: 'not_signed_in',
    });
  });
});

describe('sign-out', () => {
  it('calls the logout endpoint with the access token and clears the session', async () => {
    const storage = memoryStorage();
    const api = fakeApi({
      'POST /api/v1/auth/signin': json(200, { accessToken: companyToken(), refreshToken: 'r-1' }),
      'POST /api/v1/auth/logout': new Response(null, { status: 204 }),
    });
    const auth = createAuthClient({ apiUrl: API, storage, fetch: api.fetchFn });
    await auth.signIn('a', 'b');

    await auth.signOut();

    const logout = api.calls.find((c) => c.url.endsWith('/auth/logout'))!;
    expect(authHeader(logout)).toBe(`Bearer ${companyToken()}`);
    expect(auth.getState()).toEqual({ status: 'signedOut', session: null });
    expect(storage.has(REFRESH_TOKEN_KEY)).toBe(false);
  });

  it('clears the session even when the logout call fails', async () => {
    const storage = memoryStorage();
    const api = fakeApi({
      'POST /api/v1/auth/signin': json(200, { accessToken: companyToken(), refreshToken: 'r-1' }),
      'POST /api/v1/auth/logout': () => {
        throw new TypeError('offline');
      },
    });
    const auth = createAuthClient({ apiUrl: API, storage, fetch: api.fetchFn });
    await auth.signIn('a', 'b');

    await auth.signOut();

    expect(auth.getState().status).toBe('signedOut');
    expect(storage.has(REFRESH_TOKEN_KEY)).toBe(false);
  });
});

describe('restore', () => {
  it('starts in restoring when a refresh token is stored and signs in from it', async () => {
    const storage = memoryStorage({ [REFRESH_TOKEN_KEY]: 'r-old' });
    const api = fakeApi({
      'POST /api/v1/auth/refresh': json(200, {
        accessToken: candidateToken(),
        refreshToken: 'r-new',
      }),
    });
    const auth = createAuthClient({ apiUrl: API, storage, fetch: api.fetchFn });
    expect(auth.getState().status).toBe('restoring');

    await auth.restore();

    expect(auth.getState().session?.role).toBe('candidate');
    expect(storage.getItem(REFRESH_TOKEN_KEY)).toBe('r-new');
  });

  it('drops a refresh token the API no longer accepts', async () => {
    const storage = memoryStorage({ [REFRESH_TOKEN_KEY]: 'r-old' });
    const auth = createAuthClient({
      apiUrl: API,
      storage,
      fetch: fakeApi({ 'POST /api/v1/auth/refresh': json(401, {}) }).fetchFn,
    });

    await auth.restore();

    expect(auth.getState().status).toBe('signedOut');
    expect(storage.has(REFRESH_TOKEN_KEY)).toBe(false);
  });
});

describe('fixture identity', () => {
  it('signs a company and a candidate in without a network call', async () => {
    const network = vi.fn();
    vi.stubGlobal('fetch', network);
    const make = () =>
      createAuthClient({
        apiUrl: API,
        storage: memoryStorage(),
        fetch: createFixtureIdentityFetch(),
      });

    expect((await make().signIn(FIXTURE_COMPANY_EMAIL, FIXTURE_PASSWORD)).role).toBe('company');
    expect((await make().signIn(FIXTURE_CANDIDATE_EMAIL, FIXTURE_PASSWORD)).role).toBe('candidate');
    await expect(make().signIn(FIXTURE_COMPANY_EMAIL, 'wrong')).rejects.toMatchObject({
      code: 'invalid_credentials',
    });
    expect(network).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
