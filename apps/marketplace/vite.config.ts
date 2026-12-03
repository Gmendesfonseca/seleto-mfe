import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { federation } from '@module-federation/vite';

const REACT_VERSION = '19.3.1';
const ROUTER_VERSION = '7.18.5';
const AUTH_VERSION = '0.1.0';
const PORT = 3002;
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
      shared: {
        react: { singleton: true, requiredVersion: REACT_VERSION },
        'react-dom': { singleton: true, requiredVersion: REACT_VERSION },
        'react-router-dom': { singleton: true, requiredVersion: ROUTER_VERSION },
        '@seleto/auth': { singleton: true, requiredVersion: AUTH_VERSION },
      },
      dts: { generateTypes: true, consumeTypes: false },
    }),
  ],
  server: { port: PORT, cors: { origin: HOST_ORIGINS } },
  preview: { port: PORT, cors: { origin: HOST_ORIGINS } },
  build: { target: 'chrome120' },
});
