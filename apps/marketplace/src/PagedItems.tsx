import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Empty, ErrorMessage, Forbidden, Loading } from './components';
import type { usePagedList } from './usePagedList';

export function PagedItems<T extends { id: number }>({
  list,
  subject,
  loading,
  empty,
  noun,
  children,
}: {
  list: ReturnType<typeof usePagedList<T>>;
  subject: string;
  loading: string;
  empty: string;
  /** What "Load more" loads, as in "open gigs". */
  noun: string;
  children: (item: T) => ReactNode;
}) {
  const { items, hasMore, loadingMore, forbidden, error, moreError } = list.state;
  const [added, setAdded] = useState<number[] | null>(null);
  const container = useRef<HTMLUListElement>(null);

  // The button may be gone after the last page, so focus goes to the first item it brought.
  useEffect(() => {
    if (added === null) return;
    const rows = container.current?.querySelectorAll<HTMLElement>(':scope > li');
    const target =
      [...(rows ?? [])].find((row) => Number(row.dataset.id) === added[0]) ??
      rows?.[rows.length - 1];
    target?.focus();
  }, [added]);

  async function more() {
    setAdded(null);
    const ids = await list.loadMore();
    if (ids) setAdded(ids);
  }

  if (forbidden) return <Forbidden subject={subject} />;
  if (items === null) {
    return error ? (
      <ErrorMessage message={error} onRetry={list.refresh} />
    ) : (
      <Loading>{loading}</Loading>
    );
  }

  return (
    <>
      {error && <ErrorMessage message={error} onRetry={list.refresh} />}
      {items.length === 0 ? (
        <Empty>{empty}</Empty>
      ) : (
        <ul className="mkt-list" ref={container}>
          {items.map((item) => (
            <li key={item.id} data-id={item.id} tabIndex={-1} className="mkt-card">
              {children(item)}
            </li>
          ))}
        </ul>
      )}
      {hasMore && (
        <div className="mkt-more">
          {moreError && (
            <p role="alert" className="mkt-error">
              {moreError}
            </p>
          )}
          {/* aria-disabled, not disabled: a disabled button would drop the focus. */}
          <button type="button" className="mkt-button" aria-disabled={loadingMore} onClick={more}>
            {moreError ? 'Try again' : loadingMore ? 'Loading...' : 'Load more'}{' '}
            <span className="mkt-sr">
              {moreError ? 'loading ' : ''}
              {noun}
            </span>
          </button>
        </div>
      )}
      <p className="mkt-sr" aria-live="polite">
        {added && `${added.length} more ${noun} loaded`}
      </p>
    </>
  );
}
