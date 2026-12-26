import { getAuth } from '@seleto/auth';

/** The stored session may still be good, so it is retried rather than replaced by a sign-in. */
export function SessionUnavailable({ message }: { message: string }) {
  return (
    <main className="signin-page">
      <section className="signin" aria-labelledby="unavailable-title">
        <h1 id="unavailable-title">Could not restore your session</h1>
        <p role="alert">{message}</p>
        <button
          type="button"
          className="button button--primary"
          onClick={() => void getAuth().retry()}
        >
          Try again
        </button>{' '}
        <button type="button" className="button" onClick={() => void getAuth().signOut()}>
          Sign out
        </button>
      </section>
    </main>
  );
}
