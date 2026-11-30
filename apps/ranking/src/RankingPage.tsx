import { useMemo, useState } from 'react';
import { clampPercent, DIMENSIONS, sortByScore, toScore } from './score';
import type { CandidateMatch, RankingPageProps } from './types';
import { useCandidates } from './useCandidates';
import './ranking.css';

function ScoreBar({ label, value, large }: { label: string; value: number; large?: boolean }) {
  const percent = clampPercent(value);
  return (
    <div className={large ? 'bar bar--large' : 'bar'}>
      <span className="bar__label">{label}</span>
      <progress className="bar__track" aria-label={label} max={100} value={percent} />
      <span className="bar__value">{value.toFixed(2)}</span>
    </div>
  );
}

function CandidateRow({ candidate, position }: { candidate: CandidateMatch; position: number }) {
  const name = candidate.displayName ?? `Candidate ${candidate.personId.slice(0, 8)}`;
  return (
    <li className="row" data-testid="ranking-row">
      <div className="row__head">
        <span className="row__position" aria-label={`Position ${position}`}>
          {position}
        </span>
        <h3 className="row__name">{name}</h3>
        <span className="row__competences">
          {candidate.matchedCompetences}/{candidate.totalRequiredCompetences} competences
        </span>
      </div>
      <ScoreBar label="Match score" value={toScore(candidate.matchScore)} large />
      <details className="row__details" open>
        <summary>Score breakdown</summary>
        <div className="row__breakdown">
          {DIMENSIONS.map(({ key, label }) => (
            <ScoreBar key={key} label={label} value={toScore(candidate[key])} />
          ))}
        </div>
      </details>
    </li>
  );
}

export default function RankingPage(props: RankingPageProps) {
  const { state, retry } = useCandidates(props);
  const [direction, setDirection] = useState<'desc' | 'asc'>('desc');

  const vacancyTitle = state.status === 'success' ? state.candidates[0]?.vacancyTitle : undefined;

  const sorted = useMemo(
    () => (state.status === 'success' ? sortByScore(state.candidates, direction) : []),
    [state, direction],
  );

  return (
    <section className="ranking" aria-labelledby="ranking-title">
      <header className="ranking__header">
        <div>
          <h2 id="ranking-title">Candidate ranking</h2>
          <p className="ranking__subtitle">{vacancyTitle ?? `Vacancy ${props.vacancyId}`}</p>
        </div>
        {state.status === 'success' && sorted.length > 1 && (
          <button
            type="button"
            className="button"
            onClick={() => setDirection((d) => (d === 'desc' ? 'asc' : 'desc'))}
          >
            {direction === 'desc' ? 'Highest score first' : 'Lowest score first'}
          </button>
        )}
      </header>

      {state.status === 'loading' && (
        <output className="ranking__message">Loading candidates...</output>
      )}

      {state.status === 'error' && (
        <div role="alert" className="ranking__message ranking__message--error">
          <p>Could not load the ranking: {state.message}</p>
          <button type="button" className="button" onClick={retry}>
            Try again
          </button>
        </div>
      )}

      {state.status === 'success' && sorted.length === 0 && (
        <p className="ranking__message">No candidates have been matched to this vacancy yet.</p>
      )}

      {state.status === 'success' && sorted.length > 0 && (
        <ol className="ranking__list">
          {sorted.map((candidate, index) => (
            <CandidateRow key={candidate.id} candidate={candidate} position={index + 1} />
          ))}
        </ol>
      )}
    </section>
  );
}
