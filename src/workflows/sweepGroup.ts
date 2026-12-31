import {
  cancelSweepGroup as apiCancelSweepGroup,
  executeSweepGroup,
  getSweepGroupResult as apiGetSweepGroupResult,
  validateSweepGroup as apiValidateSweepGroup,
  type CancelSweepGroupResponse,
  type EquityCurveRequest,
  type ExecuteSweepGroupAccepted,
  type ExecuteSweepGroupRequest,
  type ExecuteSweepGroupResult,
  type GetSweepGroupResultData,
  type LateAttachDuration,
  type LateAttachOffset,
  type SweepBaseConfig,
  type SweepGroupValidation,
  type SweepGroupCell as ApiSweepGroupCell,
  type SweepGroupDataset as ApiSweepGroupDataset,
  type SweepGroupVector as ApiSweepGroupVector,
} from '@qtsurfer/api-client';
import { QTSCanceledError, QTSError, QTSExecutionError } from '../errors';
import {
  buildStagePolicy,
  normalizeStatus,
  pollRequest,
  runStage,
  type StagePolicy,
} from '../internal/polling';
import { compileStrategySource } from '../internal/preparation';
import { requestFailed } from '../internal/requestError';
import {
  buildSweepSpec,
  validateGrid,
  type ParamAxis,
  type SweepObjective,
  type SweepSampler,
} from './sweep';

// ---------------------------------------------------------------------------
// Vocabulary
// ---------------------------------------------------------------------------

/**
 * Comma-separated leaderboard metrics, most important first. The metrics are `winRate`,
 * `profitRatio`, and `totalPnlPct` (also named `total`), each descending. Metrics left out
 * break ties in that order. A metric cannot repeat. The group defaults to `winRate`.
 */
export type SweepGroupRank = NonNullable<NonNullable<GetSweepGroupResultData['query']>['rank']>;

/**
 * Sweep-group lifecycle as observed by the SDK, readable off {@link SweepGroup.state}.
 *
 * - `'executing'` — submitted and being polled.
 * - `'completed'` — finished. The platform's own status may still be `'PARTIAL'`.
 * - `'failed'` — the poll itself failed: transport, HTTP, or a stage timeout.
 * - `'canceled'` — the group was cancelled and the platform reported it.
 */
export type SweepGroupState = 'executing' | 'completed' | 'failed' | 'canceled';

// ---------------------------------------------------------------------------
// Platform models, re-exported so callers never have to reach for api-client
// ---------------------------------------------------------------------------

/**
 * What the platform answered when it accepted the group, exactly as it sent it — see
 * {@link SweepGroup.accepted}.
 */
export type SweepGroupAccepted = ExecuteSweepGroupAccepted;

/**
 * A sweep group snapshot: status, progress, the frozen datasets and one leaderboard entry per
 * parameter vector. Resolved by {@link SweepGroup.result}, which is also where the semantics of
 * every field are documented.
 */
export type SweepGroupResult = ExecuteSweepGroupResult;

/**
 * One dataset of a group, as it was frozen when the group was submitted: the version it reads
 * and its span are those of that moment, whatever happens to the dataset afterwards. Its own
 * ordinary sweep is `sweepId` under `requestId`. `status` and `failReason`, the state of that
 * sweep, are present when the group is read and absent from the answer to the submit.
 */
export type SweepGroupDataset = ApiSweepGroupDataset;

/**
 * One parameter vector scored across the datasets that have a result for it. `gridIx` is its
 * position in the grid, which is the `runIx` of its row in each dataset’s sweep, or
 * `vectorIx` for a group with offsets. Such a group scores each dataset and offset together.
 *
 * `winRate` is the share of datasets where the vector gained, not the share of one run's
 * trades that won. `winRate` is **absent when `entries` is `0`**, and `profitRatio` is absent
 * when `entries` is `0` and when no entry lost (which ranks as the best); no field is ever
 * `null`, so read them as optional and use `entries` to tell the two cases apart.
 */
