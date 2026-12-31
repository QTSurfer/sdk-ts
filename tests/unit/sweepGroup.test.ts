import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const compileStrategy = vi.fn();
const prepareBacktest = vi.fn();
const getPrepareStatus = vi.fn();
const executeSweep = vi.fn();
const getSweepResult = vi.fn();
const getSweepSensitivity = vi.fn();
const getSweepRunEquityCurve = vi.fn();
const cancelSweep = vi.fn();
const executeSweepGroup = vi.fn();
const getSweepGroupResult = vi.fn();
const cancelSweepGroup = vi.fn();

vi.mock('@qtsurfer/api-client', () => ({
  client: { setConfig: vi.fn() },
  withNetworkFailoverFetch: (fetchImpl?: typeof fetch) => fetchImpl ?? fetch,
  compileStrategy,
  prepareBacktest,
  getPrepareStatus,
  executeSweep,
  getSweepResult,
  getSweepSensitivity,
  getSweepRunEquityCurve,
  cancelSweep,
  executeSweepGroup,
  getSweepGroupResult,
  cancelSweepGroup,
}));

const REQ = {
  strategy: 'class S {}',
  collectionId: 'dc_1',
  params: {
    rsiPeriod: { from: 7, to: 28, step: 1 },
    useTrendFilter: { values: [true, false] },
  },
};

const FAST = { pollIntervalMs: 1, maxPollIntervalMs: 2 };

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

const DATASETS = [
  {
    datasetId: 'ds_1',
    versionId: 'dsv_1',
    name: 'BTC 1m',
    instrument: 'BTC/USDT',
    from: '2026-03-01T00:00:00Z',
    to: '2026-03-07T00:00:00Z',
    requestId: 'req-1',
    sweepId: 'swp-1',
  },
  {
    datasetId: 'ds_2',
    versionId: 'dsv_2',
    name: 'ETH 1m',
    instrument: 'ETH/USDT',
    from: '2026-03-01T00:00:00Z',
    to: '2026-03-07T00:00:00Z',
    requestId: 'req-2',
    sweepId: 'swp-2',
  },
];

const ACCEPTED = {
  groupId: 'grp-1',
  queued: true,
  datasets: DATASETS,
  gridSize: 44,
  totalRuns: 88,
  seed: 487221,
};

function progress(datasetsDone: number, runsDone: number) {
  return { datasetsDone, datasets: 2, runsDone, runs: 88 };
}

function cell(datasetId: string, entered: boolean, pnlPct: number) {
  return { datasetId, trades: entered ? 12 : 0, entered, pnlPct, pnl: pnlPct * 10, aborted: false };
}

/** A leaderboard whose second vector never traded: `winRate` and `profitRatio` are absent. */
const LEADERBOARD = [
  {
    rank: 1,
    gridIx: 30,
    params: { rsiPeriod: 22, useTrendFilter: true },
    datasets: 2,
    entries: 2,
    wins: 2,
    winRate: 1,
    totalPnlPct: 3.1,
    aborted: false,
    byDataset: [cell('ds_1', true, 1.9), cell('ds_2', true, 1.2)],
  },
  {
    rank: 2,
    gridIx: 4,
    params: { rsiPeriod: 11, useTrendFilter: false },
    datasets: 2,
    entries: 0,
    wins: 0,
    totalPnlPct: 0,
    aborted: false,
    byDataset: [cell('ds_1', false, 0), cell('ds_2', false, 0)],
  },
];

function snapshot(status: string, extra: Record<string, unknown> = {}) {
  return {
    groupId: 'grp-1',
    status,
    rank: 'winRate',
    datasets: DATASETS.map((d) => ({ ...d, status })),
    progress: progress(2, 88),
    leaderboardSize: 2,
    truncated: false,
    leaderboard: LEADERBOARD,
    ...extra,
  };
}

const running = (datasetsDone: number, runsDone: number) =>
  snapshot('RUNNING', { progress: progress(datasetsDone, runsDone), leaderboard: [] });

/** Compile succeeds and the group is accepted unless a test says otherwise. */
function stubPipeline() {
  compileStrategy.mockResolvedValue(ok({ strategyId: 'strategy-abc' }));
  executeSweepGroup.mockResolvedValue(ok(ACCEPTED));
}

