import {
  cancelBacktest,
  executeBacktest,
  getBacktestResult,
  listBacktests,
  type BacktestList,
  type ListBacktestsData,
  type EquityCurveOptions,
  type PrepareRequest,
  type ResultMap,
  type SweepBaseConfig,
  type AttachContext,
  type LateAttachOffset,
  type LateAttachDuration,
} from '@qtsurfer/api-client';
import { QTSCanceledError, QTSError, QTSExecutionError } from '../errors';
import { continuationQuery } from '../internal/continuation';
import { requestFailed } from '../internal/requestError';
import {
  buildStagePolicy,
  normalizeStatus,
  pollRequest,
  runStage,
  type StagePolicy,
} from '../internal/polling';
import {
  compileStrategySource,
  prepareDataset,
  validatePrepareTarget,
  type PreparedDataset,
} from '../internal/preparation';

/**
 * ```ts
 * const request: BacktestRequest = {
 *   strategy: source,
 *   exchangeId: 'binance',
 *   instrument: 'BTC/USDT',
 *   from: '2026-01-01T00:00:00Z',
 *   to: '2026-02-01T00:00:00Z',
 * };
 * ```
 *
 * Backtest against a dataset you uploaded instead of an exchange instrument by
 * replacing `instrument` with `datasetId` (and `exchangeId: 'user'`):
 *
 * ```ts
 * const request: BacktestRequest = {
 *   strategy: source,
 *   exchangeId: 'user',
 *   datasetId: 'ds_123',
 *   from: '2026-01-01T00:00:00Z',
 *   to: '2026-02-01T00:00:00Z',
 * };
 * ```
 */
export interface BacktestRequest {
  /** Strategy source code (Java) */
  strategy: string;
  /** Exchange id, e.g. `binance`, or the reserved value `user` when backtesting against `datasetId`. */
  exchangeId: string;
  /** Data source to execute. Defaults to `ticker`; use `kline` for a candle dataset. */
  type?: 'ticker' | 'kline';
  /** Instrument symbol, e.g. `BTC/USDT`. Exactly one of `instrument`/`datasetId` is required. */
  instrument?: string;
  /**
   * Id of a dataset you uploaded, in place of `instrument`. Exactly one of
   * `instrument`/`datasetId` is required. Pairs with `exchangeId: 'user'`.
   */
  datasetId?: string;
  /** Optional specific version of `datasetId`; omit to use its current version. Requires `datasetId`. */
  datasetVersionId?: string;
  /** Date range start (ISO-8601, ISO DATE or BASIC ISO DATE) */
  from: string;
  /** Date range end (same formats as `from`) */
  to: string;
  /**
   * Bar width the data is prepared at, such as `'1m'` or `'1h'`. Omit it to take the platform
   * default: on a managed exchange, the finest cadence your plan includes; on a dataset you
   * uploaded, the dataset version's own cadence. The ones a managed exchange offers are `1s`,
   * `5s`, `1m`, `3m`, `5m`, `15m`, `30m`, `1h`, `2h`, `4h`, `8h`, `12h`, `1d`, `1w` and `1q`;
   * a dataset also takes any exact multiple of its own cadence, even outside that list.
   *
   * A cadence your plan does not include is refused with `402`, as {@link QTSPreparationError}
   * with `retryable: false`; the platform does not substitute another. A cadence that is finer
   * than the data, or not an exact multiple of it, is `400`. Read the cadence that was in force
   * from `cadence` on the {@link BacktestResult} or from `onProgress`, not from this field.
   *
   * It is part of what is prepared, so the same range at another cadence is another run.
   */
  cadence?: NonNullable<PrepareRequest['cadence']>;
  /** Attach after a duration from the first data point or at an ISO-8601 date-time. */
  offset?: LateAttachOffset;
  /** Additional delay before attaching, default `0s`. */
  attachDelay?: LateAttachDuration;
  /**
   * Text the strategy reads in `onAttach`, as it reads a notice's `data` in a live run: a flat
   * map of strings, numbers, or booleans, answered by `getData`, `hasData`, `getDataCount` and `getDataKey`
   * (`$context` in QTScript). Without it they answer `""`, `false` and `0`. It is part of the
   * job: the same request with another `attachContext` is another execution, and a request
   * without it keeps the id it had. `{}` is the same as leaving it out.
   *
   * Up to 32 entries; each case-sensitive key starts with a letter and is made of letters,
   * digits and `_`, with parts separated by `.` (`risk.score`), up to 64 characters; string values
   * contain 1 to 256 characters without control characters. Numeric and boolean values are
   * read and returned as text. The platform returns `400` when keys differ only in case or
   * a value is outside these limits. The normalized map is echoed on the result.
   */
  attachContext?: AttachContext;
  /** When true, the platform stores the signals the strategy emits, for download after the run. */
  storeSignals?: boolean;
  /** Optional server-side transform for the returned equity curve. */
  equityCurve?: EquityCurveOptions;
  /** Capital, fee, position-size, and execution emulator overrides for this execution. */
  baseConfig?: SweepBaseConfig;
  /**
   * Strategy-property values for this execution. Keys are declared property names;
   * values are scalars only. Omit the field to use the strategy defaults.
   */
  params?: Record<string, number | string | boolean>;
}