export type SweepGroupVector = ApiSweepGroupVector;

/**
 * What one vector did on one dataset and, for a group with offsets, at one offset.
 * `entered` is `true` when the run did not abort and closed
 * at least one trade, the rule `entries` of the vector counts by; with `entered: false` the
 * cell's `pnlPct` and `pnl` are not a gain or a loss of the vector. `pnl` is in the currency of
 * the dataset's instrument and is never added across datasets; `pnlPct` is.
 */
export type SweepGroupCell = ApiSweepGroupCell;

/**
 * How far a group is: the datasets whose sweep has ended, however it ended, out of all of them,
 * and the runs finished out of the runs of the whole group (grid size × datasets × offsets).
 */
export type SweepGroupProgress = ExecuteSweepGroupResult['progress'];

/** One dataset whose sweep did not complete, as listed in `failed` on a `PARTIAL` group. */
export type SweepGroupFailure = NonNullable<ExecuteSweepGroupResult['failed']>[number];

/** The platform's acknowledgement of a cancellation request: `{ status: 'cancelling', groupId }`. */
export type SweepGroupCancellation = CancelSweepGroupResponse;

// ---------------------------------------------------------------------------
// Request, options, progress
// ---------------------------------------------------------------------------

/**
 * One parameter grid run over several of your datasets, ranked across all of them.
 *
 * Name the datasets in **exactly one** of two ways: `collectionId` (optionally with
 * `excludeDatasetIds`), or `datasetIds`. There is no `instrument`, `from` or `to`: nothing is
 * prepared by the caller, and every dataset runs over the whole span of its current version.
 *
 * ```ts
 * const request: SweepGroupRequest = {
 *   strategy: source,
 *   collectionId: 'dc_3f9a1c2e7b0d4a5f',
 *   excludeDatasetIds: ['ds_c41d07ab9e5f2638'],
 *   params: {
 *     rsiPeriod: { from: 7, to: 28, step: 1 },
 *     useTrendFilter: { values: [true, false] },
 *   },
 *   objective: 'sharpe',
 *   seed: 487221,
 * };
 * ```
 *
 * Or by listing the datasets:
 *
 * ```ts
 * const request: SweepGroupRequest = {
 *   strategy: source,
 *   datasetIds: ['ds_3f9a1c2e7b0d4a5f', 'ds_8e2b4f19c6a03d7e'],
 *   params: { rsiPeriod: { from: 7, to: 28, step: 1 } },
 * };
 * ```
 *
 * Use `offsets` to run the grid at several attachments on every dataset. For walk-forward
 * validation or attachment context, run a sweep on a single dataset.
 */
