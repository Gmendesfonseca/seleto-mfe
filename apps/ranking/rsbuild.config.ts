import { createRequire } from 'node:module';
import { defineConfig } from '@rsbuild/core';
import { pluginReact } from '@rsbuild/plugin-react';
import { pluginModuleFederation } from '@module-federation/rsbuild-plugin';

const require = createRequire(import.meta.url);
const REACT_VERSION: string = require('react/package.json').version;
const REACT_DOM_VERSION: string = require('react-dom/package.json').version;
const AUTH_VERSION = '0.1.0';
const PORT = 3001;
// `pnpm dev:standalone` runs the remote's own harness, which has no host to take the auth from.
const STANDALONE = process.env.STANDALONE === 'true';
// Overridden in the container image, where the remote is served next to the host.
const ORIGIN = process.env.RANKING_PUBLIC_URL ?? `http://localhost:${PORT}`;

export default defineConfig({
  plugins: [
    pluginReact(),
    pluginModuleFederation({
      name: 'ranking',
      exposes: {
        './RankingPage': './src/RankingPage.tsx',
      },
      // import: false: the auth state must be the host's instance, never a copy bundled here.
      shared: {
        react: { singleton: true, requiredVersion: REACT_VERSION },
        'react-dom': { singleton: true, requiredVersion: REACT_DOM_VERSION },
        '@seleto/auth': {
          singleton: true,
          requiredVersion: AUTH_VERSION,
          ...(STANDALONE ? {} : { import: false }),
        },
      },
    }),
  ],
  server: {
    port: PORT,
    cors: { origin: ['http://localhost:5173', 'http://localhost:4173'] },
  },
  dev: {
    assetPrefix: ORIGIN,
  },
  output: {
    assetPrefix: ORIGIN,
  },
});
