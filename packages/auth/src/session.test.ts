import { describe, expect, it, vi } from 'vitest';
import { REFRESH_TOKEN_KEY, createAuthClient, type SessionChannel } from './client';
import { fixtureToken } from './fixtures';

const API = 'http://api.test/api/v1';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
    token: () => data.get(REFRESH_TOKEN_KEY) ?? null,
  };
}

/** Channels of one origin: a message reaches every other open channel, never the sender. */
function bus() {
  const peers = new Set<{ listeners: ((event: { data: unknown }) => void)[] }>();
  return () => {
    const self = { listeners: [] as ((event: { data: unknown }) => void)[] };
    peers.add(self);
    const channel: SessionChannel & { deaf: boolean } = {
      deaf: false,
      postMessage(data) {
        for (const peer of peers) {
          if (peer === self) continue;
          const copy = structuredClone(data);
          queueMicrotask(() => peer.listeners.forEach((listener) => listener({ data: copy })));
        }
      },
      addEventListener(_type, listener) {
        self.listeners.push((event) => {
          if (!channel.deaf) listener(event);
        });
      },
    };
    return channel;
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

const json = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const access = (n: number, ttl = 900, sid = 'session-1') =>
  fixtureToken({ sub: 'u1', profileId: 'p1', companyId: 'c1', sid, n }, ttl);
const tokens = (n: number, ttl = 900, sid = 'session-1') =>
  json(200, { accessToken: access(n, ttl, sid), refreshToken: `r-${n}` });

type Route = (request: { body: any; token: string | null }) => Response | Promise<Response>;

function fakeApi(routes: Record<string, Route>) {
  const calls: { path: string; body: any; token: string | null }[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const path = new URL(String(input)).pathname.replace('/api/v1', '');
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : null;
    const token = new Headers(init.headers).get('Authorization')?.slice(7) ?? null;
    calls.push({ path, body, token });
    const route = routes[path];
    if (!route) throw new Error(`unexpected request ${path}`);
    return route({ body, token });
  }) as unknown as typeof globalThis.fetch;
  const of = (path: string) => calls.filter((call) => call.path === path);
  return { fetch, of, routes };
}

const logoutRoute: Route = () => new Response(null, { status: 204 });

async function signedIn(
  routes: Record<string, Route>,
  { ttl = 900, channel }: { ttl?: number; channel?: SessionChannel } = {},
) {
  const storage = memoryStorage();
  const api = fakeApi({ '/auth/signin': () => tokens(1, ttl), ...routes });
  const auth = createAuthClient({
    apiUrl: API,
    storage,
    fetch: api.fetch,
    channel,
    peerWaitMs: 5,
  });
  await auth.signIn('a', 'b');
  return { auth, api, storage };
}

/** A tab whose sessionStorage was copied from another one: it starts with that refresh token. */
function copiedTab(refreshToken: string, routes: Record<string, Route>, channel?: SessionChannel) {
  const storage = memoryStorage({ [REFRESH_TOKEN_KEY]: refreshToken });
  const api = fakeApi(routes);
  const auth = createAuthClient({
    apiUrl: API,
    storage,
    fetch: api.fetch,
    channel,
    peerWaitMs: 5,
  });
  return { auth, api, storage };
}

/** Lets an API answer 401 once per stale token, so authFetch refreshes. */
const data: Route = ({ token }) => (token === access(1) ? json(401) : json(200));

describe('sign-out with an expired access token', () => {
  it('refreshes first and then ends the server session', async () => {
    const { auth, api } = await signedIn(
      { '/auth/refresh': () => tokens(2), '/auth/logout': logoutRoute },
      { ttl: -10 },
    );

    await auth.signOut();

    expect(api.of('/auth/refresh')[0]!.body).toEqual({ refreshToken: 'r-1' });
    expect(api.of('/auth/logout').map((call) => call.token)).toEqual([access(2)]);
    expect(auth.getState().status).toBe('signedOut');
  });

  it('refreshes and tries again when logout answers 401', async () => {
    const { auth, api } = await signedIn({
      '/auth/refresh': () => tokens(2),
      '/auth/logout': ({ token }) => (token === access(1) ? json(401) : logoutRoute(null!)),
    });

    await auth.signOut();

    expect(api.of('/auth/logout').map((call) => call.token)).toEqual([access(1), access(2)]);
  });

  it('ends the local session at once, whatever the network does', async () => {
    const never: Route = () => new Promise<Response>(() => {});
    const { auth, storage } = await signedIn({ '/auth/logout': never, '/auth/refresh': never });

    void auth.signOut();

    expect(auth.getState().status).toBe('signedOut');
    expect(storage.token()).toBeNull();
  });
});

describe('sign-out while a refresh is in flight', () => {
  it('is not undone by the refresh, and still ends the server session', async () => {
    const refresh = deferred<Response>();
    const { auth, api, storage } = await signedIn(
      {
        '/data': data,
        '/auth/refresh': () => refresh.promise,
        '/auth/logout': logoutRoute,
      },
      { ttl: 900 },
    );
    const request = auth.authFetch(`${API}/data`);
    await vi.waitFor(() => expect(api.of('/auth/refresh')).toHaveLength(1));

    const signOut = auth.signOut();
    refresh.resolve(tokens(2));
    await signOut;

    expect((await request).status).toBe(401);
    expect(api.of('/data')).toHaveLength(1);
    expect(auth.getState().status).toBe('signedOut');
    expect(storage.token()).toBeNull();
  });

  it('logs out with the token that the refresh brought', async () => {
    const refresh = deferred<Response>();
    const { auth, api } = copiedTab('r-1', {
      '/auth/refresh': () => refresh.promise,
      '/auth/logout': logoutRoute,
    });
    const restore = auth.restore();

    const signOut = auth.signOut();
    refresh.resolve(tokens(2));
    await Promise.all([restore, signOut]);

    expect(api.of('/auth/refresh')).toHaveLength(1);
    expect(api.of('/auth/logout').map((call) => call.token)).toEqual([access(2)]);
    expect(auth.getState().status).toBe('signedOut');
  });
});

const failures: [string, Route][] = [
  ['429', () => json(429)],
  ['500', () => json(500)],
  ['503', () => json(503)],
  ['404', () => json(404)],
  ['a network error', () => Promise.reject(new TypeError('offline'))],
  ['an unreadable answer', () => json(200, { nothing: true })],
];

describe('a refresh that fails without refusing the token', () => {
  it.each(failures)('keeps the session through %s', async (_name, failure) => {
    const { auth, storage } = await signedIn({ '/data': data, '/auth/refresh': failure });

    await expect(auth.authFetch(`${API}/data`)).rejects.toMatchObject({ name: 'AuthError' });

    expect(auth.getState().status).toBe('signedIn');
    expect(storage.token()).toBe('r-1');
  });

  it.each(failures)('offers a retry on page load after %s', async (_name, failure) => {
    const { auth, api, storage } = copiedTab('r-1', { '/auth/refresh': failure });

    await auth.restore();

    expect(auth.getState().status).toBe('unavailable');
    expect(storage.token()).toBe('r-1');

    api.routes['/auth/refresh'] = () => tokens(2);
    await auth.retry();

    expect(auth.getState().status).toBe('signedIn');
  });

  it.each([400, 401])('ends the session on %i', async (status) => {
    const { auth, storage } = copiedTab('r-1', { '/auth/refresh': () => json(status) });

    await auth.restore();

    expect(auth.getState().status).toBe('signedOut');
    expect(storage.token()).toBeNull();
  });
});

describe('tabs that share a copied refresh token', () => {
  const rotate = { '/data': data, '/auth/refresh': () => tokens(2) };

  it('adopt the new token when one of them rotates it', async () => {
    const channel = bus();
    const first = await signedIn(rotate, { channel: channel() });
    const second = copiedTab('r-1', { '/auth/refresh': () => tokens(9) }, channel());

    await first.auth.authFetch(`${API}/data`);

    await vi.waitFor(() => expect(second.storage.token()).toBe('r-2'));
    expect(second.auth.getState().session?.accessToken).toBe(access(2));
    expect(second.api.of('/auth/refresh')).toHaveLength(0);
  });

  it('leave a tab with another refresh token alone', async () => {
    const channel = bus();
    const first = await signedIn(rotate, { channel: channel() });
    const other = copiedTab('other-1', {}, channel());

    await first.auth.authFetch(`${API}/data`);
    await new Promise((done) => setTimeout(done, 10));

    expect(other.storage.token()).toBe('other-1');
    expect(other.auth.getState().status).toBe('restoring');
  });

  it('ask the others before sending a token they may have rotated already', async () => {
    const channel = bus();
    const first = await signedIn(rotate, { channel: channel() });
    const asleep = channel();
    asleep.deaf = true;
    const second = copiedTab('r-1', {}, asleep);
    await first.auth.authFetch(`${API}/data`);
    asleep.deaf = false;

    await second.auth.restore();

    expect(second.auth.getState().session?.accessToken).toBe(access(2));
    expect(second.api.of('/auth/refresh')).toHaveLength(0);
  });

  it('refresh with the adopted token when the adopted access token has expired', async () => {
    const channel = bus();
    const first = await signedIn(
      { '/data': data, '/auth/refresh': () => tokens(2, -10) },
      { channel: channel() },
    );
    const asleep = channel();
    asleep.deaf = true;
    const second = copiedTab('r-1', { '/auth/refresh': () => tokens(3) }, asleep);
    await first.auth.authFetch(`${API}/data`).catch(() => {});
    asleep.deaf = false;

    await second.auth.restore();

    expect(second.api.of('/auth/refresh').map((call) => call.body)).toEqual([
      { refreshToken: 'r-2' },
    ]);
    expect(second.auth.getState().session?.accessToken).toBe(access(3));
  });

  it('keep the session when their own late refresh of the old token is refused', async () => {
    const channel = bus();
    const late = deferred<Response>();
    const first = await signedIn(rotate, { channel: channel() });
    const second = copiedTab('r-1', { '/auth/refresh': () => late.promise }, channel());
    const restore = second.auth.restore();
    await vi.waitFor(() => expect(second.api.of('/auth/refresh')).toHaveLength(1));

    await first.auth.authFetch(`${API}/data`);
    await vi.waitFor(() => expect(second.storage.token()).toBe('r-2'));
    late.resolve(json(401));
    await restore;

    expect(second.auth.getState().status).toBe('signedIn');
    expect(second.storage.token()).toBe('r-2');
  });

  it('all end when one signs out, even one holding an older token', async () => {
    const channel = bus();
    const first = await signedIn(
      { ...rotate, '/auth/logout': logoutRoute },
      { channel: channel() },
    );
    const asleep = channel();
    asleep.deaf = true;
    const older = copiedTab('r-1', {}, asleep);
    await first.auth.authFetch(`${API}/data`);
    asleep.deaf = false;

    await first.auth.signOut();

    await vi.waitFor(() => expect(older.auth.getState().status).toBe('signedOut'));
    expect(older.storage.token()).toBeNull();
  });

  it('end the tabs of the same session, known by the session id, and no other', async () => {
    const channel = bus();
    const first = await signedIn({ '/auth/logout': logoutRoute }, { channel: channel() });
    const sameSession = await signedIn(
      { '/auth/signin': () => tokens(7) },
      { channel: channel() },
    );
    const otherSession = await signedIn(
      { '/auth/signin': () => tokens(8, 900, 'session-2') },
      { channel: channel() },
    );

    await first.auth.signOut();

    await vi.waitFor(() => expect(sameSession.auth.getState().status).toBe('signedOut'));
    expect(otherSession.auth.getState().status).toBe('signedIn');
    expect(otherSession.storage.token()).toBe('r-8');
  });

  it('are not signed back in by their refresh after another tab signed out', async () => {
    const channel = bus();
    const late = deferred<Response>();
    const first = await signedIn({ '/auth/logout': logoutRoute }, { channel: channel() });
    const second = copiedTab('r-1', { '/auth/refresh': () => late.promise }, channel());
    const restore = second.auth.restore();
    await vi.waitFor(() => expect(second.api.of('/auth/refresh')).toHaveLength(1));

    await first.auth.signOut();
    await vi.waitFor(() => expect(second.auth.getState().status).toBe('signedOut'));
    late.resolve(tokens(2));
    await restore;

    expect(second.auth.getState().status).toBe('signedOut');
    expect(second.storage.token()).toBeNull();
  });
});

describe('renewAccessToken', () => {
  it('refreshes only when the given token is still the current one', async () => {
    const { auth, api } = await signedIn({ '/auth/refresh': () => tokens(2) });

    expect(await auth.renewAccessToken(access(1))).toBe(access(2));
    expect(await auth.renewAccessToken(access(1))).toBe(access(2));

    expect(api.of('/auth/refresh')).toHaveLength(1);
  });
});
