import type {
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
} from '../livePaper';
import {
  authenticate as apiAuth,
  client as apiClient,
  mintLiveConnectionToken,
  type AuthTokenResponse,
  type BacktestList,
  type SweepGroupValidation,
  withNetworkFailoverFetch,
} from '@qtsurfer/api-client';
import { QTSAuthError, QTSError } from '../errors';
import {
  backtest as runBacktest,
  getBacktests,
  getNextBacktests,
  type BacktestHistoryQuery,
  type BacktestOptions,
  type BacktestRequest,
  type BacktestResult,
} from '../workflows/backtest';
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
} from '../workflows/catalog';
import {
  downloadKlines,
  downloadTickers,
  downloadTickersWithMetadata,
  downloadKlinesWithMetadata,
  type DownloadResult,
} from '../workflows/downloads';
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
} from '../workflows/datasets';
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
} from '../workflows/strategies';
import {
  sweep as runSweep,
  validateSweep as runValidateSweep,
  cancelSweep,
  type SweepLocator,
  type SweepCancellation,
  type Sweep,
  type SweepOptions,
  type SweepRequest,
} from '../workflows/sweep';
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
} from '../workflows/sweepGroup';
import type { DownloadHourArgs } from '../client';
import {
  getAccount as readAccount,
  getAccountUsage as readAccountUsage,
  readPlans,
  type PlansSnapshot,
} from '../account';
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
  getLiveRunPaper,
  getLiveRunPaperEquity,
  getNextLiveRunPaperEquity,
  getLiveSignals,
  getNextLiveSignals,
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
} from '../live';
import type {
  Account,
  AccountUsage,
  Plan,
  SweepValidation,
  AttachLiveSourceRequest,
  LiveListResponse,
  LivePaper,
  LivePaperEquityCurve,
  LiveParamsUpdateResult,
  LiveCommandResult,
  LiveRun,
  LiveRunDetail,
  LiveRunWithStream,
  LiveRunCompact,
  LiveSignalPage,
  LiveStreamRevoked,
  LiveStreamUrl,
  LiveInstrumentPage,
  LiveTradePage,
  SignalDeliveryPage,
  LiveAttachmentAccepted,
  PublicLiveListResponse,
  StartLiveRequest,
  UpdateLiveParamsRequest,
  UpdateLiveRequest,
} from '@qtsurfer/api-client';
import { InMemoryTokenStore, type TokenStore } from './tokenStore';

const APIKEY_ENV_VAR = 'QTSURFER_APIKEY';
const DEFAULT_BASE_URL = 'https://api.qtsurfer.net/v1';

export interface AuthOptions {
  /** Base URL of the QTSurfer API. Defaults to the public production endpoint. */
  baseUrl?: string;
  /** Custom token store. Defaults to {@link InMemoryTokenStore}. */
  store?: TokenStore;
  /** Inject a custom `fetch` (Node 20+, browser, or test mock). */
  fetch?: typeof fetch;
}

/**
 * Authenticated SDK session.
 *
 * Returned by {@link authenticate}. Wraps the underlying api-client, owns a JWT
 * (in memory by default, or in the provided {@link TokenStore}), and
 * transparently re-exchanges the apikey for a fresh JWT on 401.
 *
 * Multi-session note: the session mutates the api-client singleton config
 * on every call. Concurrent sessions in the same process will race; today
 * the SDK targets the one-session-per-process pattern.
 */
export class AuthenticatedClient {
  readonly baseUrl: string;
  private readonly apikey: string;
  private readonly store: TokenStore;
  private readonly fetchImpl: typeof fetch | undefined;
  private cached: AuthTokenResponse | null = null;
  private refreshing: Promise<AuthTokenResponse> | null = null;

  constructor(apikey: string, opts: AuthOptions = {}) {
    this.apikey = apikey;
    this.baseUrl = opts.baseUrl ?? DEFAULT_BASE_URL;
    this.store = opts.store ?? new InMemoryTokenStore();
    this.fetchImpl = withNetworkFailoverFetch(opts.fetch);
  }