describe('sweep group workflow', () => {
  beforeEach(() => {
    [
      compileStrategy,
      prepareBacktest,
      getPrepareStatus,
      executeSweep,
      getSweepResult,
      getSweepSensitivity,
      getSweepRunEquityCurve,
      cancelSweep,
      executeSweepGroup,
      getSweepGroupResult,
      cancelSweepGroup,
    ].forEach((m) => m.mockReset());
    stubPipeline();
  });

  afterEach(() => vi.restoreAllMocks());

  // ---- submission ----

  it('names the datasets by collection and sends every shared field as the API spells it', async () => {
    getSweepGroupResult.mockResolvedValue(ok(snapshot('COMPLETED')));

    const { sweepGroup } = await import('../../src/workflows/sweepGroup');
    const handle = await sweepGroup(
      {
        ...REQ,
        excludeDatasetIds: ['ds_9'],
        sampler: 'lhs',
        samples: 100,
        seed: 487221,
        objective: 'sortino',
        baseConfig: { initialFunding: 500 },
        equityCurve: { mode: 'auto' },
        offset: '7m',
        attachDelay: '5s',
      },
      FAST,
    );
    await handle.result;

    expect(executeSweepGroup).toHaveBeenCalledTimes(1);
    const [call] = executeSweepGroup.mock.calls[0];
    expect(call.path).toEqual({ type: 'ticker' });
    expect(call.body).toEqual({
      strategyId: 'strategy-abc',
      sweep: {
        params: REQ.params,
        sampler: 'lhs',
        samples: 100,
        seed: 487221,
        objective: 'sortino',
      },
      collectionId: 'dc_1',
      excludeDatasetIds: ['ds_9'],
      baseConfig: { initialFunding: 500 },
      equityCurve: { mode: 'auto' },
      offset: '7m',
      attachDelay: '5s',
    });
    expect(handle.groupId).toBe('grp-1');
    expect(handle.strategyId).toBe('strategy-abc');
    expect(handle.type).toBe('ticker');
  });

  it('names the datasets by list and sends no collection fields', async () => {
    getSweepGroupResult.mockResolvedValue(ok(snapshot('COMPLETED')));

    const { sweepGroup } = await import('../../src/workflows/sweepGroup');
    const { collectionId: _collectionId, ...noCollection } = REQ;
    await (await sweepGroup({ ...noCollection, datasetIds: ['ds_1', 'ds_2'] }, FAST)).result;

    const [call] = executeSweepGroup.mock.calls[0];
    expect(call.body.datasetIds).toEqual(['ds_1', 'ds_2']);
    expect(call.body).not.toHaveProperty('collectionId');
    expect(call.body).not.toHaveProperty('excludeDatasetIds');
    expect(call.body).not.toHaveProperty('baseConfig');
    expect(call.body).not.toHaveProperty('offset');
    expect(call.body).not.toHaveProperty('attachContext');
  });

  it('prepares nothing: the platform prepares every dataset itself', async () => {
    getSweepGroupResult.mockResolvedValue(ok(snapshot('COMPLETED')));

    const { sweepGroup } = await import('../../src/workflows/sweepGroup');
    const events: Array<{ stage: string }> = [];
    await (await sweepGroup(REQ, { ...FAST, onProgress: (p) => events.push(p) })).result;

    expect(prepareBacktest).not.toHaveBeenCalled();
    expect(getPrepareStatus).not.toHaveBeenCalled();
    expect(executeSweep).not.toHaveBeenCalled();
    const stages = events.map((e) => e.stage).filter((s, i, all) => s !== all[i - 1]);
    expect(stages).toEqual(['compiling', 'executing']);
  });

  it('answers the frozen datasets, the seed and the dedupe question from acceptance, unmodified', async () => {
    executeSweepGroup.mockResolvedValue(ok({ ...ACCEPTED, queued: false, seed: 99 }));
    getSweepGroupResult.mockResolvedValue(ok(snapshot('COMPLETED')));

    const { sweepGroup } = await import('../../src/workflows/sweepGroup');
    const handle = await sweepGroup(REQ, FAST);

    expect(handle.accepted.queued).toBe(false);
    expect(handle.accepted.seed).toBe(99);
    expect(handle.accepted.gridSize).toBe(44);
    expect(handle.accepted.totalRuns).toBe(88);
    expect(handle.accepted.datasets.map((d) => [d.datasetId, d.sweepId])).toEqual([
      ['ds_1', 'swp-1'],
      ['ds_2', 'swp-2'],
    ]);
    await handle.result;
  });

  it('uses the kline routes consistently', async () => {
    getSweepGroupResult.mockResolvedValue(ok(snapshot('COMPLETED')));
    cancelSweepGroup.mockResolvedValue(ok({ status: 'cancelling', groupId: 'grp-1' }));

    const { sweepGroup } = await import('../../src/workflows/sweepGroup');
    const handle = await sweepGroup({ ...REQ, type: 'kline' }, FAST);
    await handle.result;
    await handle.getResults({ rank: 'total' });
    await handle.cancel();

    expect(handle.type).toBe('kline');
    expect(executeSweepGroup).toHaveBeenCalledWith(
      expect.objectContaining({ path: { type: 'kline' } }),
    );
    expect(getSweepGroupResult).toHaveBeenCalledWith(
      expect.objectContaining({ path: { type: 'kline', groupId: 'grp-1' } }),
    );
    expect(cancelSweepGroup).toHaveBeenCalledWith({ path: { type: 'kline', groupId: 'grp-1' } });
  });

  it('surfaces a rejected submission as QTSExecutionError carrying the status', async () => {
    executeSweepGroup.mockResolvedValue(
      err({ code: 400, message: 'dataset ds_1 has no ready current version' }, 400),
    );

    const { sweepGroup } = await import('../../src/workflows/sweepGroup');
    const { QTSExecutionError } = await import('../../src/errors');

    const failure = await sweepGroup(REQ, FAST).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(QTSExecutionError);
    expect(failure).toMatchObject({ status: 400 });
  });

  it('rejects malformed requests before touching the network', async () => {
    const { sweepGroup } = await import('../../src/workflows/sweepGroup');
    const { QTSError } = await import('../../src/errors');

    // Both ways of naming the datasets.
    await expect(
      sweepGroup({ ...REQ, datasetIds: ['ds_1', 'ds_2'] }, FAST),
    ).rejects.toThrow(/got both/);

    // Neither.
    const { collectionId: _collectionId, ...noCollection } = REQ;
    await expect(sweepGroup(noCollection, FAST)).rejects.toThrow(/got neither/);

    // Exclusions need a collection to exclude from.
    await expect(
      sweepGroup({ ...noCollection, datasetIds: ['ds_1', 'ds_2'], excludeDatasetIds: ['ds_1'] }, FAST),
    ).rejects.toThrow(/excludeDatasetIds requires collectionId/);

    // A group is at least two datasets.
    await expect(sweepGroup({ ...noCollection, datasetIds: ['ds_1'] }, FAST)).rejects.toThrow(
      /at least 2 datasets, got 1/,
    );

    // The grid.
    await expect(sweepGroup({ ...REQ, params: {} }, FAST)).rejects.toBeInstanceOf(QTSError);
    await expect(
      sweepGroup({ ...REQ, params: { rsiPeriod: { from: 7, to: 28, step: 0 } } }, FAST),
    ).rejects.toThrow(/step > 0/);
    await expect(
      sweepGroup({ ...REQ, params: { useTrendFilter: { values: [] } } }, FAST),
    ).rejects.toThrow(/at least one value/);

    expect(compileStrategy).not.toHaveBeenCalled();
    expect(executeSweepGroup).not.toHaveBeenCalled();
  });

  // ---- polling ----

  it('polls until the group stops advancing and reports run-level progress', async () => {
    getSweepGroupResult
      .mockResolvedValueOnce(ok(running(0, 22)))
      .mockResolvedValueOnce(ok(running(1, 66)))
      .mockResolvedValue(ok(snapshot('COMPLETED')));

    const { sweepGroup } = await import('../../src/workflows/sweepGroup');
    const events: Array<{
      stage: string;
      percent?: number;
      snapshot?: { datasetsDone: number };
    }> = [];
    const handle = await sweepGroup(REQ, { ...FAST, onProgress: (p) => events.push(p) });
    expect(handle.state).toBe('executing');
    const result = await handle.result;

    expect(result.status).toBe('COMPLETED');
    expect(handle.state).toBe('completed');
    expect(getSweepGroupResult).toHaveBeenCalledTimes(3);
    expect(getSweepGroupResult.mock.calls[0][0].path).toEqual({ type: 'ticker', groupId: 'grp-1' });
    // A default read carries no query.
    expect(getSweepGroupResult.mock.calls[0][0]).not.toHaveProperty('query');

    // Percent comes from the run counts, never from the dataset counts beside them.
    const executing = events.filter((e) => e.stage === 'executing' && e.percent !== undefined);
    expect(executing.map((e) => e.percent)).toContain((22 / 88) * 100);
    expect(executing.map((e) => e.percent)).toContain((66 / 88) * 100);
    expect(events.some((e) => e.snapshot?.datasetsDone === 1)).toBe(true);
  });

  it('hands back vectors exactly as sent: entered on every cell, winRate and profitRatio absent without entries', async () => {
    getSweepGroupResult.mockResolvedValue(ok(snapshot('COMPLETED')));

    const { sweepGroup } = await import('../../src/workflows/sweepGroup');
    const { leaderboard } = await (await sweepGroup(REQ, FAST)).result;

    const [best, idle] = leaderboard;
    expect(best.byDataset.every((c) => c.entered)).toBe(true);
    expect(best.winRate).toBe(1);
    // Absent is not zero, and nothing is ever null.
    expect(idle.entries).toBe(0);
    expect(idle).not.toHaveProperty('winRate');
    expect(idle).not.toHaveProperty('profitRatio');
    expect(idle.byDataset.map((c) => c.entered)).toEqual([false, false]);
  });

  it('treats PARTIAL as finished and keeps the datasets that failed', async () => {
    // Treating it as "still running" polls a finished group forever, which is why this asserts
    // that the promise resolves at all.
    const failed = [{ datasetId: 'ds_2', reason: 'strategy aborted' }];
    getSweepGroupResult.mockResolvedValue(
      ok(snapshot('PARTIAL', { progress: progress(2, 50), failed })),
    );

    const { sweepGroup } = await import('../../src/workflows/sweepGroup');
    const handle = await sweepGroup(REQ, FAST);
    const result = await handle.result;

    expect(result.status).toBe('PARTIAL');
    expect(result.failed).toEqual(failed);
    expect(handle.state).toBe('completed');
    expect(getSweepGroupResult).toHaveBeenCalledTimes(1);
  });

  it('asks for the requested rank in the poll', async () => {
    getSweepGroupResult.mockResolvedValue(ok(snapshot('COMPLETED', { rank: 'profitRatio' })));

    const { sweepGroup } = await import('../../src/workflows/sweepGroup');
    const result = await (await sweepGroup(REQ, { ...FAST, rank: 'profitRatio' })).result;

    expect(getSweepGroupResult.mock.calls[0][0].query).toEqual({ rank: 'profitRatio' });
    expect(result.rank).toBe('profitRatio');
  });

  it('rejects the result on an HTTP failure and marks the handle failed', async () => {
    getSweepGroupResult.mockResolvedValue(err({ code: 404, message: 'unknown group' }, 404));

    const { sweepGroup } = await import('../../src/workflows/sweepGroup');
    const { QTSExecutionError } = await import('../../src/errors');
    const handle = await sweepGroup(REQ, FAST);

    const failure = await handle.result.catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(QTSExecutionError);
    expect(failure).toMatchObject({ status: 404 });
    expect(handle.state).toBe('failed');
  });

  // ---- reading again ----

  it('re-reads the same group in another order without submitting again', async () => {
    getSweepGroupResult
      .mockResolvedValueOnce(ok(snapshot('COMPLETED')))
      .mockResolvedValueOnce(ok(snapshot('COMPLETED', { rank: 'total' })))
      .mockResolvedValueOnce(ok(snapshot('COMPLETED')));

    const { sweepGroup } = await import('../../src/workflows/sweepGroup');
    const handle = await sweepGroup(REQ, FAST);
    await handle.result;

    const byTotal = await handle.getResults({ rank: 'total' });
    expect(byTotal.rank).toBe('total');
    expect(getSweepGroupResult.mock.calls[1][0].query).toEqual({ rank: 'total' });

    await handle.getResults();
    expect(getSweepGroupResult.mock.calls[2][0]).not.toHaveProperty('query');
    expect(executeSweepGroup).toHaveBeenCalledTimes(1);
    expect(compileStrategy).toHaveBeenCalledTimes(1);
  });

  it('submits group offsets and reads a single offset with composite ranking', async () => {
    const offsets = ['1m', '2m'];
    const rank = 'totalPnlPct,profitRatio';
    getSweepGroupResult.mockResolvedValueOnce(ok(snapshot('COMPLETED', { offsets })))
      .mockResolvedValueOnce(ok(snapshot('COMPLETED', { offsets, offset: '2m', rank })));

    const { sweepGroup } = await import('../../src/workflows/sweepGroup');
    const handle = await sweepGroup({ ...REQ, offsets }, FAST);
    await handle.result;
    expect(executeSweepGroup.mock.calls[0][0].body.offsets).toEqual(offsets);
    expect((await handle.getResults({ offset: '2m', rank })).offset).toBe('2m');
    expect(getSweepGroupResult.mock.calls[1][0].query).toEqual({ offset: '2m', rank });
  });

  it('surfaces HTTP failures of a re-read with their status', async () => {
    getSweepGroupResult.mockResolvedValueOnce(ok(snapshot('COMPLETED')));

    const { sweepGroup } = await import('../../src/workflows/sweepGroup');
    const handle = await sweepGroup(REQ, FAST);
    await handle.result;

    getSweepGroupResult.mockResolvedValueOnce(err({ code: 400, message: 'unknown rank' }, 400));
    await expect(handle.getResults()).rejects.toMatchObject({ status: 400 });
    getSweepGroupResult.mockResolvedValueOnce({ data: undefined, error: undefined, response: {} });
    await expect(handle.getResults()).rejects.toThrow(/Empty sweep group result response/);
  });

  // ---- cancellation ----

  it('resolves with the CANCELLED snapshot when the signal aborts', async () => {
    // The group reports CANCELLED as soon as the request is accepted, and what was already
    // scored stays readable.
    let stopped = false;
    cancelSweepGroup.mockImplementation(async () => {
      stopped = true;
      return ok({ status: 'cancelling', groupId: 'grp-1' });
    });
    getSweepGroupResult.mockImplementation(async () =>
      ok(stopped ? snapshot('CANCELLED', { progress: progress(1, 44) }) : running(0, 10)),
    );

    const { sweepGroup } = await import('../../src/workflows/sweepGroup');
    const controller = new AbortController();
    const handle = await sweepGroup(REQ, { ...FAST, signal: controller.signal });
    expect(handle.state).toBe('executing');

    controller.abort();
    // The listener flips the local state synchronously, before the poll has settled anything.
    expect(handle.state).toBe('canceled');

    const result = await handle.result;

    expect(result.status).toBe('CANCELLED');
    expect(result.leaderboard).toHaveLength(2);
    expect(handle.state).toBe('canceled');
    expect(cancelSweepGroup).toHaveBeenCalledWith({ path: { type: 'ticker', groupId: 'grp-1' } });
  });

  it('cancels on request and acknowledges what the platform answered', async () => {
    let stopped = false;
    cancelSweepGroup.mockImplementation(async () => {
      stopped = true;
      return ok({ status: 'cancelling', groupId: 'grp-1' });
    });
    getSweepGroupResult.mockImplementation(async () =>
      ok(stopped ? snapshot('CANCELLED') : running(0, 10)),
    );

    const { sweepGroup } = await import('../../src/workflows/sweepGroup');
    const handle = await sweepGroup(REQ, FAST);

    await expect(handle.cancel()).resolves.toEqual({ status: 'cancelling', groupId: 'grp-1' });
    expect((await handle.result).status).toBe('CANCELLED');
    expect(handle.state).toBe('canceled');
  });

  it('reports a failed cancellation with its status and leaves the state alone', async () => {
    cancelSweepGroup.mockResolvedValue(err({ code: 404, message: 'unknown group' }, 404));
    getSweepGroupResult.mockResolvedValue(ok(running(0, 10)));

    const { sweepGroup } = await import('../../src/workflows/sweepGroup');
    const handle = await sweepGroup(REQ, FAST);

    await expect(handle.cancel()).rejects.toMatchObject({ name: 'QTSError', status: 404 });
    expect(handle.state).toBe('executing');
  });

  it('rejects when the signal aborts before the group is accepted', async () => {
    // Nothing has been submitted yet, so there is no group to keep.
    const controller = new AbortController();
    compileStrategy.mockImplementation(async () => {
      controller.abort();
      return ok({ strategyId: 'strategy-abc' });
    });

    const { sweepGroup } = await import('../../src/workflows/sweepGroup');
    const { QTSCanceledError } = await import('../../src/errors');

    await expect(sweepGroup(REQ, { ...FAST, signal: controller.signal })).rejects.toBeInstanceOf(
      QTSCanceledError,
    );
    expect(executeSweepGroup).not.toHaveBeenCalled();
    expect(cancelSweepGroup).not.toHaveBeenCalled();
  });

  it('reports an aborted submission as a cancellation, not as a transport error', async () => {
    const controller = new AbortController();
    executeSweepGroup.mockImplementation(async () => {
      controller.abort();
      throw new DOMException('This operation was aborted', 'AbortError');
    });

    const { sweepGroup } = await import('../../src/workflows/sweepGroup');
    const { QTSCanceledError } = await import('../../src/errors');

    await expect(sweepGroup(REQ, { ...FAST, signal: controller.signal })).rejects.toBeInstanceOf(
      QTSCanceledError,
    );
  });
});

