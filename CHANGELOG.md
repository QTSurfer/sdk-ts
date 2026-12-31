# @qtsurfer/sdk

## 0.36.0

### Minor Changes

- Adopt OpenAPI 0.128.108. Read paged execution history with `getBacktests` and `getNextBacktests`. Preview a sweep group with `validateSweepGroup`, submit multiple offsets per dataset, and re-read a single offset. Compose leaderboard rank metrics for sweep groups and robust sweep results.

  Set `entryPct` for sizing and use a currency map for initial funding. Requests with the legacy `percentAmountToLock` name remain supported. Results expose each dataset’s funding and currency, and paper reads identify unfunded instruments and lost positions.

## 0.35.0

### Minor Changes

- Adopt OpenAPI 0.128.104. Compare public limits with `getPlans` or revalidate a cached catalogue with `getPlansConditional`. Check sweep size and offsets with `validateSweep` before queuing runs. Use `cancelSweep` to read the server's cancellation or existing terminal status.

  Send numeric and boolean attachment context values and read their normalized text. Inspect field-specific HTTP 400 errors, gateway retry hints, live feed state, and final sweep run counts.

## 0.34.0

### Minor Changes

- Choose the bar width a backtest or a sweep runs at with the new `cadence` option on `executeBacktest()` and `sweep()`, such as `cadence: '5m'`. Leave it out to take the default of your plan, or of the dataset. A cadence your plan does not include is refused with HTTP `402` and is not replaced. The cadence in force is reported back: as `cadence` on the backtest result, as `Sweep.cadence`, and on the final `preparing` event of `onProgress`, so a run that named none shows which one it got.

  A `429` while a backtest, sweep or sweep group is being polled no longer ends the run. The SDK waits, as long as `Retry-After` says when it is sent (seconds or an HTTP date) and otherwise 1 s, 2 s, 4 s and so on up to 30 s, and asks again, whether the `429` comes from the API or from a proxy in front of it. The wait never runs past `timeoutMs` and ends at once on an `AbortSignal` that stops the poll. When the next wait would not fit in `timeoutMs`, the `429` is thrown with `retryAfter` set; `QTSPreparationError` and `QTSExecutionError` take an optional fourth `retryAfter` argument for this.

## 0.33.0

### Minor Changes

- Rank one parameter grid across several of your datasets with `sweepGroup()`: name a collection (`collectionId`, optionally with `excludeDatasetIds`) or a list of `datasetIds`, and read each vector by how many datasets it traded in, in how many it gained, and how its gains add up. It resolves with a `SweepGroup` handle; `group.result` resolves on `COMPLETED`, `PARTIAL` and `CANCELLED`, `group.getResults({ rank })` re-reads the leaderboard in another order, and `group.cancel()` or an `AbortSignal` cancels it. With only a group's id, use `getSweepGroupResult(groupId, { type?, rank? })` and `cancelSweepGroup(groupId, { type? })`.

  Give a strategy the data a notice carries live by passing `attachContext` to `executeBacktest()` or `sweep()`; the strategy reads it in `onAttach`, and the accepted map is echoed on the result.

  Results now type the `runInfo` block that says what produced them (`RunInfo`, `PaperRunInfo`), and each paper account reports what it trades on in `effective`. Adopts `@qtsurfer/api-client` 0.36.0 (OpenAPI 0.128.101).

## 0.32.0

### Minor Changes

- Set `offset` and `attachDelay` on a backtest or sweep. Set `offsets` on a sweep to compare the same grid at several attach points, ranked by each vector's weakest offset. Read a single offset with the `offset` option on the result or sensitivity read.

  Follow exchange listings with `getExchangeListings` and `getNextExchangeListings`. Read or delete an attachment's recorded signals with `getLiveAttachmentSignals` and `deleteLiveAttachmentSignals`. Read paper accounts, totals, and curves with typed snapshots that support ETags and report when the cached response is still current.

  Watch an owned run for changes with `connectLive` or add `onRunChange` to an existing signal connection. Use `onRunSubscribed` to refresh REST state after subscribing and reconnecting.

## 0.31.0

### Minor Changes

- Page a run's deliveries, instrument history, and closed paper trades. Read run details with an ETag and reuse cached data on 304. Retrieve the newest retained signals first and keep order and filters when following a continuation.

  Expose attachment transitions and notice data, typed strategy property metadata, and the plan's collection quota. Strategy-driven detachment ends a backtest or sweep trial with the results collected so far.

## 0.30.0

### Minor Changes

