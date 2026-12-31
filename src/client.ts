import type {
  BacktestList,
  SweepGroupValidation,
  LivePaperEquityCurves,
  ExchangeListingPage,
  LiveAttachmentSignals,
  LivePaperSummary,
  LivePaperInstrumentList,
  LivePaperPnl,
  LivePaperRunsSummary,
  LivePaperAccountList,
  LivePaperCurvesAcrossRuns,
} from '@qtsurfer/api-client';
import {
  getLiveRunPaperConditional,
  getLiveRunPaperEquityConditional,
  getLiveRunPaperEquityCurves,
  getLiveRunPaperSummary,
  getLiveRunPaperInstruments,
  getNextLiveRunPaperInstruments,
  getLiveRunPaperPnl,
  getLivePaperRunsSummary,
  getNextLivePaperRunsSummary,
  getLivePaperAccounts,
  getNextLivePaperAccounts,
  getLivePaperCurvesAcrossRuns,
  getNextLivePaperCurvesAcrossRuns,
  type LivePaperSnapshot,
  type LivePaperEquityCurvesQuery,
  type LivePaperSummaryQuery,
  type LivePaperInstrumentsQuery,
  type LivePaperPnlQuery,
  type LivePaperRunsSummaryQuery,
  type LivePaperAccountsQuery,
  type LivePaperCurvesAcrossRunsQuery,
} from './livePaper';
import { client as apiClient, withNetworkFailoverFetch } from '@qtsurfer/api-client';
import {
  backtest,
  getBacktests,
  getNextBacktests,
  type BacktestHistoryQuery,
  type BacktestOptions,
  type BacktestRequest,
  type BacktestResult,
} from './workflows/backtest';
import {
  listExchanges,
  getExchangeListings,
  getNextExchangeListings,
  type ExchangeListingsQuery,
  listInstruments,
  getPools,
  type Exchange,
  type InstrumentDetail,
  type InstrumentSegment,
  type PoolDetail,
} from './workflows/catalog';
import {
  downloadKlines,
  downloadTickers,
  downloadTickersWithMetadata,
  downloadKlinesWithMetadata,
  type DownloadResult,
  type DownloadFormat,
} from './workflows/downloads';
import {
  createCollection,
  createDataset,
  deleteCollection,
  deleteDataset,
  finalizeDatasetUpload,
  getDatasetImport,
  getCollection,
  getCollections,
  getDataset,
  getDatasetUpload,
  listDatasets,
  importDataset,
  moveDataset,
  openDatasetUpload,
  updateCollection,
  uploadDatasetFile,
  type CreateDatasetRequest,
  type Dataset,
  type DatasetDetail,
  type DatasetImport,
  type DatasetImportRequest,
  type DatasetImportState,
  type DatasetListOptions,
  type DatasetUpload,
  type DatasetUploadSession,
  type DatasetUploadState,
} from './workflows/datasets';
import type { Collection, CollectionCreateRequest, CollectionDeleted, CollectionUpdateRequest } from '@qtsurfer/api-client';
import {
  compileStrategy,
  getStrategy,
  validateStrategy as runValidateStrategy,
  listStrategies,
  deleteStrategy as runDeleteStrategy,
  getStrategyCode,
  type StrategyState,
  type StrategyValidation,
  type StrategySummary,
  type CompiledStrategy,
} from './workflows/strategies';
import {
  sweep as runSweep,
  validateSweep as runValidateSweep,
  cancelSweep,
  type SweepLocator,
  type SweepCancellation,
  type Sweep,
  type SweepOptions,
  type SweepRequest,
} from './workflows/sweep';
import {
  cancelSweepGroup,
  getSweepGroupResult,
  sweepGroup as runSweepGroup,
  validateSweepGroup as runValidateSweepGroup,
  type SweepGroup,
  type SweepGroupCancellation,
  type SweepGroupLocator,
  type SweepGroupOptions,
  type SweepGroupRequest,
  type SweepGroupResult,
  type SweepGroupResultQuery,
} from './workflows/sweepGroup';
import {
  LiveConnection,
  attachLiveSource,
  getLiveAttachmentSignals,
  deleteLiveAttachmentSignals,
  detachLiveSource,
  getLive,
  getLiveRun,
  getLiveRunConditional,
  listLiveRunDeliveries,
  listLiveRunInstruments,
  listLiveRunTrades,
  getNextLiveSignals,
  getLiveSignals,
  getNextLiveRunPaperEquity,
  getLiveRunPaper,
  getLiveRunPaperEquity,
  listLive,
  listPublicLive,
  startLive,
  rotateLiveStream,
  revokeLiveStream,
  sendLiveCommand,
  stopLive,
  updateLive,
  updateLiveParams,
  type LiveConnectionOptions,
  type LiveRunWatchOptions,
  type LiveCommandRequest,
  type LivePaperEquityQuery,
  type LiveRunConditionalResult,
  type LiveRunDeliveriesQuery,
  type LiveRunInstrumentsQuery,
  type LiveRunTradesQuery,
  type LiveSignalsQuery,
} from './live';
import { getAccount, getAccountUsage, getPlans, getPlansConditional, type PlansSnapshot } from './account';
import type { Account, AccountUsage, Plan, SweepValidation } from '@qtsurfer/api-client';
import type {
  LiveParamsUpdateResult,
  LiveCommandResult,
  LiveRun,
  LiveRunDetail,
  LiveRunWithStream,
  LiveRunCompact,
  LiveInstrumentPage,
  LiveTradePage,
  SignalDeliveryPage,
  LiveAttachmentAccepted,
  AttachLiveSourceRequest,
  LiveSignalPage,
  LivePaper,
  LivePaperEquityCurve,
  LiveStreamRevoked,
  LiveStreamUrl,
  LiveListResponse,
  PublicLiveListResponse,
  StartLiveRequest,
  UpdateLiveParamsRequest,
  UpdateLiveRequest,
} from '@qtsurfer/api-client';

