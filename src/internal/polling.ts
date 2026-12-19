import {
  ExponentialBackoff,
  TaskCancelledError,
  TimeoutStrategy,
  handleWhenResult,
  retry,
  timeout,
  wrap,
  type ICancellationContext,
  type IPolicy,
} from 'cockatiel';
import { QTSCanceledError, QTSTimeoutError, type QTSError } from '../errors';

/**
 * The stable form of a backend job/sweep status, so the rest of the SDK can
 * reason about it regardless of OpenAPI spec drift (the live API sometimes
 * returns lowercase values like `queued` / `completed` / `failed`).
 *
 * @internal
 */
export type NormalizedStatus = 'in-progress' | 'completed' | 'failed' | 'aborted';

/**
 * Normalize a raw status value.
 *
 * Only the terminal statuses end a poll loop. Everything else — including a
 * **missing** status — means "keep asking": the API answers `202` with an empty body when a
 * job is known but its result is not readable yet, and that response carries no state at all.
 * Mapping absent to in-progress is what makes a 202 continue the loop under its timeout
 * instead of being mistaken for a finished job with no data.
 *
 * @internal
 */
export function normalizeStatus(raw: unknown): NormalizedStatus {
  const value = typeof raw === 'string' ? raw.toLowerCase() : '';
  if (value === 'completed') return 'completed';
  // A sweep that finishes with at least one shard dead reports `partial`, and that is
  // terminal: the rows it did produce are readable and nothing more is coming, so treating it
  // as in-progress would poll a finished sweep forever. `PARTIAL` exists only on the two sweep
  // schemas (`ExecuteSweepResult.status` and `SweepSensitivity.status`) and is absent from
  // `JobState`, so mapping it here cannot reach the prepare or execute paths. It folds into
  // `completed` because this enum drives the poll loop — stop asking, hand the response back —
  // and the caller reads `partial` off the response itself, where the distinction survives.
  if (value === 'partial') return 'completed';
  if (value === 'failed') return 'failed';
  if (value === 'aborted' || value === 'cancelled' || value === 'canceled') {
    return 'aborted';
  }
  // new / started / queued / running / absent (202) / anything else → still running
  return 'in-progress';
}

/** The retry-with-backoff policy one workflow stage polls under. @internal */
export type StagePolicy = IPolicy<ICancellationContext, never>;

/** Poll tuning shared by every workflow's options object. @internal */
export interface PollTuning {
  pollIntervalMs?: number;
  maxPollIntervalMs?: number;
  timeoutMs?: number;
}

/**
 * Build the poll policy for a workflow's stages.
 *
 * The defaults are a per-workflow argument rather than a constant, because how
 * often it is worth asking depends on what is being watched: a single backtest
 * advances tick by tick, while a sweep's leaderboard changes on the timescale
 * of shards finishing.
 *
 * @param opts caller overrides
 * @param defaultPollMs initial interval when the caller sets none
 * @param defaultMaxPollMs backoff ceiling when the caller sets none
 *
 * @internal
 */
export function buildStagePolicy(
  opts: PollTuning,
  defaultPollMs: number,
  defaultMaxPollMs: number,
): StagePolicy {
  const retryPolicy = retry(
    handleWhenResult((r) => {
      const status = (r as { status?: unknown } | undefined)?.status;
      return normalizeStatus(status) === 'in-progress';
    }),
    {
      maxAttempts: Number.MAX_SAFE_INTEGER,
      backoff: new ExponentialBackoff({
        initialDelay: opts.pollIntervalMs ?? defaultPollMs,
        maxDelay: opts.maxPollIntervalMs ?? defaultMaxPollMs,
      }),
    },
  );

  return opts.timeoutMs
    ? wrap(timeout(opts.timeoutMs, TimeoutStrategy.Cooperative), retryPolicy)
    : retryPolicy;
}

/**
 * What a stage's fetch function is given on every attempt: the cancellation signal of the
 * attempt, and how much of the stage's `timeoutMs` is left.
 *
 * @internal
 */
export interface StageContext extends ICancellationContext {
  /**
   * Milliseconds left before the stage times out, or `undefined` when the stage has no
   * `timeoutMs`. Negative once the deadline has passed.
   */
  remainingMs(): number | undefined;
}

/** How one call to {@link runStage} is cancelled and reported. @internal */
export interface StageRun<T> {
  /**
   * Aborts the stage, surfacing as {@link QTSCanceledError}. Omit it to run a
   * stage the caller's signal must **not** interrupt.
   */
  signal?: AbortSignal;
  /** The stage's deadline, and the figure rendered in the timeout message. */
  timeoutMs?: number;
  /** Called with every attempt's result, terminal or not. */
  onEachAttempt?: (r: T) => void;
}

/**
 * Poll `fetchFn` under `policy` until its result stops normalizing to
 * `in-progress`, then return that result.
 *
 * @internal
 */
