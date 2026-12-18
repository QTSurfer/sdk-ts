# Backtests and parameter sweeps

Start with an authenticated session; every snippet below uses `qts`:

```ts
import { authenticate } from '@qtsurfer/sdk';

const qts = await authenticate(); // reads QTSURFER_APIKEY
```

`executeBacktest` owns compile, prepare, execution, and polling. It returns the completed result, while
`onProgress`, `AbortSignal`, and timeout options make caller policy explicit.

The high-level `executeBacktest()` and `sweep()` workflows use `ticker` by default. Set `type: 'kline'`
to run a candle strategy against a dataset whose ready version has `type: 'klines'`; the candles
are consumed as bars at the dataset version's own cadence. Ticker runs accept either dataset type.
The `type` passed to the SDK selects the prepare, execute, and polling routes consistently.
A strategy that detaches its source ends its backtest or sweep trial early.
The trial completes with the results produced up to that point. Detachment
does not close positions or cancel orders.

```ts
const candleResult = await qts.executeBacktest({
  strategy: candleStrategy, exchangeId: 'user', datasetId: 'ds_candles', type: 'kline',
  from: '2026-04-13T00:00:00Z', to: '2026-04-14T00:00:00Z',
});

const candleSweep = await qts.sweep({
  strategy: candleStrategy, exchangeId: 'user', datasetId: 'ds_candles', type: 'kline',
  from: '2026-04-13T00:00:00Z', to: '2026-04-14T00:00:00Z',
  params: { emaPeriod: { from: 8, to: 24, step: 2 } },
});
```

A `kline` prepare over a dataset that is not `klines` fails with `400`; check the ready dataset's
`type` before submitting. Uploads are classified from their rows once ingested, so a candle CSV
becomes `klines`. For managed exchange data, the plan determines which cadence labels are allowed
and which is the default; the [API documentation](https://www.qtsurfer.com/docs/developers/api)
lists them under “Cadences by plan”. The high-level `executeBacktest()` and `sweep()` workflows
omit cadence and use that plan default. A dataset-backed prepare uses the dataset version's own
cadence and is not limited by the plan. Explicit cadence remains available through the generated
API client; a managed-exchange request for a cadence outside the plan returns HTTP `402`, with
`retryable: false` and an optional `upgradeUrl`. A DEX venue id cannot be prepared directly; import
the pool's history as a dataset first.

If the platform has changed since a strategy was compiled, the execution submission can return
`QTSExecutionError` with `status === 409`. The strategy was not queued. The SDK workflows compile
source as part of each call, so retry by submitting the same workflow again; if you use the
generated endpoint directly, register the source again with `compileStrategy()` and submit its new
`strategyId`.

```ts
const result = await qts.executeBacktest({
  strategy: source, exchangeId: 'binance', instrument: 'BTC/USDT',
  from: '2026-04-13T00:00:00Z', to: '2026-04-14T00:00:00Z',
});
```

## Equity curves

Pass the API-client `EquityCurveOptions` on a backtest request. The result's `equityCurve.meta`
describes the representation actually returned, which may differ from the requested compact mode.

```ts
const result = await qts.executeBacktest({
  strategy: source, exchangeId: 'binance', instrument: 'BTC/USDT', from, to,
  equityCurve: { resample: 500, differential: true, outMode: 'SHORT' },
});
const curve = result.equityCurve;
```

## Re-running with strategy properties

Pass scalar `params` to apply declared strategy properties without recompiling the strategy
yourself. Keys are the names exposed by the strategy, rather than necessarily its Java field names.
Leave a property out to retain its declared default; arrays, ranges, and `null` are not valid here.
Use `sweep()` for ranges or lists.

```ts
const result = await qts.executeBacktest({
  strategy: source, exchangeId: 'binance', instrument: 'BTC/USDT', from, to,
  params: { 'ema.fast.period': 9, 'ema.slow.period': 21, 'risk.pct': 0.5 },
});

// Present only when the execution was parameterised.
console.log(result.params);
```

For sweep retention, pass `equityCurve` on `SweepRequest`, then read a retained trial with
`handle.getEquityCurve(runIx, options?)`. Non-retained rows answer `404`. The shared API
[equity-curve guide](https://www.qtsurfer.com/docs/developers/api/equity_curves) defines transforms,
differential decoding, metadata, and the meaning of equity.

## Sweeps

`sweep` owns the same compile/prepare stages and returns an accepted handle. `handle.result` polls
the leaderboard; `handle.getResults({ order: 'natural' })` rereads every available row without rerunning;
`handle.getSensitivity()` provides marginals and heatmaps.

The default `grid` sampler runs the Cartesian product of all parameter axes. Read
`(await qts.getAccount()).maxSweepCartesian` before submitting a large grid: a grid over that account
limit is rejected. For bounded sampling, choose `random` or `lhs` and set `samples`; those samplers
run the requested sample count rather than the full product. Account limits are described in
[account.md](account.md).

Plateau ranking favors stable parameter neighbourhoods over isolated objective spikes. Walk-forward
changes the sweep into per-fold optimize-then-score validation, so its rows represent folds rather
than grid positions. `AbortSignal` requests cancellation while preserving completed rows.

## Late attachment and offset sweeps

Set `offset` to a duration from the first data point or an ISO-8601 date-time.
`attachDelay` adds a duration and defaults to `0s`. The strategy sees its first
point at or after the resulting time. The result reports `attachedAt` in epoch milliseconds.
Leave both out to use the normal start of the prepared data.

```ts
const handle = await qts.sweep({
  strategy: source, exchangeId: 'binance', instrument: 'BTC/USDT',
  from: '2026-04-13T00:00:00Z', to: '2026-04-14T00:00:00Z',
  params: { emaPeriod: { from: 8, to: 24, step: 2 } },
  offsets: ['1m', '3m'], attachDelay: '5s',
});

console.log(handle.accepted.gridSize, handle.accepted.totalRuns);
const { leaderboard } = await handle.result;
console.log(leaderboard?.[0]?.byOffset);
const atThreeMinutes = await handle.getResults({ offset: '3m' });
const sensitivity = await handle.getSensitivity({ offset: '3m' });
```

A multi-offset sweep takes 2–16 distinct values of one kind and cannot use
`offset` or `walkForward` in the same request. The plan counts parameter vectors
times offsets. Each robust leaderboard row reports its worst completed trial and
`byOffset` contains the individual trials. Use `order: 'natural'` for flat trial
rows or pass one of the submitted offsets to read its own leaderboard and sensitivity.
An unknown or out-of-range offset can return HTTP `400`. These reads reuse the existing
sweep. The job identifiers depend on the execution engine version.

Backtests and sweeps accept `baseConfig.emulator` to control how execution
prices fills. Pool emulators set their own fees and default to `nextClose` on
backtests and sweeps. Result KPIs include trade outcomes and sweep rows can
report refused orders when the venue emulator rejects them.
