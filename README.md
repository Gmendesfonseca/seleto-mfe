# seleto-mfe

[![CI](https://github.com/Gmendesfonseca/seleto-mfe/actions/workflows/ci.yml/badge.svg)](https://github.com/Gmendesfonseca/seleto-mfe/actions/workflows/ci.yml)

Module Federation across two different bundlers, for the Seleto recruitment platform.

**Where it fits:** the front end of Seleto. [seleto-backend](https://github.com/Gmendesfonseca/seleto-backend) provides the API and the one-command demo, and [seleto-notifications](https://github.com/Gmendesfonseca/seleto-notifications) provides the live status socket.

- `apps/host` is the recruiter shell (header, sidebar, routing). Built with **Vite** and
  `@module-federation/vite`.
- `apps/ranking` is the candidate ranking screen for a vacancy. Built with **Rsbuild** and
  `@module-federation/rsbuild-plugin`, and exposed as `ranking/RankingPage`.

The host lazy-loads the remote at `/vacancies/:id/ranking`, with a loading state and an error
boundary for when the remote is down. React is a shared singleton, so a hook called inside the
remote runs against the host's React.

![Host with the ranking remote at 1280px](docs/screenshots/ranking-1280.png)

<img src="docs/screenshots/ranking-375.png" alt="Host with the ranking remote at 375px" width="280">

## Why two bundlers

Real organizations migrate bundlers one application at a time, and teams do not always agree on
one. A micro-frontend contract that holds only when everything uses the same build tool is not much
of a contract. Here the seam between the two toolchains is the remote's `mf-manifest.json` plus the
shared scope, and CI exercises it end to end. See
[docs/adr/0001-two-bundlers.md](docs/adr/0001-two-bundlers.md).

## Architecture

```mermaid
flowchart LR
  Browser([Browser]) --> Host

  subgraph Host["apps/host (Vite, :5173 dev / :4173 preview)"]
    Shell[Layout, router, error boundary]
    Lazy["lazy(() => import('ranking/RankingPage'))"]
    Shell --> Lazy
  end

  subgraph Remote["apps/ranking (Rsbuild, :3001)"]
    Manifest[mf-manifest.json]
    Page["RankingPage (exposed)"]
  end

  Shared{{"Shared scope: react + react-dom (singleton, 19.3.1)"}}
  API[("Seleto API: GET /vacancies/:id/best-candidates?limit=20")]

  Lazy -- "1. fetch manifest" --> Manifest
  Manifest -- "2. entry + types" --> Page
  Lazy -. "provides React" .-> Shared
  Page -. "consumes React" .-> Shared
  Host -- "props: vacancyId, apiUrl, token, useFixtures" --> Page
  Page -- "Bearer token" --> API
```

The remote owns the data fetching. The host owns auth and configuration and hands `apiUrl`,
`token` and `useFixtures` down as props.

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

Open http://localhost:5173/vacancies/demo/ranking. The remote renders five fixture candidates
(Ana 73.32, Diego 60.59, Bruno 58.77, Carla 52.41, Elisa 42.41) without any network call.

### Against a local seleto-backend

```sh
VITE_USE_FIXTURES=false \
VITE_API_URL=http://localhost:5000/api/v1 \
VITE_API_TOKEN=<a valid JWT> \
pnpm dev
```

The remote calls `GET {VITE_API_URL}/vacancies/:id/best-candidates?limit=20` with
`Authorization: Bearer <token>`. Use a real vacancy id in the URL.

### Docker image

One image serves the host at `/` and the remote at `/remote/` from the same origin (nginx on port
80), so nothing in the build depends on a host name or port.

```sh
docker build -t seleto-mfe .
docker run --rm -p 8080:80 seleto-mfe          # fixture mode, open http://localhost:8080/vacancies/demo/ranking
```

The API base URL and credentials are read when the container starts and written to `/config.js`
(the build-time `VITE_*` values stay as the fallback for dev and previews):

| Variable                                      | Meaning                                                                        |
| --------------------------------------------- | ------------------------------------------------------------------------------ |
| `SELETO_API_URL`                              | API base URL as the browser reaches it. Fixtures are used while it is unset    |
| `SELETO_API_TOKEN`                            | Bearer token passed to the ranking remote                                      |
| `SELETO_LOGIN_EMAIL`, `SELETO_LOGIN_PASSWORD` | Instead of a token: sign in at start and link the sidebar to the first vacancy |
| `SELETO_API_INTERNAL_URL`                     | API base URL as the container reaches it (defaults to `SELETO_API_URL`)        |
| `SELETO_VACANCY_ID`                           | Vacancy the sidebar link opens (defaults to the first one found at sign-in)    |
| `SELETO_USE_FIXTURES`                         | `true` or `false`, overrides the default above                                 |
| `SELETO_NOTIFICATIONS_SOCKET_URL`             | Phoenix socket for live status updates, e.g. `ws://localhost:15400/socket`     |

The API must allow the page's origin through CORS.

### Live application status

The ranking shows each candidate's application status and, when a notifications socket is
configured, updates it in place. The host passes `notificationsSocketUrl` (runtime config key,
set from `SELETO_NOTIFICATIONS_SOCKET_URL` in the container or `VITE_NOTIFICATIONS_SOCKET_URL` in
dev) to the remote, which uses the [`phoenix`](https://www.npmjs.com/package/phoenix) client to
connect with the bearer token as the `token` parameter, join `company:<companyId>` (the
`companyId` claim of the token, decoded without verification; the server verifies it) and apply
`application_status_changed` events whose `vacancyId` is the open vacancy and whose `personId`
is in the list. A `live` / `connecting` / `offline` indicator shows the connection state. Without a
socket URL, or in fixture mode, no socket is opened.

### Other scripts

| Script                            | What it does                                                        |
| --------------------------------- | ------------------------------------------------------------------- |
| `pnpm dev`                        | Both apps in dev mode (host 5173, remote 3001)                      |
| `pnpm build` / `pnpm preview`     | Production builds, and serve both (host 4173, remote 3001)          |
| `pnpm lint` / `pnpm format:check` | oxlint / oxfmt                                                      |
| `pnpm typecheck`                  | Builds the remote, serves it while the host consumes its types, tsc |
| `pnpm test`                       | Vitest + React Testing Library on `RankingPage`                     |
| `pnpm test:e2e`                   | Builds both apps (fixtures on), serves previews, runs Playwright    |

`pnpm test:e2e` needs a Chromium for the pinned Playwright version. If none is cached, run
`pnpm exec playwright install chromium`.

## What the e2e test proves

- The host route renders the remote's ranking rows in score order (73.32, 60.59, 58.77, 52.41,
  42.41).
- Exactly one `react-dom` copy registers with the page (counted through the React DevTools global
  hook, which every `react-dom` evaluation calls into), a hook inside the remote works through the
  host's renderer, and the remote downloads no fallback copy of `react-dom`.
- With the remote blocked, the host shows its error boundary and the shell keeps working.

## Types

The remote's types come from Module Federation's DTS feature: the Rsbuild plugin emits
`@mf-types.zip` next to `mf-manifest.json`, and the host (`dts.consumeTypes.typesOnBuild`) downloads
it into `apps/host/@mf-types` (git-ignored) and resolves `ranking/RankingPage` through `paths`.
No hand-written declaration is needed.

## Version matrix

All package versions are pinned exactly (the GitHub Actions in CI use major tags) and were published at least two weeks before 2026-11-28.

| Package                             | Version | Used in          |
| ----------------------------------- | ------- | ---------------- |
| `@module-federation/vite`           | 1.24.0  | host             |
| `@module-federation/rsbuild-plugin` | 2.9.3   | remote           |
| `vite`                              | 8.3.8   | host, tests      |
| `@vitejs/plugin-react`              | 6.3.0   | host             |
| `@rsbuild/core`                     | 2.3.2   | remote           |
| `@rsbuild/plugin-react`             | 2.1.1   | remote           |
| `react`, `react-dom`                | 19.3.1  | both (shared)    |
| `phoenix`                           | 1.8.16  | remote           |
| `@types/phoenix`                    | 1.6.7   | remote           |
| `react-router-dom`                  | 7.18.5  | host             |
| `typescript`                        | 7.0.2   | all              |
| `vitest`                            | 5.1.0   | remote tests     |
| `@testing-library/react`            | 16.3.3  | remote tests     |
| `@testing-library/jest-dom`         | 7.0.1   | remote tests     |
| `@testing-library/user-event`       | 14.6.10 | remote tests     |
| `jsdom`                             | 31.0.1  | remote tests     |
| `@playwright/test`                  | 1.65.1  | e2e              |
| `oxlint`                            | 1.93.0  | lint             |
| `oxfmt`                             | 0.78.0  | format           |
| Node                                | 24      | `.nvmrc`         |
| pnpm                                | 12.23.0 | `packageManager` |

## Known limitations

- The response shape (`matchScore`, `competenceScore`, ...) follows the backend's entities. The
  public `openapi.json` types this endpoint's items as a bare `object`, so the field names could
  not be checked against the schema. The backend also declares `minScore` as a required query
  parameter, which this client does not send because the brief asks for `limit` only.
- The API returns `personId`, not a name. Real data is shown as `Candidate <id prefix>`; the
  fixtures carry an extra `displayName`.
- `VITE_API_TOKEN` is baked into the host bundle at build time. That is fine for a local demo and
  wrong for production, where the host would obtain the token from its auth flow.
- The remote URL is a build-time value of the host (`VITE_RANKING_ENTRY`, default
  `http://localhost:3001/mf-manifest.json`), and the remote's `assetPrefix` is fixed to
  `http://localhost:3001`. A real deployment needs both set per environment.
- Types are fetched while the host builds. If the remote is unreachable then, the build still
  succeeds without types (see [docs/upstream-notes.md](docs/upstream-notes.md)).
- Only Chromium is covered by the e2e test.
- Authentication, pagination and vacancy selection are out of scope. The sidebar links to a demo
  vacancy.

## License

MIT