  /** Currently cached token, if any. */
  get token(): AuthTokenResponse | null {
    return this.cached;
  }

  /** Force a fresh JWT exchange. Bypasses the cache. */
  async refresh(): Promise<AuthTokenResponse> {
    if (this.refreshing) return this.refreshing;
    this.refreshing = (async () => {
      const { data, error, response } = await apiAuth({
        baseUrl: this.baseUrl,
        headers: { 'X-API-Key': this.apikey },
        fetch: this.fetchImpl,
      });
      if (error || !data) {
        const message = error && typeof error === 'object'
          && 'message' in error && typeof error.message === 'string' ? ` — ${error.message}` : '';
        throw new QTSAuthError(
          `authenticate() failed: HTTP ${response?.status ?? 'unknown'}${message}`,
          error,
          response?.status,
          response?.headers?.get('Retry-After') ?? undefined,
        );
      }
      this.cached = data;
      await this.store.save(data);
      return data;
    })();
    try {
      return await this.refreshing;
    } finally {
      this.refreshing = null;
    }
  }

  /**
   * Load a previously-persisted token from the store. If none, mint one.
   * Called automatically by every workflow method.
   */
  async ensureToken(): Promise<AuthTokenResponse> {
    if (this.cached) return this.cached;
    const stored = await this.store.load();
    if (stored) {
      // Tokens persisted before resource/action scopes used a reserved empty list.
      // Migrate that representation without discarding the still-valid JWT.
      this.cached = Array.isArray(stored.scopes) ? { ...stored, scopes: {} } : stored;
      if (this.cached !== stored) await this.store.save(this.cached);
      return this.cached;
    }
    return this.refresh();
  }

  /** Drop the cached token (in memory and in the store). */
  async clear(): Promise<void> {
    this.cached = null;
    await this.store.clear();
  }

  /**
   * Run a call with the Bearer header pre-set; if it returns 401, refresh
   * once and retry. A second 401 surfaces to the caller.
   */
  private async withRefreshOn401<T>(call: () => Promise<T>): Promise<T> {
    await this.applyConfig();
    try {
      return await call();
    } catch (err) {
      if (!isUnauthorized(err)) throw err;
      this.cached = null;
      await this.refresh();
      await this.applyConfig();
      return call();
    }
  }

  async applyConfig(): Promise<void> {
    const token = await this.ensureToken();
    apiClient.setConfig({
      baseUrl: this.baseUrl,
      headers: { Authorization: `Bearer ${token.access_token}` },
      fetch: this.fetchImpl,
    });
  }

  /** Read every public plan from smallest to largest without minting a token. */
  async getPlans(): Promise<Plan[]> {
    const snapshot = await this.getPlansConditional();
    if (snapshot.notModified) throw new QTSError('Unexpected 304 for an unconditional plan read');
    return snapshot.plans;
  }

  /** Revalidate a cached public plan catalogue without minting a token. */
  getPlansConditional(ifNoneMatch?: string): Promise<PlansSnapshot> {
    return readPlans(ifNoneMatch, { baseUrl: this.baseUrl, fetch: this.fetchImpl });
  }

  getAccount(): Promise<Account> { return this.withRefreshOn401(() => readAccount()); }
  getAccountUsage(): Promise<AccountUsage> { return this.withRefreshOn401(() => readAccountUsage()); }
  startLive(strategyId: string, request: StartLiveRequest): Promise<LiveRunWithStream> {
    return this.withRefreshOn401(() => startLive(strategyId, request));
  }
  attachLiveSource(runId: string, request: AttachLiveSourceRequest): Promise<LiveAttachmentAccepted> {
    return this.withRefreshOn401(() => attachLiveSource(runId, request));
  }
  detachLiveSource(runId: string, attachmentId: string): Promise<LiveAttachmentAccepted> {
    return this.withRefreshOn401(() => detachLiveSource(runId, attachmentId));
  }
  getLive(strategyId: string): Promise<LiveRunWithStream> { return this.withRefreshOn401(() => getLive(strategyId)); }
  getLiveRun(runId: string): Promise<LiveRunDetail> { return this.withRefreshOn401(() => getLiveRun(runId)); }