export interface SweepGroupRequest {
  /** Strategy source code (Java), compiled once and reused by every trial of every dataset. */
  strategy: string;
  /**
   * What the strategy is fed. Defaults to `ticker`, which takes datasets of either kind; a
   * `kline` group needs every dataset to hold `klines`.
   */
  type?: 'ticker' | 'kline';
  /**
   * Run every dataset of this collection that you have not deleted, less
   * `excludeDatasetIds`. The selection is resolved and frozen at submit. Exactly one of
   * `collectionId`/`datasetIds` is required.
   */
  collectionId?: string;
  /**
   * Datasets of the collection to leave out. Only with `collectionId`. An id that is not in the
   * collection is rejected by the platform, so a typo is not mistaken for an exclusion.
   */
  excludeDatasetIds?: string[];
  /**
   * The datasets to run, one by one: at least two. Exactly one of `collectionId`/`datasetIds`
   * is required.
   */
  datasetIds?: string[];
  /** The grid: one {@link ParamAxis} per strategy property to vary, the same for every dataset. At least one. */
  params: Record<string, ParamAxis>;
  /**
   * How the grid becomes the list of vectors actually run. Omit to keep the platform default,
   * the full cross product.
   */
  sampler?: SweepSampler;
  /** How many vectors to draw for `'random'` and `'lhs'`; ignored by `'grid'`. */
  samples?: number;
  /**
   * Reproducibility seed, one for every dataset. Omit to let the platform generate one and
   * report it on {@link SweepGroup.accepted}. **A submit without a seed is a new group every
   * time**: send the seed you got back to submit the same group again.
   */
  seed?: number;
  /**
   * The metric each dataset's own sweep optimizes. It does not rank the group, whose order is
   * {@link SweepGroupRank}.
   */
  objective?: SweepObjective;
  /** Capital, fee, position-size, and execution emulator overrides, shared by every trial of every dataset. */
  baseConfig?: SweepBaseConfig;
  /** Late attachment applied to every dataset, as a sweep over that dataset alone takes it. */
  offset?: LateAttachOffset;
  /** Attach at 2–16 offsets of one kind on every dataset. Incompatible with `offset`. */
  offsets?: LateAttachOffset[];
  /** Additional delay applied at each attachment, default `0s`. */
  attachDelay?: LateAttachDuration;
  /** Which trials keep an equity curve, in the sweep of each dataset. */
  equityCurve?: EquityCurveRequest;
}

/**
 * Emitted at stage transitions and after each poll of a running group.
 *
 * A group has no `preparing` stage: the platform prepares every dataset itself as part of the
 * submit.
 */
export interface SweepGroupProgressEvent {
  /** Current workflow stage. */
  stage: 'compiling' | 'executing';
  /**
   * 0-100, computed from the runs finished out of the runs of the whole group (`runsDone` /
   * `runs` on the snapshot). Absent on stage transitions before the first poll.
   */
  percent?: number;
  /** The platform's progress record for the group. Present only on `executing` events. */
  snapshot?: SweepGroupProgress;
}

/** Select the order of the group's leaderboard. */
export interface SweepGroupResultView {
  /** Defaults to `'winRate'`. */
  rank?: SweepGroupRank;
  /** Select a single submitted offset for the leaderboard. */
  offset?: LateAttachOffset;
}

/** Names the group to read or cancel when only its id is at hand. */
export interface SweepGroupLocator {
  /** The `type` the group was submitted with. Defaults to `'ticker'`. */
  type?: 'ticker' | 'kline';
}

/** Which group to read, and the order of its leaderboard. */
export interface SweepGroupResultQuery extends SweepGroupLocator, SweepGroupResultView {}

/** Tuning knobs for a {@link QTSurfer.sweepGroup} invocation. */
export interface SweepGroupOptions {
  /**
   * Ask the platform to cancel the group.
   *
   * **Aborting does not reject {@link SweepGroup.result}** — it resolves with the
   * `CANCELLED` snapshot: the datasets whose sweep had already finished stay in the
   * leaderboard, and the ones cut short add nothing to it. Aborting *before* the platform has
   * accepted the group — during compile or submission — rejects the
   * {@link QTSurfer.sweepGroup} call itself with `QTSCanceledError`, since there is no group
   * yet.
   */
  signal?: AbortSignal;
  /** Called on stage transitions and after each poll with updated progress. */
  onProgress?: (p: SweepGroupProgressEvent) => void;
  /**
   * Initial interval between polls. Default 2000ms, backed off up to `maxPollIntervalMs`.
   */
  pollIntervalMs?: number;
  /** Upper bound for exponential backoff. Default 15000ms. */
  maxPollIntervalMs?: number;
  /**
   * Per-stage timeout. Default none. A group is a sweep per dataset, so the execute stage
   * legitimately outlasts anything a single run would take.
   */
  timeoutMs?: number;
  /**
   * The order of the leaderboard the background poll reads. Omit to take the platform default,
   * `'winRate'`. Reading the same group in another order afterwards is
   * {@link SweepGroup.getResults}.
   */
  rank?: SweepGroupRank;
}

