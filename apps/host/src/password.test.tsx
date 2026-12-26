import {
  FIXTURE_COMPANY_EMAIL,
  FIXTURE_PASSWORD,
  REFRESH_TOKEN_KEY,
  configureAuth,
  createAuthClient,
  getAuth,
  type SessionChannel,
} from '@seleto/auth';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import html from '../index.html?raw';
import { App } from './App';
import { ForgotPassword } from './ForgotPassword';
import {
  createPasswordSource,
  FIXTURE_RESET_KEY,
  PasswordError,
  type PasswordSource,
} from './passwordApi';
import { ResetPassword } from './ResetPassword';

const API = 'http://api.test/api/v1';
const SENT = 'If that address has an account, a link is on its way. It works for one hour.';
const CHANGED = 'Your password was changed. Sign in with the new one.';
const BAD_KEY = /This link does not work/;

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

const source = (overrides: Partial<PasswordSource> = {}): PasswordSource => ({
  requestLink: vi.fn(async () => {}),
  checkKey: vi.fn(async () => true),
  reset: vi.fn(async () => true),
  ...overrides,
});

const forgot = (passwords: PasswordSource) =>
  render(
    <MemoryRouter>
      <ForgotPassword source={passwords} />
    </MemoryRouter>,
  );

const reset = (passwords: PasswordSource, linkKey = 'k-1') =>
  render(
    <MemoryRouter initialEntries={['/reset-password']}>
      <Routes>
        <Route
          path="/reset-password"
          element={<ResetPassword source={passwords} linkKey={linkKey} />}
        />
        <Route path="/signin" element={<p>Sign-in page</p>} />
      </Routes>
    </MemoryRouter>,
  );

const where = () => screen.getByTestId('where');
const newPassword = () => screen.getByLabelText('New password');
const confirmation = () => screen.getByLabelText('Confirm the new password');
const save = () => screen.getByRole('button', { name: /Change password|Saving/ });

async function fill(password = 'long-enough-1', repeat = password) {
  await userEvent.type(await screen.findByLabelText('New password'), password);
  await userEvent.type(confirmation(), repeat);
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

afterEach(() => vi.unstubAllGlobals());

describe('asking for a link', () => {
  it('is reached from the sign-in page', async () => {
    signedOut();
    app('/signin');
    await userEvent.click(screen.getByRole('link', { name: 'Forgot your password?' }));

    expect(where()).toHaveTextContent('/forgot-password');
    expect(screen.getByRole('heading', { name: 'Forgot your password?' })).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveAttribute('autocomplete', 'username');
  });

  it('gives the same answer for any address, whatever the API says in its body', async () => {
    const pages: string[] = [];
    for (const [email, body] of [
      ['registered@seleto.test', 'account found'],
      ['nobody@seleto.test', ''],
    ] as const) {
      vi.stubGlobal('fetch', async () => new Response(body, { status: 200 }));
      const view = forgot(createPasswordSource({ apiUrl: API, useFixtures: false }));
      await userEvent.type(screen.getByLabelText('Email'), `${email}{Enter}`);
      const sent = await screen.findByText(SENT);
      await waitFor(() => expect(sent).toHaveFocus());
      pages.push(view.container.innerHTML);
      view.unmount();
    }
    expect(pages[0]).toBe(pages[1]);
  });

  it('announces the answer in a live region that was already there', async () => {
    forgot(source());
    const region = screen.getByRole('status');
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co{Enter}');

    await waitFor(() => expect(region).toHaveTextContent(SENT));
  });

  it.each([
    [429, 'Too many attempts, wait a minute and try again'],
    [503, 'Could not reach the service. Try again'],
    [0, 'Could not reach the service. Try again'],
  ])('keeps the address and can be retried after status %i', async (status, message) => {
    const fetchFn = vi.fn(async () => {
      if (!status) throw new TypeError('offline');
      return new Response(null, { status });
    });
    vi.stubGlobal('fetch', fetchFn);
    forgot(createPasswordSource({ apiUrl: API, useFixtures: false }));
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co{Enter}');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(message);
    await waitFor(() => expect(alert).toHaveFocus());
    expect(screen.getByLabelText('Email')).toHaveValue('a@b.co');
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'false');

    fetchFn.mockImplementation(async () => new Response(null, { status: 200 }));
    await userEvent.click(screen.getByRole('button', { name: 'Send the link' }));
    expect(await screen.findByText(SENT)).toBeInTheDocument();
  });

  it('ties a refused address to the field', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 422 }));
    forgot(createPasswordSource({ apiUrl: API, useFixtures: false }));
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co{Enter}');

    expect(await screen.findByRole('alert')).toHaveTextContent('Check the email address');
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription('Check the email address');
  });

  it('sends once on a double click and on a double submit', async () => {
    const answer = deferred<void>();
    const passwords = source({ requestLink: vi.fn(() => answer.promise) });
    forgot(passwords);
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
    const button = screen.getByRole('button', { name: 'Send the link' });
    act(() => {
      fireEvent.submit(button.closest('form')!);
      fireEvent.submit(button.closest('form')!);
    });
    await userEvent.dblClick(button);

    expect(passwords.requestLink).toHaveBeenCalledTimes(1);
    await act(async () => answer.resolve());
  });
});

