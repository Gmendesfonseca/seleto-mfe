import { getAuth } from '@seleto/auth';
import { RequestError, sendJson, UNREACHABLE } from './publicRequest';

export const FIXTURE_CONFIRM_KEY = 'fixture-good-key';
export const FIXTURE_TAKEN_KEY = 'fixture-taken-key';
export const FIXTURE_WRONG_PASSWORD = 'wrong-password';

export class EmailError extends RequestError {
  constructor(
    message: string,
    public readonly field?: 'email' | 'password',
  ) {
    super(message, Boolean(field));
  }
}

export interface EmailSource {
  requestChange(userId: string, email: string, password: string): Promise<void>;
  /** `invalid`: unknown, used, expired or replaced key. `taken`: the address has an owner now. */
  confirm(key: string): Promise<'changed' | 'invalid' | 'taken'>;
}

const wrongPassword = () => new EmailError('That password is not correct', 'password');

const fixtureSource: EmailSource = {
  async requestChange(_userId, _email, password) {
    if (password === FIXTURE_WRONG_PASSWORD) throw wrongPassword();
  },
  async confirm(key) {
    if (key === FIXTURE_TAKEN_KEY) return 'taken';
    return key === FIXTURE_CONFIRM_KEY ? 'changed' : 'invalid';
  },
};

export function createEmailSource({
  apiUrl = '',
  useFixtures,
}: {
  apiUrl?: string;
  useFixtures: boolean;
}): EmailSource {
  if (useFixtures) return fixtureSource;
  const base = apiUrl.replace(/\/+$/, '');

  return {
    async requestChange(userId, email, password) {
      const response = await sendJson(
        `${base}/users/${encodeURIComponent(userId)}/email`,
        'POST',
        { email, password },
        { fetcher: (input, init) => getAuth().authFetch(input, init) },
      );
      // The answer to an accepted request is never read: it must not tell whose address it is.
      if (response.ok) return;
      if (response.status === 403) throw wrongPassword();
      if (response.status === 422) throw new EmailError('Check the new email address', 'email');
      throw new RequestError(UNREACHABLE);
    },
    async confirm(key) {
      // Public: whoever opens the link may not be signed in.
      const response = await sendJson(`${base}/auth/confirm-email`, 'PATCH', { secretKey: key });
      if (response.ok) return 'changed';
      if (response.status === 409) return 'taken';
      if (response.status === 401 || response.status === 422) return 'invalid';
      throw new RequestError(UNREACHABLE);
    },
  };
}
