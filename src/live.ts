import { Centrifuge, type Subscription } from 'centrifuge';
import {
  getLive as apiGetLive,
  getLiveRun as apiGetLiveRun,
  getLiveRunSignals as apiGetLiveRunSignals,
  getLiveAttachmentSignals as apiGetLiveAttachmentSignals,
  deleteLiveAttachmentSignals as apiDeleteLiveAttachmentSignals,
  attachLiveSource as apiAttachLiveSource,
  detachLiveSource as apiDetachLiveSource,
  sendLiveCommand as apiSendLiveCommand,
  listPublicLive as apiListPublicLive,
  listLive as apiListLive,
  listLiveRunDeliveries as apiListLiveRunDeliveries,
  listLiveRunInstruments as apiListLiveRunInstruments,
  listLiveRunTrades as apiListLiveRunTrades,
  mintLiveConnectionToken,
  startLive as apiStartLive,
  stopLive as apiStopLive,
  updateLive as apiUpdateLive,
  updateLiveParams as apiUpdateLiveParams,
  rotateLiveStream as apiRotateLiveStream,
  revokeLiveStream as apiRevokeLiveStream,
  type LiveRun,
  type LiveRunDetail,
  type LiveRunWithStream,
  type LiveRunCompact,
  type LiveCommandResult,
  type LiveParamsUpdateResult,
  type LiveSignal,
  type LiveSignalPage,
  type GetLiveRunSignalsData,
  type ListLiveRunDeliveriesData,
  type ListLiveRunInstrumentsData,
  type ListLiveRunTradesData,
  type LiveInstrumentPage,
  type LiveTradePage,
  type SignalDeliveryPage,
  type LiveStreamRevoked,
  type LiveStreamUrl,
  type LiveListResponse,
  type PublicLiveListResponse,
  type StartLiveRequest,
  type AttachLiveSourceRequest,
  type LiveAttachmentAccepted,
  type LiveAttachmentSignals,
  type UpdateLiveParamsRequest,
  type UpdateLiveRequest,
} from '@qtsurfer/api-client';
import { QTSError } from './errors';
import { requestFailed } from './internal/requestError';

/** Default Centrifugo endpoint for the QTSurfer staging API. */
export const DEFAULT_LIVE_URL = 'wss://rt.qtsurfer.net/connection/websocket';

/** A notice naming the parts of a live run to read again. */
export interface LiveRunChange {
  v: 1;
  runId: string;
  /** Recognized values are `run`, `attachments`, and `deliveries`. Ignore values you do not know. */
  changed: string[];
  atMs: number;
}

/** Callbacks for one run's signals, and optionally its run-change notices. */
export interface LiveConnectionOptions {
  /** Override the Centrifugo endpoint, for example in an integration test. */
  url?: string;
  /** Called for every signal published while subscribed. REST-only system signals are excluded. */
  onSignal: (signal: LiveSignal, offset?: number) => void;
  /** Receive best-effort run changes on the owner-only channel in addition to signals. */
  onRunChange?: (notice: LiveRunChange) => void;
  /** Read current REST state here after every successful run-change subscription, including reconnects. */
  onRunSubscribed?: () => void;
  /** Called when Centrifugo reports an asynchronous transport error or terminal unsubscribe. */
  onError?: (error: unknown) => void;
}

/** Connect to an owned run for change notices without subscribing to its signals. */
export interface LiveRunWatchOptions extends Omit<LiveConnectionOptions, 'onSignal' | 'onRunChange'> {
  onSignal?: undefined;
  onRunChange: (notice: LiveRunChange) => void;
}

/** Thrown when a recorded-signal cursor fell behind the server's retention window. */
export class LiveSignalCursorExpiredError extends QTSError {}

/** Filters, order, and cursor for retained signals. */
export type LiveSignalsQuery = NonNullable<GetLiveRunSignalsData['query']>;
export type LiveRunDeliveriesQuery = NonNullable<ListLiveRunDeliveriesData['query']>;
export type LiveRunInstrumentsQuery = NonNullable<ListLiveRunInstrumentsData['query']>;
export type LiveRunTradesQuery = NonNullable<ListLiveRunTradesData['query']>;