/** Configuration for {@link QTSurfer}. */
export interface QTSurferOptions {
  /** Base URL of the QTSurfer API, e.g. `https://api.qtsurfer.net/v1`. */
  baseUrl: string;
  /**
   * Pre-obtained bearer token. When omitted, requests go out unauthenticated.
   * Use the `authenticate()` helper instead of this constructor if you want
   * the SDK to exchange an apikey for a JWT and refresh it on `401` for you.
   */
  token?: string;
  /** Inject a custom `fetch` (Node 20+, browser, or test mock). */
  fetch?: typeof fetch;
  /** Override the Centrifugo endpoint used by {@link QTSurfer.connectLive}. */
  liveUrl?: string;
}

/** Selects one hour of tickers or klines for a single instrument. */
export interface DownloadHourArgs {
  /** Exchange id, e.g. `binance`. */
  exchangeId: string;
  /** Base asset of the instrument, e.g. `BTC`. */
  base: string;
  /** Quote asset of the instrument, e.g. `USDT`. */
  quote: string;
  /** Hour selector in `YYYY-MM-DDTHH` (UTC), within the last seven days. */
  hour: string;
  /** Wire format. Defaults to `'lastra'`. */
  format?: DownloadFormat;
}

/**
 * Thin, stateless wrapper over `@qtsurfer/api-client` that exposes the SDK's
 * workflow methods (`backtest`, `sweep`, `sweepGroup`, `downloadTickers`, `downloadKlines`), the platform catalog
 * (`getExchanges`, `getInstruments`) and the strategy surface (`compileStrategy`,
 * `validateStrategy`, `getStrategy`, `getStrategies`, `deleteStrategy`, `getStrategyCode`). Constructing an
 * instance reconfigures the underlying api-client singleton, so avoid
 * holding two `QTSurfer`s with different `baseUrl`s or tokens alive in the
 * same process — they will race. Prefer the `authenticate()` helper over
 * this constructor unless you already manage the JWT lifecycle yourself.
 */
export class QTSurfer {
  private readonly fetchImpl: typeof fetch | undefined;
  private readonly liveUrl: string | undefined;

  constructor(options: QTSurferOptions) {
    this.fetchImpl = withNetworkFailoverFetch(options.fetch);
    this.liveUrl = options.liveUrl;
    apiClient.setConfig({
      baseUrl: options.baseUrl,
      ...(options.token
        ? { headers: { Authorization: `Bearer ${options.token}` } }
        : {}),
      ...(options.fetch ? { fetch: this.fetchImpl } : {}),
    });
  }