// ---------------------------------------------------------------------------
// Handle
// ---------------------------------------------------------------------------

/**
 * Handle for a running sweep group, returned by {@link QTSurfer.sweepGroup} once the platform
 * has accepted it. The group keeps being polled in the background.
 */
export interface SweepGroup {
  /** Server-side group identifier. The same submit again answers with the same one. */
  readonly groupId: string;
  /** The `type` the group was submitted with; what reads and cancels it are addressed by. */
  readonly type: 'ticker' | 'kline';
  /** The compiled strategy every trial shares. */
  readonly strategyId: string;
  /**
   * What acceptance already answered, before a single trial has run, exactly as the platform
   * sent it.
   *
   * - `datasets` — the frozen list, in ascending order of `datasetId`, whatever order they were
   *   named in. Each carries the `requestId` and `sweepId` of its own ordinary sweep, which
   *   the sweep routes read for that dataset's own leaderboard, sensitivity and curves.
   * - `gridSize` and `totalRuns` — the vectors of the grid, and grid size × datasets × offsets.
   * - `seed` — the effective seed, the same for every dataset. Submitting it again is what
   *   makes the same group.
   * - `queued` — `false` means an identical group already existed and nothing new was created.
   *   The handle is still valid and still resolves.
   */
  readonly accepted: SweepGroupAccepted;
  /**
   * Local snapshot of the group lifecycle; reading it does not contact the server.
   */
  readonly state: SweepGroupState;
  /**
   * Resolves with the final result once the group stops advancing.
   *
   * **This resolves on every terminal status** — `'COMPLETED'`, `'PARTIAL'` and `'CANCELLED'`
   * all hand back the result rather than raising. Read `status` to find out which you got.
   * The promise rejects only for transport failures, HTTP errors, and stage timeouts.
   *
   * - `'COMPLETED'` — every dataset's sweep completed.
   * - `'PARTIAL'` — every dataset's sweep has ended and at least one did not complete.
   *   `failed` names each of them with its reason, and the leaderboard still counts the
   *   results they produced.
   * - `'CANCELLED'` — the group was cancelled. The datasets whose sweep had already finished
   *   stay in the leaderboard; the ones cut short add nothing to it.
   *
   * ### Reading the leaderboard
   *
   * **A running group is a partial leaderboard.** Each vector is counted over the datasets
   * whose sweep has ended, and only those, so the order can change as the rest arrive;
   * `datasets` on each entry says how many it counts. {@link SweepGroup.result} resolves after
   * the group has stopped, so it is the leaderboard of the whole group.
   *
   * **`entries`, `wins` and `winRate`.** `entries` is the number of datasets where the vector
   * closed at least one trade and did not abort; `wins` the entries that gained; `winRate` is
   * `wins` over `entries`. **`winRate` is absent when `entries` is `0`**, and `profitRatio` is
   * absent when `entries` is `0` or no entry lost: absent is not zero, and no field is ever
   * `null`. Every `byDataset` cell carries `entered`, the same rule one dataset at a time.
   *
   * **Sums are of `pnlPct`**, never of `pnl`, since a collection mixes currencies.
   *
   * **`truncated`** is `true` when the leaderboard is limited and shows fewer vectors than
   * `leaderboardSize`; every row of a dataset is in that dataset's own sweep.
   *
   * **`runInfo`** says what produced the results of the group: the engine versions that
   * computed any dataset's run, the emulator and economy, and a `configHash` fingerprint.
   */
  readonly result: Promise<SweepGroupResult>;
  /**
   * Re-read the group, optionally in another order. **This is a read, not a re-run**: it
   * submits nothing. Readable while the group is still running, in which case it returns the
   * datasets finished so far.
   *
   * @param view which order to read; omit to take the platform default (`rank: 'winRate'`).
   * @throws QTSError on any non-2xx response, with the HTTP status on `status`.
   */
  getResults(view?: SweepGroupResultView): Promise<SweepGroupResult>;
  /**
   * Request the cancellation of the group and of the sweep of every dataset in it. The group
   * reports `CANCELLED` as soon as the request is accepted and stops counting as one of your
   * running executions. As for a single sweep, cancelling is a request, not a stop: runs
   * already in flight keep going until they finish.
   *
   * {@link SweepGroup.result} then resolves with the `CANCELLED` snapshot. Aborting the
   * `signal` of {@link SweepGroupOptions} does the same without waiting for the answer.
   *
   * @throws QTSError on any non-2xx response, with the HTTP status on `status`.
   */
  cancel(): Promise<SweepGroupCancellation>;
}

