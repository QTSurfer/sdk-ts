import {
  getLiveRunPaper as apiGetLiveRunPaper,
  getLiveRunPaperEquity as apiGetLiveRunPaperEquity,
  getLiveRunPaperSummary as apiGetLiveRunPaperSummary,
  getLiveRunPaperInstruments as apiGetLiveRunPaperInstruments,
  getLiveRunPaperPnl as apiGetLiveRunPaperPnl,
  getLivePaperRunsSummary as apiGetLivePaperRunsSummary,
  getLivePaperAccounts as apiGetLivePaperAccounts,
  getLivePaperCurvesAcrossRuns as apiGetLivePaperCurvesAcrossRuns,
  type GetLiveRunPaperEquityData,
  type GetLiveRunPaperSummaryData,
  type GetLiveRunPaperInstrumentsData,
  type GetLiveRunPaperPnlData,
  type GetLivePaperRunsSummaryData,
  type GetLivePaperAccountsData,
  type GetLivePaperCurvesAcrossRunsData,
  type LivePaper,
  type LivePaperEquityCurve,
  type LivePaperEquityCurves,
  type LivePaperSummary,
  type LivePaperInstrumentList,
  type LivePaperPnl,
  type LivePaperRunsSummary,
  type LivePaperAccountList,
  type LivePaperCurvesAcrossRuns,
} from '@qtsurfer/api-client';
import { QTSError } from './errors';
import { continuationQuery } from './internal/continuation';
import { requestFailed } from './internal/requestError';

/** Query for one paper account or instrument curve. */
export type LivePaperEquityQuery = Omit<NonNullable<GetLiveRunPaperEquityData['query']>, 'instruments'>;

/** Curve options for a comma-separated selection of instruments. */
export type LivePaperEquityCurvesQuery = Omit<LivePaperEquityQuery, 'instrument' | 'limit' | 'cursor'> & {
  instruments: string;
};

export type LivePaperSummaryQuery = NonNullable<GetLiveRunPaperSummaryData['query']>;
export type LivePaperInstrumentsQuery = NonNullable<GetLiveRunPaperInstrumentsData['query']>;
export type LivePaperPnlQuery = NonNullable<GetLiveRunPaperPnlData['query']>;
export type LivePaperRunsSummaryQuery = NonNullable<GetLivePaperRunsSummaryData['query']>;
export type LivePaperAccountsQuery = NonNullable<GetLivePaperAccountsData['query']>;
export type LivePaperCurvesAcrossRunsQuery = NonNullable<GetLivePaperCurvesAcrossRunsData['query']>;

/** A paper resource and its ETag, or confirmation that the caller can keep its cached copy. */
export type LivePaperSnapshot<Data> =
  | { notModified: true; etag: string | undefined }
  | { notModified: false; etag: string | undefined; data: Data };

function conditionalHeaders(ifNoneMatch?: string): { headers?: { 'If-None-Match': string } } {
  return ifNoneMatch === undefined ? {} : { headers: { 'If-None-Match': ifNoneMatch } };
}

function readSnapshot<Data>(
  result: { data?: Data; error?: unknown; response?: Response },
  resource: string,
): LivePaperSnapshot<Data> {
  const { data, error, response } = result;
  const etag = response?.headers.get('ETag') ?? undefined;
  if (response?.status === 304) return { notModified: true, etag };
  if (error) throw requestFailed(`get ${resource} call`, error, response?.status);
  if (!data) throw new QTSError(`Empty ${resource} response`);
  return { notModified: false, etag, data };
}

function snapshotData<Data>(snapshot: LivePaperSnapshot<Data>): Data {
  if (snapshot.notModified) throw new QTSError('Unexpected 304 for an unconditional paper read');
  return snapshot.data;
}

/** Read paper-trading accounts and open positions for a run. */
export async function getLiveRunPaper(runId: string): Promise<LivePaper> {
  return snapshotData(await getLiveRunPaperConditional(runId));
}

/** Read the paper accounts with an ETag, or confirm that their cached representation is current. */
export async function getLiveRunPaperConditional(
  runId: string,
  ifNoneMatch?: string,
): Promise<LivePaperSnapshot<LivePaper>> {
  return readSnapshot(await apiGetLiveRunPaper({ path: { runId }, ...conditionalHeaders(ifNoneMatch) }), 'live paper');
}

/** Read one paper account's equity or an individual instrument's PnL curve. */
export async function getLiveRunPaperEquity(runId: string, query?: LivePaperEquityQuery): Promise<LivePaperEquityCurve> {
  return snapshotData(await getLiveRunPaperEquityConditional(runId, query));
}

/** Read one paper curve with an ETag. Use the same query when checking a cached page. */
export async function getLiveRunPaperEquityConditional(
  runId: string,
  query?: LivePaperEquityQuery,
  ifNoneMatch?: string,
): Promise<LivePaperSnapshot<LivePaperEquityCurve>> {
  const snapshot = readSnapshot(await apiGetLiveRunPaperEquity({
    path: { runId }, query, ...conditionalHeaders(ifNoneMatch),
  }), 'live paper equity');
  if (snapshot.notModified) return snapshot;
  if ('curves' in snapshot.data) throw new QTSError('Expected a single paper equity curve');
  return { ...snapshot, data: snapshot.data };
}

