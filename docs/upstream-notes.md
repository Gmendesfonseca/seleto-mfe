# Upstream notes

No Module Federation bug was hit while building this repository, so there is no repro to file and
no workaround in the code. These are observations that behave as designed but are easy to trip over.

Versions: `@module-federation/vite` 1.24.0, `@module-federation/rsbuild-plugin` 2.9.3,
`@rsbuild/core` 2.3.2, `vite` 8.3.8, Node 24.

1. **Type consumption is silent when the remote is unreachable.** With
   `dts: { consumeTypes: { typesOnBuild: true } }` the host build exits 0 and writes no
   `@mf-types` when `mf-manifest.json` cannot be fetched, and `tsc` then reports
   `Cannot find module 'ranking/RankingPage'`. Steps: build the host with nothing on
   `localhost:3001`. Expected: a visible warning naming the unreachable manifest. Actual: only
   `Federated types extraction completed`. Handled here by serving the remote output during the
   host build (`scripts/typecheck-host.mjs`).
2. **The Rsbuild plugin warns when `server.cors` is unset** and adds a permissive
   `Access-Control-Allow-Headers: *`. The config sets an explicit origin allowlist instead.
3. **`type: 'module'` on the host's remote entry** is set although the Rsbuild remote is a global
   container. The remote loads and renders in the e2e test, so the runtime evidently resolves the
   container type from the manifest (`remoteEntry.type` is `global`); this was not traced in the
   runtime source. `type: 'module'` is the form the Vite plugin README shows for object remotes.