  /** Read every public plan from smallest to largest. */
  getPlans(): Promise<Plan[]> {
    return getPlans();
  }

  /** Revalidate a cached public plan catalogue with its ETag. */
  getPlansConditional(ifNoneMatch?: string): Promise<PlansSnapshot> {
    return getPlansConditional(ifNoneMatch);
  }

  /** Read account tier, limits, and resource/action scopes (currently reported, not enforced). */
  getAccount(): Promise<Account> {
    return getAccount();
  }

  /** Read the authenticated account's current resource and storage usage. */
  getAccountUsage(): Promise<AccountUsage> {
    return getAccountUsage();
  }

  /** Connect to a live run's signal channel, its owner-only change channel, or both. */
  connectLive(
    runId: string,
    options: Omit<LiveConnectionOptions, 'url'> | Omit<LiveRunWatchOptions, 'url'>,
  ): Promise<LiveConnection> {
    return LiveConnection.connect(runId, { ...options, url: this.liveUrl });
  }

  startLive(strategyId: string, request: StartLiveRequest): Promise<LiveRunWithStream> {
    return startLive(strategyId, request);
  }

  attachLiveSource(runId: string, request: AttachLiveSourceRequest): Promise<LiveAttachmentAccepted> {
    return attachLiveSource(runId, request);
  }

  detachLiveSource(runId: string, attachmentId: string): Promise<LiveAttachmentAccepted> {
    return detachLiveSource(runId, attachmentId);
  }

  getLive(strategyId: string): Promise<LiveRunWithStream> {
    return getLive(strategyId);
  }

  getLiveRun(runId: string): Promise<LiveRunDetail> {
    return getLiveRun(runId);
  }

  getLiveRunConditional(runId: string, ifNoneMatch?: string): Promise<LiveRunConditionalResult> {
    return getLiveRunConditional(runId, ifNoneMatch);
  }

  listLiveRunDeliveries(runId: string, query?: LiveRunDeliveriesQuery): Promise<SignalDeliveryPage> {
    return listLiveRunDeliveries(runId, query);
  }

  listLiveRunInstruments(runId: string, query?: LiveRunInstrumentsQuery): Promise<LiveInstrumentPage> {
    return listLiveRunInstruments(runId, query);
  }

  listLiveRunTrades(runId: string, query?: LiveRunTradesQuery): Promise<LiveTradePage> {
    return listLiveRunTrades(runId, query);
  }

  rotateLiveStream(runId: string): Promise<LiveStreamUrl> {
    return rotateLiveStream(runId);
  }

  revokeLiveStream(runId: string): Promise<LiveStreamRevoked> {
    return revokeLiveStream(runId);
  }

  listLive(query?: { cursor?: string; limit?: number }): Promise<LiveListResponse> {
    return listLive(query);
  }

  getLiveRunPaperConditional(runId: string, ifNoneMatch?: string): Promise<LivePaperSnapshot<LivePaper>> {
    return getLiveRunPaperConditional(runId, ifNoneMatch);
  }

  getLiveRunPaperEquityConditional(runId: string, query?: LivePaperEquityQuery, ifNoneMatch?: string): Promise<LivePaperSnapshot<LivePaperEquityCurve>> {
    return getLiveRunPaperEquityConditional(runId, query, ifNoneMatch);
  }

  getLiveRunPaperEquityCurves(runId: string, query: LivePaperEquityCurvesQuery, ifNoneMatch?: string): Promise<LivePaperSnapshot<LivePaperEquityCurves>> {
    return getLiveRunPaperEquityCurves(runId, query, ifNoneMatch);
  }

  getLiveRunPaperSummary(runId: string, query?: LivePaperSummaryQuery, ifNoneMatch?: string): Promise<LivePaperSnapshot<LivePaperSummary>> {
    return getLiveRunPaperSummary(runId, query, ifNoneMatch);
  }

  getLiveRunPaperInstruments(runId: string, query?: LivePaperInstrumentsQuery, ifNoneMatch?: string): Promise<LivePaperSnapshot<LivePaperInstrumentList>> {
    return getLiveRunPaperInstruments(runId, query, ifNoneMatch);
  }

