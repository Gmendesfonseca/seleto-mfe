export interface PollOptions {
  timeoutMs: number;
  initialDelayMs: number;
  factor: number;
  maxDelayMs: number;
  signal?: AbortSignal;
}

/** About 30 seconds in total, checking at 0.5s, 0.8s, 1.3s ... up to every 4s. */
export const DEFAULT_POLL: PollOptions = {
  timeoutMs: 30_000,
  initialDelayMs: 500,
  factor: 1.6,
  maxDelayMs: 4_000,
};

export type PollResult = 'settled' | 'timeout' | 'aborted';

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    }
    signal?.addEventListener('abort', done, { once: true });
  });
}

/** Runs `check` until it returns true, backing off between attempts, for a bounded time. */
export async function pollUntil(
  check: () => Promise<boolean>,
  options: Partial<PollOptions> = {},
): Promise<PollResult> {
  const { timeoutMs, initialDelayMs, factor, maxDelayMs, signal } = { ...DEFAULT_POLL, ...options };
  const deadline = Date.now() + timeoutMs;
  let delay = initialDelayMs;
  for (;;) {
    if (signal?.aborted) return 'aborted';
    if (await check()) return 'settled';
    const remaining = deadline - Date.now();
    if (remaining <= 0) return 'timeout';
    await wait(Math.min(delay, remaining), signal);
    delay = Math.min(delay * factor, maxDelayMs);
  }
}