/**
 * Resolved value of the backtest workflow (see {@link QTSurfer.backtest}).
 * api-client's `ResultMap` — always includes core fields
 * (`hostName`, `iops`, `instrument`); yield metrics (`pnlTotal`,
 * `totalTrades`, `equityCurve`, etc.) are only present once the strategy
 * has emitted at least one trade — plus the `cadence` the data was prepared at.
 */
export type BacktestResult = ResultMap & {
  /**
   * The cadence the run read, as the platform reported it when it accepted the prepare: the one
   * set on {@link BacktestRequest.cadence}, or the default it applied when none was set. This
   * is the effective value; a request that named none gets whatever its plan or dataset
   * dictates, so read it here rather than assuming.
   *
   * Added by the SDK from the prepare stage; the platform's own result does not carry it.
   */
  cadence: string;
};

/** The three sequential stages {@link QTSurfer.backtest} moves through, in order. */
export type BacktestStage = 'compiling' | 'preparing' | 'executing';

export interface BacktestProgress {
  stage: BacktestStage;
  /** 0-100 when size is known. Undefined during stage start. */
  percent?: number;
  /**
   * Fraction (0-1) of the requested prepare window that actually holds data,
   * reported by the backend once preparation completes. Present only on the
   * final `preparing` event.
   */
  coverageRatio?: number;
  /**
   * The cadence the data was prepared at, as the platform reported it: the one requested, or
   * the default it applied. Present only on the final `preparing` event, and the same value as
   * `cadence` on the {@link BacktestResult}.
   */
  cadence?: string;
}

export interface BacktestOptions {
  /** Abort the workflow. Cancels the current poll and calls `cancelBacktest` server-side if execution has started. */
  signal?: AbortSignal;
  /** Called on stage transitions and after each poll with updated progress. */
  onProgress?: (p: BacktestProgress) => void;
  /** Initial interval between polls. Default 500ms, backed off up to `maxPollIntervalMs`. */
  pollIntervalMs?: number;
  /** Upper bound for exponential backoff. Default 5000ms. */
  maxPollIntervalMs?: number;
  /** Per-stage timeout. Default none. */
  timeoutMs?: number;
}

/** Initial interval between polls of a single backtest. */
const DEFAULT_POLL_INTERVAL_MS = 500;
/** Backoff ceiling for a single backtest. */
const DEFAULT_MAX_POLL_INTERVAL_MS = 5000;

export async function backtest(
  req: BacktestRequest,
  opts: BacktestOptions = {},
): Promise<BacktestResult> {
  validatePrepareTarget('backtest', req);
  const policy = buildStagePolicy(opts, DEFAULT_POLL_INTERVAL_MS, DEFAULT_MAX_POLL_INTERVAL_MS);

  // 1. Compile strategy (single synchronous request)
  opts.onProgress?.({ stage: 'compiling' });
  const strategyId = await compileStrategySource(req.strategy, opts.signal);

  // 2. Prepare data
  opts.onProgress?.({ stage: 'preparing' });
  const prepared = await prepareData(req, policy, opts);

  // 3. Execute
  opts.onProgress?.({ stage: 'executing' });
  const result = await executeStrategy(req, prepared.jobId, strategyId, policy, opts);
  // A new object rather than a field written onto the platform's result: the cadence belongs
  // to the prepare, not to what the engine reported.
  return { ...result, cadence: prepared.cadence };
}

/** Filters for the newest-first history of backtests, sweeps, and sweep groups. */
export type BacktestHistoryQuery = NonNullable<ListBacktestsData['query']>;

/** List your submitted jobs whose results are still available. */
export async function getBacktests(query?: BacktestHistoryQuery): Promise<BacktestList> {
  const { data, error, response } = await listBacktests({ query });
  if (error || response?.ok === false) throw requestFailed('backtest history call', error, response);
  if (!data) throw new QTSError('Empty backtest history response');
  return data;
}

