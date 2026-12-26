import { decodeClaims, roleOf, sessionIdOf, type Claims, type Role } from './jwt';

export const REFRESH_TOKEN_KEY = 'seleto.auth.refreshToken';

export type AuthErrorCode =
  | 'invalid_credentials'
  | 'rate_limited'
  | 'unavailable'
  | 'not_signed_in';

export class AuthError extends Error {
  constructor(
    public readonly code: AuthErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

export interface Session {
  accessToken: string;
  claims: Claims;
  role: Role;
}

export type AuthState =
  | { status: 'restoring'; session: null }
  | { status: 'signedOut'; session: null }
  | { status: 'signedIn'; session: Session }
  /** The stored session may still be good, but it could not be renewed: offer a retry. */
  | { status: 'unavailable'; session: null; message: string };

type TokenStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** The part of a BroadcastChannel that tabs of one origin use to share a session. */
export interface SessionChannel {
  postMessage(message: unknown): void;
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
  close?(): void;
}

export interface AuthClientOptions {
  apiUrl: string;
  storage?: TokenStorage;
  fetch?: typeof fetch;
  channel?: SessionChannel;
  /** How long a refresh waits for another tab to say it already rotated the token. */
  peerWaitMs?: number;
}

interface TokenResponse {
  accessToken?: unknown;
  refreshToken?: unknown;
}

interface Tokens {
  accessToken: string;
  refreshToken: string;
}

type Message =
  | ({ type: 'rotated'; previous: string } & Tokens)
  | { type: 'who-rotated'; previous: string }
  | { type: 'signed-out'; sid: string | null; tokens: string[] };

/** A refresh in progress; `request` is set once a token was actually sent. */
interface Flight {
  request?: Promise<Tokens | null>;
  outcome?: Promise<string | null>;
}

const REMEMBERED_TOKENS = 20;
const EXPIRY_MARGIN_MS = 5000;

export function isExpired(accessToken: string): boolean {
  const exp = decodeClaims(accessToken)?.exp ?? null;
  return exp !== null && exp * 1000 <= Date.now() + EXPIRY_MARGIN_MS;
}

function parseTokens({ accessToken, refreshToken }: TokenResponse): Tokens {
  if (
    typeof accessToken !== 'string' ||
    typeof refreshToken !== 'string' ||
    !decodeClaims(accessToken)
  ) {
    throw new AuthError('unavailable', 'The identity service returned an unexpected response');
  }
  return { accessToken, refreshToken };
}

export function createAuthClient(options: AuthClientOptions) {
  const base = options.apiUrl.replace(/\/+$/, '');
  const storage = options.storage ?? globalThis.sessionStorage;
  const doFetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const listeners = new Set<() => void>();

  const { channel, peerWaitMs = 100 } = options;

  // The access token lives only in this variable: never in storage, never in the DOM.
  let state: AuthState = storage.getItem(REFRESH_TOKEN_KEY)
    ? { status: 'restoring', session: null }
    : { status: 'signedOut', session: null };
  // Bumped whenever the session starts or ends here, so late answers can tell they are stale.
  let epoch = 0;
  let flight: Flight | null = null;
  // Refresh tokens this session already rotated, to answer tabs that still hold one of them.
  let rotated: string[] = [];

  function setState(next: AuthState) {
    state = next;
    listeners.forEach((listener) => listener());
  }

  function newEpoch() {
    epoch += 1;
    flight = null;
    rotated = [];
  }

  function applyTokens({ accessToken, refreshToken }: Tokens): Session {
    const previous = storage.getItem(REFRESH_TOKEN_KEY);
    if (previous && previous !== refreshToken) {
      rotated = [...rotated, previous].slice(-REMEMBERED_TOKENS);
    }
    storage.setItem(REFRESH_TOKEN_KEY, refreshToken);
    const claims = decodeClaims(accessToken)!;
    const session = { accessToken, claims, role: roleOf(claims) };
    setState({ status: 'signedIn', session });
    return session;
  }

  function clearSession() {
    newEpoch();
    storage.removeItem(REFRESH_TOKEN_KEY);
    setState({ status: 'signedOut', session: null });
  }

  const post = (message: Message) => channel?.postMessage(message);

  // Tokens only move between tabs that already share one: a rotation is adopted by a tab holding
  // the very token that was rotated, so separate sessions never mix.
  channel?.addEventListener('message', ({ data }) => {
    const message = data as Message;
    const mine = storage.getItem(REFRESH_TOKEN_KEY);
    if (!mine) return;
    if (message.type === 'rotated') {
      if (message.previous !== mine) return;
      try {
        applyTokens(parseTokens(message));
      } catch {
        // An unreadable message changes nothing.
      }
    } else if (message.type === 'who-rotated') {
      const session = state.session;
      if (session && rotated.includes(message.previous)) {
        post({
          type: 'rotated',
          previous: message.previous,
          accessToken: session.accessToken,
          refreshToken: mine,
        });
      }
    } else if (message.type === 'signed-out') {
      const sid = sessionIdOf(state.session?.accessToken ?? mine);
      const shared = [mine, ...rotated].some((token) => message.tokens.includes(token));
      if (shared || (sid !== null && sid === message.sid)) clearSession();
    }
  });

  const postJson = (path: string, body: unknown, accessToken?: string) =>
    doFetch(`${base}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify(body),
    });

  async function signIn(email: string, password: string): Promise<Session> {
    let response: Response;
    try {
      response = await postJson('/auth/signin', { email, password });
    } catch {
      throw new AuthError('unavailable', 'Could not reach the identity service');
    }
    if (response.status === 400 || response.status === 401) {
      throw new AuthError('invalid_credentials', 'The email or password is incorrect');
    }
    if (response.status === 429) {
      throw new AuthError('rate_limited', 'Too many attempts, try again in a moment');
    }
    if (!response.ok) {
      throw new AuthError('unavailable', `Sign-in failed with status ${response.status}`);
    }
    const tokens = parseTokens((await response.json()) as TokenResponse);
    newEpoch();
    return applyTokens(tokens);
  }

  /** Resolves to null when the API refuses the token; throws when it may still be good. */
  async function requestRefresh(refreshToken: string): Promise<Tokens | null> {
    let response: Response;
    try {
      response = await postJson('/auth/refresh', { refreshToken });
    } catch {
      throw new AuthError('unavailable', 'Could not reach the identity service. Try again');
    }
    if (response.status === 400 || response.status === 401) return null;
    if (response.status === 429) {
      throw new AuthError('rate_limited', 'Too many attempts, try again in a moment');
    }
    if (!response.ok) {
      throw new AuthError(
        'unavailable',
        `Your session could not be renewed (status ${response.status}). Try again`,
      );
    }
    return parseTokens((await response.json().catch(() => ({}))) as TokenResponse);
  }

  async function runRefresh(current: Flight): Promise<string | null> {
    const started = epoch;
    let sent = storage.getItem(REFRESH_TOKEN_KEY);
    if (channel && sent) {
      post({ type: 'who-rotated', previous: sent });
      await new Promise((done) => setTimeout(done, peerWaitMs));
      if (epoch !== started) return null;
      const adopted = state.session?.accessToken;
      if (adopted && storage.getItem(REFRESH_TOKEN_KEY) !== sent && !isExpired(adopted)) {
        return adopted;
      }
      sent = storage.getItem(REFRESH_TOKEN_KEY);
    }
    if (!sent) {
      clearSession();
      return null;
    }

    current.request = requestRefresh(sent);
    // Another session here, or a token adopted from another tab, makes this answer irrelevant.
    const superseded = () => epoch !== started || storage.getItem(REFRESH_TOKEN_KEY) !== sent;
    const latest = () => (epoch === started ? (state.session?.accessToken ?? null) : null);
    let tokens: Tokens | null;
    try {
      tokens = await current.request;
    } catch (error) {
      if (superseded()) return latest();
      throw error;
    }
    if (superseded()) return latest();
    if (!tokens) {
      clearSession();
      return null;
    }
    applyTokens(tokens);
    post({ type: 'rotated', previous: sent, ...tokens });
    return tokens.accessToken;
  }

  function refreshOnce(): Promise<string | null> {
    if (flight) return flight.outcome!;
    const current: Flight = {};
    flight = current;
    const done = () => {
      if (flight === current) flight = null;
    };
    current.outcome = runRefresh(current);
    current.outcome.then(done, done);
    return current.outcome;
  }

  async function restore(): Promise<void> {
    if (state.status !== 'restoring') return;
    try {
      await refreshOnce();
    } catch (error) {
      if (state.status !== 'restoring') return;
      setState({ status: 'unavailable', session: null, message: (error as Error).message });
    }
  }

  async function retry(): Promise<void> {
    if (state.status !== 'unavailable') return;
    setState({ status: 'restoring', session: null });
    await restore();
  }

  /**
   * Ends the session on the server. Logout needs a valid access token, so an expired or missing one
   * is renewed first.
   */
  async function endServerSession(
    accessToken: string | undefined,
    refreshToken: string | null,
    pending: Promise<Tokens | null> | undefined,
  ) {
    const late = await pending?.catch(() => null);
    let token = late?.accessToken ?? accessToken;
    let next = late?.refreshToken ?? refreshToken;
    const renew = async () => {
      const tokens = next ? await requestRefresh(next) : null;
      next = null;
      return tokens?.accessToken;
    };
    if (!token || isExpired(token)) token = await renew();
    if (!token) return;
    const response = await postJson('/auth/logout', {}, token);
    if (response.status !== 401) return;
    const renewed = await renew();
    if (renewed) await postJson('/auth/logout', {}, renewed);
  }

  /** The local session ends before this returns its promise; the server is told afterwards. */
  async function signOut(): Promise<void> {
    const accessToken = state.session?.accessToken;
    const refreshToken = storage.getItem(REFRESH_TOKEN_KEY);
    const pending = flight?.request;
    if (refreshToken) {
      post({
        type: 'signed-out',
        sid: sessionIdOf(accessToken ?? refreshToken),
        tokens: [...rotated, refreshToken],
      });
    }
    clearSession();
    try {
      await endServerSession(accessToken, refreshToken, pending);
    } catch {
      // The local session is already gone; a failed logout call must not bring it back.
    }
  }

  /**
   * fetch with the current access token. A 401 triggers one refresh and one retry of the request;
   * if the refresh is refused or the retry is still 401, the user is signed out. A refresh that
   * fails for another reason rejects with a retryable AuthError and keeps the session.
   */
  async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
    const used = state.session?.accessToken;
    if (!used) throw new AuthError('not_signed_in', 'Sign in to continue');
    const started = epoch;
    const send = (accessToken: string) => {
      const headers = new Headers(init.headers);
      headers.set('Authorization', `Bearer ${accessToken}`);
      return doFetch(input, { ...init, headers });
    };

    const response = await send(used);
    // A request of an ended session is never repeated with the token of the next one.
    if (response.status !== 401 || epoch !== started) return response;

    const fresh = await renewAccessToken(used);
    if (!fresh || epoch !== started) return response;

    const retried = await send(fresh);
    if (retried.status === 401 && epoch === started) clearSession();
    return retried;
  }

  /** A token newer than `stale`: the current one if it was already replaced, else a refreshed one. */
  async function renewAccessToken(stale: string): Promise<string | null> {
    const current = state.session?.accessToken;
    if (!current) return null;
    return current === stale ? refreshOnce() : current;
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    signIn,
    signOut,
    restore,
    retry,
    authFetch,
    renewAccessToken,
    dispose: () => channel?.close?.(),
  };
}

export type AuthClient = ReturnType<typeof createAuthClient>;