  getNextLiveRunPaperInstruments(runId: string, page: LivePaperInstrumentList): Promise<LivePaperSnapshot<LivePaperInstrumentList> | undefined> {
    return getNextLiveRunPaperInstruments(runId, page);
  }

  getLiveRunPaperPnl(runId: string, query?: LivePaperPnlQuery, ifNoneMatch?: string): Promise<LivePaperSnapshot<LivePaperPnl>> {
    return getLiveRunPaperPnl(runId, query, ifNoneMatch);
  }

  getLivePaperRunsSummary(query?: LivePaperRunsSummaryQuery, ifNoneMatch?: string): Promise<LivePaperSnapshot<LivePaperRunsSummary>> {
    return getLivePaperRunsSummary(query, ifNoneMatch);
  }

  getNextLivePaperRunsSummary(page: LivePaperRunsSummary): Promise<LivePaperSnapshot<LivePaperRunsSummary> | undefined> {
    return getNextLivePaperRunsSummary(page);
  }

  getLivePaperAccounts(query?: LivePaperAccountsQuery, ifNoneMatch?: string): Promise<LivePaperSnapshot<LivePaperAccountList>> {
    return getLivePaperAccounts(query, ifNoneMatch);
  }

  getNextLivePaperAccounts(page: LivePaperAccountList): Promise<LivePaperSnapshot<LivePaperAccountList> | undefined> {
    return getNextLivePaperAccounts(page);
  }

  getLivePaperCurvesAcrossRuns(query?: LivePaperCurvesAcrossRunsQuery, ifNoneMatch?: string): Promise<LivePaperSnapshot<LivePaperCurvesAcrossRuns>> {
    return getLivePaperCurvesAcrossRuns(query, ifNoneMatch);
  }

  getNextLivePaperCurvesAcrossRuns(page: LivePaperCurvesAcrossRuns): Promise<LivePaperSnapshot<LivePaperCurvesAcrossRuns> | undefined> {
    return getNextLivePaperCurvesAcrossRuns(page);
  }

  getExchangeListings(exchangeId: string, query?: ExchangeListingsQuery): Promise<ExchangeListingPage> {
    return getExchangeListings(exchangeId, query);
  }

  getNextExchangeListings(exchangeId: string, page: ExchangeListingPage): Promise<ExchangeListingPage | undefined> {
    return getNextExchangeListings(exchangeId, page);
  }

  getLiveAttachmentSignals(runId: string, attachmentId: string): Promise<LiveAttachmentSignals> {
    return getLiveAttachmentSignals(runId, attachmentId);
  }

  deleteLiveAttachmentSignals(runId: string, attachmentId: string): Promise<void> {
    return deleteLiveAttachmentSignals(runId, attachmentId);
  }

  getLiveRunPaper(runId: string): Promise<LivePaper> {
    return getLiveRunPaper(runId);
  }

  getLiveRunPaperEquity(
    runId: string,
    query?: LivePaperEquityQuery,
  ): Promise<LivePaperEquityCurve> {
    return getLiveRunPaperEquity(runId, query);
  }

  getNextLiveRunPaperEquity(runId: string, page: LivePaperEquityCurve): Promise<LivePaperEquityCurve | undefined> {
    return getNextLiveRunPaperEquity(runId, page);
  }

  stopLive(strategyId: string): Promise<LiveRun> {
    return stopLive(strategyId);
  }

  listPublicLive(query?: { cursor?: string; limit?: number }): Promise<PublicLiveListResponse> {
    return listPublicLive(query);
  }

  updateLive(runId: string, request: UpdateLiveRequest): Promise<LiveRunCompact> {
    return updateLive(runId, request);
  }

  updateLiveParams(runId: string, request: UpdateLiveParamsRequest): Promise<LiveParamsUpdateResult> {
    return updateLiveParams(runId, request);
  }

  sendLiveCommand(runId: string, request: LiveCommandRequest): Promise<LiveCommandResult> {
    return sendLiveCommand(runId, request);
  }

  getLiveSignals(
    runId: string,
    query?: LiveSignalsQuery,
  ): Promise<LiveSignalPage> {
    return getLiveSignals(runId, query);
  }

  getNextLiveSignals(runId: string, page: LiveSignalPage): Promise<LiveSignalPage | undefined> {
    return getNextLiveSignals(runId, page);
  }

