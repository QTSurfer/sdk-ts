import {
  getPrepareStatus,
  compileStrategy as apiCompileStrategy,
  prepareBacktest,
  type DataSourceType,
  type PrepareJobState,
  type PrepareRequest,
} from '@qtsurfer/api-client';
import { QTSCanceledError, QTSError, QTSPreparationError, QTSStrategyCompileError } from '../errors';
import { normalizeStatus, pollRequest, runStage, type StagePolicy } from './polling';

/** The only data source the workflows prepare against today. @internal */
export const TICKER: DataSourceType = 'ticker';

/**
 * Compile in a single request: the API answers synchronously with the `strategyId`,
 * so there is no job to poll. A compile error arrives here as a `400`, not on a later poll.
 *
 * @internal
 */
export async function compileStrategySource(
  source: string,
  signal?: AbortSignal,
): Promise<string> {
  const { data, error, response } = await apiCompileStrategy({
    body: source,
    ...(signal ? { signal } : {}),
  });

  if (error) {
    // A 429 means the platform is holding too many compilations at once and the source was never
    // judged — worth separating from the 400 that says the source itself does not compile.
    // Read the status inside this branch and optionally: a transport failure carries no response,
    // and dereferencing one would raise a TypeError that buries the error actually being reported.
    if (response?.status === 429) {
      throw new QTSStrategyCompileError(
        'Strategy was not compiled, too many compilations in flight; retry later',
        error,
        response?.status,
        response?.headers?.get('Retry-After') ?? undefined,
      );
    }
    throw new QTSStrategyCompileError('Strategy compilation failed', error, response?.status, response?.headers?.get('Retry-After') ?? undefined);
  }
  if (!data?.strategyId) {
    throw new QTSStrategyCompileError('Compile response missing strategyId');
  }
  return data.strategyId;
}

/**
 * The instrument (or dataset) and window one prepare covers. Exactly one of
 * `instrument`/`datasetId` is set — {@link validatePrepareTarget} enforces that
 * before any network call. `datasetId` pairs with the reserved `exchangeId: 'user'`.
 *
 * @internal
 */
export interface PrepareTarget {
  exchangeId: string;
  type?: 'ticker' | 'kline';
  instrument?: string;
  /** Id of a previously uploaded dataset, in place of `instrument`. */
  datasetId?: string;
  /** Optional specific version of `datasetId`; requires `datasetId`. */
  datasetVersionId?: string;
  from: string;
  to: string;
  /**
   * Bar width to prepare at, as `PrepareRequest.cadence` takes it. Left out of the request
   * when unset, so the platform picks its default for the source.
   */
  cadence?: NonNullable<PrepareRequest['cadence']>;
}

/**
 * Reject a prepare target that names both, or neither, of `instrument`/`datasetId`,
 * or that sets `datasetVersionId` without `datasetId` — the same three shapes the
 * platform would only reject over the network. Called first thing by each workflow,
 * before compiling the strategy, so a malformed request never reaches the network.
 *
 * @param workflow name of the caller, used to prefix the error message (e.g. `'backtest'`)
 * @internal
 */
export function validatePrepareTarget(
  workflow: string,
  target: Pick<PrepareTarget, 'instrument' | 'datasetId' | 'datasetVersionId'>,
): void {
  const hasInstrument = target.instrument !== undefined;
  const hasDataset = target.datasetId !== undefined;
  if (hasInstrument && hasDataset) {
    throw new QTSError(`${workflow}: exactly one of instrument/datasetId is required, got both`);
  }
  if (!hasInstrument && !hasDataset) {
    throw new QTSError(
      `${workflow}: exactly one of instrument/datasetId is required, got neither`,
    );
  }
  if (target.datasetVersionId !== undefined && !hasDataset) {
    throw new QTSError(`${workflow}: datasetVersionId requires datasetId`);
  }
}

/** Reporting and cancellation for {@link prepareDataset}. @internal */
export interface PrepareRun {
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Called after each poll that reports size information. */
  onPercent?: (percent: number) => void;
  /**
   * Called once with the terminal state, so the caller can read its coverage, and with the
   * cadence the prepare ran at.
   */
  onPrepared?: (state: PrepareJobState, cadence: string) => void;
}

/** What a prepare resolved to. @internal */
export interface PreparedDataset {
  /** The prepare jobId, which is what identifies the prepared dataset. */
  jobId: string;
  /**
   * The cadence in effect, as the `202` of the prepare reported it: the one asked for, or the
   * default the platform applied when none was asked.
   */
  cadence: string;
}

/**
 * Submit a prepare and poll it to a terminal state.
 *
 * One implementation on purpose. Preparing is idempotent — the same instrument,
 * window and cadence always resolve to the same job — so a workflow that prepares
 * on every call duplicates no work, and that argument only holds while there is a
 * single place where it is true.
 *
 * @returns the prepare jobId, which is what identifies the prepared dataset, and the cadence
 * the platform prepared it at
 *
 * @internal
 */
export async function prepareDataset(
  target: PrepareTarget,
  policy: StagePolicy,
  run: PrepareRun = {},
): Promise<PreparedDataset> {
  const { data, error, response } = await prepareBacktest({
    path: { exchangeId: target.exchangeId, type: target.type ?? TICKER },
    body: {
      ...(target.instrument !== undefined ? { instrument: target.instrument } : {}),
      ...(target.datasetId !== undefined ? { datasetId: target.datasetId } : {}),
      ...(target.datasetVersionId !== undefined
        ? { datasetVersionId: target.datasetVersionId }
        : {}),
      from: target.from,
      to: target.to,
      ...(target.cadence !== undefined ? { cadence: target.cadence } : {}),
    },
    ...(run.signal ? { signal: run.signal } : {}),
  });
  if (error) throw new QTSPreparationError('Prepare submission failed', error, response?.status, response?.headers?.get('Retry-After') ?? undefined);
  if (!data?.jobId) throw new QTSPreparationError('Missing jobId in prepare response');

  const prepareJobId = data.jobId;
  // The 202 reports the cadence in effect, whether it was asked for or chosen by the platform.
  const cadence = data.cadence;
  const state = await runStage(
    policy,
    async (stage) => {
      const res = await pollRequest(
        stage,
        () =>
          getPrepareStatus({
            path: { exchangeId: target.exchangeId, type: target.type ?? TICKER, jobId: prepareJobId },
            signal: stage.signal,
          }),
        (cause, status, retryAfter) =>
          new QTSPreparationError('Preparation status request failed', cause, status, retryAfter),
      );
      if (!res.data) throw new QTSPreparationError('Empty preparation status response');
      return res.data;
    },
    {
      ...(run.signal ? { signal: run.signal } : {}),
      ...(run.timeoutMs !== undefined ? { timeoutMs: run.timeoutMs } : {}),
      onEachAttempt: (r) => {
        if (r.size > 0) run.onPercent?.((r.completed / r.size) * 100);
      },
    },
  );

  const prepNorm = normalizeStatus(state.status);
  if (prepNorm === 'failed') {
    throw new QTSPreparationError(state.statusDetail ?? 'Data preparation failed', state);
  }
  if (prepNorm === 'aborted') {
    throw new QTSCanceledError('Data preparation aborted');
  }
  run.onPrepared?.(state, cadence);
  return { jobId: prepareJobId, cadence };
}
