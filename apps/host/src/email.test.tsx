import {
  FIXTURE_CANDIDATE_EMAIL,
  FIXTURE_COMPANY_EMAIL,
  FIXTURE_PASSWORD,
  REFRESH_TOKEN_KEY,
  configureAuth,
  createAuthClient,
  createFixtureIdentityFetch,
  getAuth,
  type SessionChannel,
} from '@seleto/auth';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import nginx from '../../../docker/nginx.conf?raw';
import { App } from './App';
import { ChangeEmail } from './ChangeEmail';
import { ConfirmEmail } from './ConfirmEmail';
import { createEmailSource, type EmailSource } from './emailApi';

const API = 'http://api.test/api/v1';
const SENT =
  'A link was sent to that address. It works for 24 hours. Sign-in keeps your current address until the link is opened and the change is confirmed.';
const CHANGED = 'Your email address was changed. Sign in with the new address.';
const BAD_LINK = /This link does not work/;
const TAKEN = 'That address is now used by another account. Nothing was changed.';
const UNREACHABLE = 'Could not reach the service. Try again';
const TOO_MANY = 'Too many attempts, wait a minute and try again';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

/** Channels that deliver to every other one, like tabs of one origin. */
function tabs() {
  const all: ((event: { data: unknown }) => void)[][] = [];
  return (): SessionChannel => {
    const mine: ((event: { data: unknown }) => void)[] = [];
    all.push(mine);
    return {
      postMessage: (data) =>
        all.filter((other) => other !== mine).forEach((other) => other.forEach((l) => l({ data }))),
      addEventListener: (_type, listener) => void mine.push(listener),
    };
  };
}

const signedOut = () => configureAuth({ apiUrl: API, fixtures: true, storage: memoryStorage() });

/** The identity routes are the fixture ones; everything else reaches the stubbed `fetch`. */
async function signedIn(email = FIXTURE_COMPANY_EMAIL, storage = memoryStorage()) {
  configureAuth({ apiUrl: API, fixtures: true, storage });
  await getAuth().signIn(email, FIXTURE_PASSWORD);
}

function stubFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) =>
    handler(String(url), init),
  );
  vi.stubGlobal('fetch', fetchFn);
  return fetchFn;
}

const answer = (status: number, body?: unknown) => () => {
  if (!status) throw new TypeError('offline');
  return new Response(body === undefined ? null : JSON.stringify(body), { status });
};

const real = () => createEmailSource({ apiUrl: `${API}/`, useFixtures: false });

function Where() {
  const { pathname, search, state } = useLocation();
  return (
    <p data-testid="where" data-state={JSON.stringify(state)}>
      {pathname + search}
    </p>
  );
}

const app = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
      <Where />
    </MemoryRouter>,
  );

const request = (source: EmailSource) =>
  render(
    <MemoryRouter>
      <ChangeEmail source={source} />
    </MemoryRouter>,
  );

const confirmation = (source: EmailSource, linkKey = 'k-1') =>
  render(
    <MemoryRouter initialEntries={['/change-email']}>
      <Routes>
        <Route path="/change-email" element={<ConfirmEmail source={source} linkKey={linkKey} />} />
        <Route path="/signin" element={<p>Sign-in page</p>} />
      </Routes>
    </MemoryRouter>,
  );

const source = (overrides: Partial<EmailSource> = {}): EmailSource => ({
  requestChange: vi.fn(async () => {}),
  confirm: vi.fn(async () => 'changed' as const),
  ...overrides,
});

const where = () => screen.getByTestId('where');
const address = () => screen.getByLabelText('New email address');
const password = () => screen.getByLabelText('Current password');
const send = () => screen.getByRole('button', { name: /Send the confirmation link|Sending/ });
const confirm = () => screen.getByRole('button', { name: /Confirm this email address|Confirming/ });