  /**
   * Run a backtest end-to-end: compile the strategy, prepare the requested
   * data range, execute it, and resolve with the result once execution
   * completes. See the underlying `backtest` workflow for the
   * stage-by-stage error and retry semantics.
   */
  executeBacktest(req: BacktestRequest, opts?: BacktestOptions): Promise<BacktestResult> {
    return backtest(req, opts);
  }

  /** @deprecated Use {@link QTSurfer.executeBacktest}. */
  backtest(req: BacktestRequest, opts?: BacktestOptions): Promise<BacktestResult> {
    return this.executeBacktest(req, opts);
  }

  /**
   * Run the full compile → prepare → executeSweep pipeline and resolve once the
   * platform has accepted the sweep, handing back a {@link Sweep} that keeps
   * polling the leaderboard in the background.
   *
   * The whole sweep is one call because the execute-sweep endpoint is addressed
   * by the id of an already-prepared dataset: exposing the stages separately
   * would hand dataset lifecycle to the caller and buy nothing. Preparing is
   * idempotent, so sweeping the same window twice prepares it once.
   *
   * The returned promise rejects with {@link QTSStrategyCompileError} if
   * compilation fails, {@link QTSPreparationError} if data preparation fails,
   * {@link QTSExecutionError} if the platform rejects the sweep — an expanded
   * grid over the server limit, or a walk-forward request whose fold count
   * multiplies past the sweep budget, both answer `400` — {@link QTSTimeoutError}
   * if a stage exceeds `timeoutMs`, or {@link QTSCanceledError} if the caller's
   * signal fires before the sweep is accepted. A plain {@link QTSError} means
   * the request itself is malformed (an empty grid, a non-positive `step`, a
   * walk-forward block with fewer than two folds, or naming both/neither of
   * `instrument`/`datasetId`) and never reached the network.
   *
   * What the sweep *found* arrives through {@link Sweep.result}, which is also
   * where the semantics of the leaderboard are documented. Acceptance already
   * answers three things worth reading before any result exists — the effective
   * seed, whether this submission enqueued anything, and whether this is a
   * walk-forward sweep — see {@link Sweep.accepted}.
   *
   * ```ts
   * const handle = await qts.sweep({
   *   strategy: source,
   *   exchangeId: 'binance',
   *   instrument: 'BTC/USDT',
   *   from: '2026-01-01T00:00:00Z',
   *   to: '2026-02-01T00:00:00Z',
   *   params: { rsiPeriod: { from: 7, to: 28, step: 1 } },
   * });
   * const leaderboard = await handle.result;
   * ```
   */
  sweep(req: SweepRequest, opts?: SweepOptions): Promise<Sweep> {
    return runSweep(req, opts);
  }

  /** List your submitted jobs whose results are still available. */
  getBacktests(query?: BacktestHistoryQuery): Promise<BacktestList> {
    return getBacktests(query);
  }

  /** Continue a page of backtest history with its original filters. */
  getNextBacktests(page: BacktestList): Promise<BacktestList | undefined> {
    return getNextBacktests(page);
  }

  /** Check a sweep request and its offsets without queuing runs. */
  validateSweep(req: SweepRequest, opts?: SweepOptions): Promise<SweepValidation> {
    return runValidateSweep(req, opts);
  }

  /** Request cancellation of a running sweep, or read its existing terminal status. */
  cancelSweep(locator: SweepLocator): Promise<SweepCancellation> {
    return cancelSweep(locator);
  }

  /**
   * Run one parameter grid over several of your datasets and rank every vector across all of
   * them: compile → executeSweepGroup, resolving once the platform has accepted the group and
   * handing back a {@link SweepGroup} that keeps polling in the background.
   *
   * Name the datasets with `collectionId` (and `excludeDatasetIds` to leave some out) or with
   * `datasetIds`. There is no prepare stage and no window: the platform prepares every dataset
   * itself, over the whole span of its current version.
   *
   * The returned promise rejects with {@link QTSStrategyCompileError} if compilation fails,
   * {@link QTSExecutionError} if the platform rejects the group — a dataset that cannot be
   * run, a group of fewer than two datasets, a grid over the limits, an `offset` that falls
   * outside a dataset's data, or a plan or concurrency limit — or {@link QTSCanceledError} if
   * the caller's signal fires before the group is accepted. A plain {@link QTSError} means the
   * request itself is malformed (naming both or neither of `collectionId`/`datasetIds`,
   * `excludeDatasetIds` without a collection, fewer than two `datasetIds`, or an empty or
   * non-advancing grid) and never reached the network.
   *
   * ```ts
   * const group = await qts.sweepGroup({
   *   strategy: source,
   *   collectionId: 'dc_3f9a1c2e7b0d4a5f',
   *   params: { rsiPeriod: { from: 7, to: 28, step: 1 } },
   * });
   * const { status, leaderboard } = await group.result;
   * ```
   */
  sweepGroup(req: SweepGroupRequest, opts?: SweepGroupOptions): Promise<SweepGroup> {
    return runSweepGroup(req, opts);
  }

