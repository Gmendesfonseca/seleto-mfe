import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pollUntil } from './polling';

describe('pollUntil', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('settles as soon as the check passes', async () => {
    const check = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const result = pollUntil(check, { initialDelayMs: 500 });
    await vi.advanceTimersByTimeAsync(500);
    expect(await result).toBe('settled');
    expect(check).toHaveBeenCalledTimes(2);
  });

  it('gives up after the timeout, backing off between attempts', async () => {
    const times: number[] = [];
    const start = Date.now();
    const check = vi.fn(async () => {
      times.push(Date.now() - start);
      return false;
    });

    const result = pollUntil(check, {
      timeoutMs: 30_000,
      initialDelayMs: 500,
      factor: 2,
      maxDelayMs: 4_000,
    });
    await vi.advanceTimersByTimeAsync(31_000);

    expect(await result).toBe('timeout');
    expect(times.slice(0, 5)).toEqual([0, 500, 1500, 3500, 7500]);
    const gaps = times.slice(1).map((t, i) => t - times[i]!);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(4_000);
    expect(times.at(-1)).toBeLessThanOrEqual(30_000);
    expect(check.mock.calls.length).toBeLessThan(15);
  });

  it('stops when aborted', async () => {
    const controller = new AbortController();
    const check = vi.fn().mockResolvedValue(false);
    const result = pollUntil(check, { signal: controller.signal });
    await vi.advanceTimersByTimeAsync(100);
    controller.abort();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await result).toBe('aborted');
    expect(check).toHaveBeenCalledTimes(1);
  });
});
