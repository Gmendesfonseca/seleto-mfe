export const config = {
  useFixtures: import.meta.env.VITE_USE_FIXTURES === 'true',
  apiUrl: import.meta.env.VITE_API_URL ?? 'http://localhost:3000/api/v1',
  token: import.meta.env.VITE_API_TOKEN ?? '',
};