/** The result of reading a run with an optional cache validator. */
export type LiveRunConditionalResult =
  | { notModified: true; etag: string | undefined }
  | { notModified: false; etag: string | undefined; run: LiveRunDetail };

/** Command text and optional strategy-defined values delivered to each execution. */
export interface LiveCommandRequest {
  command: string;
  properties?: Record<string, unknown>;
}

/** Position within the retained WebSocket signal stream. */
export interface LiveSignalHistoryPosition {
  offset: number;
  epoch: string;
}

/** One retained signal with the offset it carried when published. */
export interface LiveSignalHistoryEntry {
  data: LiveSignal;
  offset: number;
}

/** Retained sandbox signals and the channel's current stream position. */
export interface LiveSignalHistory extends LiveSignalHistoryPosition {
  publications: LiveSignalHistoryEntry[];
}

/** Options for reading the channel's retained sandbox signals. */
export interface LiveSignalHistoryOptions {
  /** Maximum number of signals to request, default 300. Zero reads only the position. */
  limit?: number;
  /** Return only signals after this position. */
  since?: LiveSignalHistoryPosition;
}

/** Start the compiled strategy's single live run. */
export async function startLive(strategyId: string, request: StartLiveRequest): Promise<LiveRunWithStream> {
  const { data, error, response } = await apiStartLive({ path: { strategyId }, body: request });
  if (error) throw requestFailed('start live call', error, response?.status);
  if (!data) throw new QTSError('Empty start-live response');
  return data;
}

/**
 * Attach a source to a waiting or running live run. The `202` confirms
 * acceptance, not that the source is already attached; read the run's
 * `attachments` with {@link getLiveRun} to follow its state. Reuse `ref` when
 * retrying an ambiguous request so the API returns the same attachment.
 */
export async function attachLiveSource(
  runId: string,
  request: AttachLiveSourceRequest,
): Promise<LiveAttachmentAccepted> {
  const { data, error, response } = await apiAttachLiveSource({ path: { runId }, body: request });
  if (error) throw requestFailed('attach live source call', error, response?.status);
  if (!data) throw new QTSError('Empty attach-live-source response');
  return data;
}

/**
 * Detach one source without stopping the run. The `202` confirms acceptance;
 * read the run's `attachments` with {@link getLiveRun} to follow it to
 * `DETACHED`.
 */
export async function detachLiveSource(
  runId: string,
  attachmentId: string,
): Promise<LiveAttachmentAccepted> {
  const { data, error, response } = await apiDetachLiveSource({ path: { runId, attachmentId } });
  if (error) throw requestFailed('detach live source call', error, response?.status);
  if (!data) throw new QTSError('Empty detach-live-source response');
  return data;
}

/** Read an attachment's recording status and the download URLs for its Lastra files. */
export async function getLiveAttachmentSignals(runId: string, attachmentId: string): Promise<LiveAttachmentSignals> {
  const { data, error, response } = await apiGetLiveAttachmentSignals({ path: { runId, attachmentId } });
  if (error) throw requestFailed('get live attachment signals call', error, response?.status);
  if (!data) throw new QTSError('Empty attachment signals response');
  return data;
}

/** Delete the recorded signal files of an attachment. */
export async function deleteLiveAttachmentSignals(runId: string, attachmentId: string): Promise<void> {
  const { error, response } = await apiDeleteLiveAttachmentSignals({ path: { runId, attachmentId } });
  if (error) throw requestFailed('delete live attachment signals call', error, response?.status);
}

/** Read a strategy's current live run. */
export async function getLive(strategyId: string): Promise<LiveRunWithStream> {
  const { data, error, response } = await apiGetLive({ path: { strategyId } });
  if (error) throw requestFailed('get live call', error, response?.status);
  if (!data) throw new QTSError('Empty get-live response');
  return data;
}