  getLiveRunConditional(runId: string, ifNoneMatch?: string): Promise<LiveRunConditionalResult> {
    return this.withRefreshOn401(() => getLiveRunConditional(runId, ifNoneMatch));
  }

  listLiveRunDeliveries(runId: string, query?: LiveRunDeliveriesQuery): Promise<SignalDeliveryPage> {
    return this.withRefreshOn401(() => listLiveRunDeliveries(runId, query));
  }

  listLiveRunInstruments(runId: string, query?: LiveRunInstrumentsQuery): Promise<LiveInstrumentPage> {
    return this.withRefreshOn401(() => listLiveRunInstruments(runId, query));
  }

  listLiveRunTrades(runId: string, query?: LiveRunTradesQuery): Promise<LiveTradePage> {
    return this.withRefreshOn401(() => listLiveRunTrades(runId, query));
  }
  rotateLiveStream(runId: string): Promise<LiveStreamUrl> {
    return this.withRefreshOn401(() => rotateLiveStream(runId));
  }
  revokeLiveStream(runId: string): Promise<LiveStreamRevoked> {
    return this.withRefreshOn401(() => revokeLiveStream(runId));
  }
  stopLive(strategyId: string): Promise<LiveRun> { return this.withRefreshOn401(() => stopLive(strategyId)); }
  listLive(query?: { cursor?: string; limit?: number }): Promise<LiveListResponse> {
    return this.withRefreshOn401(() => listLive(query));
  }
  listPublicLive(query?: { cursor?: string; limit?: number }): Promise<PublicLiveListResponse> {
    return this.withRefreshOn401(() => listPublicLive(query));
  }
  getLiveRunPaperConditional(runId: string, ifNoneMatch?: string): Promise<LivePaperSnapshot<LivePaper>> {
    return this.withRefreshOn401(() => getLiveRunPaperConditional(runId, ifNoneMatch));
  }

  getLiveRunPaperEquityConditional(runId: string, query?: LivePaperEquityQuery, ifNoneMatch?: string): Promise<LivePaperSnapshot<LivePaperEquityCurve>> {
    return this.withRefreshOn401(() => getLiveRunPaperEquityConditional(runId, query, ifNoneMatch));
  }

  getLiveRunPaperEquityCurves(runId: string, query: LivePaperEquityCurvesQuery, ifNoneMatch?: string): Promise<LivePaperSnapshot<LivePaperEquityCurves>> {
    return this.withRefreshOn401(() => getLiveRunPaperEquityCurves(runId, query, ifNoneMatch));
  }

  getLiveRunPaperSummary(runId: string, query?: LivePaperSummaryQuery, ifNoneMatch?: string): Promise<LivePaperSnapshot<LivePaperSummary>> {
    return this.withRefreshOn401(() => getLiveRunPaperSummary(runId, query, ifNoneMatch));
  }

  getLiveRunPaperInstruments(runId: string, query?: LivePaperInstrumentsQuery, ifNoneMatch?: string): Promise<LivePaperSnapshot<LivePaperInstrumentList>> {
    return this.withRefreshOn401(() => getLiveRunPaperInstruments(runId, query, ifNoneMatch));
  }

  getNextLiveRunPaperInstruments(runId: string, page: LivePaperInstrumentList): Promise<LivePaperSnapshot<LivePaperInstrumentList> | undefined> {
    return this.withRefreshOn401(() => getNextLiveRunPaperInstruments(runId, page));
  }

  getLiveRunPaperPnl(runId: string, query?: LivePaperPnlQuery, ifNoneMatch?: string): Promise<LivePaperSnapshot<LivePaperPnl>> {
    return this.withRefreshOn401(() => getLiveRunPaperPnl(runId, query, ifNoneMatch));
  }