- Organize datasets with `createCollection`, `getCollections`, `getCollection`, `updateCollection`, `deleteCollection`, and `moveDataset`. Filter datasets by collection with `getDatasets`, or pass `collectionId: 'none'` for the root.
- Inspect CEX import quotas and provenance. When an import hits the concurrent limit, `QTSError.retryAfter` exposes the delay sent by the server.
- Read strategy names and languages, attach Solana tokens by mint, and recover strategy detach records through REST signal history. On a waiting run, parameter updates store values for the next source and their replies omit `effectiveAtMs`.

## 0.29.0

### Minor Changes

- Expose API key expiry through the token and account types. Start a live run without a source, then attach or detach sources while it stays live; the SDK reports the accepted transition and lets callers inspect attachment state through `getLiveRun()`.
- Document the generic `invalid_credentials` body for token `401` responses and expose it as the `QTSAuthError.cause` body.
- Adopt `@qtsurfer/api-client` 0.31.0 for the OpenAPI 0.128.57 response and attachment types.

## 0.28.1

### Patch Changes

- Document recovery for HTTP 409 responses when compiled strategies are incompatible with the current platform version. SDK API requests and direct signed storage requests now retry once on the backup hostname after a network failure without an HTTP response.
- Adopt `@qtsurfer/api-client` 0.30.0 for typed 409 responses and primary/backup host failover.

## 0.28.0

### Minor Changes

- Support Solana DEX dataset imports through `importDataset()`. Solana pools produce candles only; the guide covers the 180-day candle history limit and sparse bars.

## 0.27.0

### Minor Changes

- `executeBacktest()` and `sweep()` prepare managed-exchange data at the account plan's default cadence; dataset-backed runs keep the dataset version's cadence. `importDataset()` reports the selected cadence when known. A DEX import defaults to plan-cadence candles, while native per-trade data remains available on plans that include the source's native rate. A cadence or data shape excluded by the plan returns non-retryable HTTP `402`; inspect `QTSError.upgradeUrl` when present. Explicit prepare cadence and `PrepareAccepted.cadence` remain available through the generated API client.

## 0.26.0

### Check plan requirements before running a strategy

`compileStrategy()` returns `requires`, including `indicators.pro` when the source uses Pro
indicators. Registration succeeds on any plan, but validation, backtests, sweeps, and live starts
are refused with HTTP `402` when the plan lacks a required capability. The resulting `QTSError`
has `retryable: false` and carries `upgradeUrl` when the environment provides a plan-management page.
Change the plan before retrying. `getStrategy()` does not return compile-time `requires`.

```ts
const compiled = await qts.compileStrategy(source);
if (compiled.requires?.includes("indicators.pro"))
  console.log("A Pro-capable plan is required");
```

### Choose a live sandbox trial duration

`startLive()` accepts `sandboxMinutes` from 5 to 1,440. Omission uses the plan's shortest trial;
asking for less than that returns `429`, and an invalid value returns `400`. The trial needs enough
market-feed updates to be judged, so it can last longer than requested, up to 24 hours. The effective
minimum appears on `startLive()`, `getLive()`, and `getLiveRun()` and is fixed when the run starts.

```ts
const run = await qts.startLive(strategyId, { sources, sandboxMinutes: 120 });
console.log(run.sandboxMinutes);
```

## 0.25.0

### Minor Changes

- Expose missing scopes and retryability on `QTSError`, and let `executeBacktest()` and `sweep()` run candle datasets with `type: 'kline'`. Paper trading now supports isolated per-instrument accounts and exposes mark-to-market position metrics; `getLiveRunPaperEquity()` returns a shaped `LivePaperEquityCurve` with per-instrument realised/total-PnL queries. This replaces the former page-shaped return type; callers should read `points` or `timestamps`/`equities` and follow `_links.next` with `getNextLiveRunPaperEquity()`.

## 0.24.0

### Minor Changes

