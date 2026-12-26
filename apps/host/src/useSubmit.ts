import { useRef, useState } from 'react';

/**
 * Runs one submission at a time. What the task throws becomes the problem to show, unless
 * `toProblem` turns it into something else.
 */
export function useSubmit<P>() {
  const [problem, setProblem] = useState<P | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);

  async function submit(task: () => Promise<void>, toProblem = (error: unknown) => error as P) {
    // A second submit can arrive before the disabled button is on screen.
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setProblem(null);
    try {
      await task();
    } catch (error) {
      setProblem(toProblem(error));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return { problem, setProblem, busy, submit };
}