  getLivePaperRunsSummary(query?: LivePaperRunsSummaryQuery, ifNoneMatch?: string): Promise<LivePaperSnapshot<LivePaperRunsSummary>> {
    return this.withRefreshOn401(() => getLivePaperRunsSummary(query, ifNoneMatch));
  }

  getNextLivePaperRunsSummary(page: LivePaperRunsSummary): Promise<LivePaperSnapshot<LivePaperRunsSummary> | undefined> {
    return this.withRefreshOn401(() => getNextLivePaperRunsSummary(page));
  }

  getLivePaperAccounts(query?: LivePaperAccountsQuery, ifNoneMatch?: string): Promise<LivePaperSnapshot<LivePaperAccountList>> {
    return this.withRefreshOn401(() => getLivePaperAccounts(query, ifNoneMatch));
  }

  getNextLivePaperAccounts(page: LivePaperAccountList): Promise<LivePaperSnapshot<LivePaperAccountList> | undefined> {
    return this.withRefreshOn401(() => getNextLivePaperAccounts(page));
  }

  getLivePaperCurvesAcrossRuns(query?: LivePaperCurvesAcrossRunsQuery, ifNoneMatch?: string): Promise<LivePaperSnapshot<LivePaperCurvesAcrossRuns>> {
    return this.withRefreshOn401(() => getLivePaperCurvesAcrossRuns(query, ifNoneMatch));
  }

  getNextLivePaperCurvesAcrossRuns(page: LivePaperCurvesAcrossRuns): Promise<LivePaperSnapshot<LivePaperCurvesAcrossRuns> | undefined> {
    return this.withRefreshOn401(() => getNextLivePaperCurvesAcrossRuns(page));
  }

  getExchangeListings(exchangeId: string, query?: ExchangeListingsQuery): Promise<ExchangeListingPage> {
    return this.withRefreshOn401(() => getExchangeListings(exchangeId, query));
  }

  getNextExchangeListings(exchangeId: string, page: ExchangeListingPage): Promise<ExchangeListingPage | undefined> {
    return this.withRefreshOn401(() => getNextExchangeListings(exchangeId, page));
  }

  getLiveAttachmentSignals(runId: string, attachmentId: string): Promise<LiveAttachmentSignals> {
    return this.withRefreshOn401(() => getLiveAttachmentSignals(runId, attachmentId));
  }

  deleteLiveAttachmentSignals(runId: string, attachmentId: string): Promise<void> {
    return this.withRefreshOn401(() => deleteLiveAttachmentSignals(runId, attachmentId));
  }

  getLiveRunPaper(runId: string): Promise<LivePaper> {
    return this.withRefreshOn401(() => getLiveRunPaper(runId));
  }
  getLiveRunPaperEquity(runId: string, query?: LivePaperEquityQuery): Promise<LivePaperEquityCurve> {
    return this.withRefreshOn401(() => getLiveRunPaperEquity(runId, query));
  }
  getNextLiveRunPaperEquity(runId: string, page: LivePaperEquityCurve): Promise<LivePaperEquityCurve | undefined> {
    return this.withRefreshOn401(() => getNextLiveRunPaperEquity(runId, page));
  }
  updateLive(runId: string, request: UpdateLiveRequest): Promise<LiveRunCompact> {
    return this.withRefreshOn401(() => updateLive(runId, request));
  }
  updateLiveParams(runId: string, request: UpdateLiveParamsRequest): Promise<LiveParamsUpdateResult> {
    return this.withRefreshOn401(() => updateLiveParams(runId, request));
  }
  sendLiveCommand(runId: string, request: LiveCommandRequest): Promise<LiveCommandResult> {
    return this.withRefreshOn401(() => sendLiveCommand(runId, request));
  }
  getLiveSignals(runId: string, query?: LiveSignalsQuery): Promise<LiveSignalPage> {
    return this.withRefreshOn401(() => getLiveSignals(runId, query));
  }
  getNextLiveSignals(runId: string, page: LiveSignalPage): Promise<LiveSignalPage | undefined> {
    return this.withRefreshOn401(() => getNextLiveSignals(runId, page));
  }
  connectLive(runId: string, options: LiveConnectionOptions | LiveRunWatchOptions): Promise<LiveConnection> {
    return this.withRefreshOn401(() => LiveConnection.connect(runId, options, () => this.withRefreshOn401(async () => {
      const { data, error, response } = await mintLiveConnectionToken();
      if (error || !data) throw new QTSAuthError(`Live token request failed: HTTP ${response?.status ?? 'unknown'}`, error, response?.status, response?.headers?.get('Retry-After') ?? undefined);
      return data.token;
    })));
  }