/** Continue a paper equity page using the cursor and output options supplied by the server. */
export async function getNextLiveRunPaperEquity(
  runId: string,
  page: LivePaperEquityCurve,
): Promise<LivePaperEquityCurve | undefined> {
  const query = continuationQuery<LivePaperEquityQuery>(page, ['sinceMs', 'resample', 'limit'], ['differential']);
  return query ? getLiveRunPaperEquity(runId, query) : undefined;
}

/** Read several instruments' PnL or equity curves in one request. */
export async function getLiveRunPaperEquityCurves(
  runId: string,
  query: LivePaperEquityCurvesQuery,
  ifNoneMatch?: string,
): Promise<LivePaperSnapshot<LivePaperEquityCurves>> {
  const snapshot = readSnapshot(await apiGetLiveRunPaperEquity({
    path: { runId }, query, ...conditionalHeaders(ifNoneMatch),
  }), 'live paper equity curves');
  if (snapshot.notModified) return snapshot;
  if (!('curves' in snapshot.data)) throw new QTSError('Expected multiple paper curves');
  return { ...snapshot, data: snapshot.data };
}

/** Read paper totals, optionally reusing a cached response on HTTP 304. */
export async function getLiveRunPaperSummary(
  runId: string,
  query?: LivePaperSummaryQuery,
  ifNoneMatch?: string,
): Promise<LivePaperSnapshot<LivePaperSummary>> {
  return readSnapshot(await apiGetLiveRunPaperSummary({
    path: { runId }, query, ...conditionalHeaders(ifNoneMatch),
  }), 'paper totals');
}

/** Read paper instruments, optionally reusing a cached response on HTTP 304. */
export async function getLiveRunPaperInstruments(
  runId: string,
  query?: LivePaperInstrumentsQuery,
  ifNoneMatch?: string,
): Promise<LivePaperSnapshot<LivePaperInstrumentList>> {
  return readSnapshot(await apiGetLiveRunPaperInstruments({
    path: { runId }, query, ...conditionalHeaders(ifNoneMatch),
  }), 'paper instruments');
}

/** Continue pagination with the previous page's cursor and filters. */
export async function getNextLiveRunPaperInstruments(
  runId: string,
  page: LivePaperInstrumentList,
): Promise<LivePaperSnapshot<LivePaperInstrumentList> | undefined> {
  const query = continuationQuery<LivePaperInstrumentsQuery>(page, ['minTrades', 'limit'], ['open']);
  return query ? getLiveRunPaperInstruments(runId, query) : undefined;
}

/** Read paper PnL intervals, optionally reusing a cached response on HTTP 304. */
export async function getLiveRunPaperPnl(
  runId: string,
  query?: LivePaperPnlQuery,
  ifNoneMatch?: string,
): Promise<LivePaperSnapshot<LivePaperPnl>> {
  return readSnapshot(await apiGetLiveRunPaperPnl({
    path: { runId }, query, ...conditionalHeaders(ifNoneMatch),
  }), 'paper PnL intervals');
}

/** Read paper totals across runs, optionally reusing a cached response on HTTP 304. */
export async function getLivePaperRunsSummary(
  query?: LivePaperRunsSummaryQuery,
  ifNoneMatch?: string,
): Promise<LivePaperSnapshot<LivePaperRunsSummary>> {
  return readSnapshot(await apiGetLivePaperRunsSummary({
    query, ...conditionalHeaders(ifNoneMatch),
  }), 'paper totals across runs');
}

/** Continue pagination with the previous page's cursor and filters. */
export async function getNextLivePaperRunsSummary(
  page: LivePaperRunsSummary,
): Promise<LivePaperSnapshot<LivePaperRunsSummary> | undefined> {
  const query = continuationQuery<LivePaperRunsSummaryQuery>(page, ['sinceMs', 'limit']);
  return query ? getLivePaperRunsSummary(query) : undefined;
}

/** Read paper accounts across runs, optionally reusing a cached response on HTTP 304. */
export async function getLivePaperAccounts(
  query?: LivePaperAccountsQuery,
  ifNoneMatch?: string,
): Promise<LivePaperSnapshot<LivePaperAccountList>> {
  return readSnapshot(await apiGetLivePaperAccounts({
    query, ...conditionalHeaders(ifNoneMatch),
  }), 'paper accounts across runs');
}

/** Continue pagination with the previous page's cursor and filters. */
export async function getNextLivePaperAccounts(
  page: LivePaperAccountList,
): Promise<LivePaperSnapshot<LivePaperAccountList> | undefined> {
  const query = continuationQuery<LivePaperAccountsQuery>(page, ['sinceMs', 'limit']);
  return query ? getLivePaperAccounts(query) : undefined;
}

/** Read paper curves across runs, optionally reusing a cached response on HTTP 304. */
export async function getLivePaperCurvesAcrossRuns(
  query?: LivePaperCurvesAcrossRunsQuery,
  ifNoneMatch?: string,
): Promise<LivePaperSnapshot<LivePaperCurvesAcrossRuns>> {
  return readSnapshot(await apiGetLivePaperCurvesAcrossRuns({
    query, ...conditionalHeaders(ifNoneMatch),
  }), 'paper curves across runs');
}

/** Continue pagination with the previous page's cursor and filters. */
export async function getNextLivePaperCurvesAcrossRuns(
  page: LivePaperCurvesAcrossRuns,
): Promise<LivePaperSnapshot<LivePaperCurvesAcrossRuns> | undefined> {
  const query = continuationQuery<LivePaperCurvesAcrossRunsQuery>(page, ['sinceMs', 'limit', 'fromMs', 'toMs']);
  return query ? getLivePaperCurvesAcrossRuns(query) : undefined;
}