  /** Check a sweep group’s grid and dataset offsets without queuing trials. */
  validateSweepGroup(req: SweepGroupRequest, opts?: SweepGroupOptions): Promise<SweepGroupValidation> {
    return runValidateSweepGroup(req, opts);
  }

  /**
   * Read a sweep group by its id, for a caller that no longer holds its handle. Pass the
   * `type` the group was submitted with (default `'ticker'`) and, optionally, the `rank` order
   * of the leaderboard. A running group answers with the datasets finished so far.
   *
   * @throws QTSError on any non-2xx response, with the HTTP status on `status`.
   */
  getSweepGroupResult(groupId: string, query?: SweepGroupResultQuery): Promise<SweepGroupResult> {
    return getSweepGroupResult(groupId, query);
  }

  /**
   * Request the cancellation of a sweep group by its id, for a caller that no longer holds its
   * handle. Pass the `type` the group was submitted with (default `'ticker'`).
   *
   * @throws QTSError on any non-2xx response, with the HTTP status on `status`.
   */
  cancelSweepGroup(groupId: string, locator?: SweepGroupLocator): Promise<SweepGroupCancellation> {
    return cancelSweepGroup(groupId, locator);
  }

  /**
   * Download one hour of raw tickers for an instrument as a {@link Blob}.
   * Defaults to Lastra; pass `{ format: 'parquet' }` for Parquet.
   */
  downloadTickers(args: DownloadHourArgs): Promise<Blob> {
    return downloadTickers(args);
  }

  /** Download one hour of klines for an instrument as a {@link Blob}. */
  downloadKlines(args: DownloadHourArgs): Promise<Blob> {
    return downloadKlines(args);
  }

  /** Download tickers and inspect timestamp units, provisional markers, and raw headers. */
  downloadTickersWithMetadata(args: DownloadHourArgs): Promise<DownloadResult> {
    return downloadTickersWithMetadata(args);
  }

  /** Download klines and inspect timestamp units, provisional markers, and raw headers. */
  downloadKlinesWithMetadata(args: DownloadHourArgs): Promise<DownloadResult> {
    return downloadKlinesWithMetadata(args);
  }

  /**
   * List the exchanges the platform serves. Each `id` is what every other
   * method takes as `exchangeId`.
   *
   * @throws QTSError on any non-2xx response, with the HTTP status on
   * `status`.
   */
  getExchanges(): Promise<Exchange[]> {
    return listExchanges();
  }

  /** @deprecated Use {@link QTSurfer.getExchanges}. */
  listExchanges(): Promise<Exchange[]> {
    return this.getExchanges();
  }

  /**
   * List a CEX exchange's instruments, each with the per-data-type `coverage`
   * that says which date windows are actually downloadable.
   *
   * Omitting `segment` asks for the exchange's **default** segment, which is
   * `'spot'` today. The API answers with a HAL envelope that this method
   * unwraps to the instrument array, so the envelope's `meta.segment`,
   * `meta.updatedAt` and segment-discovery `_links` do not reach you: if you
   * need certainty about which segment you are looking at, pass `segment`
   * explicitly rather than relying on the default.
   *
   * @param exchangeId exchange identifier, e.g. `binance`
   * @param segment catalogue segment discovered from the exchange; defaults to spot
   * @throws QTSError on any non-2xx response, with the HTTP status on
   * `status`, or if the exchange returns a DEX pool catalogue (use `getPools`).
   */
  getInstruments(
    exchangeId: string,
    segment?: InstrumentSegment,
  ): Promise<InstrumentDetail[]> {
    return listInstruments(exchangeId, segment);
  }