  // ---- Workflow surface (mirrors QTSurfer) ----

  /**
   * Run a backtest end-to-end (compile → prepare → execute), sending the
   * currently cached token (minting one first if none is cached). Unlike
   * `downloadTickers()`/`downloadKlines()`, a `401` here is not auto-retried: the underlying
   * stage errors carry no HTTP status, so a token that expires mid-backtest
   * surfaces as `QTSPreparationError`/`QTSExecutionError` rather than
   * triggering a refresh.
   */
  executeBacktest(req: BacktestRequest, opts?: BacktestOptions): Promise<BacktestResult> {
    return this.withRefreshOn401(() => runBacktest(req, opts));
  }

  /** @deprecated Use {@link AuthenticatedClient.executeBacktest}. */
  backtest(req: BacktestRequest, opts?: BacktestOptions): Promise<BacktestResult> {
    return this.executeBacktest(req, opts);
  }

  /**
   * Run the full compile → prepare → executeSweep pipeline and resolve once the
   * platform has accepted the sweep, handing back a {@link Sweep} that keeps
   * polling the leaderboard in the background. See {@link QTSurfer.sweep} for
   * why the sweep is one call rather than composable stages, and
   * {@link Sweep.result} for how to read what it found.
   *
   * The currently cached token is sent (minting one first if none is cached),
   * but as with `backtest()` a `401` here is **not** auto-retried: the
   * underlying stage errors carry no HTTP status, so a token that expires
   * mid-pipeline surfaces as `QTSPreparationError`/`QTSExecutionError` rather
   * than triggering a refresh.
   *
   * The background leaderboard poll and {@link Sweep.sensitivity} sit outside
   * the policy for a second, independent reason: both run after this promise
   * has already resolved, so a token that expires while a sweep is in flight
   * surfaces on {@link Sweep.result} whatever the stage errors carry.
   */
  sweep(req: SweepRequest, opts?: SweepOptions): Promise<Sweep> {
    return this.withRefreshOn401(() => runSweep(req, opts));
  }

  /** List your submitted jobs whose results are still available. */
  getBacktests(query?: BacktestHistoryQuery): Promise<BacktestList> {
    return this.withRefreshOn401(() => getBacktests(query));
  }

  /** Continue a page of backtest history with its original filters. */
  getNextBacktests(page: BacktestList): Promise<BacktestList | undefined> {
    return this.withRefreshOn401(() => getNextBacktests(page));
  }

  /** Check a sweep request and its offsets without queuing runs. */
  validateSweep(req: SweepRequest, opts?: SweepOptions): Promise<SweepValidation> {
    return this.withRefreshOn401(() => runValidateSweep(req, opts));
  }

  /** Request cancellation of a running sweep, or read its existing terminal status. */
  cancelSweep(locator: SweepLocator): Promise<SweepCancellation> {
    return this.withRefreshOn401(() => cancelSweep(locator));
  }