async function fill(email = 'new@seleto.test', secret = 'my-password') {
  await userEvent.type(address(), email);
  await userEvent.type(password(), secret);
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

afterEach(() => vi.unstubAllGlobals());

describe('asking for the change', () => {
  it.each([FIXTURE_COMPANY_EMAIL, FIXTURE_CANDIDATE_EMAIL])(
    'is reached from the shell by %s',
    async (email) => {
      await signedIn(email);
      app('/');
      const nav = screen.getByRole('navigation', { name: 'Main' });
      await userEvent.click(within(nav).getByRole('link', { name: 'Change email address' }));

      expect(where()).toHaveTextContent('/account/email');
      expect(screen.getByRole('heading', { name: 'Change email address' })).toBeInTheDocument();
      expect(address()).toHaveAttribute('autocomplete', 'email');
      expect(address()).toHaveAttribute('type', 'email');
      expect(password()).toHaveAttribute('autocomplete', 'current-password');
      expect(password()).toHaveAttribute('type', 'password');
    },
  );

  it('sends one authenticated request for the user of the session', async () => {
    await signedIn();
    const fetchFn = stubFetch(answer(204));
    request(real());
    await fill();
    await userEvent.click(send());
    await screen.findByText(SENT);

    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0]!;
    expect(url).toBe(`${API}/users/fixture-user-company/email`);
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe('{"email":"new@seleto.test","password":"my-password"}');
    expect(new Headers(init?.headers).get('Authorization')).toBe(
      `Bearer ${getAuth().getState().session!.accessToken}`,
    );
  });

  it('renews a refused access token and sends again', async () => {
    const storage = memoryStorage();
    await signedIn(FIXTURE_COMPANY_EMAIL, storage);
    const before = storage.getItem(REFRESH_TOKEN_KEY);
    const fetchFn = stubFetch(() => new Response(null, { status: 204 }));
    fetchFn.mockImplementationOnce(async () => new Response(null, { status: 401 }));
    request(real());
    await fill();
    await userEvent.click(send());

    expect(await screen.findByText(SENT)).toBeInTheDocument();
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(storage.getItem(REFRESH_TOKEN_KEY)).not.toBe(before);
  });

  it('gives the same answer whatever the API says in its body', async () => {
    await signedIn();
    const pages: string[] = [];
    for (const body of [{ message: 'sent' }, { message: 'that address is taken' }]) {
      stubFetch(answer(200, body));
      const view = request(real());
      const region = screen.getByRole('status');
      await fill();
      await userEvent.click(send());
      const sent = await screen.findByText(SENT);
      await waitFor(() => expect(sent).toHaveFocus());
      expect(region).toHaveTextContent(SENT);
      pages.push(view.container.innerHTML);
      view.unmount();
    }
    expect(pages[0]).toBe(pages[1]);
  });

  it('marks the password on a wrong one, keeps the address and stays signed in', async () => {
    await signedIn();
    const fetchFn = stubFetch(answer(403, { message: 'Invalid password' }));
    request(real());
    await fill();
    await userEvent.click(send());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('That password is not correct');
    await waitFor(() => expect(alert).toHaveFocus());
    expect(password()).toHaveAttribute('aria-invalid', 'true');
    expect(password()).toHaveAccessibleDescription('That password is not correct');
    expect(address()).toHaveAttribute('aria-invalid', 'false');
    expect(address()).toHaveValue('new@seleto.test');
    expect(getAuth().getState().status).toBe('signedIn');
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('marks the address when the API refuses it', async () => {
    await signedIn();
    stubFetch(answer(422, { errors: [] }));
    request(real());
    await fill();
    await userEvent.click(send());

    expect(await screen.findByRole('alert')).toHaveTextContent('Check the new email address');
    expect(address()).toHaveAttribute('aria-invalid', 'true');
    expect(address()).toHaveAccessibleDescription('Check the new email address');
    expect(password()).toHaveAttribute('aria-invalid', 'false');
  });

  it.each([
    [429, TOO_MANY],
    [503, UNREACHABLE],
    [0, UNREACHABLE],
  ])('keeps what was typed after status %i and can be sent again', async (status, message) => {
    await signedIn();
    const fetchFn = stubFetch(answer(status));
    request(real());
    await fill();
    await userEvent.click(send());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(message);
    await waitFor(() => expect(alert).toHaveFocus());
    expect(address()).toHaveValue('new@seleto.test');
    expect(password()).toHaveValue('my-password');
    expect(address()).toHaveAttribute('aria-invalid', 'false');
    expect(password()).toHaveAttribute('aria-invalid', 'false');

    fetchFn.mockImplementation(async () => new Response(null, { status: 204 }));
    await userEvent.click(send());
    expect(await screen.findByText(SENT)).toBeInTheDocument();
  });

  it('stays signed in and can be sent again when the session cannot be renewed', async () => {
    const identity = createFixtureIdentityFetch();
    let refreshing = 503;
    configureAuth({
      apiUrl: API,
      storage: memoryStorage(),
      fetch: async (url, init) => {
        if (String(url).endsWith('/auth/refresh'))
          return new Response(null, { status: refreshing });
        if (String(url).includes('/auth/')) return identity(url, init);
        return new Response(null, { status: refreshing === 503 ? 401 : 204 });
      },
    });
    await getAuth().signIn(FIXTURE_COMPANY_EMAIL, FIXTURE_PASSWORD);
    request(real());
    await fill();
    await userEvent.click(send());

    expect(await screen.findByRole('alert')).toHaveTextContent('could not be renewed');
    expect(getAuth().getState().status).toBe('signedIn');
    refreshing = 200;
    await userEvent.click(send());
    expect(await screen.findByText(SENT)).toBeInTheDocument();
  });

  it('sends once on a double click and on a double submit', async () => {
    await signedIn();
    const pending = deferred<void>();
    const emails = source({ requestChange: vi.fn(() => pending.promise) });
    request(emails);
    await fill();
    const form = send().closest('form')!;
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    await userEvent.dblClick(send());

    expect(emails.requestChange).toHaveBeenCalledTimes(1);
    await act(async () => pending.resolve());
  });
});

describe('the key in the change link', () => {
  const hanging = () => new Promise<Response>(() => {});
  const failing = async () => new Response(null, { status: 503 });
  const stored = () => memoryStorage({ [REFRESH_TOKEN_KEY]: 'old-token' });

  it('leaves the address at once and stays out of history state, storage and console', async () => {
    signedOut();
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      vi.spyOn(console, level),
    );
    app('/change-email/secret-key-1');

    expect(where().textContent).toBe('/change-email');
    expect(where().dataset.state).toBe('null');
    await userEvent.click(confirm());
    await screen.findByRole('alert');
    expect(JSON.stringify([sessionStorage, localStorage])).not.toContain('secret-key-1');
    expect(JSON.stringify(logs.flatMap((spy) => spy.mock.calls))).not.toContain('secret-key-1');
    logs.forEach((spy) => spy.mockRestore());
  });

  it('is also taken out of a link with more path after it', async () => {
    signedOut();
    app('/CHANGE-EMAIL/bad-key/extra');

    expect(where().textContent).toBe('/change-email');
    expect(where().dataset.state).toBe('null');
    expect(confirm()).toBeInTheDocument();
  });

  it.each([
    ['restoring', hanging],
    ['unavailable', failing],
  ])('can be confirmed while the session is %s', async (status, fetch) => {
    configureAuth({ apiUrl: API, storage: stored(), fetch });
    await waitFor(() => expect(getAuth().getState().status).toBe(status));
    app('/change-email/fixture-taken-key');

    expect(screen.queryByText('Restoring your session...')).not.toBeInTheDocument();
    expect(screen.queryByText('Could not restore your session')).not.toBeInTheDocument();
    await userEvent.click(confirm());
    expect(await screen.findByRole('alert')).toHaveTextContent(TAKEN);
  });

  it('opens when signed in, without redirecting', async () => {
    await signedIn();
    app('/change-email/some-key');

    expect(confirm()).toBeInTheDocument();
    expect(getAuth().getState().status).toBe('signedIn');
  });

  it('is sent only in the body, to the API, without a referrer or a token', async () => {
    const fetchFn = stubFetch(answer(204));
    await expect(real().confirm('secret-1')).resolves.toBe('changed');

    const [url, init] = fetchFn.mock.calls[0]!;
    expect([url, init?.method, init?.body]).toEqual([
      `${API}/auth/confirm-email`,
      'PATCH',
      '{"secretKey":"secret-1"}',
    ]);
    expect(init?.referrerPolicy).toBe('no-referrer');
    expect(new Headers(init?.headers).has('Authorization')).toBe(false);
  });

  it('is not written to the access log, in any letter case and with more path', () => {
    const rules = [...nginx.matchAll(/location ~\* (\S+) \{([^}]*)\}/g)]
      .filter(([, , body]) => body!.includes('access_log off;'))
      .map(([, pattern]) => new RegExp(pattern!, 'i'));
    const unlogged = (path: string) => rules.some((rule) => rule.test(path));

    for (const path of ['/change-email/k', '/CHANGE-Email/k/extra', '/change-email']) {
      expect(unlogged(path), path).toBe(true);
    }
    expect(unlogged('/reset-password/k')).toBe(true);
    expect(unlogged('/account/email')).toBe(false);
    expect(unlogged('/change-emails')).toBe(false);
  });
});

