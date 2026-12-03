import { useEffect, useRef, useState } from 'react';

/** After a failed submit, moves focus to the first field marked invalid once it has rendered. */
export function useFocusInvalid() {
  const formRef = useRef<HTMLFormElement>(null);
  const [requests, setRequests] = useState(0);
  useEffect(() => {
    if (requests > 0) formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [requests]);
  return { formRef, focusFirstInvalid: () => setRequests((n) => n + 1) };
}
