export const FIXTURE_COMPANY_EMAIL = 'company@seleto.test';
export const FIXTURE_CANDIDATE_EMAIL = 'candidate@seleto.test';
export const FIXTURE_PASSWORD = 'fixture-password';

function encode(value: unknown): string {
  return btoa(JSON.stringify(value)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

/** Unsigned token: fixture mode never talks to a server that would verify it. */
export function fixtureToken(claims: Record<string, unknown>, ttlSeconds = 3600): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  return `${encode({ alg: 'none', typ: 'JWT' })}.${encode({ ...claims, exp })}.`;
}

const PROFILES: Record<string, { sub: string; profileId: string; companyId: string | null }> = {
  [FIXTURE_COMPANY_EMAIL]: {
    sub: 'fixture-user-company',
    profileId: 'fixture-company',
    companyId: 'fixture-company',
  },
  [FIXTURE_CANDIDATE_EMAIL]: {
    sub: 'fixture-user-candidate',
    profileId: 'fixture-candidate',
    companyId: null,
  },
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// Like the API: every refresh token is new, and the session id stays.
function issue(email: string, sid: string = crypto.randomUUID()) {
  const profile = PROFILES[email]!;
  return {
    accessToken: fixtureToken({ ...profile, sid, typ: 'access' }),
    refreshToken: `fixture-refresh:${email}:${sid}:${crypto.randomUUID()}`,
    expiresIn: 3600,
  };
}

export function createFixtureIdentityFetch(): typeof fetch {
  return async (input, init) => {
    const path = new URL(String(input), 'http://fixture.invalid').pathname;
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
    if (path.endsWith('/auth/signin')) {
      const ok = body.password === FIXTURE_PASSWORD && body.email in PROFILES;
      return ok ? json(200, issue(body.email)) : json(401, { message: 'Invalid credentials' });
    }
    if (path.endsWith('/auth/refresh')) {
      const [, email = '', sid] = String(body.refreshToken ?? '').split(':');
      return email in PROFILES
        ? json(200, issue(email, sid))
        : json(401, { message: 'Invalid token' });
    }
    if (path.endsWith('/auth/logout')) return new Response(null, { status: 204 });
    return globalThis.fetch(input, init);
  };
}
