import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const compileStrategy = vi.fn();
const prepareBacktest = vi.fn();
const getPrepareStatus = vi.fn();
const executeBacktest = vi.fn();
const getBacktestResult = vi.fn();
const cancelBacktest = vi.fn();

vi.mock('@qtsurfer/api-client', () => ({
  client: { setConfig: vi.fn() },
  withNetworkFailoverFetch: (fetchImpl?: typeof fetch) => fetchImpl ?? fetch,
  compileStrategy,
  prepareBacktest,
  getPrepareStatus,
  executeBacktest,
  getBacktestResult,
  cancelBacktest,
}));

const REQ = {
  strategy: 'class S {}',
  exchangeId: 'binance',
  instrument: 'BTC/USDT',
  from: '2024-01-01',
  to: '2024-01-02',
};

function ok<T>(data: T) {
  return { data, error: undefined, response: { status: 200 } as Response };
}
function err(e: unknown, status = 400) {
  return { data: undefined, error: e, response: { status } as Response };
}

/**
 * A `429` as a proxy in front of the API sends it: an HTML body that is not JSON, and a
 * `Retry-After` only when `retryAfter` is given.
 */
function rateLimited(retryAfter?: string, body: unknown = '<html>429 Too Many Requests</html>') {
  const headers: Record<string, string> = retryAfter === undefined ? {} : { 'Retry-After': retryAfter };
  return {
    data: undefined,
    error: body,
    response: new Response(null, { status: 429, headers }),
  };
}

const PREPARED = ok({ status: 'Completed', size: 1, completed: 1 });
const RESULT_OK = ok({
  state: { status: 'Completed', size: 1, completed: 1 },
  results: { strategyId: 'strategy-abc', instrument: 'BTC/USDT', pnlTotal: 5 },
});

