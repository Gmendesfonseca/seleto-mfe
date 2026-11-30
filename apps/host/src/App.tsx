import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { config } from './config';
import { RankingRoute } from './RankingRoute';

function Home() {
  return (
    <section>
      <h1>Recruiter dashboard</h1>
      <p>
        Pick a vacancy to review its best matching candidates. The ranking screen is served by a
        separate application, built with a different bundler.
      </p>
    </section>
  );
}

function NotFound() {
  return (
    <section>
      <h1>Page not found</h1>
    </section>
  );
}

export function App() {
  return (
    <div className="shell">
      <a className="skip-link" href="#content">
        Skip to content
      </a>
      <header className="shell__header">
        <strong>Seleto</strong>
        <span className="shell__tag">Recruiter</span>
      </header>
      <nav className="shell__sidebar" aria-label="Main">
        <NavLink to="/" end>
          Overview
        </NavLink>
        <NavLink to={`/vacancies/${config.demoVacancyId}/ranking`}>Vacancy ranking</NavLink>
      </nav>
      <main id="content" className="shell__content">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/vacancies" element={<Navigate to="/" replace />} />
          <Route path="/vacancies/:id/ranking" element={<RankingRoute />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
    </div>
  );
}
