import { beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import type { AttachLiveSourceRequest, LiveRunDetail, LiveRunWithStream, StartLiveRequest } from '@qtsurfer/api-client';

const apiSendLiveCommand = vi.fn();
const apiAttachLiveSource = vi.fn();
const apiDetachLiveSource = vi.fn();
const apiStartLive = vi.fn();
const apiGetLive = vi.fn();
const apiGetLiveRun = vi.fn();
const apiGetLiveRunSignals = vi.fn();
const apiListLiveRunDeliveries = vi.fn();
const apiListLiveRunInstruments = vi.fn();
const apiListLiveRunTrades = vi.fn();
const apiGetLiveRunPaperEquity = vi.fn();
const apiRotateLiveStream = vi.fn();
const apiRevokeLiveStream = vi.fn();

vi.mock('@qtsurfer/api-client', () => ({
  withNetworkFailoverFetch: (fetchImpl?: typeof fetch) => fetchImpl ?? fetch,
  sendLiveCommand: apiSendLiveCommand,
  attachLiveSource: apiAttachLiveSource,
  detachLiveSource: apiDetachLiveSource,
  startLive: apiStartLive,
  getLive: apiGetLive,
  getLiveRun: apiGetLiveRun,
  getLiveRunSignals: apiGetLiveRunSignals,
  listLiveRunDeliveries: apiListLiveRunDeliveries,
  listLiveRunInstruments: apiListLiveRunInstruments,
  listLiveRunTrades: apiListLiveRunTrades,
  getLiveRunPaperEquity: apiGetLiveRunPaperEquity,
  rotateLiveStream: apiRotateLiveStream,
  revokeLiveStream: apiRevokeLiveStream,
}));

const ok = <T>(data: T, status = 202) => ({ data, error: undefined, response: { status, headers: new Headers() } as Response });

describe('live commands', () => {
  beforeEach(() => {
    apiSendLiveCommand.mockReset();
    apiAttachLiveSource.mockReset();
    apiDetachLiveSource.mockReset();
    apiStartLive.mockReset();
    apiGetLive.mockReset();
    apiGetLiveRun.mockReset();
    apiGetLiveRunSignals.mockReset();
    apiListLiveRunDeliveries.mockReset();
    apiListLiveRunInstruments.mockReset();
    apiListLiveRunTrades.mockReset();
    apiGetLiveRunPaperEquity.mockReset();
    apiRotateLiveStream.mockReset();
    apiRevokeLiveStream.mockReset();
  });

  it('sets warm-up on start and accepts omitted values on runs that predate the field', async () => {
    const { startLive, getLive } = await import('../../src/live');
    expectTypeOf<StartLiveRequest['warmFrom']>().toEqualTypeOf<number | undefined>();
    expectTypeOf<StartLiveRequest['sandbox']>().toEqualTypeOf<boolean | undefined>();
    expectTypeOf<StartLiveRequest['sandboxMinutes']>().toEqualTypeOf<number | undefined>();
    expectTypeOf<LiveRunWithStream['warmFrom']>().toEqualTypeOf<number | undefined>();
    expectTypeOf<LiveRunWithStream['sandboxMinutes']>().toEqualTypeOf<number | undefined>();
    expectTypeOf<LiveRunDetail['warmFrom']>().toEqualTypeOf<number | undefined>();
    expectTypeOf<LiveRunDetail['sandboxMinutes']>().toEqualTypeOf<number | undefined>();
    expectTypeOf<NonNullable<StartLiveRequest['sources']>[number]['instruments']>().toEqualTypeOf<string[] | undefined>();

    const request = {
      sources: [{ venueType: 'cex', exchange: 'binance', segment: 'spot', type: 'ticker' }],
      warmFrom: 0,
      sandbox: true,
      sandboxMinutes: 60,
    } satisfies StartLiveRequest;
    const started = { runId: 'run-1', warmFrom: 0, sandboxMinutes: 60 };
    apiStartLive.mockResolvedValueOnce(ok(started, 201));

    await expect(startLive('strategy-1', request)).resolves.toEqual(started);
    expect(apiStartLive).toHaveBeenCalledWith({ path: { strategyId: 'strategy-1' }, body: request });

    apiStartLive.mockResolvedValueOnce(ok({ runId: 'waiting-run', state: 'WAITING', sources: [] }, 201));
    await expect(startLive('strategy-1', {})).resolves.toMatchObject({ state: 'WAITING', sources: [] });
    expect(apiStartLive).toHaveBeenLastCalledWith({ path: { strategyId: 'strategy-1' }, body: {} });

    const historical = { runId: 'old-run' };
    apiGetLive.mockResolvedValueOnce(ok(historical, 200));
    await expect(getLive('strategy-1')).resolves.toEqual(historical);
  });

  it('attaches and detaches a live source and returns the accepted transition', async () => {
    const { attachLiveSource, detachLiveSource } = await import('../../src/live');
    const request: AttachLiveSourceRequest = {
      source: { venueType: 'cex', exchange: 'binance', segment: 'spot', type: 'ticker', instruments: ['ETH/USDT'] },
      warmFrom: 120,
      ref: 'alert-8841',
    };
    const attaching = { attachmentId: 'attachment-1', state: 'ATTACHING', effectiveAtMs: 1_758_330_015_000 } as const;
    apiAttachLiveSource.mockResolvedValueOnce(ok(attaching));

    await expect(attachLiveSource('run-1', request)).resolves.toEqual(attaching);
    expect(apiAttachLiveSource).toHaveBeenCalledWith({ path: { runId: 'run-1' }, body: request });

    const detaching = { ...attaching, state: 'DETACHING' } as const;
    apiDetachLiveSource.mockResolvedValueOnce(ok(detaching));
    await expect(detachLiveSource('run-1', 'attachment-1')).resolves.toEqual(detaching);
    expect(apiDetachLiveSource).toHaveBeenCalledWith({ path: { runId: 'run-1', attachmentId: 'attachment-1' } });
  });

  it('reads a run by id with its freshness and statistics', async () => {
    const run = {
      runId: 'run-1',
      updatedAtMs: 1_758_330_015_000,
      stats: { processed: 120, opsPerSecond: 2, instrumentsSeen: 1, asOfMs: 1_758_330_015_000, stale: false },
    };
    apiGetLiveRun.mockResolvedValueOnce(ok(run, 200));
    const { getLiveRun } = await import('../../src/live');

    await expect(getLiveRun('run-1')).resolves.toEqual(run);
    expect(apiGetLiveRun).toHaveBeenCalledWith({ path: { runId: 'run-1' } });
  });

  it('uses the run ETag and treats 304 as an unchanged response', async () => {
    const { getLiveRunConditional } = await import('../../src/live');
    const etag = '"r1"';
    const run = { runId: 'run-1' };
    const headers = { ETag: etag };
    apiGetLiveRun
      .mockResolvedValueOnce({ data: run, response: new Response(null, { headers }) })
      .mockResolvedValueOnce({ error: {}, response: new Response(null, { status: 304, headers }) });

    await expect(getLiveRunConditional('run-1')).resolves.toEqual({ notModified: false, etag, run });
    await expect(getLiveRunConditional('run-1', etag)).resolves.toEqual({ notModified: true, etag });
    expect(apiGetLiveRun).toHaveBeenLastCalledWith({
      path: { runId: 'run-1' },
      headers: { 'If-None-Match': etag },
      throwOnError: false,
    });
  });

  it('continues a short or empty signal page with its order and filters', async () => {
    const { getLiveSignals, getNextLiveSignals } = await import('../../src/live');
    const query = { order: 'desc', instrumentId: 'pool-A', kind: 'BUY,SELL', type: 'hint,info', limit: 500 } as const;
    const page = {
      signals: [],
      _links: { next: { href: '/v1/live/run-1/signals?cursor=abc&order=desc&instrumentId=pool-A&kind=BUY%2CSELL&type=hint%2Cinfo&limit=500' } },
    };
    apiGetLiveRunSignals.mockResolvedValueOnce(ok(page, 200)).mockResolvedValueOnce(ok({ signals: [] }, 200));
    const emptyWithNext = await getLiveSignals('run-1', query);
    await expect(getNextLiveSignals('run-1', emptyWithNext)).resolves.toEqual({ signals: [] });
    expect(apiGetLiveRunSignals).toHaveBeenNthCalledWith(1, { path: { runId: 'run-1' }, query });
    expect(apiGetLiveRunSignals).toHaveBeenNthCalledWith(2, {
      path: { runId: 'run-1' }, query: { ...query, cursor: 'abc' },
    });
  });

  it('passes each run query to its typed delivery, instrument, or trade endpoint', async () => {
    const { listLiveRunDeliveries, listLiveRunInstruments, listLiveRunTrades } = await import('../../src/live');
    const path = { runId: 'run-1' };
    apiListLiveRunDeliveries.mockResolvedValueOnce(ok({ deliveries: [] }, 200));
    apiListLiveRunInstruments.mockResolvedValueOnce(ok({ instruments: [] }, 200));
    apiListLiveRunTrades.mockResolvedValueOnce(ok({ trades: [] }, 200));
    await expect(listLiveRunDeliveries(path.runId, { status: 'ATTACHED', cursor: 'd' })).resolves.toEqual({ deliveries: [] });
    await expect(listLiveRunInstruments(path.runId, { cursor: 'i' })).resolves.toEqual({ instruments: [] });
    await expect(listLiveRunTrades(path.runId, { instrumentId: 'pool-A' })).resolves.toEqual({ trades: [] });
    expect(apiListLiveRunDeliveries).toHaveBeenCalledWith({ path, query: { status: 'ATTACHED', cursor: 'd' } });
    expect(apiListLiveRunInstruments).toHaveBeenCalledWith({ path, query: { cursor: 'i' } });
    expect(apiListLiveRunTrades).toHaveBeenCalledWith({ path, query: { instrumentId: 'pool-A' } });
  });

  it('rotates a run stream URL and preserves plan errors', async () => {
    const stream = { streamUrl: 'wss://stream.example/new' };
    apiRotateLiveStream.mockResolvedValueOnce(ok(stream, 200));
    const { rotateLiveStream } = await import('../../src/live');

    await expect(rotateLiveStream('run-1')).resolves.toEqual(stream);
    expect(apiRotateLiveStream).toHaveBeenCalledWith({ path: { runId: 'run-1' } });

    apiRotateLiveStream.mockResolvedValueOnce({
      data: undefined,
      error: { code: 'plan_limit', message: 'Plan cannot broadcast' },
      response: { status: 429 } as Response,
    });
    await expect(rotateLiveStream('run-1')).rejects.toMatchObject({ status: 429 });
  });

  it('revokes a stream without changing the run', async () => {
    const result = { runId: 'run-1', revoked: true };
    apiRevokeLiveStream.mockResolvedValueOnce(ok(result, 200));
    const { revokeLiveStream } = await import('../../src/live');

    await expect(revokeLiveStream('run-1')).resolves.toEqual(result);
    expect(apiRevokeLiveStream).toHaveBeenCalledWith({ path: { runId: 'run-1' } });
  });

  it('sends a transient command with strategy-defined properties', async () => {
    const result = {
      runId: 'run-1',
      commandId: 'cmd-1',
      effectiveAtMs: 1_758_330_015_000,
    };
    apiSendLiveCommand.mockResolvedValueOnce(ok(result));
    const { sendLiveCommand } = await import('../../src/live');
    const request = { command: 'flatten', properties: { instrument: 'BTC/USDT' } };

    await expect(sendLiveCommand('run-1', request)).resolves.toEqual(result);
    expect(apiSendLiveCommand).toHaveBeenCalledWith({ path: { runId: 'run-1' }, body: request });
  });

  it('preserves the HTTP status when the command cannot be delivered', async () => {
    apiSendLiveCommand.mockResolvedValueOnce({
      data: undefined,
      error: { code: 'unavailable', message: 'command was not sent' },
      response: { status: 503 } as Response,
    });
    const { sendLiveCommand } = await import('../../src/live');

    await expect(sendLiveCommand('run-1', { command: 'flatten' })).rejects.toMatchObject({
      status: 503,
      message: expect.stringContaining('command was not sent'),
    });
  });

  it('returns paper equity curves and retains every query option while paging', async () => {
    const curve = {
      currency: 'USDT', instrument: 'BTC/USDT', measure: 'totalPnl', gaps: [],
      meta: { outMode: 'ARRAY' }, points: [],
      _links: { next: { href: '/v1/live/run-1/paper/equity?cursor=next&instrument=BTC%2FUSDT&measure=totalPnl&outMode=SHORT&differential=true&limit=100' } },
    };
    apiGetLiveRunPaperEquity.mockResolvedValueOnce(ok(curve, 200));
    apiGetLiveRunPaperEquity.mockResolvedValueOnce(ok({ ...curve, _links: {} }, 200));
    const { getLiveRunPaperEquity, getNextLiveRunPaperEquity } = await import('../../src/live');

    const first = await getLiveRunPaperEquity('run-1', {
      instrument: 'BTC/USDT', measure: 'totalPnl', outMode: 'SHORT', differential: true, limit: 100,
    });
    expect(first).toEqual(curve);
    expect(apiGetLiveRunPaperEquity).toHaveBeenNthCalledWith(1, {
      path: { runId: 'run-1' },
      query: { instrument: 'BTC/USDT', measure: 'totalPnl', outMode: 'SHORT', differential: true, limit: 100 },
    });

    await getNextLiveRunPaperEquity('run-1', first);
    expect(apiGetLiveRunPaperEquity).toHaveBeenNthCalledWith(2, {
      path: { runId: 'run-1' },
      query: {
        cursor: 'next', instrument: 'BTC/USDT', measure: 'totalPnl', outMode: 'SHORT',
        differential: true, limit: 100,
      },
    });
  });
  it('distinguishes a multi-instrument curve response from a bodyless 304', async () => {
    const { getLiveRunPaperEquityCurves } = await import('../../src/livePaper');
    const data = { curves: [] };
    const headers = new Headers({ ETag: '"paper-1"' });
    apiGetLiveRunPaperEquity
      .mockResolvedValueOnce({ data, response: new Response(null, { status: 200, headers }) })
      .mockResolvedValueOnce({ response: new Response(null, { status: 304, headers }) });

    const query = { instruments: 'BTC/USDT,ETH/USDT', measure: 'totalPnl' } as const;
    await expect(getLiveRunPaperEquityCurves('run-1', query)).resolves.toEqual({
      notModified: false, etag: '"paper-1"', data,
    });
    await expect(getLiveRunPaperEquityCurves('run-1', query, '"paper-1"')).resolves.toEqual({
      notModified: true, etag: '"paper-1"',
    });
    expect(apiGetLiveRunPaperEquity).toHaveBeenLastCalledWith({
      path: { runId: 'run-1' }, query, headers: { 'If-None-Match': '"paper-1"' },
    });
  });

});
