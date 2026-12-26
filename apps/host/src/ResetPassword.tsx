import { getAuth } from '@seleto/auth';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FormError, type Problem } from './FormError';
import type { PasswordError, PasswordSource } from './passwordApi';
import { useLoad } from './useLoad';

const MIN_LENGTH = 8;
const CHANGED = 'Your password was changed. Sign in with the new one.';

interface FormProblem extends Problem {
  field?: 'password' | 'confirmation';
}

export function ResetPassword({ source, linkKey }: { source: PasswordSource; linkKey: string }) {
  const navigate = useNavigate();
  // The only copy of the key from here on: the address is rewritten right away. A layout effect
  // would run before the router listens to the history, and the rewrite would be missed.
  const [secret] = useState(linkKey);
  const [refused, setRefused] = useState(false);
  const { state, retry } = useLoad('link', async (signal) =>
    secret ? source.checkKey(secret, signal) : false,
  );

  useEffect(() => {
    if (linkKey) navigate('/reset-password', { replace: true });
  }, [linkKey, navigate]);

  let body;
  if (refused || (state.status === 'ready' && !state.data)) {
    body = <BadKey />;
  } else if (state.status === 'loading') {
    body = <output>Checking your link...</output>;
  } else if (state.status === 'error') {
    body = (
      <>
        <FormError problem={state.error} />
        <button type="button" className="button" onClick={retry}>
          Try again
        </button>
      </>
    );
  } else {
    body = <NewPassword source={source} secret={secret} onRefused={() => setRefused(true)} />;
  }

  return (
    <section className="signin" aria-labelledby="reset-title">
      <h1 id="reset-title">Choose a new password</h1>
      {body}
      <p>
        <Link to="/signin">Back to sign in</Link>
      </p>
    </section>
  );
}

const BAD_KEY: Problem = {
  message:
    'This link does not work. It may have expired (links last one hour) or already been used.',
};

function BadKey() {
  return (
    <>
      <FormError problem={BAD_KEY} />
      <p>
        <Link to="/forgot-password">Ask for a new link</Link>
      </p>
    </>
  );
}

function NewPassword({
  source,
  secret,
  onRefused,
}: {
  source: PasswordSource;
  secret: string;
  onRefused: () => void;
}) {
  const navigate = useNavigate();
  const [problem, setProblem] = useState<FormProblem | null>(null);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState(false);
  const sending = useRef(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const data = new FormData(event.currentTarget);
    const password = String(data.get('password'));
    if (password.length < MIN_LENGTH) {
      return setProblem({ message: `Use at least ${MIN_LENGTH} characters`, field: 'password' });
    }
    if (password !== data.get('confirmation')) {
      return setProblem({ message: 'The passwords do not match', field: 'confirmation' });
    }
    sending.current = true;
    setBusy(true);
    setProblem(null);
    try {
      if (!(await source.reset(secret, password))) return onRefused();
      // The API has ended every session of the account; this one ends in all its tabs too.
      void getAuth().signOut();
      navigate('/signin', { replace: true, state: { notice: CHANGED } });
    } catch (error) {
      const { message, invalidInput } = error as PasswordError;
      setProblem({ message, field: invalidInput ? 'password' : undefined });
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  const field = (name: 'password' | 'confirmation', hint?: string) => {
    const invalid = problem?.field === name;
    return {
      id: `reset-${name}`,
      name,
      type: shown ? 'text' : 'password',
      autoComplete: 'new-password',
      required: true,
      'aria-invalid': invalid,
      'aria-describedby': [hint, invalid && 'reset-error'].filter(Boolean).join(' ') || undefined,
    };
  };

  return (
    <form onSubmit={submit} className="signin__form" noValidate>
      {problem && <FormError id="reset-error" problem={problem} />}
      <label htmlFor="reset-password">New password</label>
      <input {...field('password', 'reset-hint')} />
      <p id="reset-hint" className="signin__hint">
        At least {MIN_LENGTH} characters.
      </p>
      <label htmlFor="reset-confirmation">Confirm the new password</label>
      <input {...field('confirmation')} />
      <label className="signin__show">
        <input
          type="checkbox"
          checked={shown}
          onChange={(event) => setShown(event.target.checked)}
        />
        Show passwords
      </label>
      <button type="submit" className="button button--primary" disabled={busy}>
        {busy ? 'Saving...' : 'Change password'}
      </button>
    </form>
  );
}