- ### Discover venues and run DEX pools

  Use `getExchanges()` to discover CEX/DEX venue types, catalogue segments, and live-capable segments. `getPools(exchangeId, protocol?)` returns typed DEX pools while `getInstruments()` retains its CEX instrument-array signature. Pool `id` is the address used by a single-pool `kline` live source; signals use the pool's `symbol`. Source requests now use `cex` and `dex`. Unknown market prices, volumes, and pool creation dates are omitted.

  ### Download recent hours and import older history

  `downloadTickersWithMetadata()` and `downloadKlinesWithMetadata()` return untouched bytes with timestamp-unit/provisional markers and raw headers; existing download methods still return `Blob`. Hourly downloads cover the last seven days. Lastra uses `application/vnd.qtsurfer.lastra` and microseconds; Parquet timestamps remain milliseconds. Provisional bytes can still grow, and deployments without provisional answers return `NOT_YET_AVAILABLE` instead.

  Handle structured `QTSError.reason` and `next` recovery requests, plus `QTSDownloadError.retryAfter` and response headers. Retry `NOT_YET_AVAILABLE` and `TEMPORARILY_UNAVAILABLE` after the server's delay; `NO_DATA` means a stored empty hour. `OUTSIDE_WINDOW` supplies a dataset-import request for older history. `importDataset()` accepts CEX ticker/kline history with the full cadence vocabulary, alongside DEX history. The guides explain asynchronous cadence failures and kline preparation's fifteen labels through the generated client.

  ### Inspect resource/action grants

  Read exported `KeyScopes` maps from tokens and accounts. A scope is one resource and one action; resources without actions are omitted, and keys without grants report `{}`. Persisted legacy scope lists are migrated to `{}` without replacing a valid JWT. Individual operations currently report grants without enforcing missing scopes, but token issuance can require at least one scope: `QTSAuthError` exposes `403`, code `apikey_without_scopes`, and the server's recovery message without automatically retrying. Create a key with at least one scope before authenticating again. Updated authentication, account, market-data, dataset, backtesting, and live guides cover OpenAPI 0.128.37; all 48 REST operations remain mapped and AsyncAPI stays at 0.3.0.

## 0.23.0

### Minor Changes

- Expose `StartLiveRequest.sandbox` and document that previously promoted compiled strategies start in `LIVE` by default, with `sandbox: true` available to repeat the trial and retain WebSocket history.

## 0.22.0

### Minor Changes

- Read recent sandbox signals over the live WebSocket with
  `connection.getSignalHistory({ limit?, since? })`. The result contains oldest-first signals,
  their stream offsets, and an epoch for resuming after reconnect; `onSignal` also receives the
  publication offset as an optional second argument. Subscribing never replays missed signals
  automatically. The channel holds at most 300 sandbox signals until five minutes after the last
  one, so use `getLiveSignals()` for older gaps or live-stage signals. On lost position (error
  `112`), retry without `since` and reconcile against REST history.

## 0.21.1

### Patch Changes

- Cancelled sweeps now remain pending until `progress.pendingShards` reaches zero, so the resolved leaderboard includes runs that were already in flight when cancellation was accepted.

## 0.21.0

### Minor Changes

- Let live-run starts use a strategy's declared instruments when `sources[].instruments` is omitted, and expose the optional, non-null `warmFrom` setting and its effective value on run responses (OpenAPI 0.128.22).

## 0.20.0

### Minor Changes

- Add `getLiveRun` for timestamped live-run snapshots and optional stats, plus `rotateLiveStream` and `revokeLiveStream` for secret plain-WebSocket URLs. `startLive` and `getLive` now expose the optional stream URL.

## 0.19.0

### Minor Changes

#### Send live strategy commands

Call `qts.sendLiveCommand(runId, { command, properties? })` to deliver a one-time event to every
execution behind an owned running strategy, without restarting it. The strategy must implement
`CommandRequestHandler`; `properties` becomes top-level command data for the handler. The returned
`commandId` and `effectiveAtMs` confirm acceptance for delivery, not completion. Commands are
transient, have no idempotency key, and are not replayed after a restart; use `updateLiveParams()`
for persistent values. A `503` means the command was not sent and can be retried; after a timeout,
check application state before retrying to avoid issuing it twice.

```ts
const accepted = await qts.sendLiveCommand(runId, {
  command: "flatten",
  properties: { instrument: "BTC/USDT" },
});
console.log(accepted.commandId, accepted.effectiveAtMs);
```

#### Recover resource catalogs and plan sweeps

Pass `{ includeDeleted: true }` to `qts.getStrategies()` or `qts.getDatasets()` to reconcile
soft-deleted entries; each includes `deletedAt`, but listing does not restore it. `qts.getAccount()`
now exposes `maxSweepCartesian`, the full-grid combination limit. Use the `random` or `lhs` sampler
with an explicit sample count when a grid exceeds that limit. The generated client targets OpenAPI
0.128.14.

## 0.18.0

### Minor Changes