describe('the key in the link', () => {
  it('leaves the address at once, stays out of history state and storage, and is checked', async () => {
    signedOut();
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      vi.spyOn(console, level),
    );
    app(`/reset-password/${FIXTURE_RESET_KEY}`);

    expect(where().textContent).toBe('/reset-password');
    expect(where().dataset.state).toBe('null');
    expect(await screen.findByLabelText('New password')).toBeInTheDocument();
    expect(JSON.stringify([sessionStorage, localStorage])).not.toContain(FIXTURE_RESET_KEY);
    expect(JSON.stringify(logs.flatMap((spy) => spy.mock.calls))).not.toContain(FIXTURE_RESET_KEY);
    logs.forEach((spy) => spy.mockRestore());
  });

  it('is also taken out of a link with more path after it', async () => {
    signedOut();
    app('/reset-password/bad-key/extra');

    expect(await screen.findByRole('alert')).toHaveTextContent(BAD_KEY);
    expect(where().textContent).toBe('/reset-password');
    expect(where().dataset.state).toBe('null');
  });

  it('is sent only in the body, to the API, without a referrer', async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchFn);
    const passwords = createPasswordSource({ apiUrl: `${API}/`, useFixtures: false });
    await passwords.requestLink('a@b.co');
    await passwords.checkKey('secret-1');
    await passwords.reset('secret-1', 'long-enough-1');

    expect(fetchFn.mock.calls.map(([url, init]) => [url, init?.method, init?.body])).toEqual([
      [`${API}/auth/forgot-password`, 'PATCH', '{"email":"a@b.co"}'],
      [`${API}/auth/password`, 'PATCH', '{"secretKey":"secret-1"}'],
      [
        `${API}/auth/reset-password`,
        'PATCH',
        '{"secretKey":"secret-1","newPassword":"long-enough-1"}',
      ],
    ]);
    for (const [, init] of fetchFn.mock.calls) expect(init?.referrerPolicy).toBe('no-referrer');
  });

  it('is kept from any Referer by a page-level policy that comes before every load', () => {
    const policy = html.indexOf('<meta name="referrer" content="no-referrer"');
    expect(policy).toBeGreaterThan(-1);
    expect(policy).toBeLessThan(html.indexOf('<script'));
  });

  it.each([
    ['a bad key', '/reset-password/nope'],
    ['no key, as after a reload', '/reset-password'],
  ])('explains %s, moves focus there and links to a new request', async (_name, path) => {
    signedOut();
    app(path);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(BAD_KEY);
    await waitFor(() => expect(alert).toHaveFocus());
    expect(screen.queryByLabelText('New password')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Ask for a new link' }));
    expect(where()).toHaveTextContent('/forgot-password');
  });

  it.each([
    [429, 'Too many attempts, wait a minute and try again'],
    [500, 'Could not reach the service. Try again'],
  ])('offers to check again after status %i', async (status, message) => {
    const fetchFn = vi.fn(async () => new Response(null, { status }));
    vi.stubGlobal('fetch', fetchFn);
    reset(createPasswordSource({ apiUrl: API, useFixtures: false }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(message);
    await waitFor(() => expect(alert).toHaveFocus());
    fetchFn.mockImplementation(async () => new Response(null, { status: 204 }));
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByLabelText('New password')).toBeInTheDocument();
  });
});

