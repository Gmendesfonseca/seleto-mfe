import { AuthError } from '@seleto/auth';

export const UNREACHABLE = 'Could not reach the service. Try again';

/** `invalidInput` means what was typed was refused; anything else can be sent again unchanged. */
export class RequestError extends Error {
  constructor(
    message: string,
    public readonly invalidInput = false,
  ) {
    super(message);
  }
}

/**
 * Sends a JSON body that carries a secret, so no referrer goes with it. Network failures and rate
 * limiting are thrown as messages to show; every other status is left to the caller.
 */
export async function sendJson(
  url: string,
  method: 'PATCH' | 'POST',
  body: unknown,
  {
    fetcher = (input: string, init: RequestInit) => fetch(input, init),
    signal,
  }: {
    fetcher?: (input: string, init: RequestInit) => Promise<Response>;
    signal?: AbortSignal;
  } = {},
): Promise<Response> {
  let response: Response;
  try {
    response = await fetcher(url, {
      method,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      referrerPolicy: 'no-referrer',
      signal,
    });
  } catch (error) {
    // A session that could not be renewed explains itself.
    throw new RequestError(error instanceof AuthError ? error.message : UNREACHABLE);
  }
  if (response.status === 429) {
    throw new RequestError('Too many attempts, wait a minute and try again');
  }
  return response;
}
