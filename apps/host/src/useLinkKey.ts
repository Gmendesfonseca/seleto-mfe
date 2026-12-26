import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

/**
 * Keeps the secret of a mailed link in memory only, and rewrites the address and the history entry
 * to `cleanPath` right away.
 */
export function useLinkKey(linkKey: string, cleanPath: string): string {
  const navigate = useNavigate();
  const [secret] = useState(linkKey);

  // Not a layout effect: that would run before the router listens to the history, and the rewrite
  // would be missed.
  useEffect(() => {
    if (linkKey) navigate(cleanPath, { replace: true });
  }, [linkKey, cleanPath, navigate]);

  return secret;
}
