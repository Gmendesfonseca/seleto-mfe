import { decodeClaims, roleOf, type Claims, type Role } from './jwt';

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
  | { status: 'signedIn'; session: Session };

type TokenStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface AuthClientOptions {
  apiUrl: string;
  storage?: TokenStorage;
  fetch?: typeof fetch;
}

interface TokenResponse {
  accessToken?: unknown;
  refreshToken?: unknown;
}

export function createAuthClient(options: AuthClientOptions) {
  const base = options.apiUrl.replace(/\/+$/, '');
  const storage = options.storage ?? globalThis.sessionStorage;
  const doFetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const listeners = new Set<() => void>();

  // The access token lives only in this variable: never in storage, never in the DOM.
  let state: AuthState = storage.getItem(REFRESH_TOKEN_KEY)
    ? { status: 'restoring', session: null }
    : { status: 'signedOut', session: null };
  let refreshing: Promise<string | null> | null = null;

  function setState(next: AuthState) {
    state = next;
    listeners.forEach((listener) => listener());
  }

  function startSession(tokens: TokenResponse): Session {
    const { accessToken, refreshToken } = tokens;
    const claims = typeof accessToken === 'string' ? decodeClaims(accessToken) : null;
    if (typeof accessToken !== 'string' || typeof refreshToken !== 'string' || !claims) {
      throw new AuthError('unavailable', 'The identity service returned an unexpected response');
    }
    storage.setItem(REFRESH_TOKEN_KEY, refreshToken);
    const session = { accessToken, claims, role: roleOf(claims) };
    setState({ status: 'signedIn', session });
    return session;
  }

  function clearSession() {
    storage.removeItem(REFRESH_TOKEN_KEY);
    setState({ status: 'signedOut', session: null });
  }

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
    return startSession((await response.json()) as TokenResponse);
  }

  async function refreshSession(): Promise<string | null> {
    const refreshToken = storage.getItem(REFRESH_TOKEN_KEY);
    if (!refreshToken) {
      clearSession();
      return null;
    }
    let response: Response;
    try {
      response = await postJson('/auth/refresh', { refreshToken });
    } catch {
      throw new AuthError('unavailable', 'Could not reach the identity service');
    }
    if (!response.ok) {
      clearSession();
      return null;
    }
    try {
      return startSession((await response.json()) as TokenResponse).accessToken;
    } catch {
      clearSession();
      return null;
    }
  }

  function refreshOnce(): Promise<string | null> {
    refreshing ??= refreshSession().finally(() => {
      refreshing = null;
    });
    return refreshing;
  }

  async function restore(): Promise<void> {
    if (state.status !== 'restoring') return;
    try {
      await refreshOnce();
    } catch {
      clearSession();
    }
  }

  async function signOut(): Promise<void> {
    const accessToken = state.session?.accessToken;
    clearSession();
    if (!accessToken) return;
    try {
      await postJson('/auth/logout', {}, accessToken);
    } catch {
      // The local session is already gone; a failed logout call must not bring it back.
    }
  }

  /**
   * fetch with the current access token. A 401 triggers one refresh and one retry of the request;
   * if the refresh is refused or the retry is still 401, the user is signed out.
   */
  async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
    const used = state.session?.accessToken;
    if (!used) throw new AuthError('not_signed_in', 'Sign in to continue');
    const send = (accessToken: string) => {
      const headers = new Headers(init.headers);
      headers.set('Authorization', `Bearer ${accessToken}`);
      return doFetch(input, { ...init, headers });
    };

    const response = await send(used);
    if (response.status !== 401) return response;

    // Another request may already have replaced the token that just failed.
    const current = state.session?.accessToken;
    const fresh = current && current !== used ? current : await refreshOnce();
    if (!fresh) return response;

    const retried = await send(fresh);
    if (retried.status === 401) clearSession();
    return retried;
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
    authFetch,
  };
}

export type AuthClient = ReturnType<typeof createAuthClient>;
