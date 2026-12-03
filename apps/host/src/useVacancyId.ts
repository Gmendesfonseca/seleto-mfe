import { getAuth } from '@seleto/auth';
import { useEffect, useState } from 'react';
import { config } from './config';

interface VacancyList {
  data?: { id: string }[];
  items?: { id: string }[];
}

/** The vacancy the sidebar opens: the configured one, else the first the API lists for this user. */
export function useVacancyId(): string | null {
  const [found, setFound] = useState<string | null>(null);
  const needsLookup = !config.vacancyId && !config.useFixtures;

  useEffect(() => {
    if (!needsLookup) return;
    const controller = new AbortController();
    getAuth()
      .authFetch(`${config.apiUrl.replace(/\/+$/, '')}/vacancies`, { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: VacancyList | { id: string }[] | null) => {
        const list = Array.isArray(body) ? body : (body?.data ?? body?.items ?? []);
        setFound(list[0]?.id ?? null);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [needsLookup]);

  if (config.vacancyId) return config.vacancyId;
  return config.useFixtures ? 'demo' : found;
}
