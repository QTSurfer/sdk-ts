import { TaskCancelledError } from 'cockatiel';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QTSError } from '../../src/errors';
import {
  RATE_LIMIT_INITIAL_WAIT_MS,
  RATE_LIMIT_MAX_WAIT_MS,
  normalizeStatus,
  pollRequest,
  rateLimitWaitMs,
  retryAfterMs,
  type StageContext,
} from '../../src/internal/polling';

describe('normalizeStatus', () => {
  it('ends a poll only on a terminal status', () => {
    expect(normalizeStatus('Completed')).toBe('completed');
    expect(normalizeStatus('completed')).toBe('completed');
    expect(normalizeStatus('Failed')).toBe('failed');
    expect(normalizeStatus('Aborted')).toBe('aborted');
    expect(normalizeStatus('CANCELLED')).toBe('aborted');
    expect(normalizeStatus('canceled')).toBe('aborted');
  });

  it('keeps polling on everything else, including a missing status', () => {
    // The API answers 202 with an empty body when a job is known but its result is not readable
    // yet. Absent must mean "ask again", never "finished with no data".
    expect(normalizeStatus(undefined)).toBe('in-progress');
    expect(normalizeStatus(null)).toBe('in-progress');
    expect(normalizeStatus('New')).toBe('in-progress');
    expect(normalizeStatus('Started')).toBe('in-progress');
    expect(normalizeStatus('queued')).toBe('in-progress');
    expect(normalizeStatus('RUNNING')).toBe('in-progress');
  });

  it('treats PARTIAL as terminal without reaching the prepare or execute paths', () => {
    // A sweep that lost a shard is finished and its rows are readable, so polling on would never
    // stop. `PARTIAL` exists only on the two sweep schemas — it is not one of `JobState`'s
    // statuses (New | Started | Completed | Aborted | Failed), which is what prepare and execute
    // report — so folding it into `completed` here cannot change either of those loops.
    expect(normalizeStatus('PARTIAL')).toBe('completed');
    expect(normalizeStatus('partial')).toBe('completed');
    // Every `JobState` status keeps the mapping it had before `partial` was added.
    expect(['New', 'Started', 'Completed', 'Aborted', 'Failed'].map(normalizeStatus)).toEqual([
      'in-progress',
      'in-progress',
      'completed',
      'aborted',
      'failed',
    ]);
  });
});

describe('retryAfterMs', () => {
  it('reads whole seconds', () => {
    expect(retryAfterMs('1')).toBe(1_000);
    expect(retryAfterMs('120')).toBe(120_000);
    expect(retryAfterMs(' 7 ')).toBe(7_000);
    expect(retryAfterMs('1.5')).toBe(1_500);
  });

  it('reads an HTTP date relative to now', () => {
    const now = Date.parse('2026-12-19T10:00:00Z');
    expect(retryAfterMs('Sat, 19 Dec 2026 10:00:30 GMT', now)).toBe(30_000);
  });

  it('reads nothing from a missing, empty, unreadable or already-satisfied value', () => {
    const now = Date.parse('2026-12-19T10:00:00Z');
    expect(retryAfterMs(undefined)).toBeUndefined();
    expect(retryAfterMs('')).toBeUndefined();
    expect(retryAfterMs('soon')).toBeUndefined();
    expect(retryAfterMs('-5')).toBeUndefined();
    expect(retryAfterMs('0')).toBeUndefined();
    expect(retryAfterMs('Sat, 19 Dec 2026 09:59:00 GMT', now)).toBeUndefined();
  });
});

describe('rateLimitWaitMs', () => {
  it('doubles from 1 s up to the 30 s cap when the server names no delay', () => {
    const waits = [0, 1, 2, 3, 4, 5, 6, 40].map((attempt) => rateLimitWaitMs(undefined, attempt));
    expect(waits).toEqual([1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000, 30_000]);
    expect(RATE_LIMIT_INITIAL_WAIT_MS).toBe(1_000);
    expect(RATE_LIMIT_MAX_WAIT_MS).toBe(30_000);
  });

  it('takes the server delay as given, past the cap of its own', () => {
    expect(rateLimitWaitMs('90', 0)).toBe(90_000);
    expect(rateLimitWaitMs('5', 4)).toBe(5_000);
  });

  it('never asks a timer for more than it can take', () => {
    expect(rateLimitWaitMs('99999999999', 0)).toBe(2_147_483_647);
  });

  it('falls back to its own delay for a Retry-After that asks for none', () => {
    expect(rateLimitWaitMs('0', 2)).toBe(4_000);
    expect(rateLimitWaitMs('nonsense', 1)).toBe(2_000);
  });
});

