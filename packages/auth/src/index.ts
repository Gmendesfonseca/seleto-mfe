import { useSyncExternalStore } from 'react';
import {
  createAuthClient,
  type AuthClient,
  type AuthClientOptions,
  type AuthState,
} from './client';
import { createFixtureIdentityFetch } from './fixtures';

export {
  AuthError,
  REFRESH_TOKEN_KEY,
  createAuthClient,
  isExpired,
  type AuthClient,
  type AuthClientOptions,
  type AuthErrorCode,
  type SessionChannel,
  type AuthState,
  type Session,
} from './client';
export { decodeClaims, roleOf, type Claims, type Role } from './jwt';
export {
  FIXTURE_CANDIDATE_EMAIL,
  FIXTURE_COMPANY_EMAIL,
  FIXTURE_PASSWORD,
  createFixtureIdentityFetch,
  fixtureToken,
} from './fixtures';

declare global {
  interface Window {
    /** Bumped each time this module is evaluated: more than 1 means the shared scope failed. */
    __SELETO_AUTH_EVALUATIONS__?: number;
  }
}

if (typeof window !== 'undefined') {
  window.__SELETO_AUTH_EVALUATIONS__ = (window.__SELETO_AUTH_EVALUATIONS__ ?? 0) + 1;
}

let instance: AuthClient | null = null;

export interface ConfigureAuthOptions extends AuthClientOptions {
  fixtures?: boolean;
}

/** Called once by the host. Remotes only read the instance, so they must share this module. */
export function configureAuth({ fixtures, ...options }: ConfigureAuthOptions): AuthClient {
  instance?.dispose();
  instance = createAuthClient({
    ...(typeof BroadcastChannel === 'undefined'
      ? {}
      : { channel: new BroadcastChannel('seleto.auth') }),
    ...options,
    ...(fixtures && !options.fetch ? { fetch: createFixtureIdentityFetch() } : {}),
  });
  void instance.restore();
  return instance;
}

export function getAuth(): AuthClient {
  if (!instance) throw new Error('Authentication is not configured: call configureAuth() first');
  return instance;
}

export function useAuthState(): AuthState {
  const auth = getAuth();
  return useSyncExternalStore(auth.subscribe, auth.getState);
}