/** Continue the history using the cursor and filters supplied in the previous page. */
export async function getNextBacktests(page: BacktestList): Promise<BacktestList | undefined> {
  const query = continuationQuery<BacktestHistoryQuery>(page, ['limit']);
  return query ? getBacktests(query) : undefined;
}

function prepareData(
  req: BacktestRequest,
  policy: StagePolicy,
  opts: BacktestOptions,
): Promise<PreparedDataset> {
  return prepareDataset(
    {
      exchangeId: req.exchangeId,
      type: req.type ?? 'ticker',
      ...(req.instrument !== undefined ? { instrument: req.instrument } : {}),
      ...(req.datasetId !== undefined ? { datasetId: req.datasetId } : {}),
      ...(req.datasetVersionId !== undefined ? { datasetVersionId: req.datasetVersionId } : {}),
      from: req.from,
      to: req.to,
      ...(req.cadence !== undefined ? { cadence: req.cadence } : {}),
    },
    policy,
    {
      ...(opts.signal ? { signal: opts.signal } : {}),
      ...(opts.timeoutMs !== undefined ? { timeoutMs: opts.timeoutMs } : {}),
      onPercent: (percent) => opts.onProgress?.({ stage: 'preparing', percent }),
      // Surface the backend's coverage ratio for the prepared window (spec 0.98.0) on the
      // final preparing event, so callers can react to a partially-covered range, together
      // with the cadence the platform prepared it at.
      onPrepared: (state, cadence) =>
        opts.onProgress?.({
          stage: 'preparing',
          percent: 100,
          coverageRatio: state.coverageRatio,
          cadence,
        }),
    },
  );
}

async function executeStrategy(
  req: BacktestRequest,
  prepareJobId: string,
  strategyId: string,
  policy: StagePolicy,
  opts: BacktestOptions,
): Promise<ResultMap> {
  const { data, error, response } = await executeBacktest({
    path: { exchangeId: req.exchangeId, type: req.type ?? 'ticker' },
    body: {
      prepareJobId,
      strategyId,
      ...(req.offset !== undefined ? { offset: req.offset } : {}),
      ...(req.attachDelay !== undefined ? { attachDelay: req.attachDelay } : {}),
      ...(req.attachContext !== undefined ? { attachContext: req.attachContext } : {}),
      ...(req.storeSignals !== undefined ? { storeSignals: req.storeSignals } : {}),
      ...(req.equityCurve !== undefined ? { equityCurve: req.equityCurve } : {}),
      ...(req.baseConfig !== undefined ? { baseConfig: req.baseConfig } : {}),
      ...(req.params !== undefined ? { params: req.params } : {}),
    },
    ...(opts.signal ? { signal: opts.signal } : {}),
  });
  if (error) throw new QTSExecutionError('Execute submission failed', error, response?.status, response?.headers?.get('Retry-After') ?? undefined);
  if (!data?.jobId) throw new QTSExecutionError('Missing jobId in execute response');

  const executeJobId = data.jobId;

  try {
    const finalResult = await runStage(
      policy,
      async (stage) => {
        const res = await pollRequest(
          stage,
          () =>
            getBacktestResult({
              path: { exchangeId: req.exchangeId, type: req.type ?? 'ticker', jobId: executeJobId },
              signal: stage.signal,
            }),
          (cause, status, retryAfter) =>
            new QTSExecutionError('Execution result request failed', cause, status, retryAfter),
        );
        if (!res.data) throw new QTSExecutionError('Empty execution result response');
        // A 202 carries an empty body: no `state`, so the spread yields an undefined status and
        // the retry predicate keeps polling. That is the intended handling, not a coincidence —
        // see normalizeStatus. Do not "fix" this into a throw or an early return of the result.
        return { ...res.data.state, __result: res.data.results };
      },
      {
        ...(opts.signal ? { signal: opts.signal } : {}),
        ...(opts.timeoutMs !== undefined ? { timeoutMs: opts.timeoutMs } : {}),
        onEachAttempt: (r) => {
          if (r.size > 0) {
            opts.onProgress?.({ stage: 'executing', percent: (r.completed / r.size) * 100 });
          }
        },
      },
    );

    const execNorm = normalizeStatus(finalResult.status);
    if (execNorm === 'failed') {
      throw new QTSExecutionError(finalResult.statusDetail ?? 'Execution failed', finalResult);
    }
    if (execNorm === 'aborted') {
      throw new QTSCanceledError('Execution aborted');
    }
    return finalResult.__result;
  } catch (err) {
    if (err instanceof QTSCanceledError) {
      await cancelBacktest({
        path: { exchangeId: req.exchangeId, type: req.type ?? 'ticker', jobId: executeJobId },
      }).catch(() => undefined);
    }
    throw err;
  }
}
