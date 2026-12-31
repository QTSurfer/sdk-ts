# API coverage

Measured against OpenAPI **0.128.108**: all 97 REST operation IDs are mapped below. Unless noted,
direct methods are available on both `QTSurfer` and `AuthenticatedClient`; the authenticated session
refreshes its token once on `401`. `authenticate()` is a top-level helper. `Sweep` methods belong to
the handle returned by `sweep()`, `SweepGroup` methods to the handle returned by `sweepGroup()`, and cancellation is requested with an `AbortSignal`.

| Operation | SDK surface or decision |
| --- | --- |
| `authenticate` | Top-level `authenticate()` exchanges the API key; `403 apikey_without_scopes` raises `QTSAuthError` without retrying or minting a token. `401 invalid_credentials` deliberately does not distinguish a missing, unknown, revoked, or expired key; the generated `AuthTokenRejected` body is retained as `QTSAuthError.cause`. |
| `getAccount` | `getAccount()`; `Account.scopes` reports enforced resource/action grants, `maxSweepCartesian` the full-grid cap, and `apiKeyExpiresAt` the API key's expiry when applicable. |
| `listPlans` | `getPlans()` or `getPlansConditional(etag?)` for the public catalogue and cache metadata. |
| `getAccountUsage` | `getAccountUsage()`. |
| `listExchanges` | `getExchanges()`. |
| `listExchangeListings` | `getExchangeListings(exchangeId, query?)` and `getNextExchangeListings(exchangeId, page)`; each page reports the plan delay and visibility cutoff. |
| `listInstruments` | `getInstruments(exchangeId)` for CEX, `getPools(exchangeId)` for DEX; default segment. |
| `listSegmentInstruments` | `getInstruments(exchangeId, segment)` for CEX, `getPools(exchangeId, protocol)` for DEX. |
| `downloadTickers` | `downloadTickers(...)` returns a `Blob`; `downloadTickersWithMetadata(...)` also exposes timestamp/provisional headers. |
| `downloadKlines` | `downloadKlines(...)` returns a `Blob`; `downloadKlinesWithMetadata(...)` also exposes timestamp/provisional headers. |
| `listStrategies` | `getStrategies({ includeDeleted? })`; deleted rows include `deletedAt`. Entries report name and language when available. |
| `compileStrategy` | `compileStrategy(source)` reports name, language and `requires` plan capabilities; also used by `executeBacktest()` and `sweep()`. |
| `validateStrategy` | `validateStrategy(strategyId)`. |
| `getStrategy` | `getStrategy(strategyId)`. |
| `deleteStrategy` | `deleteStrategy(strategyId)`. |
| `getStrategyCode` | `getStrategyCode(strategyId)`. |
| `listBacktests` | `getBacktests(query?)` and `getNextBacktests(page)` read the current job history with its filters and continuation. |
| `prepareBacktest` | Internal `ticker` (default) or `kline` preparation in `executeBacktest()` and `sweep()`. `cadence` on `BacktestRequest` and `SweepRequest` is sent as `PrepareRequest.cadence`; left out, managed-exchange requests use the plan's default and dataset requests the version's own cadence. `PrepareAccepted.cadence`, the cadence in effect, is returned as `BacktestResult.cadence` and `Sweep.cadence` and reported on the final `preparing` progress event; a cadence outside the plan is `402` and is not substituted. `sweepGroup()` prepares nothing and takes no cadence. |
| `getPrepareStatus` | Internal polling in `executeBacktest()` and `sweep()`; the temporary job ID is workflow-owned. A `429` is waited out (`Retry-After`, otherwise 1 s doubling to 30 s) within `timeoutMs`; see [rate limits while polling](backtesting.md#rate-limits-while-polling). |
| `executeSweep` | `sweep()` submits the sweep and returns its lifecycle handle; `attachContext` is sent with it and echoed on `Sweep.accepted` and the result. Incompatible compiled strategies fail with `QTSExecutionError` and status `409`. |
| `getSweepResult` | `Sweep.result` polls, waiting out a `429` as for `getPrepareStatus`; `Sweep.getResults(view?)` reads robust, natural, or single-offset results, and accepts a composite `rank` for robust ordering across offsets. |
| `validateSweep` | `validateSweep(request, options?)` reports the grid and invalid offsets without queuing a sweep. |
| `cancelSweep` | `cancelSweep(locator)` returns the cancellation or existing terminal status. An `AbortSignal` still requests cancellation through the handle workflow. |
| `getSweepSensitivity` | `Sweep.getSensitivity(objectiveOrOptions?)`; pass an offset to narrow the calculation. |
| `getSweepRunEquityCurve` | `Sweep.getEquityCurve(runIx, options?)`. |
| `executeSweepGroup` | `sweepGroup(request, options?)` compiles the strategy, submits one grid over a collection (`collectionId`, optional `excludeDatasetIds`) or a list (`datasetIds`), and returns a `SweepGroup` handle that polls to a terminal status. The platform prepares the datasets. Submit `offsets` to run multiple attachments on each dataset. |
| `validateSweepGroup` | `validateSweepGroup(request, options?)` estimates the grid and identifies invalid dataset/offset pairs without queuing a group. |
| `getSweepGroupResult` | `SweepGroup.result` polls to `COMPLETED`, `PARTIAL` or `CANCELLED`, waiting out a `429` as for `getPrepareStatus`; `SweepGroup.getResults({ rank?, offset? })` re-reads in another order or at one offset; `getSweepGroupResult(groupId, { type?, rank?, offset? })` reads by id without the handle. |
| `cancelSweepGroup` | `SweepGroup.cancel()` or an `AbortSignal` on `SweepGroupOptions`; `cancelSweepGroup(groupId, { type? })` cancels by id. The result resolves with the `CANCELLED` snapshot. |
| `executeBacktest` | Internal execution stage of `executeBacktest()`; `attachContext` is sent with it and echoed on the result. Incompatible compiled strategies fail with `QTSExecutionError` and status `409`. |
| `cancelBacktest` | `AbortSignal` on `BacktestOptions`. |
| `getBacktestResult` | Internal polling stage of `executeBacktest()`; the job ID is workflow-owned. A `429` is waited out as for `getPrepareStatus`. |
| `createDataset` | `createDataset()` opens the first upload session. |
| `listDatasets` | `getDatasets({ includeDeleted?, collectionId? })`; deleted rows include `deletedAt`. |
| `getDataset` | `getDataset(datasetId)`. |
| `deleteDataset` | `deleteDataset(datasetId)`. |
| `openDatasetUpload` | `openDatasetUpload(datasetId)` opens a later upload session. |
| `finalizeDatasetUpload` | `finalizeDatasetUpload(datasetId, uploadId)` queues ingestion. |
| `getDatasetUpload` | `getDatasetUpload(datasetId, uploadId)` reads ingestion state. |
| `importDataset` | `importDataset(request)` starts a CEX history or DEX pool import and returns its accepted `cadence` when known. The plan selects allowed cadences and the default; excluded cadences return a non-retryable `402` with optional `upgradeUrl`. |
| `getDatasetImport` | `getDatasetImport(datasetId, importId)` reads import progress. |
| `moveDataset` | `moveDataset(datasetId, collectionId)`; pass `null` to move to the root. |
| `createCollection` | `createCollection({ name, description? })`. |
| `listCollections` | `getCollections()` unwraps the list of owned collections. |
| `getCollection` | `getCollection(collectionId)` returns counts by dataset type when available. |
| `updateCollection` | `updateCollection(collectionId, request)` renames the collection or changes its description. |
| `deleteCollection` | `deleteCollection(collectionId)` returns its datasets to the root. |
| `startLive` | `startLive(strategyId, request)` accepts zero or one initial source, optional `storeSignals` and `paper.emulator`, plus `warmFrom`, `sandbox`, and `sandboxMinutes`; without a source the run waits until `attachLiveSource()` is called. A `409` reports either an active run or an incompatible compiled strategy. |
| `getLive` | `getLive(strategyId)` reads the owner's current or most recent run, including a sandbox run and its effective `warmFrom` and `sandboxMinutes` when present. |
| `stopLive` | `stopLive(strategyId)`. |
| `listLive` | `listLive(query?)` lists all runs owned by the caller, including sandbox and stopped runs. |
| `listPublicLive` | `listPublicLive(query?)` lists only public runs in `LIVE` and still running, including runs that started in that stage. |
| `getLiveRun` | `getLiveRun(runId)` reads one owned run by id, including attachment transitions and feed state. `getLiveRunConditional(runId, etag?)` handles `304 Not Modified`. |
| `updateLive` | `updateLive(runId, request)` changes mutable run metadata. |
| `updateLiveParams` | `updateLiveParams(runId, request)` or `LiveConnection.updateParams(params)`. A waiting run stores the values and omits `effectiveAtMs`. |
| `rotateLiveStream` | `rotateLiveStream(runId)` replaces a run's secret plain-WebSocket URL. |
| `revokeLiveStream` | `revokeLiveStream(runId)` permanently revokes that URL without stopping the run. |
| `sendLiveCommand` | `sendLiveCommand(runId, request)` delivers transient strategy commands. |
| `attachLiveSource` | `attachLiveSource(runId, request)` attaches a source to a waiting or running run and returns the accepted attachment transition; inspect `getLiveRun(runId).attachments` for later state. |
| `detachLiveSource` | `detachLiveSource(runId, attachmentId)` requests detachment and returns `DETACHING`; inspect the run to observe `DETACHED`. |
| `getLiveRunSignals` | `getLiveSignals(runId, query?)` and `getNextLiveSignals(runId, page)` with order and instrument ID and kind filters, including REST-only `type: 'system'`. |
| `listLiveRunDeliveries` | `listLiveRunDeliveries(runId, query?)` pages a run's deliveries across subscriptions. |
| `listLiveRunInstruments` | `listLiveRunInstruments(runId, query?)` pages current and past instruments. |
| `listLiveRunTrades` | `listLiveRunTrades(runId, query?)` pages closed paper trades, newest first. |
| `getLiveRunPaper` | `getLiveRunPaper(runId)` reads simulated accounts and positions; `getLiveRunPaperConditional(runId, etag?)` also handles `304`. |
| `getLiveRunPaperEquity` | `getLiveRunPaperEquity(...)` returns the `LivePaperEquityCurve` shape; `getNextLiveRunPaperEquity(...)` retains curve filters and shaping options. Supports account equity and per-instrument `realisedPnl` / `totalPnl`. Use `getLiveRunPaperEquityConditional()` for an ETag or `getLiveRunPaperEquityCurves()` to read several instruments. |
| `getLiveAttachmentSignals` | `getLiveAttachmentSignals(runId, attachmentId)` reads signal file locations and metadata. |
| `deleteLiveAttachmentSignals` | `deleteLiveAttachmentSignals(runId, attachmentId)` removes stored files. |
| `getLiveRunPaperSummary` | `getLiveRunPaperSummary(runId, query?, etag?)` reads totals and rolling PnL windows. |
| `getLiveRunPaperInstruments` | `getLiveRunPaperInstruments(runId, query?, etag?)` and its continuation helper page sorted or filtered instruments. |
| `getLiveRunPaperPnl` | `getLiveRunPaperPnl(runId, query?, etag?)` reads hourly or daily buckets. |
| `getLivePaperRunsSummary` | `getLivePaperRunsSummary(query?, etag?)` and its continuation helper page totals across runs. |
| `getLivePaperAccounts` | `getLivePaperAccounts(query?, etag?)` and its continuation helper page accounts across runs. |
| `getLivePaperCurvesAcrossRuns` | `getLivePaperCurvesAcrossRuns(query?, etag?)` reads aggregated currency curves or individual accounts. Continue account curves with `getNextLivePaperCurvesAcrossRuns(page)`. |
| `mintLiveConnectionToken` | Internal to `connectLive()`; the SDK manages token minting and refresh rather than exposing a connection credential. |
| `createSignalChannel` | Generated client. Choose channel visibility and store its secret webhook URL. |
| `listSignalChannels` | Generated client. List the channels owned by the authenticated publisher. |
| `listPublicSignalChannels` | Generated client. Browse public channels using the endpoint cursor. |
| `getSignalChannel` | Generated client. Read one public or unlisted channel by ID. |
| `updateSignalChannel` | Generated client. Change publisher-owned channel metadata or visibility. |
| `deleteSignalChannel` | Generated client. Remove a publisher-owned channel. |
| `publishSignalNotice` | Generated client. Publish an authenticated notice and inspect delivery counts. |
| `listSignalNotices` | Generated client. Page through the notices of an owned channel. |
| `createSignalOffer` | Generated client. Set the offer delay, expiry and maximum number of runs. |
| `listSignalOffers` | Generated client. Inspect the placement and limits of a channel’s offers. |
| `mintSignalCodes` | Generated client. Handle the returned single-use secrets at the time of minting. |
| `listSignalCodes` | Generated client. Read previously minted code metadata without secrets. |
| `revokeSignalCode` | Generated client. Revoke a code and its subscription. |
| `redeemSignalCode` | Generated client. Exchange the buyer’s single-use secret for a subscription. |
| `listSignalSubscriptions` | Generated client. List the caller’s subscriptions. |
| `getSignalSubscription` | Generated client. Inspect one subscription and its connected runs. |
| `cancelSignalSubscription` | Generated client. Cancel a subscription and stop feeding its runs. |
| `renewSignalSubscription` | Generated client. Extend a subscription with a new code for the same offer. |
| `feedSignalSubscriptionRun` | Generated client. Associate an existing run with a subscription and optionally set its `dedupeMinutes` window. |
| `stopFeedingSignalSubscriptionRun` | Generated client. Remove a run from a subscription. |
| `listSignalDeliveries` | Generated client. Inspect the per-run outcome and retain the endpoint cursor. |
| `publishSignalNoticeByHook` | Generated client. Use the secret hook credential in place of an API session. |

Prepare/execute/poll stages stay inside the backtest and sweep workflows because their temporary
identifiers and lifecycle are owned there. The generated `@qtsurfer/api-client` remains available
when an endpoint-level call is needed.

`QTSError` preserves structured server `code`, missing scope `required`, `retryable` guidance, and
the optional plan `upgradeUrl` from API error payloads. An import refusal also exposes `retryAfter` when the server sends it. A `403 insufficient_scope` or `402` plan
refusal is not retried; change the key grants or plan before trying again. Terminal execution errors
expose `JobState.retryable` for an explicit caller decision about a later resubmission.

AsyncAPI **0.5.0** is covered separately by `LiveConnection`: `connectLive()` manages the
connection and the `sig:<runId>` and owner-only `run:<runId>` subscriptions, `getSignalHistory()` reads retained sandbox
publications and their stream positions, and `updateParams()` sends `live.params`. The official
Centrifugo client handles ping, token refresh, and reconnect. History must be requested explicitly
after reconnect; subscribing does not replay missed signals. Retention is limited and flushes can
invalidate a saved position (error 112); retry without `since` and fill gaps from REST.
Run-change notifications have no history. Use `onRunSubscribed` to refresh REST state after every successful subscription, including reconnects.