describe('sweep group reads by id', () => {
  beforeEach(() => {
    [getSweepGroupResult, cancelSweepGroup].forEach((m) => m.mockReset());
  });

  it('reads and cancels a group with only its id, defaulting to ticker', async () => {
    getSweepGroupResult.mockResolvedValue(ok(snapshot('RUNNING', { progress: progress(1, 44) })));
    cancelSweepGroup.mockResolvedValue(ok({ status: 'cancelling', groupId: 'grp-1' }));

    const { QTSurfer } = await import('../../src/client');
    const qts = new QTSurfer({ baseUrl: 'https://example.test/v1' });

    const result = await qts.getSweepGroupResult('grp-1');
    expect(result.progress.datasetsDone).toBe(1);
    expect(getSweepGroupResult).toHaveBeenCalledWith({ path: { type: 'ticker', groupId: 'grp-1' } });

    await qts.getSweepGroupResult('grp-1', { type: 'kline', rank: 'profitRatio' });
    expect(getSweepGroupResult).toHaveBeenLastCalledWith({
      path: { type: 'kline', groupId: 'grp-1' },
      query: { rank: 'profitRatio' },
    });

    await expect(qts.cancelSweepGroup('grp-1')).resolves.toEqual({
      status: 'cancelling',
      groupId: 'grp-1',
    });
    expect(cancelSweepGroup).toHaveBeenCalledWith({ path: { type: 'ticker', groupId: 'grp-1' } });
    await qts.cancelSweepGroup('grp-1', { type: 'kline' });
    expect(cancelSweepGroup).toHaveBeenLastCalledWith({ path: { type: 'kline', groupId: 'grp-1' } });
  });

  it('reports an unknown group with its status', async () => {
    getSweepGroupResult.mockResolvedValue(err({ code: 404, message: 'unknown group' }, 404));
    cancelSweepGroup.mockResolvedValue(err({ code: 404, message: 'unknown group' }, 404));

    const { QTSurfer } = await import('../../src/client');
    const qts = new QTSurfer({ baseUrl: 'https://example.test/v1' });

    await expect(qts.getSweepGroupResult('grp-x')).rejects.toMatchObject({ status: 404 });
    await expect(qts.cancelSweepGroup('grp-x')).rejects.toMatchObject({ status: 404 });
  });
});

