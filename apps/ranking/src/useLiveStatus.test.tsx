import { act, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fixtureCandidates } from './fixtures';
import RankingPage from './RankingPage';
import { getAuth } from '@seleto/auth';
import { signInWithToken } from './test-auth';

type Handler = (payload: unknown) => void;

const fake = vi.hoisted(() => {
  class FakeChannel {
    handlers = new Map<string, Handler>();
    joinCallbacks = new Map<string, Handler>();
    leave = vi.fn();
    onError() {
      return 0;
    }
    constructor(public topic: string) {}
    on(event: string, cb: Handler) {
      this.handlers.set(event, cb);
      return 0;
    }
    join() {
      const push = {
        receive: (status: string, cb: Handler) => {
          this.joinCallbacks.set(status, cb);
          return push;
        },
      };
      return push;
    }
    emit(event: string, payload: unknown) {
      this.handlers.get(event)?.(payload);
    }
  }
  class FakeSocket {
    channels: FakeChannel[] = [];
    callbacks = new Map<string, Handler>();
    connect = vi.fn();
    disconnect = vi.fn();
    constructor(
      public url: string,
      public opts: { params: { token: string } },
    ) {
      sockets.push(this);
    }
    onOpen(cb: Handler) {
      this.callbacks.set('open', cb);
    }
    onError(cb: Handler) {
      this.callbacks.set('error', cb);
    }
    onClose(cb: Handler) {
      this.callbacks.set('close', cb);
    }
    channel(topic: string) {
      const channel = new FakeChannel(topic);
      this.channels.push(channel);
      return channel;
    }
  }
  const sockets: FakeSocket[] = [];
  return { FakeSocket, sockets };
});

vi.mock('phoenix', () => ({ Socket: fake.FakeSocket }));

function jwt(payload: Record<string, unknown>) {
  const encode = (value: unknown) =>
    btoa(JSON.stringify(value)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  return `${encode({ alg: 'HS256' })}.${encode(payload)}.signature`;
}

const token = jwt({ sub: 'user-1', companyId: 'company-7' });
const socketUrl = 'ws://notifications.test/socket';
const props = { vacancyId: 'vacancy-demo', apiUrl: 'http://api.test/api/v1' };

async function statusOf(name: string) {
  const row = (await screen.findAllByTestId('ranking-row')).find((candidate) =>
    within(candidate).queryByRole('heading', { name }),
  );
  return within(row!).getByTestId('application-status').textContent;
}

async function renderLive({
  token: signedInToken = token,
  ...overrides
}: Record<string, unknown> = {}) {
  await signInWithToken(String(signedInToken));
  const view = render(<RankingPage {...props} notificationsSocketUrl={socketUrl} {...overrides} />);
  if (!overrides.useFixtures) {
    await screen.findAllByTestId('ranking-row');
    // findAllBy resolves on the DOM mutation, before React flushes the passive effect that records the listed people
    await act(async () => {});
  }
  return view;
}

function channel() {
  return fake.sockets[0].channels[0];
}

describe('live application status', () => {
  beforeEach(() => {
    fake.sockets.length = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => fixtureCandidates }),
    );
  });

  it('opens the socket with the token and joins the topic of the token company', async () => {
    await renderLive();
    const [socket] = fake.sockets;
    expect(socket.url).toBe(socketUrl);
    expect(socket.opts.params).toEqual({ token });
    expect(socket.connect).toHaveBeenCalledOnce();
    expect(socket.channels.map((c) => c.topic)).toEqual(['company:company-7']);
  });

  it('shows the status each candidate came with', async () => {
    await renderLive();
    expect(await statusOf('Ana Souza')).toBe('interview');
    expect(await statusOf('Elisa Prado')).toBe('No application');
  });

  it('updates the status of a listed candidate on application_status_changed', async () => {
    await renderLive();
    act(() =>
      channel().emit('application_status_changed', {
        vacancyId: 'vacancy-demo',
        personId: 'person-ana',
        status: 'hired',
      }),
    );
    expect(await statusOf('Ana Souza')).toBe('hired');
    expect(await statusOf('Bruno Lima')).toBe('applied');
  });

  it('ignores events for another vacancy', async () => {
    await renderLive();
    act(() =>
      channel().emit('application_status_changed', {
        vacancyId: 'another-vacancy',
        personId: 'person-ana',
        status: 'hired',
      }),
    );
    expect(await statusOf('Ana Souza')).toBe('interview');
  });

  it('ignores events for a person who is not listed', async () => {
    await renderLive();
    act(() =>
      channel().emit('application_status_changed', {
        vacancyId: 'vacancy-demo',
        personId: 'person-unknown',
        status: 'hired',
      }),
    );
    expect(screen.getAllByTestId('application-status').map((cell) => cell.textContent)).toEqual([
      'interview',
      'screening',
      'applied',
      'rejected',
      'No application',
    ]);
  });

  it('shows the connection state as text', async () => {
    await renderLive();
    const indicator = () => screen.getByTestId('live-indicator');
    expect(indicator()).toHaveTextContent('connecting');
    act(() => channel().joinCallbacks.get('ok')?.({}));
    expect(indicator()).toHaveTextContent('live');
    expect(indicator()).toHaveAccessibleName('Live updates: live');
    act(() => fake.sockets[0].callbacks.get('close')?.({}));
    expect(indicator()).toHaveTextContent('offline');
    act(() => channel().joinCallbacks.get('error')?.({ reason: 'forbidden' }));
    expect(indicator()).toHaveTextContent('offline');
  });

  it('reports offline without connecting when the token carries no company', async () => {
    await renderLive({ token: jwt({ sub: 'candidate' }) });
    expect(fake.sockets).toHaveLength(0);
    expect(screen.getByTestId('live-indicator')).toHaveTextContent('offline');
  });

  it('opens no socket in fixtures mode', async () => {
    await renderLive({ useFixtures: true });
    expect(fake.sockets).toHaveLength(0);
    expect(screen.queryByTestId('live-indicator')).not.toBeInTheDocument();
  });

  it('opens no socket without a socket URL', async () => {
    await renderLive({ notificationsSocketUrl: undefined });
    expect(fake.sockets).toHaveLength(0);
    expect(screen.queryByTestId('live-indicator')).not.toBeInTheDocument();
  });

  it('closes the socket when the page unmounts', async () => {
    const { unmount } = await renderLive();
    unmount();
    expect(channel().leave).toHaveBeenCalled();
    expect(fake.sockets[0].disconnect).toHaveBeenCalled();
  });
});

