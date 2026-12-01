import { Socket } from 'phoenix';
import { useEffect, useMemo, useRef, useState } from 'react';

export type ConnectionState = 'connecting' | 'live' | 'offline';

interface StatusChangedPayload {
  vacancyId?: unknown;
  personId?: unknown;
  status?: unknown;
}

/** Reads `companyId` from the JWT payload. The signature is not checked here; the server does that. */
export function companyIdFromToken(token: string): string | null {
  const payload = token.split('.')[1];
  if (!payload) return null;
  try {
    const base64 = payload.replaceAll('-', '+').replaceAll('_', '/');
    const json = new TextDecoder().decode(
      Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')), (c) =>
        c.charCodeAt(0),
      ),
    );
    const { companyId } = JSON.parse(json) as { companyId?: unknown };
    return typeof companyId === 'string' && companyId !== '' ? companyId : null;
  } catch {
    return null;
  }
}

interface LiveStatusOptions {
  socketUrl?: string;
  token: string;
  vacancyId: string;
  useFixtures?: boolean;
  personIds: string[];
}

export function useLiveStatus({
  socketUrl,
  token,
  vacancyId,
  useFixtures,
  personIds,
}: LiveStatusOptions) {
  const enabled = Boolean(socketUrl) && !useFixtures;
  const companyId = useMemo(() => companyIdFromToken(token), [token]);
  const listed = useRef(new Set<string>());
  useEffect(() => {
    listed.current = new Set(personIds);
  }, [personIds]);

  // State only counts for the connection that produced it, so a new token or vacancy shows
  // "connecting" again without resetting state inside the effect.
  const connectionKey = JSON.stringify([socketUrl, token, vacancyId]);
  const [connected, setConnected] = useState<{ key: string; value: ConnectionState } | null>(null);
  const [statuses, setStatuses] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!enabled || !socketUrl || !companyId) return;
    const set = (value: ConnectionState) => setConnected({ key: connectionKey, value });

    const socket = new Socket(socketUrl, { params: { token } });
    socket.onOpen(() => set('connecting'));
    socket.onError(() => set('offline'));
    socket.onClose(() => set('offline'));

    const channel = socket.channel(`company:${companyId}`);
    channel.on('application_status_changed', (payload: StatusChangedPayload) => {
      const { vacancyId: eventVacancy, personId, status } = payload;
      if (eventVacancy !== vacancyId) return;
      if (typeof personId !== 'string' || typeof status !== 'string') return;
      if (!listed.current.has(personId)) return;
      setStatuses((current) => ({ ...current, [`${vacancyId}:${personId}`]: status }));
    });
    channel
      .join()
      .receive('ok', () => set('live'))
      .receive('error', () => set('offline'))
      .receive('timeout', () => set('offline'));
    channel.onError(() => set('offline'));

    socket.connect();
    return () => {
      channel.leave();
      socket.disconnect();
    };
  }, [enabled, socketUrl, token, companyId, vacancyId, connectionKey]);

  let connection: ConnectionState | null = null;
  if (enabled) {
    if (!companyId) connection = 'offline';
    else connection = connected?.key === connectionKey ? connected.value : 'connecting';
  }

  return {
    connection,
    statusFor: (personId: string): string | undefined => statuses[`${vacancyId}:${personId}`],
  };
}