/** Read one of your live runs by its id, including its last-change time and latest counters. */
export async function getLiveRun(runId: string): Promise<LiveRunDetail> {
  const { data, error, response } = await apiGetLiveRun({ path: { runId } });
  if (error) throw requestFailed('get live run call', error, response?.status);
  if (!data) throw new QTSError('Empty get-live-run response');
  return data;
}

/** Read a run and its ETag, or report that the cached representation is still valid. */
export async function getLiveRunConditional(
  runId: string,
  ifNoneMatch?: string,
): Promise<LiveRunConditionalResult> {
  const { data, error, response } = await apiGetLiveRun({
    path: { runId },
    ...(ifNoneMatch === undefined ? {} : { headers: { 'If-None-Match': ifNoneMatch } }),
    throwOnError: false,
  });
  const etag = response?.headers.get('ETag') ?? undefined;
  if (response?.status === 304) return { notModified: true, etag };
  if (error) throw requestFailed('get live run call', error, response?.status);
  if (!data) throw new QTSError('Empty get-live-run response');
  return { notModified: false, etag, run: data };
}

/** Read the run's deliveries across its signal subscriptions. */
export async function listLiveRunDeliveries(runId: string, query?: LiveRunDeliveriesQuery): Promise<SignalDeliveryPage> {
  const { data, error, response } = await apiListLiveRunDeliveries({ path: { runId }, query });
  if (error) throw requestFailed('list live run deliveries call', error, response?.status);
  if (!data) throw new QTSError('Empty live run deliveries response');
  return data;
}

/** Read the run's current and past instruments, current instruments first. */
export async function listLiveRunInstruments(runId: string, query?: LiveRunInstrumentsQuery): Promise<LiveInstrumentPage> {
  const { data, error, response } = await apiListLiveRunInstruments({ path: { runId }, query });
  if (error) throw requestFailed('list live run instruments call', error, response?.status);
  if (!data) throw new QTSError('Empty live run instruments response');
  return data;
}

/** Read closed paper trades, newest first. */
export async function listLiveRunTrades(runId: string, query?: LiveRunTradesQuery): Promise<LiveTradePage> {
  const { data, error, response } = await apiListLiveRunTrades({ path: { runId }, query });
  if (error) throw requestFailed('list live run trades call', error, response?.status);
  if (!data) throw new QTSError('Empty live run trades response');
  return data;
}

/** List live runs owned by the authenticated account. */
export async function listLive(query?: { cursor?: string; limit?: number }): Promise<LiveListResponse> {
  const { data, error, response } = await apiListLive({ query });
  if (error) throw requestFailed('list live call', error, response?.status);
  if (!data) throw new QTSError('Empty live-list response');
  return data;
}

/** Stop a strategy's active live run. */
export async function stopLive(strategyId: string): Promise<LiveRun> {
  const { data, error, response } = await apiStopLive({ path: { strategyId } });
  if (error) throw requestFailed('stop live call', error, response?.status);
  if (!data) throw new QTSError('Empty stop-live response');
  return data;
}

/** List publicly visible live runs. */
export async function listPublicLive(query?: { cursor?: string; limit?: number }): Promise<PublicLiveListResponse> {
  const { data, error, response } = await apiListPublicLive({ query });
  if (error) throw requestFailed('list public live call', error, response?.status);
  if (!data) throw new QTSError('Empty public-live response');
  return data;
}

/** Change mutable run metadata such as visibility. */
export async function updateLive(runId: string, request: UpdateLiveRequest): Promise<LiveRunCompact> {
  const { data, error, response } = await apiUpdateLive({ path: { runId }, body: request });
  if (error) throw requestFailed('update live call', error, response?.status);
  if (!data) throw new QTSError('Empty update-live response');
  return data;
}