describe('pollRequest', () => {
  afterEach(() => vi.useRealTimers());

  type Result = { data?: unknown; error?: unknown; response?: Response };
  const newCall = () => vi.fn<() => Promise<Result>>();

  const fail = (cause: unknown, status?: number, retryAfter?: string) =>
    new QTSError('request failed', cause, status, retryAfter);

  const response = (status: number, retryAfter?: string) =>
    new Response(null, { status, headers: retryAfter === undefined ? {} : { 'Retry-After': retryAfter } });

  const stage = (signal: AbortSignal, left?: () => number | undefined): StageContext => ({
    signal,
    remainingMs: left ?? (() => undefined),
  });

  it('returns a successful response without waiting', async () => {
    const call = newCall().mockResolvedValue({ data: { a: 1 }, error: undefined, response: response(200) });
    const res = await pollRequest(stage(new AbortController().signal), call, fail);
    expect(res.data).toEqual({ a: 1 });
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('retries a 429 on the schedule 1 s, 2 s, 4 s, counted over consecutive 429s', async () => {
    vi.useFakeTimers();
    const limited = { data: undefined, error: 'busy', response: response(429) };
    const call = newCall()
      .mockResolvedValueOnce(limited)
      .mockResolvedValueOnce(limited)
      .mockResolvedValueOnce(limited)
      .mockResolvedValue({ data: 'done', error: undefined, response: response(200) });

    const promise = pollRequest(stage(new AbortController().signal), call, fail);
    await vi.advanceTimersByTimeAsync(999);
    expect(call).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(call).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(call).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(3_999);
    expect(call).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1);
    expect((await promise).data).toBe('done');
    expect(call).toHaveBeenCalledTimes(4);
  });

  it('starts the schedule again for the next call', async () => {
    vi.useFakeTimers();
    const limited = { data: undefined, error: 'busy', response: response(429) };
    const done = { data: 'done', error: undefined, response: response(200) };
    const signal = new AbortController().signal;

    const first = pollRequest(stage(signal), newCall().mockResolvedValueOnce(limited).mockResolvedValueOnce(limited).mockResolvedValue(done), fail);
    await vi.advanceTimersByTimeAsync(3_000);
    await first;

    const call = newCall().mockResolvedValueOnce(limited).mockResolvedValue(done);
    const second = pollRequest(stage(signal), call, fail);
    await vi.advanceTimersByTimeAsync(1_000);
    await second;
    expect(call).toHaveBeenCalledTimes(2);
  });

  it('recognises a 429 by its status when the body is empty or not JSON', async () => {
    vi.useFakeTimers();
    for (const error of [undefined, '', {}, '<html>Too Many Requests</html>']) {
      const call = newCall()
        .mockResolvedValueOnce({ data: undefined, error, response: response(429) })
        .mockResolvedValue({ data: 'done', error: undefined, response: response(200) });
      const promise = pollRequest(stage(new AbortController().signal), call, fail);
      await vi.advanceTimersByTimeAsync(1_000);
      expect((await promise).data).toBe('done');
      expect(call).toHaveBeenCalledTimes(2);
    }
  });

  it('tolerates a response that carries no headers at all', async () => {
    vi.useFakeTimers();
    const call = newCall()
      .mockResolvedValueOnce({ data: undefined, error: {}, response: { status: 429 } as Response })
      .mockResolvedValue({ data: 'done', error: undefined, response: { status: 200 } as Response });
    const promise = pollRequest(stage(new AbortController().signal), call, fail);
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await promise).data).toBe('done');
  });

  it('honors Retry-After over its own schedule', async () => {
    vi.useFakeTimers();
    const call = newCall()
      .mockResolvedValueOnce({ data: undefined, error: 'busy', response: response(429, '10') })
      .mockResolvedValue({ data: 'done', error: undefined, response: response(200) });
    const promise = pollRequest(stage(new AbortController().signal), call, fail);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(call).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect((await promise).data).toBe('done');
  });

  it('rejects with TaskCancelledError and leaves no timer when the signal aborts during the wait', async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const call = newCall().mockResolvedValue({ data: undefined, error: 'busy', response: response(429, '60') });
    const promise = pollRequest(stage(controller.signal), call, fail);
    const settled = expect(promise).rejects.toBeInstanceOf(TaskCancelledError);

    await vi.advanceTimersByTimeAsync(100);
    controller.abort();
    await settled;
    expect(call).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not start a wait when its signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const call = newCall().mockResolvedValue({ data: undefined, error: 'busy', response: response(429, '1') });
    await expect(pollRequest(stage(controller.signal), call, fail)).rejects.toBeInstanceOf(TaskCancelledError);
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('throws the 429 with Retry-After when the wait would end past the stage deadline', async () => {
    const call = newCall().mockResolvedValue({ data: undefined, error: { code: 429 }, response: response(429, '60') });
    await expect(
      pollRequest(stage(new AbortController().signal, () => 30_000), call, fail),
    ).rejects.toMatchObject({ status: 429, retryAfter: '60', cause: { code: 429 } });
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('throws a 429 without Retry-After as it came when its own wait no longer fits', async () => {
    const call = newCall().mockResolvedValue({ data: undefined, error: '<html>busy</html>', response: response(429) });
    await expect(
      pollRequest(stage(new AbortController().signal, () => 1_000), call, fail),
    ).rejects.toMatchObject({ status: 429, retryAfter: undefined });
  });

  it('waits when the wait is shorter than what is left of the stage', async () => {
    vi.useFakeTimers();
    const call = newCall()
      .mockResolvedValueOnce({ data: undefined, error: 'busy', response: response(429, '5') })
      .mockResolvedValue({ data: 'done', error: undefined, response: response(200) });
    const promise = pollRequest(stage(new AbortController().signal, () => 5_001), call, fail);
    await vi.advanceTimersByTimeAsync(5_000);
    expect((await promise).data).toBe('done');
  });

  it('throws any other error status at once, with its Retry-After', async () => {
    const call = newCall().mockResolvedValue({ data: undefined, error: { code: 503 }, response: response(503, '12') });
    await expect(pollRequest(stage(new AbortController().signal), call, fail)).rejects.toMatchObject({
      status: 503,
      retryAfter: '12',
    });
    expect(call).toHaveBeenCalledTimes(1);
  });
});