describe('confirming', () => {
  it('does nothing until the button is pressed', async () => {
    const fetchFn = stubFetch(answer(204));
    confirmation(real());
    await act(async () => {});

    expect(confirm()).toBeEnabled();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('sends once on a double click', async () => {
    const pending = deferred<'changed'>();
    const emails = source({ confirm: vi.fn(() => pending.promise) });
    confirmation(emails);
    const button = confirm();
    act(() => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    await userEvent.dblClick(confirm());

    expect(emails.confirm).toHaveBeenCalledTimes(1);
    expect(emails.confirm).toHaveBeenCalledWith('k-1');
    signedOut();
    await act(async () => pending.resolve('changed'));
  });

  it('ends the local session, in every tab of it, and says so on sign-in', async () => {
    const channel = tabs();
    const storage = memoryStorage();
    configureAuth({ apiUrl: API, fixtures: true, storage, channel: channel() });
    await getAuth().signIn(FIXTURE_COMPANY_EMAIL, FIXTURE_PASSWORD);
    const other = createAuthClient({
      apiUrl: API,
      channel: channel(),
      storage: memoryStorage({ [REFRESH_TOKEN_KEY]: storage.getItem(REFRESH_TOKEN_KEY)! }),
    });
    app('/change-email/fixture-good-key');

    await userEvent.click(confirm());

    const notice = await screen.findByText(CHANGED);
    await waitFor(() => expect(notice).toHaveFocus());
    expect(screen.getByRole('status')).toContainElement(notice);
    expect(where()).toHaveTextContent('/signin');
    expect(getAuth().getState().status).toBe('signedOut');
    expect(storage.getItem(REFRESH_TOKEN_KEY)).toBeNull();
    expect(other.getState().status).toBe('signedOut');
  });

  it.each([401, 422])('explains a link refused with status %i', async (status) => {
    stubFetch(answer(status));
    confirmation(real());
    await userEvent.click(confirm());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(BAD_LINK);
    expect(alert).toHaveTextContent(/expired.*used.*replaced/);
    await waitFor(() => expect(alert).toHaveFocus());
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to sign in' })).toHaveAttribute(
      'href',
      '/signin',
    );
  });

  it('says that the address is taken by now and nothing changed', async () => {
    await signedIn();
    stubFetch(answer(409));
    confirmation(real());
    await userEvent.click(confirm());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(TAKEN);
    await waitFor(() => expect(alert).toHaveFocus());
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(getAuth().getState().status).toBe('signedIn');
  });

  it.each([
    [429, TOO_MANY],
    [500, UNREACHABLE],
    [0, UNREACHABLE],
  ])('keeps the key after status %i and can be retried', async (status, message) => {
    signedOut();
    const fetchFn = stubFetch(answer(status));
    confirmation(real());
    await userEvent.click(confirm());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(message);
    await waitFor(() => expect(alert).toHaveFocus());

    fetchFn.mockImplementation(async () => new Response(null, { status: 204 }));
    await userEvent.click(confirm());
    expect(await screen.findByText('Sign-in page')).toBeInTheDocument();
    expect(fetchFn.mock.calls.map(([, init]) => init?.body)).toEqual([
      '{"secretKey":"k-1"}',
      '{"secretKey":"k-1"}',
    ]);
  });

  it('has no button without a key, as after a reload', () => {
    confirmation(source(), '');

    expect(screen.getByRole('alert')).toHaveTextContent(BAD_LINK);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('fixtures', () => {
  const fixtures = createEmailSource({ useFixtures: true });

  it('refuses only the wrong password', async () => {
    await expect(fixtures.requestChange('u', 'a@b.co', 'wrong-password')).rejects.toThrow(
      'That password is not correct',
    );
    await expect(fixtures.requestChange('u', 'a@b.co', 'anything')).resolves.toBeUndefined();
  });

  it.each([
    ['fixture-good-key', 'changed'],
    ['fixture-taken-key', 'taken'],
    ['other', 'invalid'],
  ])('answers key %s with %s', async (key, result) => {
    await expect(fixtures.confirm(key)).resolves.toBe(result);
  });
});
