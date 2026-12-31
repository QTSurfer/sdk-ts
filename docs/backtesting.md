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
are consumed as bars at the dataset version's own cadence, unless you set `cadence` to a coarser
exact multiple of it ([Choosing the cadence](#choosing-the-cadence)). Ticker runs accept either dataset type.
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
becomes `klines`. A DEX venue id cannot be prepared directly; import the pool's history as a
dataset first.

## Finding previous runs

`getBacktests()` lists your backtests, sweeps and sweep groups whose results are still available,
newest first. Filter by `kind` (`backtest`, `sweep` or `group`) or by `strategyId`. Each item carries
the platform’s result path in `_links.result.href`. The history omits preparation jobs and the
per-dataset sweeps inside a group.

```ts
let page = await qts.getBacktests({ kind: 'group', limit: 50 });
for (;;) {
  for (const job of page.backtests) console.log(job.kind, job.id, job._links.result.href);
  const next = await qts.getNextBacktests(page);
  if (!next) break;
  page = next;
}
```

The cursor carries the filters to the next page. This route needs the `backtests:read` scope.
Its shared status vocabulary reports finished partial or cancelled sweeps as `Aborted`; the
individual result distinguishes them.

## Choosing the cadence

`executeBacktest()` and `sweep()` take an optional `cadence`, the bar width the range is prepared at.
Every run of the request reads data of that width, so the same strategy can be run at several
cadences by sending the same request with another `cadence`. It is part of what is prepared: another
cadence is another run, and another sweep.

```ts
const result = await qts.executeBacktest({
  strategy: source, exchangeId: 'binance', instrument: 'BTC/USDT', from, to,
  cadence: '5m',
});
console.log(result.cadence); // '5m', the cadence in force

const handle = await qts.sweep({
  strategy: source, exchangeId: 'binance', instrument: 'BTC/USDT', from, to,
  params: { emaPeriod: { from: 8, to: 24, step: 2 } },
  cadence: '1h',
}, { onProgress: (p) => p.cadence && console.log('prepared at', p.cadence) });
console.log(handle.cadence);
```

| Data | Omitted `cadence` | Accepted values |
| --- | --- | --- |
| Managed exchange (`ticker` or `kline`) | The default of your plan, its finest cadence | `1s`, `5s`, `1m`, `3m`, `5m`, `15m`, `30m`, `1h`, `2h`, `4h`, `8h`, `12h`, `1d`, `1w`, `1q`, held to your plan |
| Your own dataset (`exchangeId: 'user'`) | The dataset version's own cadence | That cadence or any exact multiple of it, even outside the list above (`15s`); the plan does not limit it |

The plan decides what a managed exchange offers. Which cadences each plan includes, and its default, are
listed under “Cadences by plan” in the [API documentation](https://www.qtsurfer.com/docs/developers/api).
A cadence your plan does not include is not swapped for another one: the prepare fails with
`QTSPreparationError`, `status === 402`, `retryable: false` and, when the platform provides one, an
`upgradeUrl`. A cadence finer than the data, or not an exact multiple of it, is `400`. Weekly and 91-day
(`1q`) bars now open Monday at 00:00 UTC. A `1q` bar is 13 weeks.

**The cadence in force is the one the platform reports, so read it back rather than assuming it.** When
you name none, your plan or the dataset decides, and that choice is what ran:

- `executeBacktest()` resolves with it as `result.cadence`. The SDK adds it to the platform's result, which
  does not carry it.
- `sweep()` resolves with it as `handle.cadence`.
- Both report it on the final `preparing` event of `onProgress`, next to `coverageRatio`.

`sweepGroup()` has no `cadence`: the platform prepares every dataset itself, at the dataset's own cadence.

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
const robust = await handle.getResults({ rank: 'winRate,totalPnlPct,profitRatio' });
console.log(robust.leaderboard?.[0]?.acrossOffsets);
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

In the robust view, `rank` compares each vector across its offsets. Pass one metric or a
comma-separated list, most important first. The metrics are `winRate`, `profitRatio` and
`totalPnlPct` (also named `total`). The applied order appears in `result.rank`, and the aggregate
metrics appear in each row’s `acrossOffsets`. The row’s existing fields still describe its worst
offset. Pass `rank` in the options to `sweep()` to apply it to the background poll.


## Rate limits while polling

A backtest, a sweep and a sweep group are polled until they finish, and a `429` on one of those reads
does not end the run: the SDK waits and asks again. This covers the status of the data preparation, the
result of a backtest, the leaderboard of a sweep and the result of a sweep group. A `429` can come from
the API or from a proxy in front of it, and the proxy's answer may carry no `Retry-After` and no JSON body;
the status alone is enough.

- With a `Retry-After` header, in seconds or as an HTTP date, the SDK waits that long. A value of zero
  or a date already past is treated as absent.
- Without one, it waits 1 s, then 2 s, 4 s and so on, up to 30 s between reads. The count starts again after
  any read that is not a `429`.
- A wait never runs past the stage's `timeoutMs`. When the next wait would end after it, the SDK does not
  sleep to the deadline: it throws the `429` as `QTSPreparationError` (preparation) or `QTSExecutionError`
  (backtest, sweep or group), with `status === 429` and the header's value on `retryAfter`.
- `AbortSignal` cuts a wait short wherever the signal already stops the poll: during the preparation of a
  backtest or a sweep, and while a backtest executes, where it rejects with `QTSCanceledError` and cancels
  the run as it does between two reads. A sweep and a sweep group keep polling after an abort, by design,
  so that the rows already scored come back; their wait is not cut short, and `result` resolves once the
  platform reports `CANCELLED`.

Any other error status on those reads is still thrown at once; if it carries a `Retry-After`, such as a
`503` does, the error exposes it as `retryAfter`. A `429` on the submission of a prepare, a backtest, a
sweep or a group is not waited out; it rejects the call as before, with `status === 429`.

Backtests and sweeps accept `baseConfig.emulator` to control how execution
prices fills. Pool emulators set their own fees and default to `nextClose` on
backtests and sweeps. Result KPIs include trade outcomes and sweep rows can
report refused orders when the venue emulator rejects them.

## Notice data: `attachContext`

Live, a notice can carry `data` that the strategy reads in `onAttach`. A backtest or a sweep has no
notice, so it takes the same text from its request. `attachContext` is a flat map of strings, numbers, or booleans,
and the strategy reads it through `getData`, `hasData`, `getDataCount` and `getDataKey` (`$context`
in QTScript). Without it those answer `""`, `false` and `0`; the other fields of the strategy's
context are unchanged. It is accepted by `executeBacktest()` and `sweep()`.

```ts
// A strategy that skips a source whose `risk.score` is above its threshold.
const gated = await qts.executeBacktest({
  strategy: source, exchangeId: 'binance', instrument: 'BTC/USDT', from, to,
  attachContext: { 'risk.score': 72 },
});
console.log(gated.attachContext); // { 'risk.score': '72' }

const handle = await qts.sweep({
  strategy: source, exchangeId: 'binance', instrument: 'BTC/USDT', from, to,
  params: { maxRisk: { from: 40, to: 90, step: 10 } },
  attachContext: { 'risk.score': 72 },
});
console.log(handle.accepted.attachContext); // also on `await handle.result`
```

- Up to 32 entries. A key is case-sensitive, starts with a letter, and contains letters, digits
  and `_`, with parts separated by `.` (`risk.score`), up to 64 characters. A string value has 1 to
  256 characters without control characters. The strategy and the result read each value as text
  (`72` as `'72'`, `true` as `'true'`). Invalid values or keys that differ only in case produce
  a `400`.
- It is part of the job or the sweep: the same request with another `attachContext` is another
  execution, and a request without one keeps the id it had. `{}` is the same as leaving it out.
- A sweep gives the same map to every run, at every one of its `offsets`, and in every walk-forward
  fold. It cannot be a sweep axis: to compare two values, submit two sweeps.
- The result echoes the normalized text map, and has none when the request carried none.
- A [sweep group](#sweeping-a-collection-of-datasets) does not take it.

## Funding and entry sizing

Use `baseConfig.initialFunding` for starting capital. A number applies that amount in each
instrument’s quote currency. For a sweep group across currencies, provide the amounts by
currency, such as `{ SOL: 10, WETH: 0.5 }`. The platform matches currency names without regard
to case, refuses duplicate currencies and requires a positive amount for every instrument it
runs. It performs no currency conversion.

`baseConfig.entryPct` sets the share of the account’s funds each entry locks, capped by the
free balance. The deprecated request field `percentAmountToLock` remains accepted. Sending
both fields is a `400`. A `lockPcnt` passed in backtest parameters or varied in a sweep takes
precedence over `baseConfig.entryPct`.

## Run info

Every result says what produced it, in `runInfo` (type `RunInfo`): `engineVersions` (always a list,
each version once, in ascending order of version), `apiVersion`, `contractVersion`, `emulator` (the
execution the run traded on; `{ kind: 'classic' }` when the request named none), `economy` (`funding`,
`buyFee`, `sellFee`, `feeLeg` and `entryPct` when applicable), `firstDataAt` (epoch
milliseconds; backtests only) and `configHash`. It is the same block on the result of
`executeBacktest()`, on every view of a sweep's result, and on the result of a sweep group.

The optional `economy.currency` names the instrument quote currency used for funding. A sweep
group includes it when every dataset uses the same currency. When datasets use different
starting amounts, the group omits `economy.funding` and its dataset entries report their own
`currency` and `funding`.

A field that does not apply is left out and none is ever `null`. `configHash` fingerprints the values
the run used, not the text of the request: leaving out a setting that has a default and sending that
default give the same hash, and so do the same keys in another order. Two results with the same hash
were asked the same question; the engine, API and contract versions are not among its inputs, and
`engineVersions` says which engine answered. A result computed before the block existed does not carry
it. Paper runs have the same idea in a smaller form: `runInfo` on the live paper reads is a
`PaperRunInfo`, and each account says what it trades on in `effective`.

## Sweeping a collection of datasets

A parameter vector tuned on one dataset finds what suits that dataset. To learn whether it suits a
kind of market, `sweepGroup()` runs the same grid over several of your [datasets](datasets.md) and
ranks every vector across all of them: in how many it traded, in how many it gained, and how those
gains and losses add up. Each dataset gets an ordinary sweep with the same grid, the same seed and
the same `baseConfig`, over the whole span of its current version.

Like `sweep()`, it compiles the strategy and resolves as soon as the platform accepts the group,
handing back a handle while the group keeps being polled. Unlike `sweep()` there is no prepare stage,
no instrument and no window: the platform prepares every dataset itself.

```ts
const group = await qts.sweepGroup(
  {
    strategy: source,
    collectionId: 'dc_3f9a1c2e7b0d4a5f',
    excludeDatasetIds: ['ds_c41d07ab9e5f2638'], // optional
    params: {
      rsiPeriod: { from: 7, to: 28, step: 1 },
      useTrendFilter: { values: [true, false] },
    },
    objective: 'sharpe',
    seed: 487221, // send it again to submit the same group
    offset: '7m', // optional: every dataset attaches late
  },
  { onProgress: (p) => console.log(p.stage, p.percent), rank: 'winRate' },
);

// Answered at acceptance: the frozen datasets, in ascending order of `datasetId`.
console.log(group.groupId, group.accepted.gridSize, group.accepted.totalRuns);
for (const d of group.accepted.datasets) console.log(d.datasetId, d.versionId, d.from, d.to);

const result = await group.result; // resolves on COMPLETED, PARTIAL and CANCELLED
if (result.status === 'PARTIAL') console.log(result.failed); // [{ datasetId, reason }]

for (const vector of result.leaderboard.slice(0, 3)) {
  console.log(
    vector.params,
    `entered ${vector.entries} of ${vector.datasets}, gained on ${vector.wins}`,
    vector.winRate ?? 'no entries',
    vector.totalPnlPct,
  );
  for (const cell of vector.byDataset) {
    if (cell.entered) console.log(`  ${cell.datasetId}: ${cell.pnlPct}%`);
  }
}
```

Name the datasets in **exactly one** of two ways: `collectionId`, optionally with `excludeDatasetIds`,
or `datasetIds` (at least two). Naming both, neither, `excludeDatasetIds` without `collectionId`, or
fewer than two `datasetIds` rejects the call with a plain `QTSError` before anything is sent. The
selection is resolved and frozen at submit: a dataset added to the collection later is not in the group.

| `SweepGroupRequest` field | Default | Notes |
| --- | --- | --- |
| `strategy` | required | Java source, compiled once and shared by every dataset |
| `params` | required | The grid, at least one axis; the same axes as a sweep |
| `collectionId` / `datasetIds` | one required | The datasets to run, see above |
| `excludeDatasetIds` | none | Only with `collectionId`; an id that is not in the collection is `400` |
| `type` | `'ticker'` | `'kline'` needs every dataset to hold `klines`; a `ticker` group takes either |
| `sampler`, `samples` | `'grid'` | As for a sweep |
| `seed` | generated | One seed for every dataset. Without it every submit is a new group; `accepted.seed` is the value to send to repeat it |
| `objective` | `'sharpe'` | Orders each dataset's own sweep, not the group |
| `baseConfig` | platform defaults | Funding, fees, sizing and execution emulator, shared by every trial of every dataset |
| `offset`, `attachDelay` | none, `'0s'` | Applied to every dataset; an attach that falls outside the data of one is `400` and names it |
| `offsets` | none | Attach at 2–16 unique offsets of one kind on every dataset. Incompatible with `offset`. |
| `equityCurve` | `{ mode: 'auto' }` | Which trials keep a curve, in the sweep of each dataset |

For walk-forward validation or to replay attachment context, run `sweep()` on a single dataset.
When a group specifies `offsets`, cost is grid size × datasets × offsets.

### Checking a group before submission

`validateSweepGroup()` takes the same request as `sweepGroup()`. It compiles the strategy and
estimates the runs without preparing the datasets or queuing trials. Review `outOfRange` before
submitting. It names each dataset and offset that would cause the group to be refused. A successful
preview leaves capacity and concurrency checks to submission.

```ts
const request = {
  strategy: source, collectionId: 'dc_3f9a1c2e7b0d4a5f',
  params: { rsiPeriod: { from: 7, to: 28, step: 1 } },
  offsets: ['1m', '7m'],
};
const preview = await qts.validateSweepGroup(request);
if (!preview.outOfRange.length) {
  const group = await qts.sweepGroup(request);
  const atSevenMinutes = await group.getResults({ offset: '7m', rank: 'winRate,totalPnlPct' });
  console.log(atSevenMinutes.leaderboard);
}
```

| `SweepGroupOptions` field | Default | Notes |
| --- | --- | --- |
| `signal` | none | Aborting asks the platform to cancel the group; see below |
| `onProgress` | none | Stage `compiling`, then `executing` after each poll with `percent` (runs done of all runs) and the platform's `snapshot` |
| `pollIntervalMs` | `2000` | Initial poll interval, backed off up to `maxPollIntervalMs` |
| `maxPollIntervalMs` | `15000` | Backoff ceiling |
| `timeoutMs` | none | Stage timeout of the execute poll |
| `rank` | `'winRate'` | Order of the leaderboard the poll reads |

### Reading the result

`group.result` resolves once the group stops advancing, and **resolves on every terminal status**.
Read `status`:

| `status` | Terminal | Meaning |
| --- | --- | --- |
| `RUNNING` | no | The sweep of any dataset has not ended |
| `COMPLETED` | yes | Every dataset's sweep completed |
| `PARTIAL` | yes | Every sweep has ended and at least one did not complete; `failed` names each with its reason, and the leaderboard still counts what they produced |
| `CANCELLED` | yes | The group was cancelled; datasets that had already finished stay in the leaderboard, the ones cut short add nothing |

The promise rejects only for transport failures, HTTP errors, and stage timeouts. While a group is
`RUNNING` its leaderboard counts only the datasets whose sweep has ended, so it can change order as the
rest arrive; `datasets` on each vector says how many it counts. `handle.state` is the SDK's local view
(`'executing'`, `'completed'` for both `COMPLETED` and `PARTIAL`, `'failed'` for a failed poll, and
`'canceled'`).

Each leaderboard entry is a `SweepGroupVector`:

- `entries` is the number of datasets where the vector closed at least one trade and its run did not
  abort; `wins` is the entries whose `pnlPct` is above zero; `winRate` is `wins` over `entries`.
- Every `byDataset` cell carries `entered`, the same rule one dataset at a time. With `entered: false`
  the cell's `pnlPct` and `pnl` are not a gain or a loss of the vector.
- **`winRate` is absent when `entries` is `0`, and `profitRatio` is absent when `entries` is `0` or when
  no entry lost** (which ranks as the best). No field is ever `null`: read both as optional, and use
  `entries` to tell the two cases apart.
- Every sum is of `pnlPct` (`totalPnlPct`), never of `pnl`, because a collection mixes currencies. `pnl`
  is in `byDataset`, one dataset at a time.
- `gridIx` is the vector's `runIx` in the sweep of every dataset. With offsets it is the vector’s
  `vectorIx` instead. Each dataset and offset contributes separately, `byDataset` names each
  offset, and the vector’s `runs` reports its run count.

`rank` accepts one metric or a comma-separated list from `winRate`, `profitRatio` and `totalPnlPct`
(also named `total`), most important first. The default is `winRate`. Vectors with an entry come
first and a vector that aborted on any dataset goes last. Use `group.getResults({ rank, offset })`
to re-read the leaderboard, optionally for a single submitted offset. Without the handle, use the
group’s ID and the `type` it was submitted with.

```ts
const again = await qts.getSweepGroupResult(group.groupId, { type: 'ticker', rank: 'total' });
```

### Drilling down into one dataset

The leaderboard says which vectors hold across the datasets and nothing about a single run's curve.
Each entry of `accepted.datasets` carries the `requestId` and `sweepId` of that dataset's own sweep, an
ordinary one over the whole grid, which the generated client reads (`exchangeId` is `'user'`):

```ts
import { getSweepResult } from '@qtsurfer/api-client';

const [first] = group.accepted.datasets;
const { data } = await getSweepResult({
  path: { exchangeId: 'user', type: 'ticker', requestId: first.requestId, sweepId: first.sweepId },
  query: { order: 'natural' },
});
```

For a group with offsets, match each row’s `vectorIx` to the group entry’s `gridIx` and select
the desired `offset`. The row’s `runIx` is the identifier for reading that trial’s equity curve.

### Cancelling a group

`await group.cancel()` requests the cancellation and returns the platform's acknowledgement
(`{ status: 'cancelling', groupId }`); the group reports `CANCELLED` at once. As with a single sweep,
cancelling is a request, not a stop: runs already in flight keep going until they finish. Aborting the
`signal` of the options does the same without waiting for the answer. Either way **`group.result`
resolves** with the `CANCELLED` snapshot rather than rejecting, and aborting *before* the group is
accepted rejects the `sweepGroup()` call itself with `QTSCanceledError`, since there is no group yet.
A caller holding only the id uses `qts.cancelSweepGroup(groupId, { type })`.

### Limits and errors

- A group counts as one of your running executions, however many datasets it holds, and stops counting
  when a read of it shows it has ended or when you cancel it: let `group.result` finish, or read the
  group through to the end.
- Each dataset's grid is held to the limits of a sweep, a dataset's span to your plan's `maxRangeDays`,
  and the datasets and total runs of one group to a ceiling of the platform.
- `QTSExecutionError` (with `status`) reports a refused submit: `400` names every dataset that cannot
  run and why, `402` and `409` as for a sweep, `404` for a collection that does not exist or is not
  yours, `429` for capacity or your concurrency limit. `QTSStrategyCompileError` reports a strategy that
  does not compile. A `429` while the group is polled is waited out instead
  ([Rate limits while polling](#rate-limits-while-polling)).
- The same submit again answers with the same `groupId` and `accepted.queued === false` and creates
  nothing. After an engine upgrade the same submit is a new group.


## Validate or cancel a sweep

Use the same request you would pass to `sweep()`. `validateSweep()` compiles the strategy and
prepares the requested data if needed. The validation itself queues no sweep runs.

```ts
const checked = await qts.validateSweep(request);
console.log(checked.totalRuns, checked.gridSize, checked.shards);
for (const { offset, reason } of checked.outOfRange) {
  console.error(offset, reason);
}
```

Offset problems are listed together in `outOfRange`. Other invalid fields return HTTP `400`,
with `QTSError.field` and `reason` when the service identifies a specific field. A successful
check does not reserve capacity. Sweep progress reports the breakdown in `completed`, `failed`,
and `cancelled` when present. Group progress reports `runsCompleted`, `runsFailed`, and `runsCancelled`.

```ts
const status = await qts.cancelSweep({
  exchangeId: request.exchangeId,
  type: request.type ?? 'ticker',
  requestId: handle.requestId,
  sweepId: handle.sweepId,
});
console.log(status.status);
```

A running sweep may answer `cancelling`. Cancelling a finished sweep returns its existing
terminal status. Wait for `progress.pendingShards` to reach zero if you need all completed
rows. An expired or inaccessible sweep returns `404`. Sweeps do not retain trial signals,
even with `storeSignals` set. Backtests have no deposits or withdrawals after initial funding.
