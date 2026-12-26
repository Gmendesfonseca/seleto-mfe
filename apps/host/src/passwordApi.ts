export const FIXTURE_RESET_KEY = 'fixture-good-key';

/** `invalidInput` means what was typed was refused; anything else can be sent again unchanged. */
export class PasswordError extends Error {
  constructor(
    message: string,
    public readonly invalidInput = false,
  ) {
    super(message);
  }
}

export interface PasswordSource {
  requestLink(email: string): Promise<void>;
  /** False when the key is unknown, used or expired. */
  checkKey(key: string, signal?: AbortSignal): Promise<boolean>;
  reset(key: string, newPassword: string): Promise<boolean>;
}

const UNREACHABLE = 'Could not reach the service. Try again';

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

  // These routes are public: no token goes with them, and no referrer may carry a link's key.
  async function send(path: string, body: unknown, signal?: AbortSignal) {
    let response: Response;
    try {
      response = await fetch(`${base}/${path}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body),
        referrerPolicy: 'no-referrer',
        signal,
      });
    } catch {
      throw new PasswordError(UNREACHABLE);
    }
    if (response.status === 429) {
      throw new PasswordError('Too many attempts, wait a minute and try again');
    }
    if (!response.ok && response.status !== 400 && response.status !== 401) {
      throw new PasswordError(UNREACHABLE);
    }
    return response;
  }

  return {
    async requestLink(email) {
      const response = await send('forgot-password', { email });
      if (response.status === 400) throw new PasswordError('Check the email address', true);
      if (!response.ok) throw new PasswordError(UNREACHABLE);
    },
    async checkKey(key, signal) {
      return (await send('password', { secretKey: key }, signal)).ok;
    },
    async reset(key, newPassword) {
      const response = await send('reset-password', { secretKey: key, newPassword });
      if (response.status === 400) {
        throw new PasswordError('That password was not accepted. Try another one', true);
      }
      return response.ok;
    },
  };
}
