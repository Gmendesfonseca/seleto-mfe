import { useAuthState } from '@seleto/auth';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { EmailError, EmailSource } from './emailApi';
import { FormError } from './FormError';
import { useSubmit } from './useSubmit';

const SENT =
  'A link was sent to that address. It works for 24 hours. Sign-in keeps your current address until the link is opened and the change is confirmed.';

export function ChangeEmail({ source }: { source: EmailSource }) {
  const userId = useAuthState().session?.claims.sub;
  const { problem, busy, submit } = useSubmit<EmailError>();
  const [sent, setSent] = useState(false);
  const sentRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (sent) sentRef.current?.focus();
  }, [sent]);

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!userId) return;
    const data = new FormData(event.currentTarget);
    const email = String(data.get('email')).trim();
    const password = String(data.get('password'));
    void submit(async () => {
      await source.requestChange(userId, email, password);
      setSent(true);
    });
  }

  const field = (name: 'email' | 'password') => {
    const invalid = problem?.field === name;
    return {
      id: `change-${name}`,
      name,
      required: true,
      'aria-invalid': invalid,
      'aria-describedby': invalid ? 'change-error' : undefined,
    };
  };

  return (
    <section className="signin" aria-labelledby="change-title">
      <h1 id="change-title">Change email address</h1>
      <output className="signin__status">
        {sent && (
          <span ref={sentRef} tabIndex={-1}>
            {SENT}
          </span>
        )}
      </output>
      {!sent && (
        <form onSubmit={send} className="signin__form">
          {problem && <FormError id="change-error" problem={problem} />}
          <label htmlFor="change-email">New email address</label>
          <input {...field('email')} type="email" autoComplete="email" />
          <label htmlFor="change-password">Current password</label>
          <input {...field('password')} type="password" autoComplete="current-password" />
          <button type="submit" className="button button--primary" disabled={busy}>
            {busy ? 'Sending...' : 'Send the confirmation link'}
          </button>
        </form>
      )}
    </section>
  );
}
