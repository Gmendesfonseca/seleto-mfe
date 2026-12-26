import { getAuth } from '@seleto/auth';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { EmailSource } from './emailApi';
import { FormError, type Problem } from './FormError';
import { useLinkKey } from './useLinkKey';
import { useSubmit } from './useSubmit';

const CHANGED = 'Your email address was changed. Sign in with the new address.';

const REFUSALS = {
  invalid: {
    message:
      'This link does not work. It may have expired (links last 24 hours), already been used, or been replaced by a newer request or a password reset.',
  },
  taken: { message: 'That address is now used by another account. Nothing was changed.' },
};

export function ConfirmEmail({ source, linkKey }: { source: EmailSource; linkKey: string }) {
  const navigate = useNavigate();
  const secret = useLinkKey(linkKey, '/change-email');
  const { problem, busy, submit } = useSubmit<Problem>();
  const [refusal, setRefusal] = useState<keyof typeof REFUSALS | null>(secret ? null : 'invalid');

  // Only on a press: mail scanners and link previews open the address too.
  function confirm() {
    void submit(async () => {
      const result = await source.confirm(secret);
      if (result !== 'changed') return setRefusal(result);
      // The API has ended every session of the account; this one ends in all its tabs too.
      void getAuth().signOut();
      navigate('/signin', { replace: true, state: { notice: CHANGED } });
    });
  }

  return (
    <section className="signin" aria-labelledby="confirm-title">
      <h1 id="confirm-title">Confirm your new email address</h1>
      {refusal ? (
        <FormError problem={REFUSALS[refusal]} />
      ) : (
        <div className="signin__form">
          {problem && <FormError problem={problem} />}
          <p>Confirming signs you out. You then sign in with the new address.</p>
          <button
            type="button"
            className="button button--primary"
            disabled={busy}
            onClick={confirm}
          >
            {busy ? 'Confirming...' : 'Confirm this email address'}
          </button>
        </div>
      )}
      <p>
        <Link to="/signin" className="signin__link">
          Back to sign in
        </Link>
      </p>
    </section>
  );
}