  /**
   * Run one parameter grid over several of your datasets and rank every vector across all of
   * them, resolving once the platform has accepted the group and handing back a
   * {@link SweepGroup} that keeps polling in the background. See {@link QTSurfer.sweepGroup}.
   *
   * As with `sweep()`, a `401` here is **not** auto-retried: the stage errors carry no HTTP
   * status. The background poll, {@link SweepGroup.getResults} and {@link SweepGroup.cancel} run
   * after this promise has resolved and sit outside the refresh policy as well.
   */
  sweepGroup(req: SweepGroupRequest, opts?: SweepGroupOptions): Promise<SweepGroup> {
    return this.withRefreshOn401(() => runSweepGroup(req, opts));
  }

  /** Check a sweep group’s grid and dataset offsets without queuing trials. */
  validateSweepGroup(req: SweepGroupRequest, opts?: SweepGroupOptions): Promise<SweepGroupValidation> {
    return this.withRefreshOn401(() => runValidateSweepGroup(req, opts));
  }

  /** Read a sweep group by its id. Refreshes the token once on `401`. See {@link QTSurfer.getSweepGroupResult}. */
  getSweepGroupResult(groupId: string, query?: SweepGroupResultQuery): Promise<SweepGroupResult> {
    return this.withRefreshOn401(() => getSweepGroupResult(groupId, query));
  }

  /** Request the cancellation of a sweep group by its id. Refreshes the token once on `401`. */
  cancelSweepGroup(groupId: string, locator?: SweepGroupLocator): Promise<SweepGroupCancellation> {
    return this.withRefreshOn401(() => cancelSweepGroup(groupId, locator));
  }

  /** Download one hour of raw tickers. Refreshes the token once on `401` before retrying. */
  downloadTickers(args: DownloadHourArgs): Promise<Blob> {
    return this.withRefreshOn401(() => downloadTickers(args));
  }

  /** Download one hour of klines. Refreshes the token once on `401` before retrying. */
  downloadKlines(args: DownloadHourArgs): Promise<Blob> {
    return this.withRefreshOn401(() => downloadKlines(args));
  }

  /** Download tickers with timestamp/provisional metadata. Refreshes once on `401`. */
  downloadTickersWithMetadata(args: DownloadHourArgs): Promise<DownloadResult> {
    return this.withRefreshOn401(() => downloadTickersWithMetadata(args));
  }

  /** Download klines with timestamp/provisional metadata. Refreshes once on `401`. */
  downloadKlinesWithMetadata(args: DownloadHourArgs): Promise<DownloadResult> {
    return this.withRefreshOn401(() => downloadKlinesWithMetadata(args));
  }

  /**
   * List the exchanges the platform serves. Refreshes the token once on `401`
   * before retrying.
   */
  getExchanges(): Promise<Exchange[]> {
    return this.withRefreshOn401(() => listExchanges());
  }

  /** @deprecated Use {@link AuthenticatedClient.getExchanges}. */
  listExchanges(): Promise<Exchange[]> {
    return this.getExchanges();
  }

  /**
   * List an exchange's instruments, optionally for a specific segment.
   * Refreshes the token once on `401` before retrying. See
   * {@link QTSurfer.getInstruments} for what the unwrapped HAL envelope leaves
   * out.
   */
  getInstruments(
    exchangeId: string,
    segment?: InstrumentSegment,
  ): Promise<InstrumentDetail[]> {
    return this.withRefreshOn401(() => listInstruments(exchangeId, segment));
  }

  /** Read a DEX exchange's pool array. Refreshes once on `401`. */
  getPools(exchangeId: string, segment?: string): Promise<PoolDetail[]> {
    return this.withRefreshOn401(() => getPools(exchangeId, segment));
  }

  /** @deprecated Use {@link AuthenticatedClient.getInstruments}. */
  listInstruments(exchangeId: string, segment?: InstrumentSegment): Promise<InstrumentDetail[]> {
    return this.getInstruments(exchangeId, segment);
  }

  /** Compile and register source, returning its id and declared parameter hints. */
  compileStrategy(source: string): Promise<CompiledStrategy> {
    return this.withRefreshOn401(() => compileStrategy(source));
  }

