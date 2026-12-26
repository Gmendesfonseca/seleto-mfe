import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { LoadError, useLoad } from './useLoad';
import { VacancyRejected, type VacancySource } from './vacancyApi';

const chooseAnother = <Link to="/vacancies">Choose another vacancy</Link>;

/** Shows `children` only for a vacancy the company can open. */
export function VacancyGate({
  id,
  source,
  children,
}: {
  id: string;
  source: VacancySource;
  children: ReactNode;
}) {
  const { state, retry } = useLoad(id, (signal) => source.get(id, signal));

  if (state.status === 'loading') {
    return <output className="notice">Checking the vacancy...</output>;
  }
  if (state.status === 'error') {
    if (!(state.error instanceof VacancyRejected)) {
      return <LoadError message={state.error.message} onRetry={retry} />;
    }
    return (
      <div role="alert" className="notice notice--error">
        <h2>This vacancy is not available</h2>
        <p>It does not exist, or it belongs to another company. {chooseAnother}</p>
      </div>
    );
  }
  return (
    <>
      <p className="vacancies__chosen">
        <strong>{state.data.title}</strong> <span className="shell__tag">{state.data.status}</span>{' '}
        {chooseAnother}
      </p>
      {children}
    </>
  );
}
