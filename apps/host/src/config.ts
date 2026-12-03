interface RuntimeConfig {
  apiUrl?: string;
  useFixtures?: boolean;
  notificationsSocketUrl?: string;
  demoVacancyId?: string;
  marketplaceApiUrl?: string;
  ledgerApiUrl?: string;
}

declare global {
  interface Window {
    __SELETO_CONFIG__?: RuntimeConfig;
  }
}

// /config.js sets window.__SELETO_CONFIG__ before the app loads; the container entrypoint
// regenerates it at start so one image can point at any API. Build-time VITE_* values are the
// fallback for dev and previews.
const runtime = window.__SELETO_CONFIG__ ?? {};

export const config = {
  useFixtures: runtime.useFixtures ?? import.meta.env.VITE_USE_FIXTURES === 'true',
  apiUrl: runtime.apiUrl ?? import.meta.env.VITE_API_URL ?? 'http://localhost:3000/api/v1',
  notificationsSocketUrl:
    runtime.notificationsSocketUrl ?? import.meta.env.VITE_NOTIFICATIONS_SOCKET_URL ?? '',
  demoVacancyId: runtime.demoVacancyId ?? 'demo',
  marketplaceApiUrl: runtime.marketplaceApiUrl ?? '/marketplace-api',
  ledgerApiUrl: runtime.ledgerApiUrl ?? '/ledger-api',
};
