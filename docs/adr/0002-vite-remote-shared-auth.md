# 2. A Vite remote and one shared sign-in across remotes

Date: 2026-12-03

## Status

Accepted

## Context

[ADR 0001](0001-two-bundlers.md) put a Vite host in front of an Rsbuild remote. Two things changed:

- The platform grew a marketplace (gigs, bids, escrow, ledger balances) that is its own application,
  and this time the team picked Vite.
- The host used to hand a bearer token to the ranking remote as a prop, read from a build-time or
  container value. That does not survive a second remote, and it is wrong for production: the token
  was a static credential shipped to every browser.

## Decision

### A third bundler arrangement: a Vite remote

- `apps/marketplace` is built with Vite and `@module-federation/vite` and exposes
  `./MarketplaceModule`, a routed module the host mounts at `/marketplace/*`. Its routes are relative
  to that mount point, so the host only decides where it lives.
- It is loaded through `mf-manifest.json` like the ranking remote (`manifest: true`), and its types
  come through Module Federation's DTS feature, so the host's typecheck serves both remotes' build
  output while it builds.
- In the container image it is served at `/marketplace-remote/`. `/marketplace` stays a route of the
  single page app, and the remote's assets cannot clash with it.

### One auth instance, shared as a singleton

`packages/auth` (`@seleto/auth`) is a workspace package consumed by the host, `ranking` and
`marketplace`. It holds the session and exposes `signIn`, `signOut`, `authFetch` and `useAuthState`.

Why a package and not a module exposed by the host: a remote that imports from the host's remote
entry makes the host both consumer and provider of the same graph, and it stops the remotes from
being developed or tested without the host. A package they all list in `shared` keeps the dependency
one-directional: the host configures it once, the remotes only read it.

Rules it implements:

- The access token lives in a module variable only. The refresh token is the one thing written to
  `sessionStorage`.
- On a `401`, `authFetch` refreshes once (concurrent requests share that refresh), retries the
  request once, and signs out if the refresh is refused or the retry is still `401`.
- `signOut` calls the identity API's logout endpoint and clears the local session even when that
  call fails.
- The role comes from the token: a `companyId` claim means company, none means candidate. The claims
  are decoded without verifying the signature, which every API does; this is for choosing what to
  render, never for authorising.
- Fixture mode (`useFixtures`) swaps the identity API for an in-memory stand-in with two accounts, so
  the e2e suite and local development need no backend and still go through the real sign-in code.

### Sharing across Vite and Rsbuild without duplicating the state

`@seleto/auth` and `react-router-dom` are `shared` singletons in all three configs. The remotes set
`import: false` for both: they carry no copy of their own and must use the host's.

Why a remote can take the host's slot. When a container registers a shared module with the same
version as an entry already in the share scope, the existing entry is replaced if all of these hold:
it is not loaded yet, its strategy is not `loaded-first`, both entries have the same `eager` flag,
and the registering container's name sorts after the existing entry's `from` (a plain string
comparison). Under the default [`shareStrategy`](https://module-federation.io/configure/shareStrategy)
(`version-first`) the host initialises its remotes before it loads any shared module, so its own
entry is still not loaded. `ranking` and `marketplace` sort after `host`, so they win the slot, and a
remote that still bundles its own copy ends up running it. The rule is in
[`packages/runtime-core/src/shared/index.ts`](https://github.com/module-federation/core/blob/main/packages/runtime-core/src/shared/index.ts)
(Module Federation runtime); the [`shared`](https://module-federation.io/configure/shared) page
documents `import: false` but not this tie-break.

What was observed. Without `import: false`, `ranking` bundled its own `@seleto/auth` and read an
instance nobody had configured ("Authentication is not configured"); the module counter below read 2.
A minimal reproduction (a Vite host, a Vite remote and an Rsbuild remote sharing one counter module)
showed the same split only with both remotes loaded, `version-first` and no `import: false`, and it
went away when the host was renamed to sort after the remotes. The marketplace also seemed to see a
router context different from the host's `BrowserRouter`
(`useRoutes() may be used only in the context of a <Router>`). That was observed during development,
not reproduced in isolation, and nothing in the repository's history or tests records it, so treat
the mechanism on the Vite side as unconfirmed.

Why `import: false`. It makes the host the only provider of these two modules, so the result does not
depend on the containers' names or on load order. The alternative not taken is
`shareStrategy: 'loaded-first'` on the host: it also gave a single instance in the reproduction, but
it changes how every shared dependency is resolved and when remotes are fetched, for a problem that
only two packages have.

The singleton is proved at runtime: every evaluation of the auth module increments
`window.__SELETO_AUTH_EVALUATIONS__`, and `e2e/auth.spec.ts` asserts it is `1` after the host, the
ranking remote and the marketplace remote have all rendered. The marketplace can only render its
company view because it read the session the host created.

### A same-origin proxy instead of CORS

The marketplace and the ledger are reached through the image's nginx, at `/marketplace-api/` and
`/ledger-api/`, with upstream URLs read at container start (`SELETO_MARKETPLACE_URL`,
`SELETO_LEDGER_URL`). The vite dev server and preview proxy the same paths.

- The marketplace paths are an allowlist of the routes a browser needs. Its payment webhook and
  health routes are not reachable from outside.
- The ledger is internal and has no authentication. Only `GET /ledger-api/balances/{account}` passes;
  other methods get `405` and every other path `404`. The `Authorization` header is not forwarded.
- Compared with CORS on each service, the browser sees one origin, the services need no
  browser-facing configuration, and the allowlist lives in one reviewable file. The cost is that
  nginx is now part of the request path of two more services.

`scripts/check-proxy.sh` starts the image against a stub upstream and checks both lists; CI runs it.

## Consequences

- Sessions survive a reload (refresh token in `sessionStorage`) and end with the tab. A script
  running in the page can read the refresh token, which is the XSS exposure of any browser-held
  credential. Keeping the access token out of storage limits what a stolen copy is worth, but a
  `httpOnly` cookie set by the identity service would be stronger and is not available here.
- The ledger proxy is anonymous: anyone who can reach the image can read a balance if they know the
  account name (`escrow:<gigId>`, `candidate_payable:<profileId>`). Gig ids are sequential. The
  proxy is as strong as the network around it; a real deployment should put an `auth_request`
  check in front of it or move the balances behind the marketplace API.
- The marketplace API has no endpoint that lists a company's awarded gigs or a candidate's own
  bids. The UI remembers what the current tab awarded or bid on (`sessionStorage`), so after a new
  session an awarded gig can be reached only by its URL and a candidate sees the status the
  marketplace returned when the bid was placed.
- Remotes with `import: false` cannot run without the host. `pnpm --filter ranking dev:standalone`
  and `pnpm --filter marketplace dev:standalone` start their own harness (signed in with the fixture
  company) with the import fallback turned back on.
- Not covered: refresh-token rotation races across tabs (each tab has its own `sessionStorage`, so
  they do not share one), proactive refresh before expiry (refresh happens on the first `401`),
  and any check of the access token's signature in the browser.
