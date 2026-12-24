# 1. Host on Vite, remote on Rsbuild

Date: 2026-11-28

## Status

Accepted

## Context

Seleto's recruiter UI is split into independently deployable pieces. Teams do not always pick the
same toolchain, and a migration from one bundler to another never happens in one step. A
micro-frontend setup that only works when every piece uses the same bundler is a weak guarantee.

Module Federation has two relevant implementations here:

- `@module-federation/vite` for Vite 8 hosts and remotes.
- `@module-federation/rsbuild-plugin` for Rsbuild (Rspack) applications. Rspack is the reference
  implementation of the federation runtime and emits a standard `mf-manifest.json`.

## Decision

- The recruiter shell (`apps/host`) is built with Vite and `@module-federation/vite`.
- The ranking screen (`apps/ranking`) is built with Rsbuild and `@module-federation/rsbuild-plugin`
  and exposes `./RankingPage`.
- They are wired through the remote's `mf-manifest.json`, not a hard-coded `remoteEntry`, so the
  host learns the entry name, public path and types location from the manifest.
- `react` and `react-dom` are shared singletons with the same pinned `requiredVersion` on both
  sides. Everything else stays private to its app.
- The remote's types are consumed through Module Federation's DTS feature
  (`@mf-types.zip` referenced by the manifest) instead of a hand-written declaration.

## Consequences

- The seam between bundlers is the manifest plus the shared scope, which is the actual contract a
  production setup depends on. The repository exercises it in CI (see `e2e/ranking.spec.ts`).
- The remote can be developed on its own (`pnpm --filter ranking dev:standalone` serves a standalone harness).
- Two toolchains mean two configs and two sets of build quirks. The cost is accepted because the
  point of the repository is to demonstrate that boundary.
- Type consumption happens while the host builds, so the remote must be reachable (or its build
  output served) at that moment. `pnpm typecheck` handles this with `scripts/typecheck-host.mjs`.
- The React version lives in the `catalog` of `pnpm-workspace.yaml`: the packages install from it
  and the federation configs read the installed version. The other shared versions live in the
  federation configs and the `package.json` files. A mismatch shows up as a federation version warning at runtime or as two React copies, which the
  e2e test would catch.
