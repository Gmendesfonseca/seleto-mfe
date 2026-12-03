import { useState, type FormEvent } from 'react';
import { Field, Money } from './components';
import { ApiError, type FieldErrors } from './gateway';
import { useFocusInvalid } from './useFocusInvalid';
import { messageOf } from './useRequest';
import { parseCents } from './money';
import { useMarketplace } from './context';
import type { Gig } from './types';

type Errors = Partial<Record<'title' | 'description' | 'budget', string>> & { form?: string };

function serverErrors(fields: FieldErrors): Errors {
  const first = (name: string) => fields[name]?.[0];
  return {
    title: first('title') && `Title ${first('title')}`,
    description: first('description') && `Description ${first('description')}`,
    budget: first('budget_cents') && `Budget ${first('budget_cents')}`,
  };
}

export function GigForm({ onCreated }: { onCreated: (gig: Gig) => void }) {
  const { gateway } = useMarketplace();
  const [budget, setBudget] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const { formRef, focusFirstInvalid } = useFocusInvalid();
  const cents = parseCents(budget);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const title = String(data.get('title')).trim();
    const description = String(data.get('description')).trim();
    const next: Errors = {};
    if (!title) next.title = 'Enter a title';
    if (!description) next.description = 'Enter a description';
    if (cents === null) next.budget = 'Enter the budget in cents as a whole number above zero';
    setErrors(next);
    if (Object.keys(next).length > 0 || cents === null) {
      focusFirstInvalid();
      return;
    }

    setBusy(true);
    try {
      const gig = await gateway.createGig({ title, description, budgetCents: cents });
      formRef.current?.reset();
      setBudget('');
      onCreated(gig);
    } catch (error) {
      setErrors(
        error instanceof ApiError && error.status === 422
          ? serverErrors(error.fields)
          : { form: messageOf(error) },
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form ref={formRef} onSubmit={submit} noValidate className="mkt-form" aria-label="Post a gig">
      <h3>Post a gig</h3>
      <Field label="Title" error={errors.title}>
        {(props) => <input {...props} name="title" type="text" autoComplete="off" />}
      </Field>
      <Field label="Description" error={errors.description}>
        {(props) => <textarea {...props} name="description" rows={3} />}
      </Field>
      <Field
        label="Budget (cents, BRL)"
        error={errors.budget}
        hint={cents === null ? 'For example 150000 for R$ 1.500,00' : undefined}
      >
        {(props) => (
          <input
            {...props}
            name="budget"
            type="text"
            inputMode="numeric"
            value={budget}
            onChange={(e) => setBudget(e.target.value)}
          />
        )}
      </Field>
      {cents !== null && (
        <p className="mkt-hint">
          That is <Money cents={cents} />
        </p>
      )}
      {errors.form && (
        <p role="alert" className="mkt-error">
          {errors.form}
        </p>
      )}
      <button type="submit" className="mkt-button mkt-button--primary" disabled={busy}>
        {busy ? 'Posting...' : 'Post gig'}
      </button>
    </form>
  );
}