// ---------------------------------------------------------------------------
// Workflow
// ---------------------------------------------------------------------------

/** Initial interval between polls of a group. */
const DEFAULT_POLL_INTERVAL_MS = 2000;
/** Backoff ceiling for a group's poll. */
const DEFAULT_MAX_POLL_INTERVAL_MS = 15000;

/**
 * Orchestrate compile → executeSweepGroup, then poll the group until it stops advancing.
 *
 * There is no prepare stage and no data window: the submit prepares every dataset itself, at
 * its own cadence, over the whole span of its current version.
 */
export async function sweepGroup(
  req: SweepGroupRequest,
  opts: SweepGroupOptions = {},
): Promise<SweepGroup> {
  const { type, body } = await prepareGroupRequest(req, opts);
  const policy = buildStagePolicy(opts, DEFAULT_POLL_INTERVAL_MS, DEFAULT_MAX_POLL_INTERVAL_MS);

  opts.onProgress?.({ stage: 'executing' });
  const { data, error, response } = await executeSweepGroup({
    path: { type },
    body,
    ...(opts.signal ? { signal: opts.signal } : {}),
  }).catch((err: unknown) => {
    throw canceledIfAborted(err, opts.signal);
  });
  if (error) throw new QTSExecutionError('Sweep group submission failed', error, response?.status, response?.headers?.get('Retry-After') ?? undefined);
  if (!data?.groupId) throw new QTSExecutionError('Missing groupId in executeSweepGroup response');

  // `data` is stored as the server sent it; nothing is written back onto a generated model.
  return createHandle(type, opts, policy, data, body.strategyId);
}

/** Check a sweep group’s grid and dataset offsets without preparing datasets or queuing trials. */
export async function validateSweepGroup(
  req: SweepGroupRequest,
  opts: SweepGroupOptions = {},
): Promise<SweepGroupValidation> {
  const { type, body } = await prepareGroupRequest(req, opts);
  const { data, error, response } = await apiValidateSweepGroup({
    path: { type },
    body,
    ...(opts.signal ? { signal: opts.signal } : {}),
  }).catch((err: unknown) => {
    throw canceledIfAborted(err, opts.signal);
  });
  if (error || response?.ok === false) {
    throw new QTSExecutionError('Sweep group validation failed', error, response?.status,
      response?.headers?.get('Retry-After') ?? undefined);
  }
  if (!data) throw new QTSExecutionError('Empty sweep group validation response');
  return data;
}

async function prepareGroupRequest(req: SweepGroupRequest, opts: SweepGroupOptions) {
  validateRequest(req);
  opts.onProgress?.({ stage: 'compiling' });
  const strategyId = await compileStrategySource(req.strategy, opts.signal).catch((err: unknown) => {
    throw canceledIfAborted(err, opts.signal);
  });
  if (opts.signal?.aborted) throw new QTSCanceledError('Workflow aborted');
  return { type: req.type ?? 'ticker', body: buildBody(req, strategyId) };
}

/**
 * Read a group by its id, for a caller that no longer holds the handle. `type` must be the one
 * the group was submitted with.
 *
 * @internal
 */
