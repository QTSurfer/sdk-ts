# @qtsurfer/sdk

<p align="center">
  <a href="https://github.com/QTSurfer/sdk-ts/actions/workflows/ci.yml"><img src="https://github.com/QTSurfer/sdk-ts/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://www.npmjs.com/package/@qtsurfer/sdk"><img src="https://img.shields.io/npm/v/@qtsurfer/sdk" alt="npm"></a>
  <a href="https://qtsurfer.github.io/sdk-ts/"><img src="https://img.shields.io/badge/API-TypeDoc-blue" alt="TypeDoc"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache%202.0-blue.svg" alt="License"></a>
</p>

Opinionated TypeScript SDK for [QTSurfer](https://qtsurfer.com), built on top of [`@qtsurfer/api-client`](https://github.com/QTSurfer/api-client-ts).

Where `@qtsurfer/api-client` gives you one typed function per API endpoint, `@qtsurfer/sdk` adds **workflow orchestration**, **normalized errors**, and **cancellation** — run a backtest with a single `await`.

## Guides

The hand-written guides mirror the SDK family structure. TypeDoc remains the generated API reference.

- [Authentication](docs/auth.md)
- [Plan catalogue, account scopes, limits, and storage usage](docs/account.md)
- [Market data: exchanges, listings, instruments, and downloads](docs/market_data.md)
- [Strategies and validation](docs/strategy.md)
- [Backtest history, parameter sweeps, and sweep validation](docs/backtesting.md)
- [Datasets and collections](docs/datasets.md)
- [Live Execution: run changes, signals, and paper trading](docs/live.md)
- [Signal channels](docs/signals.md)
- [API coverage](docs/api-coverage.md)

## Installation

Requires Node.js 22 or later.

```bash
npm install @qtsurfer/sdk
# or
pnpm add @qtsurfer/sdk
```

## Quick start

One call: API key in, ready-to-use session out. JWT refresh on 401 is handled
for you.

```ts
import { authenticate } from '@qtsurfer/sdk';
import { readFileSync } from 'node:fs';

// Reads QTSURFER_APIKEY from env when no argument is passed.
const qts = await authenticate();
// Or: const qts = await authenticate('ak_...');

const result = await qts.executeBacktest({
  strategy: readFileSync('./MyStrategy.java', 'utf8'),
  exchangeId: 'binance',
  instrument: 'BTC/USDT',
  from: '2024-01-01',
  to: '2024-12-31',
  storeSignals: true,
});

console.log('PnL:', result.pnlTotal);
console.log('Trades:', result.totalTrades);
```

### Environment

| Variable           | Purpose                                                     |
| ------------------ | ------------------------------------------------------------ |
| `QTSURFER_APIKEY`  | API key consumed by `authenticate()` when no arg is passed   |

### Pluggable token storage

Tokens are kept in memory by default. Implement `TokenStore` to swap in
browser storage, a file, or a secret manager:

```ts
import { authenticate, type TokenStore, type AuthTokenResponse } from '@qtsurfer/sdk';

const browserStore: TokenStore = {
  load: () => JSON.parse(localStorage.getItem('qts.jwt') ?? 'null'),
  save: (t) => localStorage.setItem('qts.jwt', JSON.stringify(t)),
  clear: () => localStorage.removeItem('qts.jwt'),
};

const qts = await authenticate(undefined, { store: browserStore });
```

`authenticate()` also accepts `{ baseUrl, fetch }` for staging, custom HTTP
transports, or a Node-`fetch` polyfill in legacy runtimes.

Requests whose hostname starts with `api.` retry once with only that label changed to `api2` after
a network failure with no HTTP response (for example, `api.qtsurfer.net` → `api2.qtsurfer.net` or
`api.qtsurfer.com` → `api2.qtsurfer.com`). Direct signed storage URLs similarly retry with the
first `storage` label changed to `storage2`, preserving the domain suffix, path, and query. HTTP
error responses are not retried, and each new request starts at its primary host. The wrapper also
applies to a custom `fetch` supplied to `authenticate()` or `QTSurfer`.

Token `scopes` and `(await qts.getAccount()).scopes` are resource-to-actions maps such as
`{ backtests: ['read', 'execute'] }`, with `{}` for no grants. Protected operations enforce these
grants: a `403 insufficient_scope` raises an SDK error with `code` and the missing `required`
scope. Change the key's grants and refresh the JWT before retrying. A deployment can also require
at least one scope to mint a token: `403 apikey_without_scopes` raises `QTSAuthError` without
automatic retries. Stored legacy `scopes: []` values are migrated to `{}`;
see [authentication](docs/auth.md).

### Lower-level: hand-managed JWT

If you already hold a JWT and want to manage refresh yourself, the
`QTSurfer` constructor still accepts a `token`:

```ts
import { QTSurfer } from '@qtsurfer/sdk';

const qts = new QTSurfer({
  baseUrl: 'https://api.qtsurfer.net/v1', //Staging beta server
  token: process.env.QTSURFER_TOKEN,
});
```

## What `executeBacktest()` does

Orchestrates the full four-step workflow that the raw API exposes:

1. **Compile** the strategy (`POST /strategy`), which answers synchronously with the `strategyId`.
2. **Prepare** the data range (`POST /backtest/{exchange}/{type}/prepare`) and poll until `Completed`.
3. **Execute** the backtest (`POST /backtest/{exchange}/{type}/execute`) and poll its result until `Completed`.
4. Return the `ResultMap` (`pnlTotal`, `totalTrades`, `sharpeRatio`, `signalsUrl`, …) with the `cadence` the data was prepared at.

Polling uses exponential backoff (`intervalMs * 1.5`, capped at `maxIntervalMs`) with per-stage timeout.
A `429` while polling is waited out, not raised: see [rate limits while polling](docs/backtesting.md#rate-limits-while-polling).
The route type defaults to `ticker`; set `type: 'kline'` to run a candle strategy against a ready
dataset whose `type` is `klines`. The same option is available to `sweep()`; see the
[backtesting guide](docs/backtesting.md#backtests-and-parameter-sweeps).

Progress is emitted on every stage transition and after each poll whose `size > 0`.

Pass scalar `params` on this request to run with declared strategy-property values; the completed
result echoes them in `result.params`. See the [backtesting guide](docs/backtesting.md#re-running-with-strategy-properties)
for constraints and an example.

Pass `cadence` (such as `'5m'`) to choose the bar width the data is prepared at; leave it out to take the
default of your plan, or of the dataset. The effective value is on `result.cadence`, on `sweep()`'s
handle, and on the final `preparing` progress event. See [cadence](docs/backtesting.md#choosing-the-cadence).

Pass `attachContext` (a flat map of text to text, such as `{ 'risk.score': '72' }`) to give the
strategy the data a notice carries live; it reads it in `onAttach` and the result echoes it. It is
accepted by `sweep()` too. See [notice data](docs/backtesting.md#notice-data-attachcontext).

## Parameter sweeps

`sweep()` runs the same strategy once per parameter vector over one instrument and one window,
then scores and ranks the trials against a single objective. It is one call — compile → prepare →
`executeSweep` → poll the leaderboard — because the execute-sweep endpoint is addressed by the id
of an already-prepared dataset, and preparing is idempotent.

It resolves as soon as the platform accepts the sweep, handing back a handle while the leaderboard
keeps being polled in the background.

```ts
const handle = await qts.sweep(
  {
    strategy: source,
    exchangeId: 'binance',
    instrument: 'BTC/USDT',
    from: '2026-01-01T00:00:00Z',
    to: '2026-02-01T00:00:00Z',
    params: {
      rsiPeriod: { from: 7, to: 28, step: 1 },
      useTrendFilter: { values: [true, false] },
    },
    objective: 'sharpe',
  },
  {
    onProgress: (p) => {
      if (p.stage === 'executing') console.log(p.percent, p.snapshot?.etaSeconds);
    },
  },
);

// Available before a single trial has run.
handle.sweepId;
handle.accepted.seed; // effective seed — resubmit it to replay a sampled sweep exactly
handle.accepted.queued; // false ⇒ an identical sweep already existed; nothing was enqueued
handle.accepted.walkForward; // present ⇒ this sweep answers in the walk-forward shape

const result = await handle.result;
const sensitivity = await handle.getSensitivity();

// Same sweep, another view — a read, not a re-run.
const everyRow = await handle.getResults({ order: 'natural' });
```

`params` axes take one of two shapes: `{ from, to, step }` for a numeric range, or
`{ values: [...] }` for an explicit list of numbers or booleans. `sampler: 'random' | 'lhs'` draws
`samples` vectors instead of the full cross product.

### Reading the leaderboard

Five things the types cannot tell you:

- **The default order is not the raw objective order.** `ranking` defaults to `'plateau'` — the
  objective of the worst run in a point's neighbourhood — because the highest raw score is often a
  spike that does not survive small parameter moves. `result.ranking` reports which ordering was
  *actually* applied, which is not always the one requested.
- **`neighbourCount: 0` means unevidenced, not confirmed.** Read it together with `plateauScore`:
  the point simply had no neighbours in the grid to compare against.
- **`truncated === true` means rows were dropped** from the ranked view. `order: 'natural'` is the
  route to them — every available row, untruncated, in `runIx` order. Reach them with
  `handle.getResults({ order: 'natural' })`, described below.
- **`deflatedSharpe`** is the probability that a row's Sharpe reflects real edge rather than the
  best draw from however many vectors were tried; ~0.95 and up survives the multiple-testing
  correction, ~0.5 and below does not. **`pbo`** says the same thing about the search as a whole:
  above ~0.5 the sweep is selecting noise, whatever its top row says. Both are absent when there is
  too little to compute them from — `pbo` also while the sweep is still running.
- **`aborted` and `failedShards` on the progress snapshot count different things** — runs that ran
  badly versus whole units of work that never reported. Adding them double-counts. `etaSeconds` is
  omitted rather than zeroed when it cannot be computed.

### Re-reading a sweep under another view

`order` and `ranking` are query parameters on the result endpoint, so looking at the same sweep a
different way is a **read**, not a re-run:

```ts
const everyRow = await handle.getResults({ order: 'natural' });
```

`handle.getResults(view?)` compiles nothing, prepares nothing and submits nothing — no second sweep is
created. An absent property takes the platform default, and `ranking` is ignored alongside
`order: 'natural'` (that view is always `runIx`-ordered, and the response reports `'raw'`). It works
on a sweep still in flight, returning the rows finished so far, exactly like `getSensitivity()`.

The `order` / `ranking` passed in `SweepOptions` only decide what the background poll behind
`handle.result` reads; `getResults()` is how to change the view afterwards.

### Walk-forward validation

Adding `walkForward: { folds, inSamplePct? }` changes what the sweep does, not just how much of it
runs: the data is cut into sequential folds, each optimizing the whole grid on its own window and
then scoring only its winner on the window immediately after. It costs folds × grid, so it is
opt-in, and a request that multiplies past the platform's sweep budget is rejected.

The answer arrives in a different shape, and `walkForward` is the discriminator — present from
acceptance onward, so it is safe to branch on while polling. Its leaderboard is one row per
completed fold, with **`runIx` carrying the fold index rather than a grid position**, and no
plateau, deflated-Sharpe or PBO figure is reported. An absent `paramDrift` is *not* zero: the
figure could not be computed, and zero is itself a meaningful reading there.

### Sensitivity

`handle.getSensitivity(objective?)` answers what a leaderboard cannot: whether an axis moved the
objective at all. Marginals collapse every axis but one; heatmaps do the same over a pair.
**Check `heatmapsTruncated`** — marginals are always complete, but the pair surfaces are quadratic
in the axis count and may be capped, so a short list is not necessarily the whole interaction set.

### Cancelling a sweep

Pass an `AbortSignal`, as with `executeBacktest()`. Unlike `executeBacktest()`, **awaiting a cancelled sweep
resolves rather than rejecting**: cancellation is requested between parameter vectors and the rows
already completed stay readable, so the SDK keeps polling until the platform reports the sweep
`CANCELLED` and `result.progress.pendingShards` reaches `0`, then hands back the complete
leaderboard. Read `result.status` to tell
`COMPLETED`, `PARTIAL` and `CANCELLED` apart. Aborting *before* the sweep is accepted rejects the
`sweep()` call itself — there is no sweep yet, and so no rows to keep.

### Sweeping a collection of datasets

`sweepGroup()` runs one grid over several of your datasets — a `collectionId` (less any
`excludeDatasetIds`) or a list of `datasetIds` — and ranks every parameter vector across all of them.
It resolves with a handle once the group is accepted; `group.result` resolves on `COMPLETED`,
`PARTIAL` and `CANCELLED` alike, and `group.cancel()` or an `AbortSignal` cancels it.

```ts
const group = await qts.sweepGroup({
  strategy: source,
  collectionId: 'dc_3f9a1c2e7b0d4a5f',
  params: { rsiPeriod: { from: 7, to: 28, step: 1 } },
});
const { status, leaderboard } = await group.result;
```

Read a group by id with `getSweepGroupResult()` and cancel it with `cancelSweepGroup()`. Every
parameter, default and status is in the [backtesting guide](docs/backtesting.md#sweeping-a-collection-of-datasets).

## Hourly tickers/klines downloads

Download one instrument-hour within the last seven days. The default wire format is
[Lastra](https://github.com/QTSurfer/lastra-ts) (`application/vnd.qtsurfer.lastra`), whose `ts`
values are microseconds; `format: 'parquet'` uses millisecond timestamps.

```ts
const hour = new Date(Date.now() - 2 * 3_600_000).toISOString().slice(0, 13);
const downloaded = await qts.downloadTickersWithMetadata({
  exchangeId: 'binance',
  base: 'BTC',
  quote: 'USDT',
  hour,
});
console.log(downloaded.tsUnit, downloaded.dataStatus, downloaded.dataThrough);
// Provisional bytes can grow; fetch again later for the stored hour.

// Parquet
const klines = await qts.downloadKlines({
  exchangeId: 'binance',
  base: 'BTC',
  quote: 'USDT',
  hour,
  format: 'parquet',
});
```

`downloadTickers()` and `downloadKlines()` keep returning a `Blob`; the `WithMetadata` variants
also expose raw headers and provisional markers. `QTSDownloadError` carries `reason`, `next`, and
`retryAfter`: retry `NOT_YET_AVAILABLE` or `TEMPORARILY_UNAVAILABLE` after the server's delay;
`NO_DATA` is a stored empty hour. Older history is `OUTSIDE_WINDOW` with a suggested dataset import.
See [market data and recovery](docs/market_data.md).

## Exchanges and instruments

```ts
const exchanges = await qts.getExchanges();

// The exchange's default segment (spot today).
const spot = await qts.getInstruments('binance');

// A specific segment.
const futures = await qts.getInstruments('binance', 'futures');
const pools = await qts.getPools('robinhood', 'uniswap-v3');

console.log(spot[0]?.coverage?.tickers); // which dates are actually available
```

The API answers the instrument routes with a HAL envelope (`data` / `meta` / `_links`); the SDK
unwraps it and hands you the array. That also means `meta.segment` never reaches you, so if you need
certainty about which segment you are looking at, pass `segment` explicitly instead of relying on
the default.

Discover `Exchange.venueType`, `segments`, and `liveSegments` first. `getInstruments()` returns CEX
instruments and `getPools()` returns typed DEX pools. For an EVM live source, use the pool address.
For `solana/pumpfun`, use the token mint as described in [Live Execution](docs/live.md#dex-pools).

## Strategy validation

`validateStrategy()` asks the platform to instantiate the compiled class and drive it through a
bounded synthetic series, so a wiring fault surfaces before your first backtest instead of during
it. It is idempotent and has **two outcomes**, which the SDK keeps distinct.

The `strategyId` is the one returned when the source was compiled and registered. This SDK does not
surface compilation on its own — `executeBacktest()` and `sweep()` each do it internally and keep the id —
so obtain it with `qts.compileStrategy(source)` if you need to validate a strategy before running it.
The response includes `declaredProperties`, a best-effort vocabulary of parameter keys that can
catch a typo before you submit a sweep, and `requires`, the plan capabilities needed by the compiled
source (for example, `indicators.pro`). A plan without a listed capability cannot validate, backtest,
sweep, or start it; the API returns a non-retryable `402` with an optional upgrade URL. See the
[strategy guide](docs/strategy.md) for the compile and recovery example.

```ts
const outcome = await qts.validateStrategy(strategyId);

if (outcome.queued) {
  // A check was just started. NOT terminal — poll, under a deadline of your own.
  const deadline = Date.now() + 60_000;
  let state = await qts.getStrategy(strategyId);
  while (state.validation === 'pending' && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 1_000));
    state = await qts.getStrategy(strategyId);
  }
} else {
  // A verdict already existed and nothing was queued — but read
  // `state.validation`, because it can itself still be 'pending'.
  console.log(outcome.state.validation);
}
```

Two things worth internalizing, because no type can express them:

- **`'passed'` is a floor, not a guarantee.** The class loaded and survived the first event of a
  short synthetic run — not your instrument, not your window, not the rest of the run. It says
  nothing about whether the strategy is correct or safe to run at scale. `dryRunIncomplete` marks a
  check that ran out of its budget, which makes the floor lower still and makes an empty `notices`
  list no longer a clean bill of health.
- **`'pending'` is not guaranteed to resolve.** A queued check can go unreported for far longer than
  one takes, which the platform eventually flags as `validationStalled` — nothing is disproved about
  the strategy, the check simply did not run. That is why the loop above has a deadline and why the
  SDK ships no polling helper: the timeout is your policy, not the SDK's.

A verdict also describes the bytecode that existed when it was recorded. If `compiledAt` is newer
than `validatedAt`, the strategy was recompiled afterwards and the verdict no longer describes what
would run — ask for validation again.

## Managing registered strategies

```ts
// Every strategy you've registered and not deleted, most recently compiled first.
// Never 404s — an empty array means you have none.
const summaries = await qts.getStrategies();

// The exact source last submitted for an id, whitespace and comments included.
const code = await qts.getStrategyCode(strategyId);

// Release a registration.
await qts.deleteStrategy(strategyId);
```

`getStrategies()` deliberately omits `validation` on every entry — that is what keeps it cheap
regardless of how many strategies you have registered. Check a specific one's verdict with
`getStrategy(strategyId)`.

`getStrategyCode()`'s `404` covers two cases the response cannot tell apart: the id was never
registered by you, or it resolves only through a shared/marketplace reference that carries no
source of its own.

`deleteStrategy()` resolves with nothing. It removes the strategy from both `getStrategy()` and
`getStrategies()`, but does not undo anything already run: backtests you ran against it beforehand are
unaffected, and re-submitting the exact same source afterwards registers a **new** strategy with a
**new** id rather than undeleting this one. Deleting your own copy of a strategy never affects
anyone else's copy of the same source (e.g. a shared/marketplace listing).

A full `StrategyState` — from `getStrategy()`, and from `validateStrategy()`'s already-validated `200`
— carries an optional `_links.code` discovery link pointing at the same source `getStrategyCode()`
fetches by id. It is absent from `validateStrategy()`'s `queued: true` (`202`) outcome, which is a
deliberately partial stub. The SDK does not follow this link for you; it passes through unmodified
from api-client, so read it off `StrategyState` directly if you want it.

## Datasets and uploads

Create a dataset to obtain a short-lived, presigned upload URL. Upload the raw
CSV without an API authorization header, then finalize it to queue ingestion.
`getDatasetUpload()` reports the ingestion result; only a successfully ingested
version can be prepared with `exchangeId: 'user'`.

```ts
const upload = await qts.createDataset({
  name: 'my-btc-tickers',
  instrument: 'BTC/USDT',
});
await qts.uploadDatasetFile(upload, csvText);
const { jobId } = await qts.finalizeDatasetUpload(upload.datasetId, upload.uploadId);
const state = await qts.getDatasetUpload(upload.datasetId, upload.uploadId);
```

To upload a later version, open a session from the existing dataset and pass it
to the same `uploadDatasetFile()` helper. Calling `openDatasetUpload()` again
before finalizing returns the same open session, so retrying after a lost
response is safe.

```ts
const next = await qts.openDatasetUpload(upload.datasetId);
await qts.uploadDatasetFile(next, correctedCsvText);
await qts.finalizeDatasetUpload(upload.datasetId, next.uploadId);
```

`getDatasets()`, `getDataset(id)` and `deleteDataset(id)` manage dataset metadata. When an
uploaded version becomes ready, its `type` is inferred from the rows: candle-shaped data is
`klines`; ticker-shaped data is `ticker`. CEX imports use the requested `dataType`, and DEX candle
imports are `klines`.
Deletion hides the dataset from future use but does not change backtests that
already ran against it. A failed PUT leaves nothing to finalize; a `404` from
`finalizeDatasetUpload()` means the upload session is unknown or has no object
at its presigned URL. A `409` means that session already produced a version;
open a new session instead of reusing its URL.

`importDataset()` also creates datasets from CEX history (`type: 'cex'`, a `cex` source block, and
an optional cadence) or DEX pool history. The plan sets allowed cadences and the default; the
acceptance response includes the cadence when known, and an excluded cadence returns a non-retryable
`402`. Poll `getDatasetImport()` until ready before use. See
the [dataset guide](docs/datasets.md#importing-market-history) for source fields, range limits,
cadence defaults, and asynchronous failures.

## API coverage

Measured against API spec **0.128.70**: all 78 REST operations are represented. The operation-by-
operation mapping identifies direct SDK methods, workflow-owned stages, and deliberate internal
operations in [API coverage](docs/api-coverage.md).

## Error hierarchy

All SDK errors extend `QTSError` so you can catch them generically or match by subclass.
When the server returns structured error details, `QTSError` exposes `code`, `required` (for
`insufficient_scope`), `retryable`, the optional plan `upgradeUrl` (for HTTP `402`), and `status`
where the call site has the response status.
Failed execution errors also expose `retryable` from the terminal `JobState`; a `true` value means
the same request may succeed after a transient data fault, not that the SDK should resubmit it
automatically.

An execution submission can throw `QTSExecutionError` with `status === 409` if its compiled strategy
is incompatible with the current platform; resubmit the SDK workflow to compile the source again.
`startLive()` uses `QTSError` with status `409` both for that compatibility case and for an already
active run, so inspect its message before choosing a recovery.

```ts
import {
  QTSError,
  QTSStrategyCompileError,
  QTSPreparationError,
  QTSExecutionError,
  QTSDownloadError,
  QTSTimeoutError,
  QTSCanceledError,
} from '@qtsurfer/sdk';

try {
  await qts.executeBacktest(req);
} catch (e) {
  if (e instanceof QTSStrategyCompileError) {
    console.error('Compile failed:', e.message);
  } else if (e instanceof QTSPreparationError) {
    console.error('Data prep failed:', e.message);
  } else if (e instanceof QTSExecutionError) {
    console.error('Execution failed:', e.message);
  } else if (e instanceof QTSDownloadError) {
    console.error('Download failed:', e.message);
  } else if (e instanceof QTSTimeoutError) {
    console.error('Stage timed out');
  } else if (e instanceof QTSCanceledError) {
    console.error('Canceled by signal');
  }
}
```

## Cancellation

Pass an `AbortSignal`. The SDK stops polling immediately and, if execution has already started server-side, best-effort calls `cancelBacktest` on the QTSurfer API.

```ts
const controller = new AbortController();
setTimeout(() => controller.abort(), 60_000);
await qts.executeBacktest(req, { signal: controller.signal });
```

`sweep()` takes the same option but answers differently once the sweep has been accepted — see
[Cancelling a sweep](#cancelling-a-sweep).

## Under the hood

Polling, retry, backoff, timeout, and cancellation are delegated to [`cockatiel`](https://github.com/connor4312/cockatiel). Each workflow stage composes a `retry` policy (exponential backoff on in-progress statuses) with an optional `timeout` policy. If you need advanced resilience primitives (circuit breakers, bulkheads, fallbacks), import them directly from `cockatiel`.

## Roadmap

What the SDK reaches today is the [API coverage](#api-coverage) table; which release added what is
in [CHANGELOG.md](./CHANGELOG.md). Milestone labels below track feature scope, not the npm package's
semver.

### v0.2 — Domain objects

- [ ] `Strategy` class with `.backtest()`, `.status()`
- [ ] `BacktestJob` class with `.wait()`, `.cancel()`, `.stream()`
- [ ] TTL cache for `exchanges` / `instruments`

### v0.3 — Streaming progress

- [ ] `job.stream()` returns `AsyncIterator<BacktestProgress>`
- [ ] Server-side hooks (when the backend exposes SSE/WebSocket)

### v0.4 — Ecosystem integration

- [ ] Helpers to load `signalsUrl` Parquet into DuckDB / Lastra
- [ ] Framework adapters (`@qtsurfer/sdk-react`, `@qtsurfer/sdk-svelte`)

## Project layout

```
src/
├── index.ts              # public exports
├── client.ts             # QTSurfer class
├── errors.ts             # QTSError hierarchy
├── auth/
│   ├── session.ts        # authenticate() — session bootstrap + JWT refresh on 401
│   └── tokenStore.ts     # TokenStore contract + default InMemoryTokenStore
├── internal/
│   ├── polling.ts        # the one poll loop + status normalization every stage runs on
│   ├── preparation.ts    # compile and prepare, shared by every workflow that needs a dataset
│   └── requestError.ts   # QTSError construction for single-request calls
└── workflows/
    ├── backtest.ts       # compile → prepare → execute (cockatiel policies)
    ├── catalog.ts        # exchanges + instruments (HAL envelope unwrapped)
    ├── downloads.ts      # hourly tickers/klines as Lastra/Parquet blobs
    ├── strategies.ts     # validation request + recorded strategy state
    ├── sweep.ts          # compile → prepare → executeSweep + leaderboard handle
    └── sweepGroup.ts     # compile → executeSweepGroup + cross-dataset leaderboard handle
```

## Development

| Script | Description |
| ------ | ----------- |
| `npm run lint` | Type-check without emitting |
| `npm run build` | Bundle to `dist/` via `tsup` |
| `npm test` | Run unit tests |
| `npm run test:integration` | Run the integration test (requires `JWT_API_TOKEN`). Set `QTSURFER_TEST_VERBOSE=1` to stream progress + final result |
| `npm run changeset` | Record a changeset for the next release |
| `npm run changeset:version` | Consume pending changesets: bump `package.json` and update `CHANGELOG.md` |
| `npm run changeset:publish` | Publish released packages to npm (used by CI) |

### Releasing

Versioning and changelogs are managed with [changesets](https://github.com/changesets/changesets):

1. Create a changeset describing your change: `npm run changeset`
2. Commit the generated `.changeset/<slug>.md` with your PR.
3. When ready to release, run `npm run changeset:version` locally. It bumps `package.json` and appends to `CHANGELOG.md`.
4. Commit the version bump, tag `vX.Y.Z`, and push the tag; the `Publish to npm` workflow handles the rest.

## License

Apache-2.0 — see [LICENSE](./LICENSE).
