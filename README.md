# seleto-mfe

[![CI](https://github.com/Gmendesfonseca/seleto-mfe/actions/workflows/ci.yml/badge.svg)](https://github.com/Gmendesfonseca/seleto-mfe/actions/workflows/ci.yml)

Module Federation across two different bundlers, for the Seleto recruitment platform: a Vite host, an
Rsbuild remote and a Vite remote, with one shared sign-in.

**Where it fits:** the front end of Seleto. [seleto-backend](https://github.com/Gmendesfonseca/seleto-backend) provides the API and the one-command demo, and [seleto-notifications](https://github.com/Gmendesfonseca/seleto-notifications) provides the live status socket.

- `apps/host` is the recruiter shell (header, sidebar, routing). Built with **Vite** and
  `@module-federation/vite`.
- `apps/ranking` is the candidate ranking screen for a vacancy. Built with **Rsbuild** and
  `@module-federation/rsbuild-plugin`, and exposed as `ranking/RankingPage`.
- `apps/marketplace` is the gig marketplace (post a gig, bid, accept, fund and release an escrow,
  dispute, refund and collect the payout, see ledger balances). Built with **Vite** and `@module-federation/vite`, and exposed as
  `marketplace/MarketplaceModule`.
- `packages/auth` is the sign-in all three share: one instance at runtime, an access token held in
  memory and a refresh token in `sessionStorage`.

The host lazy-loads the ranking remote at `/vacancies/:id/ranking` and the marketplace at
`/marketplace/*`, each with a loading state and an error boundary for when the remote is down.
React, `react-router-dom` and the auth package are shared singletons, so a hook called inside a
remote runs against the host's React and the remotes read the session the host created.

![Host with the ranking remote at 1280px](docs/screenshots/ranking-1280.png)

<img src="docs/screenshots/ranking-375.png" alt="Host with the ranking remote at 375px" width="280">

![Company view of a released gig in the marketplace remote at 1280px](docs/screenshots/marketplace-company-1280.png)

The marketplace screenshot is the end of the company flow against the demo stack (an accepted bid, a
released escrow, the ledger balances).

## Why two bundlers

Real organizations migrate bundlers one application at a time, and teams do not always agree on
one. A micro-frontend contract that holds only when everything uses the same build tool is not much
of a contract. Here the seam between the toolchains is each remote's `mf-manifest.json` plus the
shared scope, and CI exercises it end to end. See
[docs/adr/0001-two-bundlers.md](docs/adr/0001-two-bundlers.md) and, for the Vite remote, the shared
sign-in and the proxy, [docs/adr/0002-vite-remote-shared-auth.md](docs/adr/0002-vite-remote-shared-auth.md).

## Architecture

```mermaid
flowchart LR
  Browser([Browser]) --> Host

  subgraph Host["apps/host (Vite, :5173 dev / :4173 preview)"]
    Shell[Layout, router, sign-in page, error boundaries]
    Lazy["lazy(() => import('ranking/RankingPage'))<br/>lazy(() => import('marketplace/MarketplaceModule'))"]
    Shell --> Lazy
  end

  subgraph Ranking["apps/ranking (Rsbuild, :3001)"]
    RManifest[mf-manifest.json]
    Page["RankingPage (exposed)"]
  end

  subgraph Market["apps/marketplace (Vite, :3002)"]
    MManifest[mf-manifest.json]
    Module["MarketplaceModule (exposed, routed)"]
  end

  Shared{{"Shared scope: react, react-dom, react-router-dom, @seleto/auth (singletons)"}}
  Auth[("packages/auth: session, refresh, role")]
  API[("Seleto API: auth, vacancies, best-candidates")]
  Proxy{{"nginx / vite proxy, same origin"}}
  Market2[("Marketplace API: /marketplace-api/* (reads ledger balances server-side)")]

  Lazy -- "fetch manifest" --> RManifest
  Lazy -- "fetch manifest" --> MManifest
  RManifest --> Page
  MManifest --> Module
  Host -. "configures once" .-> Auth
  Page -. "reads" .-> Auth
  Module -. "reads" .-> Auth
  Auth -.- Shared
  Page -- "Bearer token" --> API
  Auth -- "signin, refresh, logout" --> API
  Module -- "Bearer token" --> Proxy
  Proxy --> Market2
```

Each remote owns its data fetching. The host configures the auth package once and hands the remotes
only their endpoints and `useFixtures`; the remotes get the token from the shared auth instance, not
from props.

## Run it

Requirements: Node 24 (`.nvmrc`) and pnpm 12.

```sh
pnpm install
```

### Fixture mode (no backend)

Copy `apps/host/.env.example` to `apps/host/.env.local` or set the variable inline:

```sh
VITE_USE_FIXTURES=true pnpm dev
```

Open http://localhost:5173 and sign in with `company@seleto.test` or `candidate@seleto.test`
(password `fixture-password`). The company chooses among twelve fixture vacancies at `/vacancies`,
sees the ranking at `/vacancies/demo/ranking` (five fixture candidates: Ana 73.32, Diego 60.59,
Bruno 58.77, Carla 52.41, Elisa 42.41; the other vacancies have none) and the marketplace at
`/marketplace`; the candidate sees the open gigs. Nothing leaves the browser: sign-in,
the marketplace and its ledger balances are in-memory stand-ins that keep the same roles and ownership rules
as the real services. Their data lasts until the page is reloaded.

### Vacancies

`/vacancies` lists the company's vacancies with their status, ten per page (`?page=`), and
`/vacancies/:id/ranking` is the ranking of the chosen one. The host first reads
`GET {VITE_API_URL}/vacancies/:id`, so an invalid id or another company's vacancy gets a clear
message and no ranking. A configured vacancy id (`SELETO_VACANCY_ID`) stays linked in the sidebar as
the default.

### Lists and names

Open gigs, my gigs, my bids and the bids of a gig have a "Load more" button, following the API's
cursors (`before=<last id>` for the newest-first lists, `after=<last id>` for the bids of a gig). The
API sends 100 items per page and no total, so the button stays while the last page was full. Loaded
pages are kept while moving between marketplace screens and are all read again after an action; the
requests of a list run one at a time, so a page asked for before an action cannot overwrite what was
read after it.

The bids of a gig show the candidate's name from `GET {VITE_API_URL}/persons/:id`, which the API
allows only for people who applied to one of the company's vacancies. Everyone else shows as
`Candidate <id prefix>`. The list does not wait for names; each person is looked up once, four at a
time, and the answers are forgotten when the user signs out or changes.

### Sessions

- The access token lives in memory and lasts 15 minutes; the refresh token is in `sessionStorage`
  and rotates on every use.
- Only a `400` or `401` from `/auth/refresh` ends a session. A `429`, a `5xx` or a network failure
  keeps it: the request shows a retryable error, and a page load offers "Try again" instead of the
  sign-in form.
- Signing out ends the local session at once, then renews an expired access token so that the server
  session can be ended too.
- A duplicated tab starts with a copy of the refresh token, and the API treats a late reuse of a
  rotated one as theft. Tabs therefore tell each other about rotations over a `BroadcastChannel`, and
  ask before refreshing; a tab adopts a new token only if it holds the very token that was rotated,
  so separate sessions stay separate. Signing out ends every tab of that session. A Web Lock was not
  used because the new token has to travel between tabs anyway, without touching `localStorage`, and
  the API's ten-second grace period already covers two tabs refreshing at the same moment.
- The live status socket reads the current token at each connection. When it is refused, or closes
  after the token expired, the token is renewed once and it reconnects with growing delays; if the
  renewal fails it waits for another request to renew the session.

### Password reset

"Forgot your password?" on the sign-in page opens `/forgot-password`, which answers the same way
for any address. The e-mailed link is `<app>/reset-password/<key>`; a key lasts one hour and works
once. Both pages work signed in or out and do not wait for the session.

- The key is taken out of the address bar and the history entry as soon as it is read and is then
  held in memory only. **Reloading the page therefore loses it**: the page says the link does not
  work and offers to ask for a new one (the e-mailed link itself still works until it is used or
  expires).
- The page sets `<meta name="referrer" content="no-referrer">`, so no request repeats the address in
  a `Referer`, and the image does not write `/reset-password/...` to nginx's access log. A proxy or
  CDN in front of the app has to be configured the same way.
- A successful change ends the local session, in every tab of it, before going back to sign-in. The
  API ends the account's other sessions.

In fixture mode `/reset-password/fixture-good-key` is a good key and any other one is bad. Nothing
is e-mailed and the fixture password does not change.

### Change of email address

A signed-in user of either type opens "Change email address" (`/account/email`) and gives the new
address and the current password. The answer is the same whether or not the address is taken. The
e-mailed link is `<app>/change-email/<key>`; a key lasts 24 hours and works once, and a password
reset or a newer request cancels it.

- Opening the link changes nothing, because mail scanners and previews open links too: the user
  presses "Confirm this email address". The page works signed in or out.
- The key is handled like the reset one: it leaves the address at once, is held in memory only (so a
  reload loses it), and `/change-email/...` is kept out of nginx's access log.
- A successful change ends the local session, in every tab of it, and goes to sign-in.

In fixture mode the password `wrong-password` is refused and any other is accepted;
`/change-email/fixture-good-key` confirms, `fixture-taken-key` reports a taken address and any other
key is bad.

### Money screens

Money moves only by decision of the party that gives it up, and the screens follow the marketplace's
escrow states (`pending`, `funded`, `disputed`, `released`, `refunding`, `refunded`):

| Who                | Can do                                                                                                             |
| ------------------ | ------------------------------------------------------------------------------------------------------------------ |
| Company            | Fund; release a funded escrow, or a disputed one (conceding); open a dispute                                       |
| Accepted candidate | Open a dispute; refund a funded or disputed escrow (conceding); collect the payout of a released one (then `paid`) |

Release and refund ask for confirmation. Each action waits for its result for a bounded time; after
that, "Check again" only reads, so it never repeats the action. While a refund or payout is pending,
the candidate can send the request again: the API moves the money once, and this is the way forward
when the payment provider was unreachable. A status this front end does not know is shown by name,
with no actions.

**There is no arbiter:** a dispute nobody concedes keeps the money held. A change made by the other
party appears when the page is loaded again.

### Against a local seleto-backend

```sh
VITE_USE_FIXTURES=false \
VITE_API_URL=http://localhost:5000/api/v1 \
MARKETPLACE_UPSTREAM=http://localhost:3000 \
pnpm dev
```

Sign in with a real account: the host posts to `{VITE_API_URL}/auth/signin`, keeps the access token
in memory and the refresh token in `sessionStorage`, and the remotes call the API with it. The dev
server proxies `/marketplace-api/*` to `MARKETPLACE_UPSTREAM` (default `http://localhost:3000`),
the same path the image exposes. The ranking remote calls `GET {VITE_API_URL}/vacancies/:id/best-candidates?limit=20`, the host
`GET {VITE_API_URL}/vacancies`, and the marketplace remote `GET {VITE_API_URL}/persons/:id`. The
password pages send `PATCH {VITE_API_URL}/auth/forgot-password`, `/auth/password` and
`/auth/reset-password`. The email change sends `POST {VITE_API_URL}/users/:id/email` and
`PATCH {VITE_API_URL}/auth/confirm-email`. The API's `FRONTEND_URL` has to be this app's address so that its e-mails
link here.

### Docker image

One image serves the host at `/`, the ranking remote at `/remote/` and the marketplace remote at
`/marketplace-remote/` from the same origin (nginx on port 80), so nothing in the build depends on a
host name or port. It also proxies the marketplace API (see below).

```sh
docker build -t seleto-mfe .
docker run --rm -p 8080:80 seleto-mfe          # fixture mode, open http://localhost:8080
```

The API base URL and the upstream are read when the container starts: the first four are written to
`/config.js`, the last one into nginx's proxy rules (the build-time `VITE_*` values stay as the
fallback for dev and previews).

| Variable                          | Meaning                                                                          |
| --------------------------------- | -------------------------------------------------------------------------------- |
| `SELETO_API_URL`                  | API base URL as the browser reaches it. Fixtures are used while it is unset      |
| `SELETO_USE_FIXTURES`             | `true` or `false`, overrides the default above                                   |
| `SELETO_VACANCY_ID`               | Default vacancy linked in the sidebar, next to the list of all of them           |
| `SELETO_NOTIFICATIONS_SOCKET_URL` | Phoenix socket for live status updates, e.g. `ws://localhost:15400/socket`       |
| `SELETO_MARKETPLACE_URL`          | Marketplace base URL as the container reaches it, e.g. `http://marketplace:3000` |

`SELETO_API_TOKEN`, `SELETO_LOGIN_EMAIL`, `SELETO_LOGIN_PASSWORD` and `SELETO_API_INTERNAL_URL` are
gone: users sign in on the host's page instead of the container signing in at start.

### Same-origin proxy

The browser talks to the marketplace through the image, so it needs no CORS. The ledger is not
exposed: the marketplace reads it server-side and authorizes the balances it returns.

| Browser path                                                                             | Forwarded to                        |
| ---------------------------------------------------------------------------------------- | ----------------------------------- |
| `/marketplace-api/gigs` (also `?mine=true`) and the gig, bid, escrow and balances routes | `$SELETO_MARKETPLACE_URL/gigs...`   |
| `/marketplace-api/bids/mine`                                                             | `$SELETO_MARKETPLACE_URL/bids/mine` |
| anything else under `/marketplace-api/`, and everything under `/ledger-api/`             | `404`                               |

The marketplace's webhook and health routes are not forwarded. Without the variable every path under
`/marketplace-api/` answers `404`. `scripts/check-proxy.sh <image>` checks the lists against a stub.

The identity API (`SELETO_API_URL`) is called from the browser and must allow the page's origin
through CORS.

### Live application status

The ranking shows each candidate's application status and, when a notifications socket is
configured, updates it in place. The host passes `notificationsSocketUrl` (runtime config key,
set from `SELETO_NOTIFICATIONS_SOCKET_URL` in the container or `VITE_NOTIFICATIONS_SOCKET_URL` in
dev) to the remote, which uses the [`phoenix`](https://www.npmjs.com/package/phoenix) client to
connect with the access token from the shared auth as the `token` parameter, join `company:<companyId>` (the
`companyId` claim of the token, decoded without verification; the server verifies it) and apply
`application_status_changed` events whose `vacancyId` is the open vacancy and whose `personId`
is in the list. A `live` / `connecting` / `offline` indicator shows the connection state. Without a
socket URL, or in fixture mode, no socket is opened.

### Other scripts

| Script                               | What it does                                                             |
| ------------------------------------ | ------------------------------------------------------------------------ |
| `pnpm dev`                           | The three apps in dev mode (host 5173, ranking 3001, marketplace 3002)   |
| `pnpm build` / `pnpm preview`        | Production builds, and serve them (host 4173, remotes 3001 and 3002)     |
| `pnpm --filter <app> dev:standalone` | A remote on its own, with fixture data (`ranking` or `marketplace`)      |
| `pnpm lint` / `pnpm format:check`    | oxlint / oxfmt                                                           |
| `pnpm typecheck`                     | Builds the remotes, serves them while the host consumes their types, tsc |
| `pnpm test`                          | Vitest: auth package, host, marketplace screens and forms, ranking       |
| `pnpm test:e2e`                      | Builds the apps (fixtures on), serves previews, runs Playwright          |

The marketplace harness holds one example gig per escrow state. It signs in as the company; open
`http://localhost:3002/?as=candidate` for the candidate's side. The "in progress" examples are never
confirmed, so they also show the timeout. It also holds more than one page of every list, and a
"Popular gig" whose bids come from candidates with readable and with refused names.

`pnpm test:e2e` needs a Chromium for the pinned Playwright version. If none is cached, run
`pnpm exec playwright install chromium`.

## What the e2e test proves

- The host route renders the remote's ranking rows in score order (73.32, 60.59, 58.77, 52.41,
  42.41).
- Exactly one `react-dom` copy registers with the page (counted through the React DevTools global
  hook, which every `react-dom` evaluation calls into), a hook inside the remote works through the
  host's renderer, and the remote downloads no fallback copy of `react-dom`.
- With the remote blocked, the host shows its error boundary and the shell keeps working.
- Vacancies, load more and sign-out: the choice is in the URL and survives a reload; "Load more"
  adds the next page and keeps the focus (against a stubbed API); signing out with an expired access
  token still ends the server session; signing out ends a duplicated tab.
- Password reset: the same answer for any address; the key leaves the address and the history and no
  request after the first repeats it; a bad key and a reload explain themselves; one request on a
  double click, after which a duplicated tab is signed out; both pages fit at 375px.
- Email change: a wrong password marks its field without signing out; opening the link sends
  nothing, and the key leaves the address and the history; one request on a double click, after which
  a duplicated tab is signed out; a bad key and a taken address explain themselves; 375px.
- Sign-in: a wrong password is announced and focused, the access token never reaches storage (only
  the refresh token does), a reload restores the session, a sign-out clears it, and the navigation
  follows the role in the token.
- One auth instance: after the host, the ranking remote and the marketplace remote have rendered,
  the auth module has been evaluated exactly once (`window.__SELETO_AUTH_EVALUATIONS__ === 1`).
- Marketplace flow in fixture mode: a company posts a gig, a candidate bids, the company accepts,
  funds (waiting for the payment provider and the ledger) and releases after confirming, the ledger
  balances change, and the candidate collects the payout. Another company's gig is reported as not accessible, both roles fit at 375px and 1440px
  without horizontal scroll, and the post-a-gig form works with the keyboard alone.

## Types

The remotes' types come from Module Federation's DTS feature: the Rsbuild and Vite plugins emit
`@mf-types.zip` next to `mf-manifest.json`, and the host (`dts.consumeTypes.typesOnBuild`) downloads
them into `apps/host/@mf-types` (git-ignored) and resolves `ranking/RankingPage` and
`marketplace/MarketplaceModule` through `paths`. No hand-written declaration is needed.

## Version matrix

All package versions are pinned exactly (the GitHub Actions in CI use major tags) and were published at least two weeks before 2026-12-03. `@module-federation/vite` 1.24.1 (2026-11-15) is the newest release that old; 1.25.x was published later.

| Package                             | Version | Used in                    |
| ----------------------------------- | ------- | -------------------------- |
| `@module-federation/vite`           | 1.24.1  | host, marketplace          |
| `@module-federation/rsbuild-plugin` | 2.9.3   | remote                     |
| `vite`                              | 8.3.8   | host, marketplace, tests   |
| `@vitejs/plugin-react`              | 6.3.0   | host, marketplace          |
| `@rsbuild/core`                     | 2.3.2   | remote                     |
| `@rsbuild/plugin-react`             | 2.1.1   | remote                     |
| `react`, `react-dom`                | 19.3.1  | all (shared)               |
| `phoenix`                           | 1.8.16  | remote                     |
| `@types/phoenix`                    | 1.6.7   | remote                     |
| `react-router-dom`                  | 7.18.5  | host, marketplace (shared) |
| `typescript`                        | 7.0.2   | all                        |
| `vitest`                            | 5.1.0   | tests                      |
| `@testing-library/react`            | 16.3.3  | tests                      |
| `@testing-library/jest-dom`         | 7.0.1   | tests                      |
| `@testing-library/user-event`       | 14.6.10 | tests                      |
| `jsdom`                             | 31.0.1  | tests                      |
| `@playwright/test`                  | 1.65.1  | e2e                        |
| `oxlint`                            | 1.93.0  | lint                       |
| `oxfmt`                             | 0.78.0  | format                     |
| Node                                | 24      | `.nvmrc`                   |
| pnpm                                | 12.23.0 | `packageManager`           |

## Known limitations

- The response shape (`matchScore`, `competenceScore`, ...) follows the backend's entities. The
  public `openapi.json` types this endpoint's items as a bare `object`, so the field names could
  not be checked against the schema. The backend also declares `minScore` as a required query
  parameter, which this client does not send because the brief asks for `limit` only.
- Names are limited by the API: a company reads only the people who applied to one of its
  vacancies, so a bidder who did not apply shows as `Candidate <id prefix>`.
- The remote URLs are build-time values of the host (`VITE_RANKING_ENTRY`, default
  `http://localhost:3001/mf-manifest.json`, and `VITE_MARKETPLACE_ENTRY`, default
  `http://localhost:3002/mf-manifest.json`), and each remote's public URL is fixed at its build
  (`RANKING_PUBLIC_URL`, `MARKETPLACE_PUBLIC_URL`). A real deployment needs them set per environment;
  the image sets them to relative paths.
- The remotes take the shared auth (and, for the marketplace, the router) from the host with
  `import: false`, so they only work inside it. `pnpm --filter <app> dev:standalone` turns that off
  for a harness with fixture data.
- Types are fetched while the host builds. If the remote is unreachable then, the build still
  succeeds without types (see [docs/upstream-notes.md](docs/upstream-notes.md)).
- The browser's own list of visited pages may keep a reset or email-change link that was opened; the app can only
  rewrite the current history entry.
- Only Chromium is covered by the e2e test.
- The lists have no total. When the number of items is an exact multiple of the page size, the last
  "Load more" brings nothing.
- "Your bid" on an open gig's card only knows the pages of "My bids" loaded so far. The gig page
  reads them all until it finds the bid.
- A sign-out while the identity API is unreachable ends the local session only; the server session
  then lasts until its refresh token expires.
- A tab that was discarded by the browser after every other tab of its session was closed cannot
  learn about rotations it missed, and the API may then end that session.

## License

MIT
