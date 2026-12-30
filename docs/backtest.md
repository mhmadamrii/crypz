# Orderflow backtest

`packages/backtest`: a headless run that tests the **stacked imbalance + absorption reversal** strategy on OKX trade history and says whether it earned money after costs. No UI.

```
pnpm backtest -- --symbol BTC-USDT-SWAP --days 180
```

Needs `bun`. Downloads OKX's daily trade files (the same ones replay uses, ~10 s a day) into `packages/backtest/.cache/` once; re-runs are instant. Trades are written to `packages/backtest/out/*.csv`.

## The strategy

Same detectors the chart draws (`web/src/lib/footprint.ts`), on 5-minute columns.

- **Absorption**: heavy selling into a column's low (or buying into its high) that the column closed back out of, and the next column did not trade past the extreme.
- **Stacked imbalance**: three or more diagonally imbalanced rows in a row on one side.
- **Combo (the strategy)**: absorption, confirmed by a stacked imbalance in the reversal direction (buy stacks after sellers were absorbed at the low) in the next column (`--confirm same|either` to move it).
- Long on absorbed sellers / stacked buyers, short on the mirror. Stop just past the extreme of the column that showed it, target `--rr` R, time exit after `--hold` minutes.

## How it avoids fooling you

- **No lookahead.** A signal is knowable only when the last column it needs has finished; the fill is the open of the next minute.
- **Conservative fills.** Stop and target in one minute counts as a loss; a stop that gaps fills at the open; taker fees both sides (5 bps) plus 1 bp slippage on entries and stops; one position at a time.
- **Costs in the result.** Everything is in R after costs.
- **Controls.** The same number of trades at random times and directions with the same stop sizes. A real edge beats that; "the sample went up" does not.
- **Out of sample.** Results split at `--split` (60%) by time. Parameters are fixed defaults, nothing is tuned, so the later part is a fair test.
- **One strategy judged.** The verdict is for the combo only. Absorption-only and stacked-only are shown as diagnostics (does the combination add anything?), not as candidates to pick the best of.

## Verdict

"Evidence of edge" needs all of: 100+ trades, average R > 0 overall and out of sample (30+ trades), bootstrap 95% interval of average R above 0, and p < 0.05 against random entries. Anything less prints NOT PROVEN.

Passing is evidence on one coin and one stretch of history, not a guarantee. Before trusting it: other coins (`--symbol ETH-USDT-SWAP`), a longer range (`--days 365`), a different `--span`, then paper trade it. If you change parameters after seeing results, the out-of-sample check no longer counts.

## Known limits

- OKX only, and a day's file lands ~7.5 h after the day ends, so the newest hours are not covered.
- Entry assumes you are filled at the next minute's open; a real order in a fast move can be worse.
- No funding, no order book, no liquidity limits on size. Fine for small size on BTC/ETH, not beyond.
- Days OKX has no file for leave a hole; trades never span one.

## Search for a strategy (`research.ts`)

`bun src/research.ts scan` tries 40 setups (`features.ts`) x 3 targets x 2 holds on BTC, train/validation split at Sep 1; `final` runs survivors once on data the scan never loads (BTC Nov-Dec, ETH). Selection rule is fixed in the file header. `CACHE_ONLY=1` uses downloaded days only; `bun src/fetch.ts SYMBOL FROM TO` downloads them.

First scan (BTC Jan-Oct, 307 days on disk): median train avg R -0.22, median validation -0.45, no survivors. Every family averages negative; costs alone take about 0.3R a trade.

## Maker entries (`maker.ts`, `research.ts maker`)

A limit order resting `frac` of the way from the next open to the stop, filled only when price trades through it (`touch` is the optimistic bound), cancelled after 2 columns or if price runs to the target unfilled, maker fee 2 bps on entry and target, taker + slippage on stops. First run (BTC Jan-Oct, same 40 setups): at the open it saves ~0.08R a trade (train -0.22 to -0.14, validation -0.48 to -0.40); pulling back to 0.25/0.5 of the stop fills 71%/41% and loses more (-0.21/-0.41) because the fills are the ones that kept going against you. No survivors.

## Zero-cost event study (`event.ts`)

`bun src/event.ts discover` then `confirm <key>...`. Signed move from the next open to H minutes later for 242 patterns (footprint setups, column net flow, every UTC hour, three sessions' drift / first hour / follow the previous session / break the previous range), day-clustered t, Benjamini-Hochberg q, candidates need q < 0.10 and both halves agreeing, then replication on data discovery never loaded.

First run (BTC Jan-Oct): 12 patterns at |t| 2+ against 11 expected by luck. Sessions and hours: nothing. One lead survived discovery, fading stacked-imbalance breakouts on 60m columns (-35 bps over 4h, n~100), but ETH does not replicate it and BTC Nov-Dec has 11 events. Not an edge yet.

## Supply and demand with lower-timeframe confirmation (`sd.ts`, `pnpm --filter @crypz/backtest sd`)

The run also writes `sd-trades.json` for the web app's `/backtest` page: each trade on real candles with its zone, entry, stop and target.

15m trend (HH + HL) and demand/supply order block, first retest, target the nearest open 1h fair value gap, entry on a lower-timeframe trigger. Rules and the holdout selection rule are fixed in the headers of `sd.ts` and `sd-run.ts`.

First run (BTC Jan–Oct, 128 setups): no trigger is positive after costs in both halves, so the holdout (BTC Nov–Dec, ETH) stays closed.

- Entry quality with the target ignored: a resting order at the zone reaches 1R/2R/3R before its stop 50/31/21% of the time, random entries with the same stops 50/34/25%. The 1m change of character entries are lower still (37/26/16%, n 73).
- Median cost is about 0.4R a trade, because lower-timeframe stops are around 25 bps.
- Earlier triggers (volume burst, swing 2) are not better than later ones; at a 1m CHoCH only ~16% of the move to target is gone.
- Order-flow splits at entry rest on 4–8 validation trades per side: not usable yet. Buying delta on the turn pointed the same way in both halves and is the one worth re-testing on more data.

### Fixed 2.5R, impulsive CHoCH and equal highs/lows (second run)

Every trade targets 2.5 × its stop, and is taken only if the 1h gap is at least that far. Two additions:

- **Impulsive CHoCH**: the breaking candle closes beyond the level with a body of at least 60% of its range and a range at least 1.2 × the average of the 14 before it, and the next candle closes beyond the level too. Entry waits for that second close.
- **Equal highs/lows are a caution, not an entry.** Each trade is tagged, on the 15m chart at decision time, with pools _ahead_ (equal highs between a long's entry and take-profit) and _behind_ (equal lows under the entry, within an ATR of the stop); mirrored for shorts. Pools use swing 3 / tolerance 0.2 ATR.

Results (BTC Jan–Oct; no trigger is positive after costs in both halves, so the holdout is still closed):

- Before costs results sit around zero (break-even at 2.5R is a 29% hit rate).
- Impulsive CHoCH halves the trade count and has no consistent effect: net R per trade goes -0.62 → -0.52 (1m swing 3), -0.23 → -0.74 (3m swing 3), -0.86 → -1.05 (retest). Its best case, 1m swing 5, is 18 train and 4 validation trades.
- Pools ahead are rare (1–6 trades a trigger) and nearly all of those trades lost. The direction matches the hunch, but the triggers share the same setups and 0 wins in 4–5 trades is within chance at this hit rate. Skipping them does not turn a trigger with 50+ trades positive.
- Pools behind the stop did not hurt: those trades did better than the rest (limit at zone: 18 trades, 44% won, +0.20R). Too few to act on either way.