describe('choosing the new password', () => {
  it('has two new-password fields that can be shown', async () => {
    reset(source());
    await screen.findByLabelText('New password');
    for (const field of [newPassword(), confirmation()]) {
      expect(field).toHaveAttribute('autocomplete', 'new-password');
      expect(field).toHaveAttribute('type', 'password');
    }
    await userEvent.click(screen.getByRole('checkbox', { name: 'Show passwords' }));
    expect(newPassword()).toHaveAttribute('type', 'text');
    expect(confirmation()).toHaveAttribute('type', 'text');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Show passwords' }));
    expect(newPassword()).toHaveAttribute('type', 'password');
  });

  it.each([
    ['short1!', 'short1!', 'Use at least 8 characters', 'New password'],
    ['long-enough-1', 'long-enough-2', 'The passwords do not match', 'Confirm the new password'],
  ])('refuses %s / %s without sending it', async (first, second, message, label) => {
    const passwords = source();
    reset(passwords);
    await fill(first, second);
    await userEvent.click(save());

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(message);
    await waitFor(() => expect(alert).toHaveFocus());
    const field = screen.getByLabelText(label);
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveAccessibleDescription(expect.stringContaining(message));
    expect(passwords.reset).not.toHaveBeenCalled();

    // The same mistake again takes the focus back to the message.
    save().focus();
    await userEvent.click(save());
    await waitFor(() => expect(screen.getByRole('alert')).toHaveFocus());
  });

  it('accepts exactly 8 characters and goes to sign-in', async () => {
    signedOut();
    const passwords = source();
    reset(passwords);
    await fill('12345678');
    await userEvent.click(save());

    expect(passwords.reset).toHaveBeenCalledWith('k-1', '12345678');
    expect(await screen.findByText('Sign-in page')).toBeInTheDocument();
  });

  it.each([
    [429, 'Too many attempts, wait a minute and try again'],
    [502, 'Could not reach the service. Try again'],
    [0, 'Could not reach the service. Try again'],
  ])('keeps what was typed after status %i and can be retried', async (status, message) => {
    signedOut();
    const fetchFn = vi.fn(async (url: string | URL | Request) => {
      if (String(url).endsWith('/auth/password')) return new Response(null, { status: 204 });
      if (!status) throw new TypeError('offline');
      return new Response(null, { status });
    });
    vi.stubGlobal('fetch', fetchFn);
    reset(createPasswordSource({ apiUrl: API, useFixtures: false }));
    await fill();
    await userEvent.click(save());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(message);
    await waitFor(() => expect(alert).toHaveFocus());
    expect(newPassword()).toHaveValue('long-enough-1');
    expect(confirmation()).toHaveValue('long-enough-1');

    fetchFn.mockImplementation(async () => new Response(null, { status: 200 }));
    await userEvent.click(save());
    expect(await screen.findByText('Sign-in page')).toBeInTheDocument();
  });

  it('explains a key that stopped working before the password was sent', async () => {
    reset(source({ reset: async () => false }));
    await fill();
    await userEvent.click(save());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(BAD_KEY);
    await waitFor(() => expect(alert).toHaveFocus());
  });

  it('sends once on a double click and on a double submit', async () => {
    signedOut();
    const answer = deferred<boolean>();
    const passwords = source({ reset: vi.fn(() => answer.promise) });
    reset(passwords);
    await fill();
    const form = save().closest('form')!;
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    await userEvent.dblClick(save());

    expect(passwords.reset).toHaveBeenCalledTimes(1);
    await act(async () => answer.resolve(true));
  });
});

