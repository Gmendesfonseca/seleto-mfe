import { createRequire } from 'node:module';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { federation } from '@module-federation/vite';

const require = createRequire(import.meta.url);
const REACT_VERSION: string = require('react/package.json').version;
const REACT_DOM_VERSION: string = require('react-dom/package.json').version;
const ROUTER_VERSION = '7.18.5';
const AUTH_VERSION = '0.1.0';
const PORT = 3002;
// `pnpm dev:standalone` runs the remote's own harness, which has no host to take them from.
const STANDALONE = process.env.STANDALONE === 'true';
const fromHost = STANDALONE ? {} : { import: false as const };
// Overridden in the container image, where the remote is served next to the host.
const ORIGIN = process.env.MARKETPLACE_PUBLIC_URL ?? `http://localhost:${PORT}/`;
const HOST_ORIGINS = ['http://localhost:5173', 'http://localhost:4173'];

export default defineConfig({
  base: ORIGIN,
  plugins: [
    react(),
    federation({
      name: 'marketplace',
      filename: 'remoteEntry.js',
      manifest: true,
      exposes: {
        './MarketplaceModule': './src/MarketplaceModule.tsx',
      },
      // import: false means this remote has no copy of its own: it must use the host's. When remotes
      // also provided one, a remote's copy could replace the host's in the shared scope and the app
      // would end up with two instances of the auth state and of the router context.
      shared: {
        react: { singleton: true, requiredVersion: REACT_VERSION },
        'react-dom': { singleton: true, requiredVersion: REACT_DOM_VERSION },
        'react-router-dom': { singleton: true, requiredVersion: ROUTER_VERSION, ...fromHost },
        '@seleto/auth': { singleton: true, requiredVersion: AUTH_VERSION, ...fromHost },
      },
      dts: { generateTypes: true, consumeTypes: false },
    }),
  ],
  server: { port: PORT, cors: { origin: HOST_ORIGINS } },
  preview: { port: PORT, cors: { origin: HOST_ORIGINS } },
  build: { target: 'chrome120' },
});
