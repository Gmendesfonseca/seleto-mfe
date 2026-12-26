import { getAuth, useAuthState, type Role } from '@seleto/auth';
import { useEffect, type ReactNode } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation, useMatch } from 'react-router-dom';
import { ChangeEmail } from './ChangeEmail';
import { config, defaultVacancyId } from './config';
import { ConfirmEmail } from './ConfirmEmail';
import { createEmailSource } from './emailApi';
import { ForgotPassword } from './ForgotPassword';
import { MarketplaceRoute } from './MarketplaceRoute';
import { createPasswordSource } from './passwordApi';
import { RankingRoute } from './RankingRoute';
import { ResetPassword } from './ResetPassword';
import { SessionUnavailable } from './SessionUnavailable';
import { SignIn } from './SignIn';
import { createVacancySource } from './vacancyApi';
import { VacancyList } from './VacancyList';

const vacancies = createVacancySource(config);
const passwords = createPasswordSource(config);
const emails = createEmailSource(config);

function Home({ role }: { role: Role }) {
  return (
    <section>
      <h1>{role === 'company' ? 'Recruiter dashboard' : 'Candidate dashboard'}</h1>
      <p>
        {role === 'company'
          ? 'Pick a vacancy to review its best matching candidates, or open the marketplace to post and pay for gigs.'
          : 'Browse the open gigs on the marketplace and place a bid.'}{' '}
        Each screen is served by a separate application, built with its own bundler.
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

// After an explicit sign-out the next sign-in starts at the overview, not at the page that was open.
let signedOutOnPurpose = false;

function RequireSession({ children }: { children: ReactNode }) {
  const { status } = useAuthState();
  const location = useLocation();
  if (status === 'restoring') return <output className="notice">Restoring your session...</output>;
  if (status === 'signedOut') {
    const from = signedOutOnPurpose ? undefined : location.pathname + location.search;
    return <Navigate to="/signin" replace state={{ from }} />;
  }
  return children;
}

function RequireRole({ only, children }: { only: Role; children: ReactNode }) {
  const { session } = useAuthState();
  if (session?.role !== only) {
    return (
      <div role="alert" className="notice notice--error">
        <h2>Not available for your account</h2>
        <p>
          This area is only for {only} accounts. <Link to="/">Back to the overview</Link>
        </p>
      </div>
    );
  }
  return children;
}

function Shell() {
  const { session } = useAuthState();
  useEffect(() => {
    signedOutOnPurpose = false;
  }, []);
  const role = session!.role;
  return (
    <div className="shell">
      <a className="skip-link" href="#content">
        Skip to content
      </a>
      <header className="shell__header">
        <strong>Seleto</strong>
        <span className="shell__tag">{role === 'company' ? 'Recruiter' : 'Candidate'}</span>
        <button
          type="button"
          className="button shell__signout"
          onClick={() => {
            signedOutOnPurpose = true;
            void getAuth().signOut();
          }}
        >
          Sign out
        </button>
      </header>
      <nav className="shell__sidebar" aria-label="Main">
        <NavLink to="/" end>
          Overview
        </NavLink>
        {role === 'company' && (
          <NavLink to="/vacancies" end>
            Vacancies
          </NavLink>
        )}
        {role === 'company' && defaultVacancyId && (
          <NavLink to={`/vacancies/${encodeURIComponent(defaultVacancyId)}/ranking`}>
            Vacancy ranking
          </NavLink>
        )}
        <NavLink to="/marketplace">Marketplace</NavLink>
        <NavLink to="/account/email">Change email address</NavLink>
      </nav>
      <main id="content" className="shell__content">
        <Routes>
          <Route path="/" element={<Home role={role} />} />
          <Route
            path="/vacancies"
            element={
              <RequireRole only="company">
                <VacancyList source={vacancies} />
              </RequireRole>
            }
          />
          <Route
            path="/vacancies/:id/ranking"
            element={
              <RequireRole only="company">
                <RankingRoute source={vacancies} />
              </RequireRole>
            }
          />
          <Route path="/account/email" element={<ChangeEmail source={emails} />} />
          <Route path="/marketplace/*" element={<MarketplaceRoute />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
    </div>
  );
}

export function App() {
  const auth = useAuthState();
  const { status } = auth;
  const forgot = useMatch('/forgot-password');
  const reset = useMatch('/reset-password/*');
  const change = useMatch('/change-email/*');
  // Decided before the session is looked at: these pages work whatever state it is in.
  if (change) {
    return (
      <main className="signin-page">
        <ConfirmEmail source={emails} linkKey={change.params['*'] ?? ''} />
      </main>
    );
  }
  if (forgot || reset) {
    return (
      <main className="signin-page">
        {reset ? (
          <ResetPassword source={passwords} linkKey={reset.params['*'] ?? ''} />
        ) : (
          <ForgotPassword source={passwords} />
        )}
      </main>
    );
  }
  if (auth.status === 'unavailable') return <SessionUnavailable message={auth.message} />;
  return (
    <Routes>
      <Route
        path="/signin"
        element={
          <main className="signin-page">
            <SignIn />
          </main>
        }
      />
      <Route
        path="*"
        element={<RequireSession>{status === 'signedIn' ? <Shell /> : null}</RequireSession>}
      />
    </Routes>
  );
}
