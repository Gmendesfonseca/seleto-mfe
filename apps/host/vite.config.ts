import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { federation } from '@module-federation/vite';

const REACT_VERSION = '19.3.1';
const ROUTER_VERSION = '7.18.5';
const AUTH_VERSION = '0.1.0';
const RANKING_ENTRY = process.env.VITE_RANKING_ENTRY ?? 'http://localhost:3001/mf-manifest.json';
const MARKETPLACE_ENTRY =
  process.env.VITE_MARKETPLACE_ENTRY ?? 'http://localhost:3002/mf-manifest.json';
// Same-origin proxy targets for the dev server and preview; the container image does this in nginx.
const MARKETPLACE_UPSTREAM = process.env.MARKETPLACE_UPSTREAM ?? 'http://localhost:3000';
const LEDGER_UPSTREAM = process.env.LEDGER_UPSTREAM ?? 'http://localhost:8080';

const proxy = {
  '/marketplace-api': {
    target: MARKETPLACE_UPSTREAM,
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/marketplace-api/, ''),
  },
  '/ledger-api/balances': {
    target: LEDGER_UPSTREAM,
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/ledger-api/, ''),
  },
};

export default defineConfig({
  plugins: [
    react(),
    federation({
      name: 'host',
      remotes: {
        ranking: {
          type: 'module',
          name: 'ranking',
          entry: RANKING_ENTRY,
        },
        marketplace: {
          type: 'module',
          name: 'marketplace',
          entry: MARKETPLACE_ENTRY,
        },
      },
      shared: {
        react: { singleton: true, requiredVersion: REACT_VERSION },
        'react-dom': { singleton: true, requiredVersion: REACT_VERSION },
        'react-router-dom': { singleton: true, requiredVersion: ROUTER_VERSION },
        '@seleto/auth': { singleton: true, requiredVersion: AUTH_VERSION },
      },
      dts: { generateTypes: false, consumeTypes: { typesOnBuild: true } },
    }),
  ],
  server: { proxy },
  preview: { proxy },
  build: { target: 'chrome120' },
});
