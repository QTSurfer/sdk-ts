import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import {
  authenticate,
  InMemoryTokenStore,
  QTSurfer,
  QTSDownloadError,
  QTSAuthError,
  QTSError,
  type AuthTokenResponse,
  type AuthTokenError,
  type Account,
  type AttachLiveSourceRequest,
  type BacktestList,
  type LiveAttachmentAccepted,
  type LivePaper,
  type DatasetImportRequest,
  type InstrumentDetail,
  type KeyScopes,
  type PoolDetail,
  type RunInfo,
  type StartLiveRequest,
  type SweepGroupCell,
  type SweepGroupResult,
  type SweepGroupValidation,
  type SweepGroupVector,
} from '../../src/index';

const baseUrl = 'https://example.test/v1';
const scopes: KeyScopes = { exchanges: ['read'], datasets: ['write'], live: ['read', 'execute'] };
const args = { exchangeId: 'binance', base: 'BTC', quote: 'USDT', hour: '2026-10-15T10' };
const pool: PoolDetail = {
  id: '0x52e65b17fb6e5ba00ed806f37afcd2daa50271ca', symbol: 'WETH/USDG',
  base: 'WETH', quote: 'USDG', baseAddress: '0x0bd7d308f8e1639fab988df18a8011f41eacad73',
  quoteAddress: '0x5fc5360d0400a0fd4f2af552add042d716f1d168', feePercent: 0.01,
  tvlUsd: 20_000, volume24hUsd: 80_000,
};

function json(body: unknown, status = 200, headers?: HeadersInit): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}

