import { getAuth } from '@seleto/auth';
import { cleanup, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './gateway';
import { bid, fakeGateway, gig, renderAt, signInAs } from './test-utils';

const ANA = '11111111-aaaa-4000-8000-000000000001';
const BIA = '22222222-bbbb-4000-8000-000000000002';

const gatewayWith = (
  getPersonName: (profileId: string) => Promise<string | null>,
  profiles = [ANA, BIA],
) =>
  fakeGateway({
    listMyGigs: async () => [gig()],
    listBids: async () => profiles.map((profileId, index) => bid({ id: index + 1, profileId })),
    getPersonName,
  });

const accept = (name: string) => screen.findByRole('button', { name: `Accept bid from ${name}` });

async function revisit(gateway: ReturnType<typeof fakeGateway>) {
  cleanup();
  renderAt('/marketplace/gigs/7', gateway);
  await screen.findAllByRole('button', { name: /Accept bid/ });
}

describe('candidate names on the bids of a gig', () => {
  beforeEach(() => signInAs('company'));

  it('shows the list before the names arrive, then the names', async () => {
    let arrive!: (name: string) => void;
    const name = new Promise<string>((done) => (arrive = done));
    renderAt(
      '/marketplace/gigs/7',
      gatewayWith(() => name, [ANA]),
    );
    expect(await accept('Candidate 11111111')).toBeInTheDocument();

    arrive('Ana Souza');

    expect(await accept('Ana Souza')).toBeInTheDocument();
    expect(screen.getByText('Ana Souza', { selector: 'p' })).toBeInTheDocument();
    expect(screen.queryByText(/11111111/)).not.toBeInTheDocument();
  });

  it.each([403, 404])(
    'keeps the fallback for a %i, without an error or a second request',
    async (status) => {
      const getPersonName = vi.fn(async (id: string) => {
        if (id === ANA) return 'Ana Souza';
        throw new ApiError(status, 'forbidden');
      });
      const gateway = gatewayWith(getPersonName);
      renderAt('/marketplace/gigs/7', gateway);
      await accept('Ana Souza');

      expect(await accept('Candidate 22222222')).toBeInTheDocument();
      await revisit(gateway);

      await accept('Candidate 22222222');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(getPersonName.mock.calls.map(([id]) => id).sort()).toEqual([ANA, BIA]);
    },
  );

  it('looks each person up once, however many bids they placed', async () => {
    const getPersonName = vi.fn(async () => 'Ana Souza');
    renderAt('/marketplace/gigs/7', gatewayWith(getPersonName, [ANA, ANA, ANA]));
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Accept bid from Ana Souza' })).toHaveLength(3),
    );
    expect(getPersonName).toHaveBeenCalledOnce();
  });

  it('asks again after a failure that may pass', async () => {
    const getPersonName = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(500, null))
      .mockResolvedValue('Ana Souza');
    const gateway = gatewayWith(getPersonName, [ANA]);
    renderAt('/marketplace/gigs/7', gateway);
    await accept('Candidate 11111111');
    await waitFor(() => expect(getPersonName).toHaveBeenCalledOnce());

    await revisit(gateway);

    expect(await accept('Ana Souza')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('looks up at most four people at a time', async () => {
    const waiting: ((name: string) => void)[] = [];
    const getPersonName = vi.fn(() => new Promise<string>((done) => waiting.push(done)));
    const profiles = Array.from({ length: 10 }, (_, index) => `person-${index}`);
    renderAt('/marketplace/gigs/7', gatewayWith(getPersonName, profiles));
    await screen.findAllByRole('button', { name: /Accept bid/ });
    await waitFor(() => expect(getPersonName).toHaveBeenCalledTimes(4));

    waiting.shift()!('Ana Souza');

    await waitFor(() => expect(getPersonName).toHaveBeenCalledTimes(5));
    expect(waiting).toHaveLength(4);
  });

  it('forgets the names on sign-out, including one that arrives late', async () => {
    const waiting: ((name: string) => void)[] = [];
    const getPersonName = vi.fn(() => new Promise<string>((done) => waiting.push(done)));
    const gateway = gatewayWith(getPersonName, [ANA, BIA]);
    renderAt('/marketplace/gigs/7', gateway);
    await waitFor(() => expect(waiting).toHaveLength(2));
    waiting[0]!('Ana Souza');
    await accept('Ana Souza');

    cleanup();
    await getAuth().signOut();
    await getAuth().signIn('company@seleto.test', 'fixture-password');
    waiting[1]!('Bia of the earlier session');
    renderAt('/marketplace/gigs/7', gateway);

    await accept('Candidate 11111111');
    await accept('Candidate 22222222');
    await waitFor(() => expect(getPersonName).toHaveBeenCalledTimes(4));
  });
});