export async function getSweepGroupResult(
  groupId: string,
  query: SweepGroupResultQuery = {},
): Promise<SweepGroupResult> {
  const path = { type: query.type ?? 'ticker', groupId };
  const res = await apiGetSweepGroupResult({ path, ...groupViewQuery(query) });
  if (res.error) throw requestFailed('sweep group result call', res.error, res.response);
  if (!res.data) throw new QTSError('Empty sweep group result response');
  return res.data;
}

/**
 * Request the cancellation of a group by its id, for a caller that no longer holds the handle.
 * `type` must be the one the group was submitted with.
 *
 * @internal
 */
export async function cancelSweepGroup(
  groupId: string,
  locator: SweepGroupLocator = {},
): Promise<SweepGroupCancellation> {
  const res = await apiCancelSweepGroup({ path: { type: locator.type ?? 'ticker', groupId } });
  if (res.error) throw requestFailed('cancel sweep group call', res.error, res.response);
  if (!res.data) throw new QTSError('Empty cancel sweep group response');
  return res.data;
}

/**
 * Reject the request shapes the platform would only reject over the network, so a malformed
 * request never reaches it.
 */
function validateRequest(req: SweepGroupRequest): void {
  const hasCollection = req.collectionId !== undefined;
  const hasIds = req.datasetIds !== undefined;
  if (hasCollection && hasIds) {
    throw new QTSError('sweepGroup: exactly one of collectionId/datasetIds is required, got both');
  }
  if (!hasCollection && !hasIds) {
    throw new QTSError(
      'sweepGroup: exactly one of collectionId/datasetIds is required, got neither',
    );
  }
  if (req.excludeDatasetIds !== undefined && !hasCollection) {
    throw new QTSError('sweepGroup: excludeDatasetIds requires collectionId');
  }
  if (req.datasetIds !== undefined && req.datasetIds.length < 2) {
    throw new QTSError(
      `sweepGroup: datasetIds must name at least 2 datasets, got ${req.datasetIds.length}`,
    );
  }
  if (req.offsets !== undefined) {
    if (req.offset !== undefined) throw new QTSError('sweepGroup: offsets cannot be combined with offset');
    if (req.offsets.length < 2 || req.offsets.length > 16) {
      throw new QTSError('sweepGroup: offsets must contain 2 to 16 values');
    }
  }
  validateGrid('sweepGroup', req.params);
}

function buildBody(req: SweepGroupRequest, strategyId: string): ExecuteSweepGroupRequest {
  const body: ExecuteSweepGroupRequest = { strategyId, sweep: buildSweepSpec(req) };
  if (req.collectionId !== undefined) body.collectionId = req.collectionId;
  if (req.excludeDatasetIds !== undefined) body.excludeDatasetIds = req.excludeDatasetIds;
  if (req.datasetIds !== undefined) body.datasetIds = req.datasetIds;
  if (req.baseConfig !== undefined) body.baseConfig = req.baseConfig;
  if (req.equityCurve !== undefined) body.equityCurve = req.equityCurve;
  if (req.offset !== undefined) body.offset = req.offset;
  if (req.offsets !== undefined) body.offsets = req.offsets;
  if (req.attachDelay !== undefined) body.attachDelay = req.attachDelay;
  return body;
}