describe('OpenAPI contract through the generated transport', () => {
  it('reads and revalidates the public plan catalogue without sending the SDK token', async () => {
    const transport = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json({ plans: [{ tier: 'free' }] }, 200, {
        ETag: '"plans-1"', 'Cache-Control': 'public, max-age=60',
      }))
      .mockResolvedValueOnce(new Response(null, { status: 304, headers: { ETag: '"plans-1"' } }));
    const qts = new QTSurfer({ baseUrl, token: 'private-test-token', fetch: transport });

    await expect(qts.getPlansConditional()).resolves.toMatchObject({
      notModified: false, plans: [{ tier: 'free' }], etag: '"plans-1"', cacheControl: 'public, max-age=60',
    });
    await expect(qts.getPlansConditional('"plans-1"')).resolves.toMatchObject({
      notModified: true, etag: '"plans-1"',
    });
    for (const [request] of transport.mock.calls) {
      expect(request).toBeInstanceOf(Request);
      if (!(request instanceof Request)) throw new Error('Expected a Request');
      expect(request.url).toBe(`${baseUrl}/plans`);
      expect(request.headers.has('Authorization')).toBe(false);
    }
    const [conditional] = transport.mock.calls[1];
    if (!(conditional instanceof Request)) throw new Error('Expected a Request');
    expect(conditional.headers.get('If-None-Match')).toBe('"plans-1"');
  });

  it('validates sweep options and numeric context without submitting a sweep', async () => {
    const validated = {
      totalRuns: 2, gridSize: 1, shards: 1, offsets: ['1m', '1d'],
      outOfRange: [{ offset: '1d', reason: 'Beyond the end of the data' }],
    };
    const transport = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json({ strategyId: 'strategy-1' }))
      .mockResolvedValueOnce(json({ jobId: 'prep-1', cadence: '1m' }, 202))
      .mockResolvedValueOnce(json({ status: 'Completed', size: 1, completed: 1 }))
      .mockResolvedValueOnce(json(validated));
    const qts = new QTSurfer({ baseUrl, token: 'jwt', fetch: transport });

    await expect(qts.validateSweep({
      strategy: 'class S {}', exchangeId: 'binance', instrument: 'BTC/USDT',
      from: '2026-01-01T00:00:00Z', to: '2026-01-01T01:00:00Z',
      params: { enabled: { values: [true] } }, offsets: ['1m', '1d'],
      attachContext: { riskScore: 72, enabled: true },
    })).resolves.toEqual(validated);
    expect(transport).toHaveBeenCalledTimes(4);
    const [validation] = transport.mock.calls[3];
    if (!(validation instanceof Request)) throw new Error('Expected a Request');
    expect(validation.url).toBe(`${baseUrl}/backtest/binance/ticker/executeSweep/prep-1/validate`);
    expect(validation.method).toBe('POST');
    expect(await validation.json()).toMatchObject({
      strategyId: 'strategy-1', offsets: ['1m', '1d'], attachContext: { riskScore: 72, enabled: true },
    });
  });

  it('pages history with the cursor and filters returned by the server', async () => {
    const first = {
      backtests: [{
        id: 'group-1', kind: 'group', strategyId: 'strategy-1', createdAt: '2026-12-30T12:00:00Z',
        status: 'Completed', exchangeId: 'user', type: 'ticker', datasets: 2,
        _links: { result: { href: '/v1/backtest/user/ticker/executeSweepGroup/group-1' } },
      }],
      _links: { next: { href: '/v1/backtests?kind=group&strategyId=strategy-1&limit=1&cursor=after-1' } },
    } satisfies BacktestList;
    const last = { backtests: [] };
    const transport = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json(first))
      .mockResolvedValueOnce(json(last));
    const qts = new QTSurfer({ baseUrl, token: 'jwt', fetch: transport });

    const page = await qts.getBacktests({ kind: 'group', strategyId: 'strategy-1', limit: 1 });
    expect(page).toEqual(first);
    const next = await qts.getNextBacktests(page);
    expect(next).toEqual(last);
    if (!next) throw new Error('Expected the next page');
    await expect(qts.getNextBacktests(next)).resolves.toBeUndefined();
    expect(transport).toHaveBeenCalledTimes(2);
    const [request] = transport.mock.calls[1];
    if (!(request instanceof Request)) throw new Error('Expected a Request');
    expect(request.headers.get('Authorization')).toBe('Bearer jwt');
    const url = new URL(request.url);
    expect(url.pathname).toBe('/v1/backtests');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      kind: 'group', strategyId: 'strategy-1', limit: '1', cursor: 'after-1',
    });
  });

  it('validates a sweep group with per-currency funding and offsets without submitting', async () => {
    const validated = {
      datasets: [
        { datasetId: 'ds-1', versionId: 'ver-1', from: '2026-12-23T00:00:00Z', to: '2026-12-25T00:00:00Z' },
        { datasetId: 'ds-2', versionId: 'ver-2', from: '2026-12-23T00:00:00Z', to: '2026-12-23T12:00:00Z' },
      ],
      totalRuns: 4, gridSize: 1, offsets: ['1m', '1d'],
      outOfRange: [{ datasetId: 'ds-2', offset: '1d', reason: 'Beyond the end of the data' }],
    } satisfies SweepGroupValidation;
    const transport = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json({ strategyId: 'strategy-1' }))
      .mockResolvedValueOnce(json(validated));
    const qts = new QTSurfer({ baseUrl, token: 'jwt', fetch: transport });
    const baseConfig = { initialFunding: { SOL: 10, WETH: 0.5 }, entryPct: 20 };

    await expect(qts.validateSweepGroup({
      strategy: 'class S {}', type: 'kline', datasetIds: ['ds-1', 'ds-2'],
      params: { enabled: { values: [true] } }, offsets: ['1m', '1d'], baseConfig,
    })).resolves.toEqual(validated);
    expect(transport).toHaveBeenCalledTimes(2);
    const [request] = transport.mock.calls[1];
    if (!(request instanceof Request)) throw new Error('Expected a Request');
    expect(request.url).toBe(`${baseUrl}/backtest/user/kline/executeSweepGroup/validate`);
    expect(request.method).toBe('POST');
    expect(await request.json()).toMatchObject({
      strategyId: 'strategy-1', offsets: ['1m', '1d'], baseConfig,
    });
  });

  it('passes paper funding through unchanged and exposes positions lost and unfunded instruments', async () => {
    const request: StartLiveRequest = {
      sources: [{ venueType: 'cex', exchange: 'binance', segment: 'spot', type: 'ticker', instruments: ['ETH/USDT'] }],
      paper: { initialFunding: { USDT: 1000 }, entryPct: 20 },
    };
    const snapshot = {
      runId: 'run-1', stage: 'LIVE',
      runInfo: { apiVersion: '1.0.0', contractVersion: '0.128.108', configHash: `sha256:${'a'.repeat(64)}` },
      accounts: [{
        currency: 'USDT', initialFunding: 1000, equity: 1000, realisedPnl: 0, trades: 0,
        gaps: 1, openPositions: [], lostPositions: [{ instrument: 'ETH/USDT', base: 0.1, cost: 200, lostAtMs: 1 }],
      }],
      unfunded: [{ instrument: 'ETH/BTC', currency: 'BTC', sinceMs: 2 }],
    } satisfies LivePaper;
    const transport = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json({ runId: 'run-1', paper: request.paper }, 201))
      .mockResolvedValueOnce(json(snapshot));
    const qts = new QTSurfer({ baseUrl, token: 'jwt', fetch: transport });

    await qts.startLive('strategy-1', request);
    const [sent] = transport.mock.calls[0];
    if (!(sent instanceof Request)) throw new Error('Expected a Request');
    expect(await sent.json()).toEqual(request);
    await expect(qts.getLiveRunPaper('run-1')).resolves.toEqual(snapshot);
  });

  it('reads an existing terminal sweep status and preserves gateway Retry-After', async () => {
    const transport = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json({ status: 'PARTIAL', sweepId: 'sweep-1' }))
      .mockResolvedValueOnce(new Response('slow down', { status: 429, headers: { 'Retry-After': '12' } }))
      .mockResolvedValueOnce(json({ reason: 'VALUE_OUT_OF_RANGE', field: 'scope.limit' }, 400));
    const qts = new QTSurfer({ baseUrl, token: 'jwt', fetch: transport });
    const path = { exchangeId: 'binance', type: 'ticker', requestId: 'prep-1', sweepId: 'sweep-1' } as const;

    await expect(qts.cancelSweep(path)).resolves.toEqual({ status: 'PARTIAL', sweepId: 'sweep-1' });
    await expect(qts.getPlans()).rejects.toMatchObject({ status: 429, retryAfter: '12' });
    await expect(qts.cancelSweep(path)).rejects.toMatchObject({
      status: 400, reason: 'VALUE_OUT_OF_RANGE', field: 'scope.limit',
    });
  });

  it('exposes optional API key expiry on token and account types', () => {
    expectTypeOf<AuthTokenResponse['key_exp']>().toEqualTypeOf<number | undefined>();
    expectTypeOf<Account['apiKeyExpiresAt']>().toEqualTypeOf<string | null | undefined>();
  });

  it('types the sweep group fields that can be absent as optional and the entered rule as required', () => {
    expectTypeOf<SweepGroupVector['winRate']>().toEqualTypeOf<number | undefined>();
    expectTypeOf<SweepGroupVector['profitRatio']>().toEqualTypeOf<number | undefined>();
    expectTypeOf<SweepGroupCell['entered']>().toEqualTypeOf<boolean>();
    expectTypeOf<SweepGroupResult['runInfo']>().toEqualTypeOf<RunInfo | undefined>();
    expectTypeOf<RunInfo['engineVersions']>().toEqualTypeOf<string[]>();
  });

  it('submits a sweep group over a collection, reads it in another order and cancels it', async () => {
    const dataset = {
      datasetId: 'ds_1', versionId: 'dsv_1', name: 'BTC 1m', instrument: 'BTC/USDT',
      from: '2026-03-01T00:00:00Z', to: '2026-03-07T00:00:00Z', requestId: 'req-1', sweepId: 'swp-1',
    };
    const accepted = {
      groupId: 'grp_1', queued: true, datasets: [dataset, { ...dataset, datasetId: 'ds_2', sweepId: 'swp-2' }],
      gridSize: 22, totalRuns: 44, seed: 7,
    };
    const finished = {
      groupId: 'grp_1', status: 'COMPLETED', rank: 'winRate', datasets: accepted.datasets,
      progress: { datasetsDone: 2, datasets: 2, runsDone: 44, runs: 44 },
      leaderboardSize: 0, truncated: false, leaderboard: [],
    };
    const transport = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json({ strategyId: 'strategy-1' }))
      .mockResolvedValueOnce(json(accepted, 202))
      .mockResolvedValueOnce(json(finished))
      .mockResolvedValueOnce(json({ ...finished, rank: 'total' }))
      .mockResolvedValueOnce(json({ status: 'cancelling', groupId: 'grp_1' }));
    const qts = new QTSurfer({ baseUrl, token: 'jwt', fetch: transport });

    const group = await qts.sweepGroup({
      strategy: 'class S {}', collectionId: 'dc_1', excludeDatasetIds: ['ds_9'],
      params: { rsiPeriod: { from: 7, to: 28, step: 1 } }, seed: 7,
    }, { pollIntervalMs: 1 });
    expect((await group.result).status).toBe('COMPLETED');
    expect((await group.getResults({ rank: 'total' })).rank).toBe('total');
    await expect(group.cancel()).resolves.toEqual({ status: 'cancelling', groupId: 'grp_1' });

    const requests = transport.mock.calls.map(([request]) => {
      if (!(request instanceof Request)) throw new Error('Expected a Request');
      return request;
    });
    const [, submit, poll, reread, cancel] = requests;
    expect(submit.method).toBe('POST');
    expect(submit.url).toBe(`${baseUrl}/backtest/user/ticker/executeSweepGroup`);
    expect(await submit.json()).toEqual({
      strategyId: 'strategy-1',
      sweep: { params: { rsiPeriod: { from: 7, to: 28, step: 1 } }, seed: 7 },
      collectionId: 'dc_1',
      excludeDatasetIds: ['ds_9'],
    });
    expect(poll.method).toBe('GET');
    expect(poll.url).toBe(`${baseUrl}/backtest/user/ticker/executeSweepGroup/grp_1`);
    expect(reread.url).toBe(`${baseUrl}/backtest/user/ticker/executeSweepGroup/grp_1?rank=total`);
    expect(cancel.method).toBe('DELETE');
    expect(cancel.url).toBe(`${baseUrl}/backtest/user/ticker/executeSweepGroup/grp_1`);
  });

  it('accepts an empty scope map when the deployment permits token issuance', async () => {
    const token: AuthTokenResponse = {
      access_token: 'jwt-without-grants', token_type: 'Bearer', expires_in: 3600, tier: 'free', scopes: {},
    };
    const transport = vi.fn<typeof fetch>().mockResolvedValue(json(token));
    const qts = await authenticate('ak_without_scopes', { baseUrl, fetch: transport });

    expect(qts.token?.scopes).toEqual({});
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it('does not mint, persist, or retry a token when a scope-required deployment rejects the key', async () => {
    const rejection: AuthTokenError = {
      code: 'apikey_without_scopes',
      message: 'This API key has no scopes. Create a key with at least one scope in the web app.',
    };
    const transport = vi.fn<typeof fetch>().mockResolvedValue(json(rejection, 403));
    const store = { load: vi.fn().mockReturnValue(null), save: vi.fn(), clear: vi.fn() };
    const failure = await authenticate('ak_without_scopes', { baseUrl, fetch: transport, store })
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(QTSAuthError);
    expect(failure).toMatchObject({ status: 403, code: 'apikey_without_scopes', cause: rejection });
    if (!(failure instanceof QTSAuthError)) throw new Error('Expected authentication error');
    expect(failure.message).toContain('Create a key with at least one scope');
    expect(store.save).not.toHaveBeenCalled();
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it('stops after a scope-less key is rejected during the single refresh after a 401', async () => {
    const token: AuthTokenResponse = {
      access_token: 'jwt-before-grant-change', token_type: 'Bearer', expires_in: 3600, tier: 'pro',
      scopes: { exchanges: ['read'] },
    };
    const transport = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json(token))
      .mockResolvedValueOnce(json({ code: 401, message: 'Expired JWT' }, 401))
      .mockResolvedValueOnce(json({ code: 'apikey_without_scopes', message: 'Create a key with at least one scope.' }, 403));
    const qts = await authenticate('ak_example', { baseUrl, fetch: transport });

    await expect(qts.getAccount()).rejects.toMatchObject({ status: 403, code: 'apikey_without_scopes' });
    expect(qts.token).toBeNull();
    expect(transport).toHaveBeenCalledTimes(3);
  });

  it('persists and refreshes nonempty scope maps and reads account scopes', async () => {
    const token: AuthTokenResponse = {
      access_token: 'jwt-first', token_type: 'Bearer', expires_in: 3600, tier: 'pro', scopes,
    };
    const transport = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json(token))
      .mockResolvedValueOnce(json({ code: 401, message: 'expired' }, 401))
      .mockResolvedValueOnce(json({ ...token, access_token: 'jwt-second' }))
      .mockResolvedValueOnce(json({ userId: 'account-1', scopes }));
    const store = new InMemoryTokenStore();
    const qts = await authenticate('ak_example', { baseUrl, fetch: transport, store });
    expect(qts.token?.scopes).toEqual(scopes);
    expect((await qts.getAccount()).scopes).toEqual(scopes);
    expect(store.load()?.scopes).toEqual(scopes);
    expect(store.load()?.access_token).toBe('jwt-second');
    expect(transport.mock.calls[3]?.[0]).toBeInstanceOf(Request);
    const finalRequest = transport.mock.calls[3]?.[0];
    if (!(finalRequest instanceof Request)) throw new Error('Expected a Request');
    expect(finalRequest.headers.get('Authorization')).toBe('Bearer jwt-second');
  });

  it('keeps CEX instrument arrays typed and handles DEX pool responses by venue type', async () => {
    const instrument: InstrumentDetail = { id: 'BTC/USDT', symbol: 'BTC/USDT', base: 'BTC', quote: 'USDT' };
    const transport = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json({ data: [instrument], meta: { venueType: 'cex' }, _links: {} }))
      .mockResolvedValueOnce(json({ data: [pool], meta: { venueType: 'dex' }, _links: {} }))
      .mockResolvedValueOnce(json({ data: [], meta: { venueType: 'dex' }, _links: {} }))
      .mockResolvedValueOnce(json({ data: [], meta: { venueType: 'cex' }, _links: {} }));
    const qts = new QTSurfer({ baseUrl, fetch: transport });
    expectTypeOf<ReturnType<typeof qts.getInstruments>>().toEqualTypeOf<Promise<InstrumentDetail[]>>();
    expectTypeOf<ReturnType<typeof qts.getPools>>().toEqualTypeOf<Promise<PoolDetail[]>>();
    await expect(qts.getInstruments('binance')).resolves.toEqual([instrument]);
    const pools = await qts.getPools('robinhood', 'uniswap-v3');
    expect(pools).toEqual([pool]);
    expect(pools[0]?.lastPrice).toBeUndefined();
    expect(pools[0]?.createdAt).toBeUndefined();
    await expect(qts.getPools('robinhood')).resolves.toEqual([]);
    await expect(qts.getInstruments('binance')).resolves.toEqual([]);
  });

  it('rejects a venue mismatch even for an empty catalogue', async () => {
    const qts = new QTSurfer({ baseUrl, fetch: vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json({ data: [], meta: { venueType: 'dex' } }))
      .mockResolvedValueOnce(json({ data: [], meta: { venueType: 'cex' } })) });
    await expect(qts.getInstruments('robinhood')).rejects.toThrow('use getPools()');
    await expect(qts.getPools('binance')).rejects.toThrow('use getInstruments()');
  });

  it('starts a discovered DEX pool as a kline source without changing its address', async () => {
    const request: StartLiveRequest = { sources: [{
      venueType: 'dex', exchange: 'robinhood', segment: 'uniswap-v3', type: 'kline', instruments: [pool.id],
    }], warmFrom: 0 };
    const transport = vi.fn<typeof fetch>().mockResolvedValue(json({ runId: 'run-1', sources: request.sources }, 201));
    const qts = new QTSurfer({ baseUrl, fetch: transport });
    expect((await qts.startLive('strategy-1', request)).sources).toEqual(request.sources);
    const sent = transport.mock.calls[0]?.[0];
    if (!(sent instanceof Request)) throw new Error('Expected a Request');
    expect(await sent.json()).toEqual(request);
  });

  it('attaches and detaches a live source through the authenticated client', async () => {
    const request: AttachLiveSourceRequest = {
      source: { venueType: 'cex', exchange: 'binance', segment: 'spot', type: 'ticker', instruments: ['ETH/USDT'] },
      warmFrom: 120,
      ref: 'alert-8841',
    };
    const attachment: LiveAttachmentAccepted = {
      attachmentId: 'attachment-1', state: 'ATTACHING', effectiveAtMs: 1_758_330_015_000,
    };
    const detached: LiveAttachmentAccepted = { ...attachment, state: 'DETACHING' };
    const transport = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json(attachment, 202))
      .mockResolvedValueOnce(json(detached, 202));
    const qts = new QTSurfer({ baseUrl, token: 'jwt', fetch: transport });

    await expect(qts.attachLiveSource('run-1', request)).resolves.toEqual(attachment);
    await expect(qts.detachLiveSource('run-1', 'attachment-1')).resolves.toEqual(detached);
    expect(transport.mock.calls[0]?.[0]).toBeInstanceOf(Request);
    const attachRequest = transport.mock.calls[0]?.[0];
    if (!(attachRequest instanceof Request)) throw new Error('Expected an attach Request');
    expect(attachRequest.url).toBe(`${baseUrl}/live/run-1/attachments`);
    expect(await attachRequest.json()).toEqual(request);
    const detachRequest = transport.mock.calls[1]?.[0];
    if (!(detachRequest instanceof Request)) throw new Error('Expected a detach Request');
    expect(detachRequest.url).toBe(`${baseUrl}/live/run-1/attachments/attachment-1`);
  });

  it('imports CEX history with the requested cadence and reports its discovered cadence', async () => {
    const request: DatasetImportRequest = {
      name: 'BTC history', instrument: 'BTC/USDT', type: 'cex', cadence: '8h',
      collectionId: 'dc_1', meta: { 'user.note': 'benchmark' },
      from: '2026-09-01T00:00:00Z', to: '2026-09-02T00:00:00Z',
      cex: { exchange: 'binance', segment: 'spot', dataType: 'klines' },
    };
    const transport = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json({ datasetId: 'ds_1', importId: 'im_1', status: 'fetching' }, 202))
      .mockResolvedValueOnce(json({ importId: 'im_1', status: 'ready', version: { cadence: '8h' } }));
    const qts = new QTSurfer({ baseUrl, fetch: transport });
    const imported = await qts.importDataset(request);
    expect((await qts.getDatasetImport(imported.datasetId, imported.importId)).version?.cadence).toBe('8h');
    const sent = transport.mock.calls[0]?.[0];
    if (!(sent instanceof Request)) throw new Error('Expected a Request');
    expect(await sent.json()).toEqual(request);
  });

  it('lists a collection and moves a dataset back to the root with JSON null', async () => {
    const collection = { collectionId: 'dc_1', name: 'Majors', datasetCount: 1 };
    const dataset = { datasetId: 'ds_1' };
    const transport = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(json({ collections: [collection] }))
      .mockResolvedValueOnce(json({ datasets: [dataset] }))
      .mockResolvedValueOnce(json(dataset));
    const qts = new QTSurfer({ baseUrl, fetch: transport });

    await expect(qts.getCollections()).resolves.toEqual([collection]);
    await expect(qts.getDatasets({ collectionId: 'dc_1', includeDeleted: true })).resolves.toEqual([dataset]);
    await expect(qts.moveDataset('ds_1', null)).resolves.toEqual(dataset);
    const [, [listRequest], [moveRequest]] = transport.mock.calls;
    if (!(listRequest instanceof Request) || !(moveRequest instanceof Request)) {
      throw new Error('Expected Request objects');
    }
    const query = new URL(listRequest.url).searchParams;
    expect(query.get('collectionId')).toBe('dc_1');
    expect(query.get('includeDeleted')).toBe('true');
    expect(moveRequest.method).toBe('PATCH');
    expect(await moveRequest.json()).toEqual({ collectionId: null });
  });

  it('preserves the import retry delay for concurrent limits', async () => {
    const qts = new QTSurfer({ baseUrl, fetch: vi.fn<typeof fetch>().mockResolvedValue(json({
      code: 429, message: 'An import is already running', reason: 'IMPORT_CONCURRENT_LIMIT', retryable: true,
    }, 429, { 'Retry-After': '45' })) });
    await expect(qts.importDataset({
      name: 'BTC history', instrument: 'BTC/USDT', type: 'cex',
      from: '2026-09-01T00:00:00Z', to: '2026-09-02T00:00:00Z',
      cex: { exchange: 'binance', segment: 'spot', dataType: 'klines' },
    })).rejects.toMatchObject({ status: 429, reason: 'IMPORT_CONCURRENT_LIMIT', retryable: true, retryAfter: '45' });
  });

  it('returns untouched Lastra bytes and provisional metadata, with no markers on a stored hour', async () => {
    const bytes = new Uint8Array([0x4c, 0x41, 0x53, 0x54, 0, 255]);
    const qts = new QTSurfer({ baseUrl, fetch: vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(bytes, { headers: {
        'Content-Type': 'application/vnd.qtsurfer.lastra', 'X-Ts-Unit': 'micros',
        'X-Data-Status': 'provisional', 'X-Data-Through': '2026-10-15T10:42:00.175Z',
        'Content-Disposition': 'attachment; filename=hour.lastra',
      } }))
      .mockResolvedValueOnce(new Response(bytes, { headers: { 'Content-Type': 'application/vnd.apache.parquet' } })) });
    const result = await qts.downloadTickersWithMetadata(args);
    expect(new Uint8Array(await result.blob.arrayBuffer())).toEqual(bytes);
    expect(result).toMatchObject({ tsUnit: 'micros', dataStatus: 'provisional', dataThrough: '2026-10-15T10:42:00.175Z' });
    expect(result.headers.get('Content-Disposition')).toContain('hour.lastra');
    const stored = await qts.downloadKlinesWithMetadata({ ...args, format: 'parquet' });
    expect(stored.tsUnit).toBeUndefined();
    expect(stored.dataStatus).toBeUndefined();
    expect(stored.dataThrough).toBeUndefined();
  });

  it.each([
    [400, 'OUTSIDE_WINDOW'], [404, 'NOT_YET_AVAILABLE'], [404, 'NO_DATA'],
    [503, 'TEMPORARILY_UNAVAILABLE'], [500, 'FUTURE_REASON'],
  ])('preserves structured errors and retry headers: %i %s', async (status, reason) => {
    const next = { method: 'POST', path: '/datasets/imports', body: {
      type: 'cex', instrument: 'BTC/USDT', from: '2026-09-01T10:00:00Z', to: '2026-09-01T11:00:00Z',
      cex: { exchange: 'binance', segment: 'spot', dataType: 'ticker' },
    } };
    const errorBody = { code: status, message: 'Read failed', reason, ...(status === 400 ? { next } : {}) };
    const qts = new QTSurfer({ baseUrl, fetch: vi.fn<typeof fetch>().mockResolvedValue(json(errorBody, status, { 'Retry-After': '30' })) });
    const failure = await qts.downloadTickers(args).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(QTSDownloadError);
    if (!(failure instanceof QTSDownloadError)) throw new Error('Expected download failure');
    expect(failure).toMatchObject({ status, reason, retryAfter: '30', cause: errorBody });
    expect(failure.next).toEqual(status === 400 ? next : undefined);
    expect(failure.headers?.get('Retry-After')).toBe('30');
  });

  it('wraps a transport failure without inventing an HTTP status', async () => {
    const cause = new TypeError('Connection interrupted');
    const qts = new QTSurfer({ baseUrl, fetch: vi.fn<typeof fetch>().mockRejectedValue(cause) });
    await expect(qts.downloadKlines(args)).rejects.toMatchObject({ name: 'QTSDownloadError', cause, status: undefined });
  });

  it('keeps new error fields on single-request errors without treating unknown reasons specially', () => {
    const failure = new QTSError('Failed', { reason: 'FUTURE_REASON', next: { method: 'GET', path: '/account' } }, 400);
    expect(failure.reason).toBe('FUTURE_REASON');
    expect(failure.next).toEqual({ method: 'GET', path: '/account' });
    expect(new QTSError('Failed', { reason: 42, next: { method: 'INVALID', path: '/account' } }).next).toBeUndefined();
  });
});