export async function runStage<T>(
  policy: StagePolicy,
  fetchFn: (ctx: StageContext) => Promise<T>,
  run: StageRun<T> = {},
): Promise<T> {
  // Same condition `buildStagePolicy` uses to decide whether the stage has a timeout at all.
  const budgetMs = run.timeoutMs ? run.timeoutMs : undefined;
  const startedAt = Date.now();
  const remainingMs = (): number | undefined =>
    budgetMs === undefined ? undefined : budgetMs - (Date.now() - startedAt);
  try {
    return await policy.execute(async (ctx) => {
      if (run.signal?.aborted) throw new QTSCanceledError('Workflow aborted');
      const result = await fetchFn({ signal: ctx.signal, remainingMs });
      run.onEachAttempt?.(result);
      if (run.signal?.aborted) throw new QTSCanceledError('Workflow aborted');
      return result;
    }, run.signal);
  } catch (err) {
    if (err instanceof QTSCanceledError) throw err;
    if (err instanceof TaskCancelledError) {
      if (run.signal?.aborted) throw new QTSCanceledError('Workflow aborted', err);
      throw new QTSTimeoutError(`Stage exceeded ${run.timeoutMs}ms`, err);
    }
    if (run.signal?.aborted) throw new QTSCanceledError('Workflow aborted', err);
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Rate limiting while polling
// ---------------------------------------------------------------------------

/** First wait after a `429` that names no delay. @internal */
export const RATE_LIMIT_INITIAL_WAIT_MS = 1_000;
/** Longest wait the SDK picks by itself after a `429`; a server's `Retry-After` is not capped by it. @internal */
export const RATE_LIMIT_MAX_WAIT_MS = 30_000;
/** The longest delay a timer takes; a longer one would fire at once. */
const MAX_TIMER_MS = 2_147_483_647;

/**
 * The delay a `Retry-After` header asks for, in milliseconds. The header carries either
 * seconds (whole, as the standard has it; a fraction is read too) or an HTTP date.
 * `undefined` when it is absent, unreadable, or asks for no wait at all (zero, or a date
 * already past) — in which case the caller picks its own delay rather than hammering a server
 * that has just said it is busy.
 *
 * @internal
 */
export function retryAfterMs(value: string | undefined, now: number = Date.now()): number | undefined {
  const text = value?.trim();
  if (!text) return undefined;
  const ms = /^\d+(?:\.\d+)?$/.test(text) ? Number(text) * 1000 : Date.parse(text) - now;
  return Number.isFinite(ms) && ms > 0 ? ms : undefined;
}

/**
 * How long to wait after the `attempt`th consecutive `429` of one poll (0 for the first): the
 * server's `Retry-After` when it sent a usable one, otherwise 1 s, 2 s, 4 s … up to 30 s.
 *
 * @internal
 */
export function rateLimitWaitMs(retryAfter: string | undefined, attempt: number): number {
  const asked = retryAfterMs(retryAfter);
  if (asked !== undefined) return Math.min(asked, MAX_TIMER_MS);
  return Math.min(RATE_LIMIT_INITIAL_WAIT_MS * 2 ** Math.min(attempt, 30), RATE_LIMIT_MAX_WAIT_MS);
}

/** Sleep for `ms`, or reject with a {@link TaskCancelledError} as soon as `signal` aborts. */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new TaskCancelledError());
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(new TaskCancelledError());
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/** The part of a generated api-client result that {@link pollRequest} reads. */
interface ApiResult {
  error?: unknown;
  response?: Response;
}

/**
 * One poll request. A `429` means the platform (or a proxy in front of it) is busy, not that
 * the job failed, so it is waited out and the same request is sent again; any other error
 * response is thrown as `fail` builds it.
 *
 * Every poll site goes through here, so they all treat a `429` the same way:
 *
 * - The wait is the server's `Retry-After` (seconds or an HTTP date) when it sends one, and
 *   otherwise 1 s, 2 s, 4 s … up to 30 s, counted over the consecutive `429`s of this call.
 * - It is cut short by the stage's own signal: the caller's `AbortSignal` for a stage that
 *   honors it, and always the stage's `timeoutMs`. Both surface through {@link runStage} as
 *   they do for any other poll.
 * - A wait that would end past the stage's `timeoutMs` is not started: the `429` is thrown
 *   with the server's `Retry-After` on it, since sleeping to the deadline would only turn a
 *   clear answer into a timeout.
 *
 * The `429` is recognised by its status alone. A proxy in front of the API can send one with
 * no `Retry-After` and a body that is not JSON, or no body at all.
 *
 * @param stage the context the stage's fetch function was given
 * @param call sends the request; called again after each `429`
 * @param fail builds the error to throw for an error response, given its payload, HTTP status
 *   and `Retry-After` value
 * @returns the first response that is neither a `429` nor an error
 *
 * @internal
 */
export async function pollRequest<R extends ApiResult>(
  stage: StageContext,
  call: () => Promise<R>,
  fail: (error: unknown, status: number | undefined, retryAfter: string | undefined) => QTSError,
): Promise<R> {
  for (let attempt = 0; ; attempt += 1) {
    const res = await call();
    const status = res.response?.status;
    const retryAfter = res.response?.headers?.get('Retry-After') ?? undefined;
    if (status !== 429) {
      if (res.error) throw fail(res.error, status, retryAfter);
      return res;
    }
    const waitMs = rateLimitWaitMs(retryAfter, attempt);
    const left = stage.remainingMs();
    if (left !== undefined && waitMs >= left) throw fail(res.error, status, retryAfter);
    await sleep(waitMs, stage.signal);
  }
}
