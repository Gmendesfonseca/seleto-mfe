import { configureAuth, getAuth } from '@seleto/auth';

const API = 'http://api.test/api/v1';

/** Signs in through the real auth client; sign-in answers with `accessToken`, every other URL goes to the stubbed global fetch. */
export async function signInWithToken(accessToken: string) {
  const data = new Map<string, string>();
  configureAuth({
    apiUrl: API,
    storage: {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => void data.set(key, value),
      removeItem: (key) => void data.delete(key),
    },
    fetch: async (input, init) =>
      String(input).endsWith('/auth/signin')
        ? new Response(JSON.stringify({ accessToken, refreshToken: 'refresh' }), { status: 200 })
        : globalThis.fetch(input, init),
  });
  await getAuth().signIn('user@seleto.test', 'password');
}
