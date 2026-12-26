import type { BrowserContext, Route } from '@playwright/test';

const API = '/stub-api';
const ORIGIN = 'http://localhost:4173';

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** An unsigned company token; `ttl` in seconds may be negative for an expired one. */
export const token = (ttl: number, n: number) =>
  `${encode({ alg: 'none' })}.${encode({
    sub: 'user-1',
    companyId: 'company-1',
    sid: 'session-1',
    exp: Math.floor(Date.now() / 1000) + ttl,
    n,
  })}.`;

const reply = (route: Route, body: unknown, status = 200) => route.fulfill({ status, json: body });

/**
 * Points the built apps at a stubbed API on their own origin, so the real HTTP clients run.
 * Returns the requests that reached it, as `METHOD path?query`.
 */
export async function stubApi(
  context: BrowserContext,
  { accessTtl = 900, gigs = 0 }: { accessTtl?: number; gigs?: number } = {},
) {
  const requests: { line: string; authorization: string }[] = [];
  let issued = 0;
  const tokens = (ttl: number) => ({
    accessToken: token(ttl, ++issued),
    refreshToken: `refresh-${issued}`,
  });

  await context.route('**/config.js', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `window.__SELETO_CONFIG__ = ${JSON.stringify({ useFixtures: false, apiUrl: ORIGIN + API })};`,
    }),
  );
  await context.route(/\/(stub-api|marketplace-api)\//, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const line = `${request.method()} ${url.pathname}${url.search}`;
    requests.push({ line, authorization: request.headers().authorization ?? '' });

    if (url.pathname === `${API}/auth/signin`) return reply(route, tokens(accessTtl));
    if (url.pathname === `${API}/auth/refresh`) return reply(route, tokens(900));
    if (url.pathname === `${API}/auth/logout`) return route.fulfill({ status: 204 });
    if (url.pathname === '/marketplace-api/gigs') {
      const before = Number(url.searchParams.get('before') ?? gigs + 1);
      const page = Array.from({ length: Math.min(100, before - 1) }, (_, index) => ({
        id: before - 1 - index,
        company_id: 'company-1',
        title: `Gig ${before - 1 - index}.`,
        description: 'd',
        budget_cents: 100,
        currency: 'BRL',
        status: 'open',
      }));
      return reply(route, page);
    }
    return reply(route, {}, 404);
  });
  return requests;
}
