import { RequestError, sendJson, UNREACHABLE } from './publicRequest';

export { RequestError as PasswordError };

export const FIXTURE_RESET_KEY = 'fixture-good-key';

export interface PasswordSource {
  requestLink(email: string): Promise<void>;
  /** False when the key is unknown, used or expired. */
  checkKey(key: string, signal?: AbortSignal): Promise<boolean>;
  reset(key: string, newPassword: string): Promise<boolean>;
}

const fixtureSource: PasswordSource = {
  async requestLink() {},
  async checkKey(key) {
    return key === FIXTURE_RESET_KEY;
  },
  async reset(key) {
    return key === FIXTURE_RESET_KEY;
  },
};

export function createPasswordSource({
  apiUrl = '',
  useFixtures,
}: {
  apiUrl?: string;
  useFixtures: boolean;
}): PasswordSource {
  if (useFixtures) return fixtureSource;
  const base = `${apiUrl.replace(/\/+$/, '')}/auth`;

  // These routes are public: no token goes with them.
  async function send(path: string, body: unknown, signal?: AbortSignal) {
    const response = await sendJson(`${base}/${path}`, 'PATCH', body, { signal });
    if (!response.ok && response.status !== 400 && response.status !== 401) {
      throw new RequestError(UNREACHABLE);
    }
    return response;
  }

  return {
    async requestLink(email) {
      const response = await send('forgot-password', { email });
      if (response.status === 400) throw new RequestError('Check the email address', true);
      if (!response.ok) throw new RequestError(UNREACHABLE);
    },
    async checkKey(key, signal) {
      return (await send('password', { secretKey: key }, signal)).ok;
    },
    async reset(key, newPassword) {
      const response = await send('reset-password', { secretKey: key, newPassword });
      if (response.status === 400) {
        throw new RequestError('That password was not accepted. Try another one', true);
      }
      return response.ok;
    },
  };
}
