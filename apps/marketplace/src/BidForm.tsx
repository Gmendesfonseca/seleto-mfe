import { useState, type FormEvent } from 'react';
import { Field, Money } from './components';
import { useMarketplace } from './context';
import { ApiError } from './gateway';
import { parseCents } from './money';
import { useFocusInvalid } from './useFocusInvalid';
import { messageOf } from './useRequest';
import type { Bid } from './types';

type Errors = { amount?: string; form?: string };

function describe(error: unknown): Errors {
  if (error instanceof ApiError) {
    if (error.code === 'gig_not_open') return { form: 'This gig is no longer open for bids.' };
    if (error.code === 'forbidden') return { form: 'Only candidates can place bids.' };
    if (error.status === 422) {
      const taken = error.fields.profile_id?.length;
      if (taken) return { form: 'You have already bid on this gig.' };
      const amount = error.fields.amount_cents?.[0];
      if (amount) return { amount: `Amount ${amount}` };
    }
  }
  return { form: messageOf(error) };
}

export function BidForm({ gigId, onPlaced }: { gigId: number; onPlaced: (bid: Bid) => void }) {
  const { gateway } = useMarketplace();
  const [amount, setAmount] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const { formRef, focusFirstInvalid } = useFocusInvalid();
  const cents = parseCents(amount);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (cents === null) {
      setErrors({ amount: 'Enter your price in cents as a whole number above zero' });
      focusFirstInvalid();
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const message = String(new FormData(event.currentTarget).get('message')).trim();
      onPlaced(await gateway.createBid(gigId, { amountCents: cents, message }));
    } catch (error) {
      setErrors(describe(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form ref={formRef} onSubmit={submit} noValidate className="mkt-form" aria-label="Place a bid">
      <h3>Place a bid</h3>
      <Field
        label="Your price (cents, BRL)"
        error={errors.amount}
        hint={cents === null ? 'For example 90000 for R$ 900,00' : undefined}
      >
        {(props) => (
          <input
            {...props}
            name="amount"
            type="text"
            inputMode="numeric"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        )}
      </Field>
      {cents !== null && (
        <p className="mkt-hint">
          That is <Money cents={cents} />
        </p>
      )}
      <Field label="Message (optional)">
        {(props) => <textarea {...props} name="message" rows={3} />}
      </Field>
      {errors.form && (
        <p role="alert" className="mkt-error">
          {errors.form}
        </p>
      )}
      <button type="submit" className="mkt-button mkt-button--primary" disabled={busy}>
        {busy ? 'Sending...' : 'Send bid'}
      </button>
    </form>
  );
}