- Expose authenticated `getAccount`, `getAccountUsage`, and live-run methods; add `listLive`, paper account/equity reads with filter-preserving pagination, and `type` filtering for retained signals. Paper mode lets callers inspect simulated balances and positions without placing exchange orders. Default authentication now targets `https://api.qtsurfer.net/v1` and configures requests immediately; update to the OpenAPI 0.127.0 client.

## 0.17.0

### Minor Changes

- Add account helpers and live-signal pagination helpers, and support the OpenAPI 0.126.2 client.

## 0.16.1

### Patch Changes

- Document retained live-signal pagination and export its response types from the SDK.

## 0.16.0

### Minor Changes

- Add Live Execution REST and real-time signal support.

## 0.15.0

### Minor Changes

- Add external dataset imports and backtest base configuration. Require Node.js 22 or later.

## 0.14.0

### Minor Changes

- Allow backtest executions to submit scalar strategy-property values and expose their echoed result values.

## 0.13.0

### Minor Changes

- [`21898f2`](https://github.com/QTSurfer/sdk-ts/commit/21898f2afb9c1aa08881e8338f324526559ee159) - Standardize the high-level API around action verbs and `get…` reads: use
  `executeBacktest`, `getExchanges`, `getInstruments`, `getStrategies`,
  `getDatasets`, and `Sweep.getResults`, `getSensitivity`, and
  `getEquityCurve`. The previous names remain deprecated aliases for migration.

  Dataset uploads now explicitly use the platform `fetch` when no custom
  transport is configured.

## 0.12.0

### Minor Changes

- [`73b8bdc`](https://github.com/QTSurfer/sdk-ts/commit/73b8bdc21adcb982b9d24a73e8c0547d1b480282) - Add renewable dataset upload sessions for later dataset versions.

## 0.11.0

### Minor Changes

- Add dataset creation, upload, ingestion, lookup, and deletion methods, plus equity-curve controls for backtests and sweeps.

## 0.10.0

### Minor Changes

- `backtest()` and `sweep()` can now run against a dataset you uploaded, not just an exchange instrument.

  On both `BacktestRequest` and `SweepRequest`, `instrument` is now optional and two new optional fields join it: `datasetId` and `datasetVersionId`. Send `datasetId` in place of `instrument` (paired with the reserved `exchangeId: 'user'`) to run against your own uploaded data; `datasetVersionId` optionally pins a specific past version, defaulting to the dataset's current one when omitted.

  ```ts
  await qts.backtest({
    strategy: source,
    exchangeId: "user",
    datasetId: "ds_123",
    from: "2026-01-01T00:00:00Z",
    to: "2026-02-01T00:00:00Z",
  });
  ```

  Exactly one of `instrument`/`datasetId` is required: naming both, naming neither, or sending `datasetVersionId` without `datasetId` throws a plain `QTSError` before either workflow makes a network call — the same client-side validation `sweep()` already does for an empty grid or a non-positive `step`.

  This release does not add dataset management (create/list/get/delete/finalize-upload) to this SDK — those six operations are reachable only through `@qtsurfer/api-client`'s generated functions directly until a future release wraps them.

## 0.9.0

### Minor Changes

- Add `strategies()`, `deleteStrategy()`, and `strategyCode()` to both `QTSurfer` and the
  authenticated session, tracking `@qtsurfer/api-client`'s new `listStrategies`, `deleteStrategy`,
  and `getStrategyCode` operations (API spec 0.109.2).

  - `strategies()` — every strategy you have registered and not deleted, most recently compiled
    first. Never `404`s; an empty array means you have none. Each entry deliberately omits
    `validation`, which is what keeps listing cheap regardless of how many strategies you have —
    check a specific one with the existing `strategy(strategyId)`.
  - `deleteStrategy(strategyId)` — releases a registration, removing it from both `strategy()` and
    `strategies()`. Resolves with nothing: it does not undo backtests already run against the
    strategy, and re-submitting the same source afterwards registers a **new** strategy with a
    **new** id rather than undeleting this one. Deleting your own copy of a strategy never affects
    anyone else's copy of the same source (e.g. a shared/marketplace listing).
  - `strategyCode(strategyId)` — the exact source last submitted for a strategy id. Its `404` covers
    two cases the response cannot tell apart: the id was never registered by you, or it resolves
    only through a shared/marketplace reference that carries no source of its own.

  `StrategyState` (already a direct alias of api-client's type) picks up the new optional
  `_links: { code: HalLink }` for free — present on a full state (`strategy()`, and
  `validateStrategy()`'s already-validated `200`), absent from its `queued: true` (`202`) stub. The
  SDK does not follow this link on your behalf; it passes through unmodified for you to read off
  `StrategyState` directly.

  No existing method signature changes.

## 0.8.0

### Minor Changes

- [`8c10191`](https://github.com/QTSurfer/sdk-ts/commit/8c101910e31f93466e3aaddac5adfe66e68b7df9) - Add the platform catalog and the strategy surface to both `QTSurfer` and the authenticated session.

  - `exchanges()` — list the exchanges the platform serves.
  - `instruments(exchangeId, segment?)` — list an exchange's instruments with their per-data-type
    coverage. Omitting `segment` asks for the exchange's default segment (`'spot'` today); passing one
    targets that segment explicitly. The API's HAL envelope is unwrapped internally, so callers get the
    instrument array rather than `{ data, meta, _links }` — which also means `meta.segment` is not
    visible, so pass `segment` when you need certainty about which one you are looking at.
  - `validateStrategy(strategyId)` — ask the platform to check that a registered strategy can actually
    run. Idempotent and **two-outcome**, which the SDK surfaces as a discriminated result rather than
    collapsing: `queued: false` returns an already-recorded verdict in `state` and starts nothing,
    while `queued: true` means a check was just queued and is **not** terminal. The discriminant
    reports whether work was _started_, not whether a verdict _exists_ — a `queued: false` answer can
    itself carry `validation: 'pending'` from a check an earlier call queued, so read
    `state.validation`.
  - `strategy(strategyId)` — read a strategy's recorded state: verdict, engine notices, required
    market data sources.

  The `strategyId` these two take is the one returned when the source was compiled and registered.
  This SDK still does not surface compilation on its own — `backtest()` does it internally and keeps
  the id — so obtain it from `compileStrategy()` in `@qtsurfer/api-client` if you want to validate a
  strategy before running it.

  Two things the types cannot say, and that callers get wrong:

  - **`'passed'` is a floor, not a guarantee.** It means the compiled class loaded and survived the
    first event of a short synthetic run — not your instrument, not your window, not the rest of the
    run. `dryRunIncomplete` marks a check that ran out of its budget, making the floor lower still and
    making an empty `notices` list no longer a clean bill of health.
  - **`'pending'` is not guaranteed to resolve.** A queued check can go unreported far longer than one
    takes, which the platform eventually flags as `validationStalled`. Poll `strategy()` under a
    deadline of your own; this release deliberately ships no polling helper, because the timeout is
    the caller's policy.

  All four throw a plain `QTSError` carrying the HTTP `status`, so the authenticated session refreshes
  its JWT and retries once on a `401` — the same treatment `tickers()` / `klines()` already get.

  New exported types: `Exchange`, `InstrumentDetail`, `InstrumentSegment`, `StrategyState`,
  `StrategyValidation`. No existing signature changed.

- [`c75d606`](https://github.com/QTSurfer/sdk-ts/commit/c75d6064cf3da66bfdbc696a4e0d85f7f40e6cf6) - Add parameter sweeps to both `QTSurfer` and the authenticated session.

  `sweep(request, options?)` runs the same strategy once per parameter vector over one instrument and
  one window, then scores and ranks the trials against a single objective. It is one call — compile →
  prepare → `executeSweep` → poll the leaderboard — because the execute-sweep endpoint is addressed by
  the id of an already-prepared dataset, and preparing is idempotent, so the stages buy nothing when
  exposed separately.

  It resolves as soon as the platform accepts the sweep, handing back a `Sweep` handle while the
  leaderboard keeps being polled in the background: `sweepId`, `requestId`, `strategyId`, `accepted`
  (the acceptance response, exactly as the server sent it), a live `state`, a `result` promise,
  `results(view?)` and `sensitivity(objective?)`. Axes take one of two shapes — `{ from, to, step }`
  or `{ values: [...] }` — and `sampler: 'random' | 'lhs'` draws `samples` vectors instead of the full
  cross product.

  `results({ order?, ranking? })` re-reads the same sweep under a different view. `order` and
  `ranking` are query parameters on the result endpoint, so this is a **read**: it compiles nothing,
  prepares nothing and submits nothing, and creates no second sweep. It is the route to the rows a
  `truncated` ranked view dropped, it works on a sweep still in flight (returning the rows finished so
  far, like `sensitivity()`), and an absent property takes the platform default. The `order` /
  `ranking` in `SweepOptions` decide only what the background poll behind `result` reads.

  **Cancellation diverges from `backtest()` on purpose.** Pass an `AbortSignal` as usual, but awaiting
  a cancelled sweep **resolves rather than rejecting**: cancellation is requested between parameter
  vectors and the rows already completed stay readable, so the SDK keeps polling until the platform
  reports the sweep `CANCELLED` and then hands back the partial leaderboard. Rejecting would throw
  away rows a caller has no other route to. Aborting _before_ the sweep is accepted still rejects —
  there is no sweep yet, and so no rows to keep.

  Things the types cannot say, and that callers get wrong:

  - **The default order is not raw objective order.** `ranking` defaults to `'plateau'` — the
    objective of the worst run in a point's neighbourhood — because the highest raw score is often a
    spike that does not survive small parameter moves. `result.ranking` reports which ordering was
    _actually_ applied, which is not always the one requested. Setting `ranking` alongside
    `order: 'natural'` is accepted and ignored; that view is always ordered by `runIx`.
  - **`neighbourCount: 0` means unevidenced, not confirmed** — read it together with `plateauScore`.
  - **`truncated === true` means rows were dropped** from the ranked view, and `order: 'natural'` is
    the only route to them — reachable with `results({ order: 'natural' })` on the existing handle.
  - **`deflatedSharpe`** is the probability a row's Sharpe reflects real edge rather than the best
    draw from however many vectors were tried; **`pbo`** says the same about the search as a whole.
    Both are absent when there is too little to compute them from.
  - **A walk-forward sweep answers in a different shape.** `walkForward` is the discriminator and
    appears from acceptance onward, so it is safe to branch on while polling. Its leaderboard is one
    row per completed fold, with `runIx` carrying the fold index rather than a grid position, and no
    plateau, deflated-Sharpe or PBO figure. An absent `paramDrift` is _not_ zero.
  - **`aborted` and `failedShards` count different things** — runs that ran badly versus whole units
    of work that never reported — so adding them double-counts. `etaSeconds` is omitted rather than
    zeroed when it cannot be computed.
  - **`heatmapsTruncated`** exists so a short heatmap list cannot be read as "these are all the
    interactions"; `sensitivity()` returns the whole record rather than just its surfaces so the flag
    cannot be lost on the way out.

  Internally, `partial` now normalizes as a terminal status. It appears only on the two sweep schemas
  and is absent from `JobState`, so the prepare and execute paths are unaffected; without it the poll
  would never stop on a finished sweep. The compile, prepare and poll machinery `backtest()` already
  used now lives in `src/internal/`, shared by both workflows rather than duplicated — sweep polls on
  longer defaults (2s, backing off to 15s) because a leaderboard changes on the timescale of shards
  finishing rather than ticks.

  New exported types: `Sweep`, `SweepRequest`, `SweepOptions`, `SweepProgressEvent`, `SweepResult`,
  `SweepAccepted`, `SweepProgress`, `SweepRunRow`, `SweepSensitivity`, `SweepMarginal`,
  `SweepMarginalPoint`, `SweepHeatmap`, `SweepHeatmapCell`, `SweepState`, `SweepObjective`,
  `SweepSampler`, `SweepRanking`, `SweepOrder`, `SweepWalkForward`, `ParamAxis`, `WalkForwardResult`,
  `WalkForwardFold`. No existing signature changed.

- Bump `@qtsurfer/api-client` to `0.9.0` (API spec `0.107.0`), which adds `failReason` to the sweep
  result.

  A sweep can finish having scored nothing, because every shard failed before producing a row — and
  until now the result said only that, leaving an empty leaderboard indistinguishable from a grid that
  genuinely found nothing. `failReason` carries the cause reported by the first shard to fail,
  typically something the whole grid would have hit, such as a strategy that could not be loaded. The
  platform always reported it; the contract never declared it, so every generated client dropped it
  silently.

  Only the first failure is recorded, so where several shards failed for different reasons it names
  one of them rather than summarising all — read it alongside `progress.failedShards` for the count.
  `Sweep.result` documents how to tell the two kinds of empty apart.

## 0.7.1

### Patch Changes

- Bump `@qtsurfer/api-client` to `^0.8.0` (API spec 0.106.0): sweep walk-forward validation and a
  new sweep sensitivity endpoint.

  No SDK-surface change. Sweep is not exposed by this SDK today, so the added `walkForward` request
  and response fields, the `ranking` query param, the new required fields on `SweepProgress`, and
  the new `getSweepSensitivity` operation have nothing in this package to touch — confirmed by
  grepping `src/` and `tests/` for any existing reference to sweep, which found none.

## 0.7.0

### Minor Changes

- Compiling a strategy is now a single request.

  The API compiles synchronously and answers with the `strategyId`, so `backtest()` no longer submits
  with `X-Compile-Async` and then polls `GET /strategy/{jobId}` until the job completes. Nothing
  changes for callers — the same `compiling` progress event fires and the same result comes back —
  but the stage resolves in one round trip, and a compile error surfaces immediately instead of on a
  later poll.

  A `429` from the compile endpoint is now reported as its own condition: the platform is holding too
  many compilations at once and the source was never judged. Wording it like the `400` would send you
  looking for a syntax error that is not there.

  Bumps `@qtsurfer/api-client` to `^0.7.0`, which drops the `X-Compile-Async` header and the
  `202`/`AcceptedJob` branch from `compileStrategy`, and re-types `getStrategy` to the new
  `StrategyState` (`validation`: `not_validated` / `pending` / `passed` / `failed`) — a strategy's
  validation verdict, no longer a compile job status. `getStrategy` is not used by this SDK.

## 0.6.1

### Patch Changes

- [#3](https://github.com/QTSurfer/sdk-ts/pull/3) [`7d6bc6d`](https://github.com/QTSurfer/sdk-ts/commit/7d6bc6ded5c193ea50cfefb4043a893a236ba971) - Bump `@qtsurfer/api-client` to `^0.6.0` (API spec 0.99.2), and pin that a `202` on the
  execute-result poll keeps the loop running.

  The client bump is type-only for consumers of this SDK: `GetBacktestResultResponse` widens to a
  union with the 202's empty-object type, which the SDK absorbs internally. Its own public surface
  is unchanged.

  The API answers `202` with an empty body when a job is known but its result is not readable yet.
  Because it is a 2xx, the generated client reports no error and `data` is `{}` — a response with no
  `state` at all. The poll already handled this correctly, since an absent status normalizes to
  "in progress", but nothing said so: a reasonable refactor (throwing on a missing `state`, or
  returning the empty result early) would have silently turned a completed backtest into an empty
  one. `normalizeStatus` now documents the rule and a test drives two `202`s before the real result.

## 0.6.0

### Minor Changes

- Bump `@qtsurfer/api-client` to `^0.5.0` (API spec 0.99.1), which renames all 16 generated
  operations for consistency (no request/response shape, field, or endpoint changes):

  | Old                       | New                      |
  | ------------------------- | ------------------------ |
  | `auth`                    | `authenticate`           |
  | `getExchanges`            | `listExchanges`          |
  | `getInstruments`          | `listInstruments`        |
  | `getSegmentInstruments`   | `listSegmentInstruments` |
  | `getExchangeTickersHour`  | `downloadTickers`        |
  | `getExchangeKlinesHour`   | `downloadKlines`         |
  | `postStrategy`            | `compileStrategy`        |
  | `getStrategyStatus`       | `getStrategy`            |
  | `prepareBacktesting`      | `prepareBacktest`        |
  | `getPreparationStatus`    | `getPrepareStatus`       |
  | `executeSweepBacktesting` | `executeSweep`           |
  | `getExecuteSweepResult`   | `getSweepResult`         |
  | `cancelExecuteSweep`      | `cancelSweep`            |
  | `executeBacktesting`      | `executeBacktest`        |
  | `cancelExecution`         | `cancelBacktest`         |
  | `getExecutionResult`      | `getBacktestResult`      |

  All internal call sites in `@qtsurfer/sdk`'s workflows (`backtest.ts`, `downloads.ts`,
  `auth/session.ts`) now call the renamed generated functions. `QTSurfer` and
  `AuthenticatedClient` keep their existing public method names (`backtest`, `tickers`,
  `klines`) — those already read naturally and don't mirror an operationId 1:1.

  **Breaking:** the SDK's own `auth(apikey?, opts?)` helper is renamed to
  `authenticate(apikey?, opts?)` for end-to-end consistency with the renamed `authenticate`
  operation. Same signature and behavior — update the import and call site:

  ```diff
  -import { auth } from '@qtsurfer/sdk';
  -const qts = await auth();
  +import { authenticate } from '@qtsurfer/sdk';
  +const qts = await authenticate();
  ```

  The bumped `@qtsurfer/api-client` also adds the `executeSweep` / `getSweepResult` /
  `cancelSweep` parameter-sweep operations. The SDK does not yet expose a sweep workflow
  method, so this part of the bump is additive only with no behavioral change to
  `@qtsurfer/sdk`'s public API.

## 0.5.0

### Minor Changes

- Bump `@qtsurfer/api-client` to `^0.4.0` (API spec 0.98.0). The single-instrument preparation endpoint now returns `PrepareJobState`, which adds a `coverageRatio` (0-1) plus a per-hour coverage breakdown, and `Partial` is removed from the job status enum. `BacktestProgress` gains an optional `coverageRatio`, emitted on the final `preparing` event so callers can react to a partially-covered window. No breaking change to the SDK's public method signatures.

## 0.4.0

### Minor Changes

- Bump `@qtsurfer/api-client` to `^0.3.0`, which changes `getInstruments` to return a HAL envelope (`InstrumentListResponse` with `data`, `meta`, `_links`) instead of a bare array, and moves `InstrumentDetail.dataFrom`/`dataTo` into a nested `coverage` object (`InstrumentCoverage` / `CoverageWindow`). The SDK does not yet expose an instruments workflow method, so this is a type-only dependency bump with no behavioral change to `@qtsurfer/sdk`'s public API.

## 0.3.0

### Minor Changes

- [#1](https://github.com/QTSurfer/sdk-ts/pull/1) [`f615d67`](https://github.com/QTSurfer/sdk-ts/commit/f615d673e77472054ef51e5b8e1b94e4a630a3bc) - Add `auth(apikey?, opts?)` helper that exchanges a long-lived API key for a
  short-lived JWT in one call. Returns an `AuthenticatedClient` that caches
  the token in memory (or a caller-provided `TokenStore`), refreshes on 401,
  and exposes the same workflow surface as `QTSurfer` (`backtest`, `tickers`,
  `klines`). Reads `QTSURFER_APIKEY` from the environment when no apikey
  argument is passed.

  New public exports: `auth`, `AuthenticatedClient`, `AuthOptions`,
  `TokenStore`, `InMemoryTokenStore`, `QTSAuthError`. `QTSError` (and
  subclasses) now expose the underlying HTTP `status` when available.

  Bumps `@qtsurfer/api-client` to `^0.2.1`.

## 0.2.0

### Minor Changes

- [`717d50f`](https://github.com/QTSurfer/sdk-ts/commit/717d50fafcb5cd32f5056a07b67c426f5eb7fd73) - Add `qts.tickers({ exchangeId, base, quote, hour, format? })` and `qts.klines(...)` — stream one hour of raw tickers or klines as a `Blob`. Wire format selectable via `format: 'lastra' | 'parquet'` (Lastra default; Parquet via on-the-fly conversion). HTTP errors surface as `QTSDownloadError`, a new subclass of `QTSError`.

### Patch Changes

- [`717d50f`](https://github.com/QTSurfer/sdk-ts/commit/717d50fafcb5cd32f5056a07b67c426f5eb7fd73) - Bump `@qtsurfer/api-client` to `^0.1.2` (adds the `getExchangeTickersHour` / `getExchangeKlinesHour` operations) and extend the local `JobStatus` union with `Partial` so the regenerated `JobState` schema type-checks against `runStage` (the backend already emits `Partial` during cold-fallback prepare jobs).

## 0.1.2

### Patch Changes

- Bundle the SDK with `tsup` so the published ESM entry resolves its own relative imports (fixes `ERR_UNSUPPORTED_DIR_IMPORT` / `ERR_MODULE_NOT_FOUND` for consumers on Node ESM).
- Bump dependency to `@qtsurfer/api-client@^0.1.1`.
- Normalize backend job status casing (`queued` / `completed` / `failed`) so the retry predicate and terminal checks work regardless of OpenAPI spec drift.
- Integration test: use a 24h UTC window (`yesterday → today`) to satisfy the API's `from < to` constraint.

## 0.1.1

### Patch Changes

- Re-publish of `0.1.0` with valid sigstore provenance (repository is now public).

## 0.1.0

### Minor Changes

- Initial release of `@qtsurfer/sdk` built on `@qtsurfer/api-client`.
- `QTSurfer` client with `baseUrl`, `token`, and custom `fetch`.
- `backtest()` workflow orchestrating compile → prepare → execute with exponential backoff, timeout, and `AbortSignal` cancellation via [`cockatiel`](https://github.com/connor4312/cockatiel).
- Server-side `cancelExecution` triggered when the workflow is aborted mid-execute.
- Error hierarchy: `QTSError`, `QTSStrategyCompileError`, `QTSPreparationError`, `QTSExecutionError`, `QTSTimeoutError`, `QTSCanceledError`.
- Unit and integration test suites (integration gated on `JWT_API_TOKEN`, runs `ForcedTradeStrategy` on `binance BTC/USDT`).
