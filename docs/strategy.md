# Strategies and validation

Start with an authenticated session; every snippet below uses `qts`:

```ts
import { authenticate } from '@qtsurfer/sdk';

const qts = await authenticate(); // reads QTSURFER_APIKEY
```

`compileStrategy` registers Java or QTScript source and returns its `strategyId`. Registration,
lookup, and listing report the strategy's declared `name` when available and its `language` (`java`
or `qtscript`). Validate before an expensive run: validation drives a bounded synthetic series.

```ts
const compiled = await qts.compileStrategy(source);
const outcome = await qts.validateStrategy(compiled.strategyId);

if (outcome.queued) {
  const state = await qts.getStrategy(compiled.strategyId);
  console.log(state.validation);
}
```

Strategy detail, compilation, and completed validation can report
`declaredProperties`. Entries have an optional primitive `type` and a
`builtIn` flag when recorded. Older registrations may omit that metadata.

The compile response also reports `requires`: the plan capabilities the compiled source needs,
such as `indicators.pro`. Registration is allowed on every plan; a plan without a listed capability
cannot validate, backtest, sweep, or start that strategy. Those requests fail with HTTP `402` and
`QTSError.retryable === false`; inspect the message and optional `QTSError.upgradeUrl`, change the
plan, then retry. `getStrategy()` does not return this compile-only field.

```ts
const compiled = await qts.compileStrategy(source);
if (compiled.requires?.includes('indicators.pro')) {
  console.log('This strategy needs a plan with Pro indicators');
}
```

Validation is idempotent. `queued: false` means no new check was started, not necessarily that a
check passed. Poll `getStrategy` with an application deadline while validation is `pending`; a
passed bounded check is a useful floor, not a trading-performance guarantee.

```ts
const mine = await qts.getStrategies();
const catalogIncludingDeleted = await qts.getStrategies({ includeDeleted: true });
const removedAt = catalogIncludingDeleted.find((strategy) => strategy.deletedAt);
console.log(removedAt?.strategyId, removedAt?.deletedAt);
const registeredSource = await qts.getStrategyCode(compiled.strategyId);
await qts.deleteStrategy(compiled.strategyId);
```

`getStrategies()` excludes soft-deleted strategies by default. Use `{ includeDeleted: true }` when
reconciling a local catalog; deleted entries carry `deletedAt`. Listing them does not restore them,
and a deleted strategy cannot be used for a new run.

For indicators, `emitBuy`/`emitSell`, information signals, order configuration, and chart metadata,
see the API's [Coding Java strategies](https://www.qtsurfer.com/docs/strategies/java/strategy_coding) guide
and the [`qtsurfer-java-strategy`](https://github.com/QTSurfer/strategy-skills) skill.
