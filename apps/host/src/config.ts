interface RuntimeConfig {
  apiUrl?: string;
  useFixtures?: boolean;
  notificationsSocketUrl?: string;
  vacancyId?: string;
  marketplaceApiUrl?: string;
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
  // An empty value means no socket.
  notificationsSocketUrl:
    (runtime.notificationsSocketUrl ?? import.meta.env.VITE_NOTIFICATIONS_SOCKET_URL) || undefined,
  vacancyId: runtime.vacancyId ?? '',
  marketplaceApiUrl: runtime.marketplaceApiUrl ?? '/marketplace-api',
};

/** The vacancy the sidebar links to directly, when there is one. */
export const defaultVacancyId = config.vacancyId || (config.useFixtures ? 'demo' : '');