  /** List owned datasets, optionally filtered by collection and deletion status. */
  getDatasets(options?: DatasetListOptions): Promise<Dataset[]> {
    return this.withRefreshOn401(() => listDatasets(options));
  }

  /** @deprecated Use {@link AuthenticatedClient.getDatasets}. */
  listDatasets(options?: DatasetListOptions): Promise<Dataset[]> {
    return this.getDatasets(options);
  }

  /** Create a dataset and return its one-time presigned upload session. */
  createDataset(request: CreateDatasetRequest): Promise<DatasetUpload> {
    return this.withRefreshOn401(() => createDataset(request));
  }

  /** Start an external-history dataset import. Refreshes once on 401. */
  importDataset(request: DatasetImportRequest): Promise<DatasetImport> {
    return this.withRefreshOn401(() => importDataset(request));
  }

  /** Read an external-history import's state. Refreshes once on 401. */
  getDatasetImport(datasetId: string, importId: string): Promise<DatasetImportState> {
    return this.withRefreshOn401(() => getDatasetImport(datasetId, importId));
  }

  /** Read a dataset and its current-version metadata. Refreshes once on 401. */
  getDataset(datasetId: string): Promise<DatasetDetail> {
    return this.withRefreshOn401(() => getDataset(datasetId));
  }

  /** Soft-delete a dataset. Refreshes once on 401. */
  deleteDataset(datasetId: string): Promise<void> {
    return this.withRefreshOn401(() => deleteDataset(datasetId));
  }

  /** Move a dataset to a collection, or pass `null` to move it to the root. */
  moveDataset(datasetId: string, collectionId: string | null): Promise<DatasetDetail> {
    return this.withRefreshOn401(() => moveDataset(datasetId, collectionId));
  }

  /** List owned collections with their dataset counts. */
  getCollections(): Promise<Collection[]> {
    return this.withRefreshOn401(() => getCollections());
  }

  /** Read a collection and its dataset counts. */
  getCollection(collectionId: string): Promise<Collection> {
    return this.withRefreshOn401(() => getCollection(collectionId));
  }

  /** Create a collection with the given name and description. */
  createCollection(request: CollectionCreateRequest): Promise<Collection> {
    return this.withRefreshOn401(() => createCollection(request));
  }

  /** Rename a collection or change its description. */
  updateCollection(collectionId: string, request: CollectionUpdateRequest): Promise<Collection> {
    return this.withRefreshOn401(() => updateCollection(collectionId, request));
  }

  /** Delete a collection and return its datasets to the root. */
  deleteCollection(collectionId: string): Promise<CollectionDeleted> {
    return this.withRefreshOn401(() => deleteCollection(collectionId));
  }

  /** PUT raw CSV bytes to the upload session's presigned URL. */
  uploadDatasetFile(upload: DatasetUploadSession, file: BodyInit): Promise<void> {
    return uploadDatasetFile(upload, file, this.fetchImpl ?? globalThis.fetch);
  }

  /** Open or recover an upload session for another version of a dataset. */
  openDatasetUpload(datasetId: string): Promise<DatasetUploadSession> {
    return this.withRefreshOn401(() => openDatasetUpload(datasetId));
  }

  /** Queue ingest after upload succeeds. Refreshes once on 401. */
  finalizeDatasetUpload(datasetId: string, uploadId: string): Promise<{ jobId: string }> {
    return this.withRefreshOn401(() => finalizeDatasetUpload(datasetId, uploadId));
  }

  /** Read ingestion state for one upload session. Refreshes once on 401. */
  getDatasetUpload(datasetId: string, uploadId: string): Promise<DatasetUploadState> {
    return this.withRefreshOn401(() => getDatasetUpload(datasetId, uploadId));
  }

