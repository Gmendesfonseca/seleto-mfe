import { ApiError } from './gateway';
import { messageOf } from './useRequest';

/** The API serves this many items per page and no total: a full page means there may be more. */
export const PAGE_SIZE = 100;

export interface ListState<T> {
  /** null until the first page arrived. */
  items: T[] | null;
  hasMore: boolean;
  loadingMore: boolean;
  forbidden: boolean;
  /** Loading or refreshing failed; items already loaded stay. */
  error: string | null;
  moreError: string | null;
}

export interface PagedList<T> {
  getSnapshot(): ListState<T>;
  subscribe(listener: () => void): () => void;
  /** Reads everything already loaded again, so that it is current. */
  refresh(): void;
  /** Resolves to the ids it added, or null when it added none because it failed or did not run. */
  loadMore(): Promise<number[] | null>;
}

const append = <T extends { id: number }>(items: T[], page: T[]) => {
  const known = new Set(items.map((item) => item.id));
  return [...items, ...page.filter((item) => !known.has(item.id))];
};

export function createPagedList<T extends { id: number }>(
  fetchPage: (cursor?: number) => Promise<T[]>,
  order: 'newest-first' | 'oldest-first',
): PagedList<T> {
  let state: ListState<T> = {
    items: null,
    hasMore: false,
    loadingMore: false,
    forbidden: false,
    error: null,
    moreError: null,
  };
  const listeners = new Set<() => void>();
  const set = (patch: Partial<ListState<T>>) => {
    state = { ...state, ...patch };
    listeners.forEach((listener) => listener());
  };

  // One request at a time: a page requested before an action can then never replace what was read
  // after it.
  let tail: Promise<unknown> = Promise.resolve();
  const enqueue = <R>(task: () => Promise<R>): Promise<R> => {
    const next = tail.then(task);
    tail = next;
    return next;
  };

  const failure = (error: unknown): Partial<ListState<T>> =>
    error instanceof ApiError && error.isForbidden
      ? { forbidden: true, items: null, hasMore: false }
      : {};

  async function readAgain() {
    const oldest = state.items?.at(-1)?.id;
    const reached = (cursor: number) =>
      oldest === undefined || (order === 'newest-first' ? cursor <= oldest : cursor >= oldest);
    set({ error: null });
    try {
      let items: T[] = [];
      let page = await fetchPage();
      items = append(items, page);
      while (page.length === PAGE_SIZE && !reached(page.at(-1)!.id)) {
        page = await fetchPage(page.at(-1)!.id);
        items = append(items, page);
      }
      set({ items, hasMore: page.length === PAGE_SIZE, forbidden: false, moreError: null });
    } catch (error) {
      set({ error: messageOf(error), ...failure(error) });
    }
  }

  async function readMore() {
    const items = state.items;
    const last = items?.at(-1)?.id;
    if (!items || last === undefined || !state.hasMore) {
      set({ loadingMore: false });
      return null;
    }
    try {
      const page = await fetchPage(last);
      const next = append(items, page);
      set({ items: next, hasMore: page.length === PAGE_SIZE, loadingMore: false });
      return next.slice(items.length).map((item) => item.id);
    } catch (error) {
      set({ loadingMore: false, moreError: messageOf(error), ...failure(error) });
      return null;
    }
  }

  let refreshQueued = false;

  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    refresh() {
      if (refreshQueued) return;
      refreshQueued = true;
      void enqueue(() => {
        refreshQueued = false;
        return readAgain();
      });
    },
    loadMore() {
      if (state.loadingMore) return Promise.resolve(null);
      set({ loadingMore: true, moreError: null });
      return enqueue(readMore);
    },
  };
}
