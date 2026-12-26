import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const stub = (name: string) => fileURLToPath(new URL(`./src/test-stubs/${name}`, import.meta.url));

// Its own config: the build one loads federation, so the remotes are stand-ins here.
export default defineConfig({
  resolve: {
    alias: {
      'ranking/RankingPage': stub('RankingPage.tsx'),
      'marketplace/MarketplaceModule': stub('MarketplaceModule.tsx'),
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    env: { VITE_USE_FIXTURES: 'true' },
    setupFiles: ['./src/test-setup.ts'],
    css: false,
  },
});