  /**
   * Ask the platform to check that a registered strategy can actually run.
   * Refreshes the token once on `401` before retrying. Two-outcome — see
   * {@link QTSurfer.validateStrategy}; `queued: true` is not terminal and
   * must be followed by polling {@link AuthenticatedClient.getStrategy} under a
   * deadline of your own.
   */
  validateStrategy(strategyId: string): Promise<StrategyValidation> {
    return this.withRefreshOn401(() => runValidateStrategy(strategyId));
  }

  /**
   * Read a strategy's recorded state, including its validation verdict.
   * Refreshes the token once on `401` before retrying. See
   * {@link StrategyState} for why a `'passed'` verdict is a floor rather than
   * a guarantee.
   */
  getStrategy(strategyId: string): Promise<StrategyState> {
    return this.withRefreshOn401(() => getStrategy(strategyId));
  }

  /**
   * List strategies, most recently compiled first. Pass `includeDeleted: true`
   * to include deleted entries with `deletedAt`. Refreshes the token once on
   * `401` before retrying. See
   * {@link QTSurfer.getStrategies}.
   */
  getStrategies(options?: { includeDeleted?: boolean }): Promise<StrategySummary[]> {
    return this.withRefreshOn401(() => listStrategies(options));
  }

  /** @deprecated Use {@link AuthenticatedClient.getStrategies}. */
  listStrategies(options?: { includeDeleted?: boolean }): Promise<StrategySummary[]> {
    return this.getStrategies(options);
  }

  /**
   * Release a registered strategy. Refreshes the token once on `401` before
   * retrying. See {@link QTSurfer.deleteStrategy} for what this does and
   * does not undo.
   */
  deleteStrategy(strategyId: string): Promise<void> {
    return this.withRefreshOn401(() => runDeleteStrategy(strategyId));
  }

  /**
   * Read back a strategy's exact registered source. Refreshes the token
   * once on `401` before retrying. See {@link QTSurfer.getStrategyCode} for
   * what its `404` covers.
   */
  getStrategyCode(strategyId: string): Promise<string> {
    return this.withRefreshOn401(() => getStrategyCode(strategyId));
  }
}

/**
 * Exchange a long-lived API key for an authenticated session.
 *
 * If `apikey` is omitted, the SDK reads `QTSURFER_APIKEY` from the
 * environment. The returned {@link AuthenticatedClient} caches the JWT,
 * refreshes it on 401, and exposes the same surface as `QTSurfer`
 * (`executeBacktest`, `sweep`, `sweepGroup`, `downloadTickers`, `downloadKlines`, `getExchanges`,
 * `getInstruments`, `compileStrategy`, `validateStrategy`, `getStrategy`,
 * `getStrategies`, `deleteStrategy`, `getStrategyCode`).
 *
 * @throws {QTSAuthError} if no apikey is available or token issuance is rejected.
 * A `403` / `apikey_without_scopes` requires a key with at least one resource/action
 * grant; this rejection is not retried automatically.
 */
export async function authenticate(
  apikey?: string,
  opts: AuthOptions = {},
): Promise<AuthenticatedClient> {
  const resolved = apikey ?? readEnvApikey();
  if (!resolved) {
    throw new QTSAuthError(
      `authenticate() requires an apikey (argument or ${APIKEY_ENV_VAR} env var)`,
    );
  }
  const session = new AuthenticatedClient(resolved, opts);
  await session.applyConfig();
  return session;
}

function readEnvApikey(): string | undefined {
  // `process` is undefined in browser bundlers; guard explicitly.
  if (typeof process === 'undefined' || !process.env) return undefined;
  const value = process.env[APIKEY_ENV_VAR];
  return value && value.length > 0 ? value : undefined;
}

function isUnauthorized(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  // SDK-thrown errors (QTSDownloadError, etc.) carry the HTTP status on
  // a top-level `status` field. Workflow errors that don't yet expose
  // status default to non-401.
  const maybeStatus = (err as { status?: unknown }).status;
  if (typeof maybeStatus === 'number' && maybeStatus === 401) return true;
  return false;
}
