import { useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { LoadError, useLoad } from './useLoad';
import type { VacancySource } from './vacancyApi';

export function VacancyList({ source }: { source: VacancySource }) {
  const [params] = useSearchParams();
  const page = Math.max(1, Math.floor(Number(params.get('page'))) || 1);
  const { state, retry } = useLoad(String(page), (signal) => source.list(page, signal));
  const heading = useRef<HTMLHeadingElement>(null);
  const shown = useRef(page);

  // A page change removes the link that was used, so focus moves to the start of the new page.
  useEffect(() => {
    if (shown.current === page) return;
    shown.current = page;
    heading.current?.focus();
  }, [page]);

  const data = state.status === 'ready' ? state.data : null;

  return (
    <section>
      <h1 id="vacancies-title" ref={heading} tabIndex={-1}>
        Your vacancies
      </h1>
      <p aria-live="polite" className="vacancies__position">
        {data && data.total > 0 && `Page ${data.page} of ${data.lastPage}, ${data.total} vacancies`}
      </p>
      {state.status === 'loading' && <output className="notice">Loading your vacancies...</output>}
      {state.status === 'error' && <LoadError message={state.error.message} onRetry={retry} />}
      {data?.total === 0 && <p className="notice">You have no vacancies yet.</p>}
      {data && data.total > 0 && data.items.length === 0 && (
        <p className="notice">
          This page has no vacancies. <Link to="?page=1">Go to the first page</Link>
        </p>
      )}
      {data && data.items.length > 0 && (
        <>
          <ul className="vacancies" aria-labelledby="vacancies-title">
            {data.items.map((vacancy) => (
              <li key={vacancy.id}>
                <Link to={`/vacancies/${encodeURIComponent(vacancy.id)}/ranking`}>
                  <span>{vacancy.title}</span> <span className="shell__tag">{vacancy.status}</span>
                </Link>
              </li>
            ))}
          </ul>
          <nav aria-label="Vacancy pages" className="vacancies__pages">
            {data.page > 1 && (
              <Link className="button" to={`?page=${data.page - 1}`}>
                Previous page
              </Link>
            )}
            {data.page < data.lastPage && (
              <Link className="button" to={`?page=${data.page + 1}`}>
                Next page
              </Link>
            )}
          </nav>
        </>
      )}
    </section>
  );
}
