import { AuthError, getAuth, useAuthState } from '@seleto/auth';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';

export function SignIn() {
  const { status } = useAuthState();
  const location = useLocation();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const { from = '/', notice } = (location.state ?? {}) as { from?: string; notice?: string };
  const noticeRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    noticeRef.current?.focus();
  }, [notice]);

  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);

  if (status === 'signedIn') return <Navigate to={from} replace />;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await getAuth().signIn(String(data.get('email')).trim(), String(data.get('password')));
    } catch (e) {
      setError(e instanceof AuthError ? e.message : 'Could not sign in');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="signin" aria-labelledby="signin-title">
      <h1 id="signin-title">Sign in</h1>
      <output className="signin__status">
        {notice && (
          <span ref={noticeRef} tabIndex={-1}>
            {notice}
          </span>
        )}
      </output>
      <form onSubmit={submit} className="signin__form">
        {error && (
          <p ref={errorRef} role="alert" tabIndex={-1} className="signin__error">
            {error}
          </p>
        )}
        <label htmlFor="signin-email">Email</label>
        <input
          id="signin-email"
          name="email"
          type="email"
          autoComplete="username"
          required
          aria-invalid={Boolean(error)}
        />
        <label htmlFor="signin-password">Password</label>
        <input
          id="signin-password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          aria-invalid={Boolean(error)}
        />
        <button type="submit" className="button button--primary" disabled={busy}>
          {busy ? 'Signing in...' : 'Sign in'}
        </button>
      </form>
      <p>
        <Link to="/forgot-password">Forgot your password?</Link>
      </p>
    </section>
  );
}