/** Rotate a running run's stream URL and retire the previous URL. */
export async function rotateLiveStream(runId: string): Promise<LiveStreamUrl> {
  const { data, error, response } = await apiRotateLiveStream({ path: { runId } });
  if (error) throw requestFailed('rotate live stream call', error, response?.status);
  if (!data) throw new QTSError('Empty rotate-live-stream response');
  return data;
}

/** Revoke a run's stream URL permanently; this does not stop the run. */
export async function revokeLiveStream(runId: string): Promise<LiveStreamRevoked> {
  const { data, error, response } = await apiRevokeLiveStream({ path: { runId } });
  if (error) throw requestFailed('revoke live stream call', error, response?.status);
  if (!data) throw new QTSError('Empty revoke-live-stream response');
  return data;
}

/** Update parameters through REST. A waiting run stores the values and omits `effectiveAtMs`. */
export async function updateLiveParams(
  runId: string,
  request: UpdateLiveParamsRequest,
): Promise<LiveParamsUpdateResult> {
  const { data, error, response } = await apiUpdateLiveParams({ path: { runId }, body: request });
  if (error) throw requestFailed('update live parameters call', error, response?.status);
  if (!data) throw new QTSError('Empty update-live-parameters response');
  return data;
}

/**
 * Deliver a transient command to every execution behind an owned live run.
 * A successful response means accepted for delivery, not handled by the
 * strategy. Commands are not persisted or idempotent; use parameters for
 * values that must survive execution restarts.
 */
export async function sendLiveCommand(
  runId: string,
  request: LiveCommandRequest,
): Promise<LiveCommandResult> {
  const { data, error, response } = await apiSendLiveCommand({ path: { runId }, body: request });
  if (error) throw requestFailed('send live command call', error, response?.status);
  if (!data) throw new QTSError('Empty send-live-command response');
  return data;
}

/**
 * Read a page of retained signals for a live run.
 *
 * Use the returned {@link LiveSignalPage}'s `_links.next.href` to obtain the
 * cursor for the next page. If the requested cursor is older than retention,
 * this throws
 * {@link LiveSignalCursorExpiredError}; resume without a cursor to start at
 * the earliest retained position (oldest first) or the newest page (newest first).
 * A filtered page can be empty and still have a continuation. Pause between
 * reads when following a run and no more pages are available.
 */
export async function getLiveSignals(
  runId: string,
  query?: LiveSignalsQuery,
): Promise<LiveSignalPage> {
  const { data, error, response } = await apiGetLiveRunSignals({ path: { runId }, query });
  if (response?.status === 410) {
    throw new LiveSignalCursorExpiredError('Live signal cursor expired; restart without a cursor.', error, response.status);
  }
  if (error) throw requestFailed('get live signals call', error, response?.status);
  if (!data) throw new QTSError('Empty live-signals response');
  return data;
}

/** Continue a retained-signal page without requiring callers to parse its HAL link. */
export async function getNextLiveSignals(
  runId: string,
  page: LiveSignalPage,
): Promise<LiveSignalPage | undefined> {
  const href = page._links?.next?.href;
  if (!href) return undefined;
  const params = new URL(href, 'https://api.qtsurfer.invalid').searchParams;
  const cursor = params.get('cursor');
  if (!cursor) throw new QTSError('Live signal continuation link has no cursor');
  return getLiveSignals(runId, {
    cursor,
    ...(params.has('instrument') ? { instrument: params.get('instrument')! } : {}),
    ...(params.has('limit') ? { limit: Number(params.get('limit')) } : {}),
    ...(params.has('sinceMs') ? { sinceMs: Number(params.get('sinceMs')) } : {}),
    ...(params.has('type') ? { type: params.get('type')! } : {}),
    ...(params.has('instrumentId') ? { instrumentId: params.get('instrumentId')! } : {}),
    ...(params.has('kind') ? { kind: params.get('kind')! } : {}),
    ...(params.has('order') ? { order: params.get('order') as LiveSignalsQuery['order'] } : {}),
  });
}

