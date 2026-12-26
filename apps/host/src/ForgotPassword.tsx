import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { FormError } from './FormError';
import type { PasswordError, PasswordSource } from './passwordApi';
import { useSubmit } from './useSubmit';

export function ForgotPassword({ source }: { source: PasswordSource }) {
  const { problem, busy, submit } = useSubmit<PasswordError>();
  const [sent, setSent] = useState(false);
  const sentRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (sent) sentRef.current?.focus();
  }, [sent]);

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get('email')).trim();
    void submit(async () => {
      await source.requestLink(email);
      setSent(true);
    });
  }

  return (
    <section className="signin" aria-labelledby="forgot-title">
      <h1 id="forgot-title">Forgot your password?</h1>
      <output className="signin__status">
        {sent && (
          <span ref={sentRef} tabIndex={-1}>
            If that address has an account, a link is on its way. It works for one hour.
          </span>
        )}
      </output>
      {!sent && (
        <form onSubmit={send} className="signin__form">
          {problem && <FormError id="forgot-error" problem={problem} />}
          <label htmlFor="forgot-email">Email</label>
          <input
            id="forgot-email"
            name="email"
            type="email"
            autoComplete="username"
            required
            aria-invalid={Boolean(problem?.invalidInput)}
            aria-describedby={problem?.invalidInput ? 'forgot-error' : undefined}
          />
          <button type="submit" className="button button--primary" disabled={busy}>
            {busy ? 'Sending...' : 'Send the link'}
          </button>
        </form>
      )}
      <p>
        <Link to="/signin">Back to sign in</Link>
      </p>
    </section>
  );
}