  /** Read a DEX exchange's pool array; omit the protocol to use its first segment. */
  getPools(exchangeId: string, segment?: string): Promise<PoolDetail[]> {
    return getPools(exchangeId, segment);
  }

  /** @deprecated Use {@link QTSurfer.getInstruments}. */
  listInstruments(exchangeId: string, segment?: InstrumentSegment): Promise<InstrumentDetail[]> {
    return this.getInstruments(exchangeId, segment);
  }

  /** Compile and register source, returning its id and declared parameter hints. */
  compileStrategy(source: string): Promise<CompiledStrategy> {
    return compileStrategy(source);
  }

  /** List owned datasets, optionally filtered by collection and deletion status. */
  getDatasets(options?: DatasetListOptions): Promise<Dataset[]> {
    return listDatasets(options);
  }

  /** @deprecated Use {@link QTSurfer.getDatasets}. */
  listDatasets(options?: DatasetListOptions): Promise<Dataset[]> {
    return this.getDatasets(options);
  }

  /** Create a dataset and return the one-time presigned upload session. */
  createDataset(request: CreateDatasetRequest): Promise<DatasetUpload> {
    return createDataset(request);
  }

  /** Start an external-history dataset import. */
  importDataset(request: DatasetImportRequest): Promise<DatasetImport> {
    return importDataset(request);
  }

  /** Read an external-history import's fetch and ingestion state. */
  getDatasetImport(datasetId: string, importId: string): Promise<DatasetImportState> {
    return getDatasetImport(datasetId, importId);
  }

  /** Read one dataset and its current-version metadata. */
  getDataset(datasetId: string): Promise<DatasetDetail> {
    return getDataset(datasetId);
  }

  /** Soft-delete a dataset. Existing backtests remain unaffected. */
  deleteDataset(datasetId: string): Promise<void> {
    return deleteDataset(datasetId);
  }

  /** Move a dataset to a collection, or pass `null` to move it to the root. */
  moveDataset(datasetId: string, collectionId: string | null): Promise<DatasetDetail> {
    return moveDataset(datasetId, collectionId);
  }

  /** List owned collections with their dataset counts. */
  getCollections(): Promise<Collection[]> {
    return getCollections();
  }

  /** Read a collection and its dataset counts. */
  getCollection(collectionId: string): Promise<Collection> {
    return getCollection(collectionId);
  }

  /** Create a collection with the given name and description. */
  createCollection(request: CollectionCreateRequest): Promise<Collection> {
    return createCollection(request);
  }

  /** Rename a collection or change its description. */
  updateCollection(collectionId: string, request: CollectionUpdateRequest): Promise<Collection> {
    return updateCollection(collectionId, request);
  }

  /** Delete a collection and return its datasets to the root. */
  deleteCollection(collectionId: string): Promise<CollectionDeleted> {
    return deleteCollection(collectionId);
  }

  /** PUT raw CSV bytes to a dataset upload session's presigned URL. */
  uploadDatasetFile(upload: DatasetUploadSession, file: BodyInit): Promise<void> {
    return uploadDatasetFile(upload, file, this.fetchImpl ?? globalThis.fetch);
  }

  /** Open or recover an upload session for another version of a dataset. */
  openDatasetUpload(datasetId: string): Promise<DatasetUploadSession> {
    return openDatasetUpload(datasetId);
  }

  /** Queue ingest after the upload PUT succeeds; poll {@link QTSurfer.getDatasetUpload}. */
  finalizeDatasetUpload(datasetId: string, uploadId: string): Promise<{ jobId: string }> {
    return finalizeDatasetUpload(datasetId, uploadId);
  }

  /** Read ingestion state for one upload session. */
  getDatasetUpload(datasetId: string, uploadId: string): Promise<DatasetUploadState> {
    return getDatasetUpload(datasetId, uploadId);
  }