describe('after the change', () => {
  async function changePassword() {
    await fill();
    await userEvent.click(save());
  }

  it('ends the local session first, in every tab of it, and says so on sign-in', async () => {
    const channel = tabs();
    const storage = memoryStorage();
    configureAuth({ apiUrl: API, fixtures: true, storage, channel: channel() });
    await getAuth().signIn(FIXTURE_COMPANY_EMAIL, FIXTURE_PASSWORD);
    const other = createAuthClient({
      apiUrl: API,
      channel: channel(),
      storage: memoryStorage({ [REFRESH_TOKEN_KEY]: storage.getItem(REFRESH_TOKEN_KEY)! }),
    });
    app(`/reset-password/${FIXTURE_RESET_KEY}`);

    await changePassword();

    const notice = await screen.findByText(CHANGED);
    await waitFor(() => expect(notice).toHaveFocus());
    expect(screen.getByRole('status')).toContainElement(notice);
    expect(where()).toHaveTextContent('/signin');
    expect(getAuth().getState().status).toBe('signedOut');
    expect(storage.getItem(REFRESH_TOKEN_KEY)).toBeNull();
    expect(other.getState().status).toBe('signedOut');
  });

  it('starts the next session at the overview', async () => {
    signedOut();
    app(`/reset-password/${FIXTURE_RESET_KEY}`);
    await changePassword();
    await screen.findByText(CHANGED);

    await userEvent.type(screen.getByLabelText('Email'), FIXTURE_COMPANY_EMAIL);
    await userEvent.type(screen.getByLabelText('Password'), FIXTURE_PASSWORD);
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { name: 'Recruiter dashboard' })).toBeInTheDocument();
  });
});

describe('whatever the session', () => {
  const hanging = () => new Promise<Response>(() => {});
  const failing = async () => new Response(null, { status: 503 });
  const stored = () => memoryStorage({ [REFRESH_TOKEN_KEY]: 'old-token' });

  it.each([
    ['restoring', hanging],
    ['unavailable', failing],
  ])('shows both pages while the session is %s', async (status, fetch) => {
    configureAuth({ apiUrl: API, storage: stored(), fetch });
    await waitFor(() => expect(getAuth().getState().status).toBe(status));

    const first = app('/forgot-password');
    expect(screen.getByLabelText('Email')).toBeInTheDocument();
    first.unmount();

    app('/reset-password/nope');
    expect(screen.queryByText('Restoring your session...')).not.toBeInTheDocument();
    expect(screen.queryByText('Could not restore your session')).not.toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent(BAD_KEY);
  });

  it('shows both pages when signed in, without redirecting', async () => {
    signedOut();
    await getAuth().signIn(FIXTURE_COMPANY_EMAIL, FIXTURE_PASSWORD);
    const first = app('/forgot-password');
    expect(screen.getByLabelText('Email')).toBeInTheDocument();
    first.unmount();

    app(`/reset-password/${FIXTURE_RESET_KEY}`);
    expect(await screen.findByLabelText('New password')).toBeInTheDocument();
    expect(getAuth().getState().status).toBe('signedIn');
  });
});

it('reports a refused password without calling the key bad', async () => {
  vi.stubGlobal('fetch', async () => new Response(null, { status: 422 }));
  const passwords = createPasswordSource({ apiUrl: API, useFixtures: false });
  await expect(passwords.reset('k', 'long-enough-1')).rejects.toEqual(
    new PasswordError('That password was not accepted. Try another one', true),
  );
});
