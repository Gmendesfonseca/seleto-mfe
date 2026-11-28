import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { federation } from '@module-federation/vite';

const REACT_VERSION = '19.3.1';
const RANKING_ENTRY = process.env.VITE_RANKING_ENTRY ?? 'http://localhost:3001/mf-manifest.json';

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
      },
      shared: {
        react: { singleton: true, requiredVersion: REACT_VERSION },
        'react-dom': { singleton: true, requiredVersion: REACT_VERSION },
      },
      dts: { generateTypes: false, consumeTypes: { typesOnBuild: true } },
    }),
  ],
  build: { target: 'chrome120' },
});
