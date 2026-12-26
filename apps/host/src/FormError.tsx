import { useEffect, useRef } from 'react';

export interface Problem {
  message: string;
}

/** Takes the focus each time a new problem arrives, even one with the same text. */
export function FormError({ id, problem }: { id?: string; problem: Problem }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, [problem]);
  return (
    <p id={id} ref={ref} role="alert" tabIndex={-1} className="signin__error">
      {problem.message}
    </p>
  );
}
