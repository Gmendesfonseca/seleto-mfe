import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  testMatch: '*.spec.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'pnpm --filter ranking preview',
      url: 'http://localhost:3001/mf-manifest.json',
      reuseExistingServer: !process.env.CI,
    },
    {
      command: 'pnpm --filter marketplace preview',
      url: 'http://localhost:3002/mf-manifest.json',
      reuseExistingServer: !process.env.CI,
    },
    {
      command: 'pnpm --filter host preview',
      url: 'http://localhost:4173',
      reuseExistingServer: !process.env.CI,
    },
  ],
});