  /**
   * Ask the platform to check that a registered strategy can actually run:
   * it instantiates the compiled class and drives it through a bounded
   * synthetic series, so a wiring fault surfaces here instead of at the first
   * backtest.
   *
   * **Idempotent, and two-outcome.** `queued: false` means a verdict already
   * existed for the current compilation and came back unchanged in `state` —
   * nothing was queued. `queued: true` means a check was just started, and is
   * **not** terminal: poll {@link QTSurfer.getStrategy} until `validation`
   * leaves `'pending'`. The discriminant reports whether work was *started*,
   * not whether a verdict *exists*, because a `queued: false` answer can
   * itself carry `validation: 'pending'` from a check an earlier call queued;
   * `state.validation` is what tells you that.
   *
   * **Poll with a deadline of your own.** `'pending'` is not guaranteed to
   * resolve — a queued check can go unreported for far longer than one takes,
   * which the platform eventually flags as `validationStalled`. Nothing about
   * the strategy is disproved when that happens, but a caller that waits for
   * a terminal verdict without a timeout can wait forever. This SDK ships no
   * polling helper for that reason: the timeout is the caller's policy.
   *
   * Whatever the verdict, it is a floor rather than a guarantee — see
   * {@link StrategyState}.
   *
   * @param strategyId the id returned when the strategy was compiled
   * @throws QTSError on any non-2xx response; a `404` (carried on `status`)
   * means no such registered strategy for this caller.
   */
  validateStrategy(strategyId: string): Promise<StrategyValidation> {
    return runValidateStrategy(strategyId);
  }

  /**
   * Read everything the platform records about a strategy: whether it is
   * registered at all, its validation verdict, the market data its compiled
   * class requires, and any engine notices the check raised. This is what to
   * poll after {@link QTSurfer.validateStrategy} returns `queued: true`, and
   * the only place a verdict is read from.
   *
   * Check `compiledAt` against `validatedAt` before trusting a verdict: the
   * strategy may have been recompiled since it was recorded, in which case
   * the verdict describes bytecode that is no longer what would run.
   * See {@link StrategyState} for why even a fresh `'passed'` is a floor
   * rather than a guarantee.
   *
   * @param strategyId the id returned when the strategy was compiled
   * @throws QTSError on any non-2xx response. A `404` (carried on `status`)
   * means exactly one thing — no such registered strategy for this caller.
   * It is never a stale or expired answer.
   */
  getStrategy(strategyId: string): Promise<StrategyState> {
    return getStrategy(strategyId);
  }

  /**
   * List your strategies, most recently compiled first. By default deleted
   * strategies are excluded; set `includeDeleted: true` to include them with
   * their `deletedAt`. Never `404`s — an empty array means you have none.
   * Each entry deliberately omits `validation`; check a specific strategy's
   * verdict with {@link QTSurfer.getStrategy}. See {@link StrategySummary}.
   *
   * @throws QTSError on any non-2xx response, with the HTTP status on
   * `status`.
   */
  getStrategies(options?: { includeDeleted?: boolean }): Promise<StrategySummary[]> {
    return listStrategies(options);
  }

  /** @deprecated Use {@link QTSurfer.getStrategies}. */
  listStrategies(options?: { includeDeleted?: boolean }): Promise<StrategySummary[]> {
    return this.getStrategies(options);
  }

  /**
   * Release a registered strategy: removes it from both {@link
   * QTSurfer.getStrategy} and {@link QTSurfer.getStrategies}.
   *
   * Backtests already run against this strategy are unaffected, and
   * re-submitting the same source afterwards registers a **new** strategy
   * with a **new** id rather than undeleting this one. Deleting your own
   * copy of a strategy never affects anyone else's copy of the same source
   * (e.g. a shared/marketplace listing).
   *
   * @param strategyId the id returned when the strategy was compiled
   * @throws QTSError on any non-2xx response; a `404` (carried on `status`)
   * means no such registered strategy for this caller.
   */
  deleteStrategy(strategyId: string): Promise<void> {
    return runDeleteStrategy(strategyId);
  }

  /**
   * Read back the exact source last submitted for a strategy id, whitespace
   * and comments included.
   *
   * A `404` (carried on `status`) covers two indistinguishable cases: the id
   * was never registered by you, or it resolves only through a shared/
   * marketplace reference that carries no source of its own.
   *
   * @param strategyId the id returned when the strategy was compiled
   */
  getStrategyCode(strategyId: string): Promise<string> {
    return getStrategyCode(strategyId);
  }

  // Future surface:
  //   TTL cache for exchanges / instruments
  //   jobs: { cancel, stream, result }
}
