import { useEffect, useState, useSyncExternalStore } from 'react';
import { useMarketplace } from './context';
import { createPagedList, type PagedList } from './pagedList';

/**
 * The list named `key`, kept by the provider so that its loaded pages survive moving between
 * screens. It is read again each time a screen shows it.
 */
export function usePagedList<T extends { id: number }>(
  key: string,
  fetchPage: (cursor?: number) => Promise<T[]>,
  order: 'newest-first' | 'oldest-first' = 'newest-first',
) {
  const { lists } = useMarketplace();
  const create = () => {
    let list = lists.get(key) as PagedList<T> | undefined;
    if (!list) {
      list = createPagedList(fetchPage, order);
      lists.set(key, list as PagedList<{ id: number }>);
    }
    return { key, list };
  };
  const [held, setHeld] = useState(create);
  if (held.key !== key) setHeld(create());
  const { list } = held;

  useEffect(() => list.refresh(), [list]);

  const state = useSyncExternalStore(list.subscribe, list.getSnapshot);
  return { state, refresh: list.refresh, loadMore: list.loadMore };
}