describe('backtest workflow', () => {
  beforeEach(() => {
    [
      compileStrategy,
      prepareBacktest,
      getPrepareStatus,
      executeBacktest,
      getBacktestResult,
      cancelBacktest,
    ].forEach((m) => m.mockReset());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('runs the full happy path and returns ResultMap', async () => {
    compileStrategy.mockResolvedValue(ok({ strategyId: 'strategy-abc' }));
    prepareBacktest.mockResolvedValue(ok({ jobId: 'prep-1', cadence: '1m' }));
    getPrepareStatus.mockResolvedValue(
      ok({ status: 'Completed', size: 100, completed: 100 }),
    );
    executeBacktest.mockResolvedValue(ok({ jobId: 'exec-1' }));
    getBacktestResult.mockResolvedValue(
      ok({
        state: { status: 'Completed', size: 100, completed: 100 },
        results: {
          strategyId: 'strategy-abc',
          instrument: 'BTC/USDT',
          pnlTotal: 42,
        },
      }),
    );

    const { backtest } = await import('../../src/workflows/backtest');
    const onProgress = vi.fn();
    const result = await backtest(REQ, { onProgress, pollIntervalMs: 1 });

    expect(result).toEqual({
      strategyId: 'strategy-abc',
      instrument: 'BTC/USDT',
      pnlTotal: 42,
      cadence: '1m',
    });
    expect(compileStrategy).toHaveBeenCalledTimes(1);
    expect(prepareBacktest).toHaveBeenCalledWith(
      expect.objectContaining({
        path: { exchangeId: 'binance', type: 'ticker' },
        body: { instrument: 'BTC/USDT', from: '2024-01-01', to: '2024-01-02' },
      }),
    );
    expect(executeBacktest).toHaveBeenCalledWith(
      expect.objectContaining({
        body: expect.objectContaining({
          prepareJobId: 'prep-1',
          strategyId: 'strategy-abc',
        }),
      }),
    );

    const stages = onProgress.mock.calls.map((c) => c[0].stage);
    expect(stages).toContain('compiling');
    expect(stages).toContain('preparing');
    expect(stages).toContain('executing');
  });

  it('uses the kline route consistently for candle datasets', async () => {
    compileStrategy.mockResolvedValue(ok({ strategyId: 'strategy-abc' }));
    prepareBacktest.mockResolvedValue(ok({ jobId: 'prep-1', cadence: '1m' }));
    getPrepareStatus.mockResolvedValue(ok({ status: 'Completed', size: 1, completed: 1 }));
    executeBacktest.mockResolvedValue(ok({ jobId: 'exec-1' }));
    getBacktestResult.mockResolvedValue(ok({
      state: { status: 'Completed', size: 1, completed: 1 },
      results: { strategyId: 'strategy-abc', instrument: 'BTC/USDT' },
    }));

    const { backtest } = await import('../../src/workflows/backtest');
    await backtest({ ...REQ, exchangeId: 'user', datasetId: 'ds_candles', instrument: undefined, type: 'kline' }, { pollIntervalMs: 1 });

    expect(prepareBacktest).toHaveBeenCalledWith(expect.objectContaining({
      path: { exchangeId: 'user', type: 'kline' },
      body: { datasetId: 'ds_candles', from: REQ.from, to: REQ.to },
    }));
    expect(executeBacktest).toHaveBeenCalledWith(expect.objectContaining({
      path: { exchangeId: 'user', type: 'kline' },
    }));
    expect(getBacktestResult).toHaveBeenCalledWith(expect.objectContaining({
      path: { exchangeId: 'user', type: 'kline', jobId: 'exec-1' },
    }));
  });

  it('forwards scalar strategy-property values to the execution', async () => {
    compileStrategy.mockResolvedValue(ok({ strategyId: 'strategy-abc' }));
    prepareBacktest.mockResolvedValue(ok({ jobId: 'prep-1', cadence: '1m' }));
    getPrepareStatus.mockResolvedValue(
      ok({ status: 'Completed', size: 1, completed: 1 }),
    );
    executeBacktest.mockResolvedValue(ok({ jobId: 'exec-1' }));
    getBacktestResult.mockResolvedValue(
      ok({
        state: { status: 'Completed', size: 1, completed: 1 },
        results: { strategyId: 'strategy-abc', instrument: 'BTC/USDT', params: { period: 9 } },
      }),
    );

    const { backtest } = await import('../../src/workflows/backtest');
    const result = await backtest({ ...REQ, params: { period: 9, enabled: true } }, { pollIntervalMs: 1 });

    expect(executeBacktest).toHaveBeenCalledWith(
      expect.objectContaining({
        body: expect.objectContaining({ params: { period: 9, enabled: true } }),
      }),
    );
    expect(result.params).toEqual({ period: 9 });
  });

  it('sends attachContext with the execution and nothing when it is unset', async () => {
    compileStrategy.mockResolvedValue(ok({ strategyId: 'strategy-abc' }));
    prepareBacktest.mockResolvedValue(ok({ jobId: 'prep-1', cadence: '1m' }));
    getPrepareStatus.mockResolvedValue(ok({ status: 'Completed', size: 1, completed: 1 }));
    executeBacktest.mockResolvedValue(ok({ jobId: 'exec-1' }));
    getBacktestResult.mockResolvedValue(
      ok({
        state: { status: 'Completed', size: 1, completed: 1 },
        results: {
          strategyId: 'strategy-abc',
          instrument: 'BTC/USDT',
          attachContext: { 'risk.score': '72' },
        },
      }),
    );

    const { backtest } = await import('../../src/workflows/backtest');
    const result = await backtest(
      { ...REQ, attachContext: { 'risk.score': '72', 'risk.source': 'provider-a' } },
      { pollIntervalMs: 1 },
    );

    expect(executeBacktest.mock.calls[0][0].body.attachContext).toEqual({
      'risk.score': '72',
      'risk.source': 'provider-a',
    });
    expect(result.attachContext).toEqual({ 'risk.score': '72' });

    await backtest(REQ, { pollIntervalMs: 1 });
    expect(executeBacktest.mock.calls[1][0].body).not.toHaveProperty('attachContext');
  });

  it('compiles in a single request, with no status polling', async () => {
    compileStrategy.mockResolvedValue(ok({ strategyId: 'strategy-sync' }));
    prepareBacktest.mockResolvedValue(ok({ jobId: 'prep-1', cadence: '1m' }));
    getPrepareStatus.mockResolvedValue(
      ok({ status: 'Completed', size: 1, completed: 1 }),
    );
    executeBacktest.mockResolvedValue(ok({ jobId: 'exec-1' }));
    getBacktestResult.mockResolvedValue(
      ok({
        state: { status: 'Completed', size: 1, completed: 1 },
        results: { strategyId: 'strategy-sync', instrument: 'BTC/USDT' },
      }),
    );

    const { backtest } = await import('../../src/workflows/backtest');
    const result = await backtest(REQ, { pollIntervalMs: 1 });

    expect(compileStrategy).toHaveBeenCalledTimes(1);
    expect(result.strategyId).toBe('strategy-sync');
  });

  it('reports a 429 as not compiled, not as a compilation failure', async () => {
    // The source was never judged — the platform is holding too many compilations at once.
    // Wording it like a 400 would send the caller looking for a syntax error that is not there.
    compileStrategy.mockResolvedValue(
      err({ code: 429, message: 'too many compilations in flight' }, 429),
    );

    const { backtest } = await import('../../src/workflows/backtest');
    const { QTSStrategyCompileError } = await import('../../src/errors');

    await expect(backtest(REQ, { pollIntervalMs: 1 })).rejects.toBeInstanceOf(
      QTSStrategyCompileError,
    );
    await expect(backtest(REQ, { pollIntervalMs: 1 })).rejects.toMatchObject({
      message: expect.stringContaining('retry later'),
    });
  });

  it('throws QTSPreparationError when prepare status is Failed', async () => {
    compileStrategy.mockResolvedValue(ok({ strategyId: 'strategy-abc' }));
    prepareBacktest.mockResolvedValue(ok({ jobId: 'prep-1', cadence: '1m' }));
    getPrepareStatus.mockResolvedValue(
      ok({
        status: 'Failed',
        size: 100,
        completed: 10,
        statusDetail: 'data not available',
      }),
    );

    const { backtest } = await import('../../src/workflows/backtest');
    const { QTSPreparationError } = await import('../../src/errors');

    await expect(backtest(REQ, { pollIntervalMs: 1 })).rejects.toBeInstanceOf(
      QTSPreparationError,
    );
  });

  it('throws QTSExecutionError when execution fails and calls cancelBacktest on abort', async () => {
    compileStrategy.mockResolvedValue(ok({ strategyId: 'strategy-sync' }));
    prepareBacktest.mockResolvedValue(ok({ jobId: 'prep-1', cadence: '1m' }));
    getPrepareStatus.mockResolvedValue(
      ok({ status: 'Completed', size: 1, completed: 1 }),
    );
    executeBacktest.mockResolvedValue(ok({ jobId: 'exec-1' }));
    getBacktestResult.mockResolvedValue(
      ok({
        state: {
          status: 'Failed',
          size: 100,
          completed: 50,
          statusDetail: 'worker crashed',
          retryable: true,
        },
        results: { strategyId: 'strategy-sync', instrument: 'BTC/USDT' },
      }),
    );

    const { backtest } = await import('../../src/workflows/backtest');
    const { QTSExecutionError } = await import('../../src/errors');

    await expect(backtest(REQ, { pollIntervalMs: 1 })).rejects.toMatchObject({
      name: 'QTSExecutionError', retryable: true,
    });
    // Failed != canceled, so cancelBacktest is NOT invoked
    expect(cancelBacktest).not.toHaveBeenCalled();
  });

  it('surfaces submission errors as the matching QTSError subclass', async () => {
    compileStrategy.mockResolvedValue(err({ code: 400, message: 'bad source' }));

    const { backtest } = await import('../../src/workflows/backtest');
    const { QTSStrategyCompileError } = await import('../../src/errors');

    await expect(backtest(REQ, { pollIntervalMs: 1 })).rejects.toBeInstanceOf(
      QTSStrategyCompileError,
    );
  });

  it('keeps polling through a 202 and resolves once the result becomes readable', async () => {
    // The API answers 202 with an empty body when a job is known but its result is not readable
    // yet. It is a 2xx, so the generated client reports no error and `data` is `{}` — the loop
    // must treat that as "ask again", never as a finished job with no results. Getting this
    // wrong is quiet rather than loud: the caller receives an empty result for a backtest that
    // actually completed, and only notices when reading a field that should be there.
    compileStrategy.mockResolvedValue(ok({ strategyId: 'strategy-abc' }));
    prepareBacktest.mockResolvedValue(ok({ jobId: 'prep-1', cadence: '1m' }));
    getPrepareStatus.mockResolvedValue(
      ok({ status: 'Completed', size: 1, completed: 1 }),
    );
    executeBacktest.mockResolvedValue(ok({ jobId: 'exec-202' }));

    let calls = 0;
    getBacktestResult.mockImplementation(async () => {
      calls += 1;
      // Two 202s (empty body, no state at all), then the real result.
      if (calls <= 2) return ok({});
      return ok({
        state: { status: 'Completed', size: 1, completed: 1 },
        results: { strategyId: 'strategy-abc', instrument: 'BTC/USDT', pnlTotal: 7 },
      });
    });

    const { backtest } = await import('../../src/workflows/backtest');
    const result = await backtest(REQ, { pollIntervalMs: 1, maxPollIntervalMs: 2 });

    expect(calls).toBeGreaterThanOrEqual(3);
    expect(result).toEqual({
      strategyId: 'strategy-abc',
      instrument: 'BTC/USDT',
      pnlTotal: 7,
      cadence: '1m',
    });
  });

  it('prepares against a dataset when datasetId replaces instrument, sending no instrument key', async () => {
    compileStrategy.mockResolvedValue(ok({ strategyId: 'strategy-abc' }));
    prepareBacktest.mockResolvedValue(ok({ jobId: 'prep-1', cadence: '1m' }));
    getPrepareStatus.mockResolvedValue(
      ok({ status: 'Completed', size: 1, completed: 1, cadence: '1m', gaps: 0 }),
    );
    executeBacktest.mockResolvedValue(ok({ jobId: 'exec-1' }));
    getBacktestResult.mockResolvedValue(
      ok({
        state: { status: 'Completed', size: 1, completed: 1 },
        results: { strategyId: 'strategy-abc', instrument: 'ds_123', pnlTotal: 1 },
      }),
    );

    const { backtest } = await import('../../src/workflows/backtest');
    const result = await backtest(
      {
        strategy: 'class S {}',
        exchangeId: 'user',
        datasetId: 'ds_123',
        datasetVersionId: 'ver_1',
        from: '2024-01-01',
        to: '2024-01-02',
      },
      { pollIntervalMs: 1 },
    );

    expect(result.pnlTotal).toBe(1);
    const call = prepareBacktest.mock.calls[0][0];
    expect(call.body).toEqual({
      datasetId: 'ds_123',
      datasetVersionId: 'ver_1',
      from: '2024-01-01',
      to: '2024-01-02',
    });
    expect(call.body).not.toHaveProperty('instrument');
  });

  it('rejects a malformed instrument/datasetId combination before touching the network', async () => {
    const { backtest } = await import('../../src/workflows/backtest');
    const { QTSError } = await import('../../src/errors');

    // Both given.
    await expect(
      backtest({ ...REQ, datasetId: 'ds_123' }, { pollIntervalMs: 1 }),
    ).rejects.toBeInstanceOf(QTSError);
    await expect(
      backtest({ ...REQ, datasetId: 'ds_123' }, { pollIntervalMs: 1 }),
    ).rejects.toThrow(/got both/);

    // Neither given.
    const { instrument: _instrument, ...noInstrument } = REQ;
    await expect(backtest(noInstrument, { pollIntervalMs: 1 })).rejects.toThrow(/got neither/);

    // datasetVersionId without datasetId (instrument alone is a valid target otherwise).
    await expect(
      backtest({ ...REQ, datasetVersionId: 'ver_1' }, { pollIntervalMs: 1 }),
    ).rejects.toThrow(/datasetVersionId requires datasetId/);

    expect(compileStrategy).not.toHaveBeenCalled();
    expect(prepareBacktest).not.toHaveBeenCalled();
  });

  it('honors AbortSignal and triggers server-side cancelBacktest when aborted during execute', async () => {
    compileStrategy.mockResolvedValue(ok({ strategyId: 'strategy-sync' }));
    prepareBacktest.mockResolvedValue(ok({ jobId: 'prep-1', cadence: '1m' }));
    getPrepareStatus.mockResolvedValue(
      ok({ status: 'Completed', size: 1, completed: 1 }),
    );
    executeBacktest.mockResolvedValue(ok({ jobId: 'exec-abort' }));

    // Keep getBacktestResult returning "Started" so the poll loops forever
    getBacktestResult.mockImplementation(async () =>
      ok({
        state: { status: 'Started', size: 100, completed: 10 },
        results: { strategyId: 'strategy-sync', instrument: 'BTC/USDT' },
      }),
    );
    cancelBacktest.mockResolvedValue(ok({ status: 'cancelling' }));

    const { backtest } = await import('../../src/workflows/backtest');
    const { QTSCanceledError } = await import('../../src/errors');

    const controller = new AbortController();
    const promise = backtest(REQ, {
      signal: controller.signal,
      pollIntervalMs: 1,
      maxPollIntervalMs: 2,
    });
    setTimeout(() => controller.abort(), 20);

    await expect(promise).rejects.toBeInstanceOf(QTSCanceledError);
    expect(cancelBacktest).toHaveBeenCalledWith(
      expect.objectContaining({
        path: { exchangeId: 'binance', type: 'ticker', jobId: 'exec-abort' },
      }),
    );
  });
});

describe('backtest cadence', () => {
  beforeEach(() => {
    [compileStrategy, prepareBacktest, getPrepareStatus, executeBacktest, getBacktestResult, cancelBacktest]
      .forEach((m) => m.mockReset());
    compileStrategy.mockResolvedValue(ok({ strategyId: 'strategy-abc' }));
    getPrepareStatus.mockResolvedValue(PREPARED);
    executeBacktest.mockResolvedValue(ok({ jobId: 'exec-1' }));
    getBacktestResult.mockResolvedValue(RESULT_OK);
  });

  afterEach(() => vi.restoreAllMocks());

  it('sends the requested cadence with the prepare and reports it on the result and in progress', async () => {
    prepareBacktest.mockResolvedValue(ok({ jobId: 'prep-1', cadence: '5m' }));

    const { backtest } = await import('../../src/workflows/backtest');
    const onProgress = vi.fn();
    const result = await backtest({ ...REQ, cadence: '5m' }, { onProgress, pollIntervalMs: 1 });

    expect(prepareBacktest.mock.calls[0][0].body).toEqual({
      instrument: 'BTC/USDT',
      from: '2024-01-01',
      to: '2024-01-02',
      cadence: '5m',
    });
    expect(result.cadence).toBe('5m');
    expect(result.pnlTotal).toBe(5);
    // On the final `preparing` event, next to the coverage ratio.
    const preparing = onProgress.mock.calls
      .map((c) => c[0])
      .filter((p) => p.stage === 'preparing' && p.cadence !== undefined);
    expect(preparing).toEqual([{ stage: 'preparing', percent: 100, coverageRatio: undefined, cadence: '5m' }]);
  });

  it('reports the cadence the platform chose when none is requested, and sends no cadence key', async () => {
    // A plan can only hold some cadences, so the default is the plan's; the effective value is
    // the 202's, not what the SDK was asked for.
    prepareBacktest.mockResolvedValue(ok({ jobId: 'prep-1', cadence: '3m' }));

    const { backtest } = await import('../../src/workflows/backtest');
    const result = await backtest(REQ, { pollIntervalMs: 1 });

    expect(prepareBacktest.mock.calls[0][0].body).not.toHaveProperty('cadence');
    expect(result.cadence).toBe('3m');
  });

  it('reports the cadence the platform answers even when it differs from the one requested', async () => {
    prepareBacktest.mockResolvedValue(ok({ jobId: 'prep-1', cadence: '1h' }));

    const { backtest } = await import('../../src/workflows/backtest');
    const result = await backtest({ ...REQ, cadence: '1m' }, { pollIntervalMs: 1 });

    expect(result.cadence).toBe('1h');
  });

  it('passes a cadence through for a dataset, outside the managed list', async () => {
    prepareBacktest.mockResolvedValue(ok({ jobId: 'prep-1', cadence: '15s' }));

    const { backtest } = await import('../../src/workflows/backtest');
    const { instrument: _instrument, ...rest } = REQ;
    const result = await backtest(
      { ...rest, exchangeId: 'user', datasetId: 'ds_1', cadence: '15s' },
      { pollIntervalMs: 1 },
    );

    expect(prepareBacktest.mock.calls[0][0].body).toEqual({
      datasetId: 'ds_1',
      from: '2024-01-01',
      to: '2024-01-02',
      cadence: '15s',
    });
    expect(result.cadence).toBe('15s');
  });

  it('surfaces a cadence the plan does not include as a non-retryable preparation error', async () => {
    const body = {
      code: 402,
      message: 'cadence 1s is not included in your plan (free); it includes 3m, 5m',
      retryable: false,
      upgradeUrl: 'https://example.com/upgrade',
    };
    prepareBacktest.mockResolvedValue(err(body, 402));

    const { backtest } = await import('../../src/workflows/backtest');
    await expect(backtest({ ...REQ, cadence: '1s' }, { pollIntervalMs: 1 })).rejects.toMatchObject({
      name: 'QTSPreparationError',
      status: 402,
      retryable: false,
      upgradeUrl: 'https://example.com/upgrade',
    });
    expect(executeBacktest).not.toHaveBeenCalled();
  });
});

describe('backtest 429 while polling', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    [compileStrategy, prepareBacktest, getPrepareStatus, executeBacktest, getBacktestResult, cancelBacktest]
      .forEach((m) => m.mockReset());
    compileStrategy.mockResolvedValue(ok({ strategyId: 'strategy-abc' }));
    prepareBacktest.mockResolvedValue(ok({ jobId: 'prep-1', cadence: '1m' }));
    getPrepareStatus.mockResolvedValue(PREPARED);
    executeBacktest.mockResolvedValue(ok({ jobId: 'exec-1' }));
    getBacktestResult.mockResolvedValue(RESULT_OK);
    cancelBacktest.mockResolvedValue(ok({ status: 'cancelling' }));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('waits and polls the prepare status again when a proxy answers 429 with no Retry-After', async () => {
    getPrepareStatus.mockResolvedValueOnce(rateLimited()).mockResolvedValue(PREPARED);

    const { backtest } = await import('../../src/workflows/backtest');
    const promise = backtest(REQ, { pollIntervalMs: 1 });

    await vi.advanceTimersByTimeAsync(999);
    expect(getPrepareStatus).toHaveBeenCalledTimes(1);
    expect(executeBacktest).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    const result = await promise;
    expect(getPrepareStatus).toHaveBeenCalledTimes(2);
    expect(result.pnlTotal).toBe(5);
  });

  it('grows its own wait across consecutive 429s: 1 s, then 2 s', async () => {
    getPrepareStatus
      .mockResolvedValueOnce(rateLimited())
      .mockResolvedValueOnce(rateLimited('', {}))
      .mockResolvedValue(PREPARED);

    const { backtest } = await import('../../src/workflows/backtest');
    const promise = backtest(REQ, { pollIntervalMs: 1 });

    await vi.advanceTimersByTimeAsync(1000);
    expect(getPrepareStatus).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1999);
    expect(getPrepareStatus).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    await promise;
    expect(getPrepareStatus).toHaveBeenCalledTimes(3);
  });

  it('waits as long as Retry-After says, in seconds', async () => {
    getPrepareStatus.mockResolvedValueOnce(rateLimited('7')).mockResolvedValue(PREPARED);

    const { backtest } = await import('../../src/workflows/backtest');
    const promise = backtest(REQ, { pollIntervalMs: 1 });

    await vi.advanceTimersByTimeAsync(6999);
    expect(getPrepareStatus).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await promise;
    expect(getPrepareStatus).toHaveBeenCalledTimes(2);
  });

  it('waits until the HTTP date in Retry-After', async () => {
    vi.setSystemTime(new Date('2026-12-19T10:00:00Z'));
    getPrepareStatus
      .mockResolvedValueOnce(rateLimited('Sat, 19 Dec 2026 10:00:05 GMT'))
      .mockResolvedValue(PREPARED);

    const { backtest } = await import('../../src/workflows/backtest');
    const promise = backtest(REQ, { pollIntervalMs: 1 });

    await vi.advanceTimersByTimeAsync(4999);
    expect(getPrepareStatus).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await promise;
    expect(getPrepareStatus).toHaveBeenCalledTimes(2);
  });

  it('waits and polls the execution result again on 429', async () => {
    getBacktestResult.mockResolvedValueOnce(rateLimited('2')).mockResolvedValue(RESULT_OK);

    const { backtest } = await import('../../src/workflows/backtest');
    const promise = backtest(REQ, { pollIntervalMs: 1 });

    await vi.advanceTimersByTimeAsync(1999);
    expect(getBacktestResult).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    const result = await promise;
    expect(getBacktestResult).toHaveBeenCalledTimes(2);
    expect(result.pnlTotal).toBe(5);
    expect(cancelBacktest).not.toHaveBeenCalled();
  });

  it('stops waiting when the caller aborts during the prepare wait', async () => {
    getPrepareStatus.mockResolvedValue(rateLimited('60'));

    const { backtest } = await import('../../src/workflows/backtest');
    const { QTSCanceledError } = await import('../../src/errors');
    const controller = new AbortController();
    const promise = backtest(REQ, { signal: controller.signal, pollIntervalMs: 1 });
    const settled = expect(promise).rejects.toBeInstanceOf(QTSCanceledError);

    await vi.advanceTimersByTimeAsync(20);
    controller.abort();
    await settled;

    // Nothing was left waiting behind it, and nothing was asked of the platform after.
    expect(vi.getTimerCount()).toBe(0);
    expect(getPrepareStatus).toHaveBeenCalledTimes(1);
    expect(executeBacktest).not.toHaveBeenCalled();
  });

  it('cancels the execution when the caller aborts during an execute wait', async () => {
    getBacktestResult.mockResolvedValue(rateLimited('60'));

    const { backtest } = await import('../../src/workflows/backtest');
    const { QTSCanceledError } = await import('../../src/errors');
    const controller = new AbortController();
    const promise = backtest(REQ, { signal: controller.signal, pollIntervalMs: 1 });
    const settled = expect(promise).rejects.toBeInstanceOf(QTSCanceledError);

    await vi.advanceTimersByTimeAsync(20);
    controller.abort();
    await settled;

    expect(getBacktestResult).toHaveBeenCalledTimes(1);
    expect(cancelBacktest).toHaveBeenCalledWith(
      expect.objectContaining({ path: { exchangeId: 'binance', type: 'ticker', jobId: 'exec-1' } }),
    );
    expect(vi.getTimerCount()).toBe(0);
  });

  it('throws the 429 with its Retry-After instead of waiting past timeoutMs', async () => {
    getPrepareStatus.mockResolvedValue(rateLimited('60'));

    const { backtest } = await import('../../src/workflows/backtest');
    const promise = backtest(REQ, { pollIntervalMs: 1, timeoutMs: 5_000 });
    const settled = expect(promise).rejects.toMatchObject({
      name: 'QTSPreparationError',
      status: 429,
      retryAfter: '60',
    });

    await vi.advanceTimersByTimeAsync(10);
    await settled;
    expect(getPrepareStatus).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('waits while the 429 fits inside timeoutMs, and throws it once the next wait no longer fits', async () => {
    getBacktestResult.mockResolvedValue(rateLimited());

    const { backtest } = await import('../../src/workflows/backtest');
    const promise = backtest(REQ, { pollIntervalMs: 1, timeoutMs: 2_500 });
    const settled = expect(promise).rejects.toMatchObject({ name: 'QTSExecutionError', status: 429 });

    // 1 s fits in 2.5 s and is waited; the 2 s that follows would end at 3 s, past the deadline.
    await vi.advanceTimersByTimeAsync(1_000);
    expect(getBacktestResult).toHaveBeenCalledTimes(2);
    await settled;
    expect(getBacktestResult).toHaveBeenCalledTimes(2);
  });

  it('still throws any other error status at once, carrying its Retry-After', async () => {
    getPrepareStatus.mockResolvedValue({
      data: undefined,
      error: { code: 503, message: 'busy' },
      response: new Response(null, { status: 503, headers: { 'Retry-After': '30' } }),
    });

    const { backtest } = await import('../../src/workflows/backtest');
    await expect(backtest(REQ, { pollIntervalMs: 1 })).rejects.toMatchObject({
      name: 'QTSPreparationError',
      status: 503,
      retryAfter: '30',
    });
    expect(getPrepareStatus).toHaveBeenCalledTimes(1);
  });

  it('leaves a 429 on the initial submissions to the caller', async () => {
    prepareBacktest.mockResolvedValue(rateLimited('3', { code: 429, message: 'Too many active backtests.' }));

    const { backtest } = await import('../../src/workflows/backtest');
    await expect(backtest(REQ, { pollIntervalMs: 1 })).rejects.toMatchObject({
      name: 'QTSPreparationError',
      status: 429,
    });
    expect(prepareBacktest).toHaveBeenCalledTimes(1);

    prepareBacktest.mockResolvedValue(ok({ jobId: 'prep-1', cadence: '1m' }));
    executeBacktest.mockResolvedValue(rateLimited(undefined, { code: 429, message: 'Too many.' }));
    await expect(backtest(REQ, { pollIntervalMs: 1 })).rejects.toMatchObject({
      name: 'QTSExecutionError',
      status: 429,
    });
    expect(executeBacktest).toHaveBeenCalledTimes(1);
  });
});
