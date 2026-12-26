import { getAuth, type AuthClient, type AuthState } from '@seleto/auth';
import { useEffect, useSyncExternalStore } from 'react';
import { useMarketplace } from './context';
import { ApiError } from './gateway';

export const PARALLEL_LOOKUPS = 4;

type Lookup = (profileId: string) => Promise<string | null>;

const userOf = (state: AuthState) => state.session?.claims.sub ?? null;

/** Names of the people behind profile ids, kept for as long as the same user is signed in. */
function createNameStore(auth: AuthClient) {
  let owner = userOf(auth.getState());
  // null records an answer too: this user may not read that name.
  let names = new Map<string, string | null>();
  let asked = new Set<string>();
  let queue: [string, Lookup][] = [];
  let active = 0;
  let version = 0;
  const listeners = new Set<() => void>();

  auth.subscribe(() => {
    const next = userOf(auth.getState());
    if (next === owner) return;
    owner = next;
    names = new Map();
    asked = new Set();
    queue = [];
    active = 0;
    version += 1;
  });

  function pump() {
    while (active < PARALLEL_LOOKUPS && queue.length > 0) {
      const [id, lookup] = queue.shift()!;
      // Answers that arrive after the user changed land in the maps that were dropped.
      const [store, pending] = [names, asked];
      active += 1;
      const settle = (name?: string | null) => {
        if (pending !== asked) return;
        active -= 1;
        if (name === undefined) pending.delete(id);
        else store.set(id, name);
        version += 1;
        listeners.forEach((listener) => listener());
        pump();
      };
      lookup(id).then(settle, (error: unknown) =>
        settle(error instanceof ApiError && error.isForbidden ? null : undefined),
      );
    }
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getVersion: () => version,
    get: (id: string) => names.get(id),
    request(ids: string[], lookup: Lookup) {
      for (const id of ids) {
        if (asked.has(id)) continue;
        asked.add(id);
        queue.push([id, lookup]);
      }
      pump();
    },
  };
}

const stores = new WeakMap<AuthClient, ReturnType<typeof createNameStore>>();

/** Looks the profiles up in the background and returns how to show each one meanwhile. */
export function useNames(profileIds: string[]) {
  const { gateway } = useMarketplace();
  const auth = getAuth();
  let store = stores.get(auth);
  if (!store) {
    store = createNameStore(auth);
    stores.set(auth, store);
  }
  useSyncExternalStore(store.subscribe, store.getVersion);
  const wanted = JSON.stringify([...new Set(profileIds)]);

  useEffect(() => {
    store.request(JSON.parse(wanted) as string[], (id) => gateway.getPersonName(id));
  }, [store, gateway, wanted]);

  return (profileId: string) => store.get(profileId) ?? `Candidate ${profileId.slice(0, 8)}`;
}