describe('live status reconnection', () => {
  const fresh = jwt({ sub: 'user-1', companyId: 'company-7', n: 2 });
  const expired = jwt({ sub: 'user-1', companyId: 'company-7', exp: 1 });
  let refresh: ReturnType<typeof vi.fn<() => Promise<Response>>>;

  beforeEach(() => {
    fake.sockets.length = 0;
    refresh = vi.fn<() => Promise<Response>>(async () =>
      Response.json({ accessToken: fresh, refreshToken: 'refresh-2' }),
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).endsWith('/auth/refresh') ? refresh() : Response.json(fixtureCandidates),
      ),
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const tokens = () => fake.sockets.map((socket) => socket.opts.params.token);
  const latest = () => fake.sockets.at(-1)!;
  const fire = (event: string) => act(async () => latest().callbacks.get(event)?.({}));
  const join = () => act(async () => latest().channels[0]!.joinCallbacks.get('ok')?.({}));
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  async function live(signedInToken = token) {
    await renderLive({ token: signedInToken });
    vi.useFakeTimers();
  }

  it('refreshes once when refused and reconnects with the new token after a delay', async () => {
    await live();

    await fire('close');
    await wait(500);
    expect(tokens()).toEqual([token]);
    await wait(1000);

    expect(tokens()).toEqual([token, fresh]);
    expect(refresh).toHaveBeenCalledOnce();
    await join();
    expect(screen.getByTestId('live-indicator')).toHaveTextContent('live');
  });

  it('refreshes when the connection closes after the token expired', async () => {
    await live(expired);
    await fire('open');
    await join();

    await fire('close');
    await wait(1500);

    expect(tokens()).toEqual([expired, fresh]);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('reconnects with the same token while it is still valid', async () => {
    await live();
    await fire('open');
    await join();

    await fire('close');
    await wait(1500);

    expect(tokens()).toEqual([token, token]);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('does not refresh again while the server keeps refusing, and waits longer each time', async () => {
    await live();

    await fire('close');
    await wait(1500);
    await fire('close');
    await wait(1500);
    expect(fake.sockets).toHaveLength(2);
    await wait(1000);

    expect(fake.sockets).toHaveLength(3);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('stops, without a loop, when the expired token cannot be refreshed', async () => {
    refresh.mockImplementation(async () => new Response(null, { status: 503 }));
    await live(expired);

    await fire('close');
    await wait(600_000);

    expect(fake.sockets).toHaveLength(1);
    expect(refresh).toHaveBeenCalledOnce();
    expect(screen.getByTestId('live-indicator')).toHaveTextContent('offline');
  });

  it('connects again when the session is renewed after it had stopped', async () => {
    refresh.mockImplementationOnce(async () => new Response(null, { status: 503 }));
    await live(expired);
    await fire('close');
    await wait(5000);

    await act(async () => {
      const renewed = getAuth().renewAccessToken(expired);
      await vi.advanceTimersByTimeAsync(500);
      await renewed;
    });

    expect(tokens()).toEqual([expired, fresh]);
  });
});