describe('sweep group 429 while polling', () => {
  const mocks = [executeSweepGroup, getSweepGroupResult, cancelSweepGroup, compileStrategy];

  beforeEach(async () => {
    // An earlier test can leave a handle polling after it ends. With the mocks reset that poll
    // dies at its next read; give it that moment on the real clock, then reset again so its
    // last read is not counted by the test below.
    mocks.forEach((m) => m.mockReset());
    await new Promise((resolve) => setTimeout(resolve, 25));
    mocks.forEach((m) => m.mockReset());
    vi.useFakeTimers();
    stubPipeline();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('waits and polls the group again when a proxy answers 429 with no Retry-After', async () => {
    getSweepGroupResult.mockResolvedValueOnce(rateLimited()).mockResolvedValue(ok(snapshot('COMPLETED')));

    const { sweepGroup } = await import('../../src/workflows/sweepGroup');
    const handle = await sweepGroup(REQ, FAST);
    const settled = handle.result.then(() => undefined);

    await vi.advanceTimersByTimeAsync(999);
    expect(getSweepGroupResult).toHaveBeenCalledTimes(1);
    expect(handle.state).toBe('executing');
    await vi.advanceTimersByTimeAsync(1);
    await settled;
    expect((await handle.result).status).toBe('COMPLETED');
    expect(getSweepGroupResult).toHaveBeenCalledTimes(2);
    expect(handle.state).toBe('completed');
  });

  it('waits as long as Retry-After says, in seconds or as an HTTP date', async () => {
    vi.setSystemTime(new Date('2026-12-19T10:00:00Z'));
    getSweepGroupResult
      .mockResolvedValueOnce(rateLimited('4'))
      .mockResolvedValueOnce(rateLimited('Sat, 19 Dec 2026 10:00:09 GMT'))
      .mockResolvedValue(ok(snapshot('COMPLETED')));

    const { sweepGroup } = await import('../../src/workflows/sweepGroup');
    const handle = await sweepGroup(REQ, FAST);

    await vi.advanceTimersByTimeAsync(3_999);
    expect(getSweepGroupResult).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(getSweepGroupResult).toHaveBeenCalledTimes(2);
    // 4 s into the run, the date says 5 s more.
    await vi.advanceTimersByTimeAsync(4_999);
    expect(getSweepGroupResult).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    await handle.result;
    expect(getSweepGroupResult).toHaveBeenCalledTimes(3);
  });

  it('keeps polling after an abort, so the datasets already scored are still returned', async () => {
    getSweepGroupResult
      .mockResolvedValueOnce(rateLimited('60'))
      .mockResolvedValue(ok(snapshot('CANCELLED')));
    cancelSweepGroup.mockResolvedValue(ok({ status: 'cancelling', groupId: 'grp-1' }));

    const { sweepGroup } = await import('../../src/workflows/sweepGroup');
    const controller = new AbortController();
    const handle = await sweepGroup(REQ, { ...FAST, signal: controller.signal });
    const settled = handle.result.then(() => undefined);

    await vi.advanceTimersByTimeAsync(20);
    controller.abort();
    expect(cancelSweepGroup).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(59_000);
    expect(getSweepGroupResult).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_000);
    await settled;
    expect((await handle.result).status).toBe('CANCELLED');
    expect(handle.state).toBe('canceled');
  });

  it('rejects the result with the 429 and its Retry-After instead of waiting past timeoutMs', async () => {
    getSweepGroupResult.mockResolvedValue(rateLimited('120'));

    const { sweepGroup } = await import('../../src/workflows/sweepGroup');
    const handle = await sweepGroup(REQ, { ...FAST, timeoutMs: 10_000 });
    const settled = expect(handle.result).rejects.toMatchObject({
      name: 'QTSExecutionError',
      status: 429,
      retryAfter: '120',
    });

    await vi.advanceTimersByTimeAsync(10);
    await settled;
    expect(handle.state).toBe('failed');
  });

  it('waits while the 429 fits inside timeoutMs and throws it once the next wait no longer fits', async () => {
    // Own backoff 1 s, then 2 s; the third read is the one that no longer fits in 3.5 s.
    getSweepGroupResult.mockResolvedValue(rateLimited());

    const { sweepGroup } = await import('../../src/workflows/sweepGroup');
    const handle = await sweepGroup(REQ, { ...FAST, timeoutMs: 3_500 });
    const settled = expect(handle.result).rejects.toMatchObject({ status: 429 });

    await vi.advanceTimersByTimeAsync(3_000);
    await settled;
    expect(getSweepGroupResult).toHaveBeenCalledTimes(3);
  });

  it('still rejects at once on any other HTTP error, carrying its Retry-After', async () => {
    getSweepGroupResult.mockResolvedValue({
      data: undefined,
      error: { code: 503, message: 'busy' },
      response: new Response(null, { status: 503, headers: { 'Retry-After': '30' } }),
    });

    const { sweepGroup } = await import('../../src/workflows/sweepGroup');
    const handle = await sweepGroup(REQ, FAST);
    await expect(handle.result).rejects.toMatchObject({
      name: 'QTSExecutionError',
      status: 503,
      retryAfter: '30',
    });
    expect(getSweepGroupResult).toHaveBeenCalledTimes(1);
  });

  it('leaves a 429 on the submission to the caller', async () => {
    executeSweepGroup.mockResolvedValue(rateLimited('3', { code: 429, message: 'Too many.' }));

    const { sweepGroup } = await import('../../src/workflows/sweepGroup');
    await expect(sweepGroup(REQ, FAST)).rejects.toMatchObject({ name: 'QTSExecutionError', status: 429 });
    expect(executeSweepGroup).toHaveBeenCalledTimes(1);
  });
});
