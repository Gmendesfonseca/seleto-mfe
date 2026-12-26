import { decodeClaims, getAuth, isExpired } from '@seleto/auth';
import { Socket } from 'phoenix';
import { useEffect, useMemo, useRef, useState } from 'react';

export type ConnectionState = 'connecting' | 'live' | 'offline';

interface StatusChangedPayload {
  vacancyId?: unknown;
  personId?: unknown;
  status?: unknown;
}

const RECONNECT_DELAYS_MS = [1000, 2000, 5000, 10_000, 30_000];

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
  const companyId = useMemo(() => decodeClaims(token)?.companyId ?? null, [token]);
  const listed = useRef(new Set<string>());
  useEffect(() => {
    listed.current = new Set(personIds);
  }, [personIds]);

  // The token is read at each connection attempt, so a renewal does not restart a working socket.
  const connectionKey = JSON.stringify([socketUrl, companyId, vacancyId]);
  const [connected, setConnected] = useState<{ key: string; value: ConnectionState } | null>(null);
  const [statuses, setStatuses] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!enabled || !socketUrl || !companyId) return;
    const set = (value: ConnectionState) => setConnected({ key: connectionKey, value });

    const auth = getAuth();
    const currentToken = () => auth.getState().session?.accessToken;
    let socket: Socket | null = null;
    let channel: ReturnType<Socket['channel']> | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    // One refresh per outage: cleared only when the channel is joined again.
    let refreshed = false;
    let abandoned: string | null = null;
    let disposed = false;

    function close() {
      const [oldSocket, oldChannel] = [socket, channel];
      socket = null;
      channel = null;
      oldChannel?.leave();
      oldSocket?.disconnect();
    }

    function open() {
      const used = currentToken();
      if (!used || disposed) return;
      let opened = false;
      const next = new Socket(socketUrl!, { params: { token: used } });
      socket = next;
      const whileCurrent = (run: () => void) => () => {
        if (socket === next) run();
      };
      next.onOpen(
        whileCurrent(() => {
          opened = true;
          set('connecting');
        }),
      );
      next.onError(whileCurrent(() => set('offline')));
      next.onClose(
        whileCurrent(() => {
          set('offline');
          void reconnect(used, opened);
        }),
      );

      channel = next.channel(`company:${companyId}`);
      channel.on('application_status_changed', (payload: StatusChangedPayload) => {
        const { vacancyId: eventVacancy, personId, status } = payload;
        if (eventVacancy !== vacancyId) return;
        if (typeof personId !== 'string' || typeof status !== 'string') return;
        if (!listed.current.has(personId)) return;
        setStatuses((current) => ({ ...current, [`${vacancyId}:${personId}`]: status }));
      });
      channel
        .join()
        .receive(
          'ok',
          whileCurrent(() => {
            attempts = 0;
            refreshed = false;
            set('live');
          }),
        )
        .receive('error', () => set('offline'))
        .receive('timeout', () => set('offline'));
      channel.onError(() => set('offline'));

      next.connect();
    }

    // The library retries with the params it was built with, so each attempt is a new socket.
    async function reconnect(used: string, opened: boolean) {
      close();
      const latest = currentToken();
      if (!latest) return;
      const replaced = latest !== used && !isExpired(latest);
      if (!replaced && (!opened || isExpired(latest))) {
        if (!refreshed) {
          refreshed = true;
          try {
            if (!(await auth.renewAccessToken(latest))) return;
          } catch {
            if (isExpired(latest)) {
              abandoned = latest;
              return;
            }
          }
        } else if (isExpired(latest)) {
          abandoned = latest;
          return;
        }
      }
      if (disposed) return;
      const delay = RECONNECT_DELAYS_MS[Math.min(attempts, RECONNECT_DELAYS_MS.length - 1)];
      attempts += 1;
      timer = setTimeout(open, delay);
    }

    const unsubscribe = auth.subscribe(() => {
      const latest = currentToken();
      if (!abandoned || !latest || latest === abandoned) return;
      abandoned = null;
      attempts = 0;
      open();
    });

    open();
    return () => {
      disposed = true;
      clearTimeout(timer);
      unsubscribe();
      close();
    };
  }, [enabled, socketUrl, companyId, vacancyId, connectionKey]);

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