/**
 * A managed connection to one run’s Live Execution channels.
 *
 * The official Centrifugo client handles reconnects, pings and token-refresh
 * scheduling. This wrapper supplies fresh QTSurfer connection tokens and maps
 * the QTSurfer channel and RPC contracts to typed SDK methods.
 */
export class LiveConnection {
  private constructor(
    private readonly centrifuge: Centrifuge,
    private readonly runId: string,
    private readonly signalSubscription: Subscription | undefined,
  ) {}

  /** Connect to the requested signal or owner-only run-change channels. */
  static async connect(
    runId: string,
    options: LiveConnectionOptions | LiveRunWatchOptions,
    tokenProvider: () => Promise<string> = mintToken,
  ): Promise<LiveConnection> {
    const token = await tokenProvider();
    const centrifuge = new Centrifuge(options.url ?? DEFAULT_LIVE_URL, {
      token,
      getToken: tokenProvider,
    });
    centrifuge.on('error', (context) => options.onError?.(context));

    const { onSignal, onRunChange, onRunSubscribed, onError } = options;
    const signalSubscription = onSignal ? centrifuge.newSubscription(`sig:${runId}`) : undefined;
    signalSubscription?.on('publication', (context) => {
      onSignal?.(context.data as LiveSignal, context.offset);
    });

    const runSubscription = onRunChange ? centrifuge.newSubscription(`run:${runId}`) : undefined;
    runSubscription?.on('publication', (context) => {
      onRunChange?.(context.data as LiveRunChange);
    });
    if (onRunSubscribed) runSubscription?.on('subscribed', onRunSubscribed);

    try {
      centrifuge.connect();
      await centrifuge.ready();
      await Promise.all([signalSubscription, runSubscription].map(async (subscription) => {
        if (!subscription) return;
        let refusal: unknown;
        subscription.on('unsubscribed', (context) => {
          refusal = context;
          onError?.(context);
        });
        subscription.subscribe();
        try {
          await subscription.ready();
        } catch (error) {
          throw refusal ?? error;
        }
      }));
      return new LiveConnection(centrifuge, runId, signalSubscription);
    } catch (error) {
      centrifuge.disconnect();
      throw error;
    }
  }

  /**
   * Read the signals retained on this subscribed channel, oldest first.
   * The channel retains a limited number of sandbox signals for a limited
   * time. Subscribing and reconnecting do not replay them.
   * A lost stream position rejects with Centrifugo error 112; retry without
   * `since`, and use REST `getLiveSignals()` for anything no longer retained.
   */
  async getSignalHistory(options: LiveSignalHistoryOptions = {}): Promise<LiveSignalHistory> {
    if (!this.signalSubscription) throw new QTSError('Connect with onSignal to read signal history');
    const result = await this.signalSubscription.history({ limit: options.limit ?? 300, since: options.since });
    return {
      publications: result.publications.map((publication) => {
        if (publication.offset === undefined) {
          throw new QTSError('Live signal history publication has no offset');
        }
        return { data: publication.data as LiveSignal, offset: publication.offset };
      }),
      epoch: result.epoch,
      offset: result.offset,
    };
  }

  /** Update this run's parameters via `live.params`. A waiting run stores the values and omits `effectiveAtMs`. */
  async updateParams(params: Record<string, string>): Promise<LiveParamsUpdateResult> {
    const result = await this.centrifuge.rpc('live.params', { runId: this.runId, params });
    return result.data as LiveParamsUpdateResult;
  }

  /** Stop reconnecting and close the WebSocket. */
  disconnect(): void {
    this.centrifuge.disconnect();
  }
}

async function mintToken(): Promise<string> {
  const { data, error, response } = await mintLiveConnectionToken();
  if (error) throw requestFailed('live connection-token call', error, response?.status);
  if (!data) throw new QTSError('Empty live connection-token response');
  return data.token;
}

export {
  getLiveRunPaper,
  getLiveRunPaperEquity,
  getNextLiveRunPaperEquity,
  type LivePaperEquityQuery,
} from './livePaper';