function createHandle(
  type: 'ticker' | 'kline',
  opts: SweepGroupOptions,
  policy: StagePolicy,
  accepted: SweepGroupAccepted,
  strategyId: string,
): SweepGroup {
  const groupId = accepted.groupId;
  const path = { type, groupId };
  let state: SweepGroupState = 'executing';

  const withQuery = groupViewQuery(opts);

  const result = (async () => {
    try {
      // Deliberately runs without `opts.signal`: aborting a group must not stop the poll, because
      // the datasets already scored are only reachable by polling until the platform reports the
      // group CANCELLED, which it does as soon as the request is accepted. The abort listener
      // below asks the platform to stop instead.
      const finalResult = await runStage(
        policy,
        async (stage) => {
          const res = await pollRequest(
            stage,
            () => apiGetSweepGroupResult({ path, ...withQuery, signal: stage.signal }),
            (cause, status, retryAfter) =>
              new QTSExecutionError('Sweep group result request failed', cause, status, retryAfter),
          );
          if (!res.data) throw new QTSExecutionError('Empty sweep group result response');
          return res.data;
        },
        {
          ...(opts.timeoutMs !== undefined ? { timeoutMs: opts.timeoutMs } : {}),
          onEachAttempt: (r) => {
            const percent = percentOf(r);
            opts.onProgress?.({
              stage: 'executing',
              ...(percent !== undefined ? { percent } : {}),
              snapshot: r.progress,
            });
          },
        },
      );
      state = normalizeStatus(finalResult.status) === 'aborted' ? 'canceled' : 'completed';
      return finalResult;
    } catch (err) {
      state = err instanceof QTSCanceledError ? 'canceled' : 'failed';
      throw err;
    }
  })();
  // A handle whose result is never awaited must not take the process down with an unhandled
  // rejection; the caller still sees the failure on their own `await`.
  void result.catch(() => undefined);

  const { signal } = opts;
  if (signal) {
    const requestCancel = (): void => {
      // Only ever 'executing' → 'canceled'; a cancel that lands after the last dataset has
      // finished changes nothing, and the poll's own completion settles the state either way.
      if (state === 'executing') state = 'canceled';
      void apiCancelSweepGroup({ path }).catch(() => undefined);
    };
    if (signal.aborted) {
      requestCancel();
    } else {
      signal.addEventListener('abort', requestCancel, { once: true });
      const detach = (): void => signal.removeEventListener('abort', requestCancel);
      void result.then(detach, detach);
    }
  }

  const getResults = async (view: SweepGroupResultView = {}): Promise<SweepGroupResult> => {
    const res = await apiGetSweepGroupResult({ path, ...groupViewQuery(view) });
    if (res.error) throw requestFailed('sweep group result call', res.error, res.response);
    if (!res.data) throw new QTSError('Empty sweep group result response');
    return res.data;
  };

  const cancel = async (): Promise<SweepGroupCancellation> => {
    const res = await apiCancelSweepGroup({ path });
    if (res.error) throw requestFailed('cancel sweep group call', res.error, res.response);
    if (!res.data) throw new QTSError('Empty cancel sweep group response');
    if (state === 'executing') state = 'canceled';
    return res.data;
  };

  return {
    groupId,
    type,
    strategyId,
    accepted,
    get state() {
      return state;
    },
    result,
    getResults,
    cancel,
  };
}

/**
 * Leave the query off a default read so it uses the platform's leaderboard defaults.
 */
function groupViewQuery(view: SweepGroupResultView): {
  query?: NonNullable<GetSweepGroupResultData['query']>;
} {
  const query: NonNullable<GetSweepGroupResultData['query']> = {};
  if (view.rank !== undefined) query.rank = view.rank;
  if (view.offset !== undefined) query.offset = view.offset;
  return Object.keys(query).length > 0 ? { query } : {};
}

/**
 * Percentage of the group's runs that have finished: `runsDone` out of `runs`, the run-level
 * counts of the whole group rather than the dataset counts beside them.
 */
function percentOf(result: SweepGroupResult): number | undefined {
  const p = result.progress;
  if (!p || !(p.runs > 0)) return undefined;
  return (p.runsDone / p.runs) * 100;
}

/**
 * An abort that surfaces as a transport error (an aborted `fetch` throws) is the caller's own
 * cancellation, so it is reported as one. Errors the SDK already classified pass through.
 */
function canceledIfAborted(err: unknown, signal: AbortSignal | undefined): unknown {
  if (signal?.aborted && !(err instanceof QTSError)) {
    return new QTSCanceledError('Workflow aborted', err);
  }
  return err;
}
