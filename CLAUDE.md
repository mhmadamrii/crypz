# crypz

## Not done yet

Work we deferred. When asked what's left, remind from here; tick items off (delete them) as they land.

### Housekeeping

- [ ] Revoke the OKX API key leaked in commit `346aec1` (`user/me.md`), then decide whether to purge it from git history.
- [ ] Redeploy web on Vercel if it hasn't picked up the workspace UI yet.
- [ ] VPS: verify Postgres isn't reachable from outside (`nc -zv 43.133.32.143 5432` from a local machine should fail).
- [ ] VPS: `pg_dump` backup cron.
- [ ] Script to re-seal exchange keys when `CREDENTIALS_KEY` rotates.
- [ ] VPS: run `prisma migrate deploy` for `footprint_day` before the api that reads it ships.

### Workspace widgets (later phases)

- [ ] Screener, heatmap, watchlist, announcements
- [ ] Live positions/orders, risk, alerts

### Replay

- [ ] Session notes, saved sessions, step back
- [ ] Persist drawings, magnet snapping, undo, fib levels
- [ ] Reset equity, risk-% position sizing

### Replay indicators (next plan)

Our own implementations, not LuxAlgo ports (theirs are Pine Script, closed or CC BY-NC-SA). They join the Indicators menu (`components/indicators/`, settings in `lib/indicators/store.ts`) as chart primitives like `sessions-layer.ts`. Rules for all of them:

- Replay-safe: compute only from revealed candles and never repaint. Anything that needs bars to its right (a swing point) appears only once those bars are revealed.
- Direction may use `--up` / `--down` at low alpha (bullish/bearish zones), as in order flow; everything else is ink.
- Each one gets a size/sensitivity option and a "show only unmitigated" style toggle so the chart doesn't flood.

Done: fair value gaps (`lib/indicators/fvg.ts`, ATR helper there too) and swing points + market structure (`lib/indicators/structure.ts`: swings, HH/LH/HL/LL, BOS/CHoCH on a close, the unbroken `lastHigh`/`lastLow`). Bias with invalidation is done too (`lib/indicators/bias.ts`; factors from candles only, no CVD since replay has no taker history; no win-rate until measured from replay history). Order blocks are done too (`lib/indicators/order-blocks.ts`: last candle before an impulse of N ATR within 4 bars, optional FVG and with-trend filters, first tap counts, spent on second tap or a close through). Footprint is done too (`lib/footprint.ts`, shared with the workspace widget: diagonal imbalance, stacked, absorption confirmed by the next bar; history from OKX daily trade files built per OKX day on demand by `api/src/footprint.ts` into `footprint_day`). Layers share `components/indicators/pane-layer.ts`. Liquidity pools and sweeps are done too (`lib/indicators/liquidity.ts`: pools of swings within a tolerance in ATRs, strength = touches, taken by a wick beyond tolerance; a sweep is the taking candle closing back; layers `liquidity-layer.ts`, `sweeps-layer.ts`). Replay indicators are complete. MACD and the stochastic are done too, for the replay and the Trade chart (`lib/indicators/oscillators.ts`, look backwards only so they are replay-safe; `components/indicators/oscillator-panes.ts` puts each in its own chart pane under the price; MACD lengths preset, stochastic %K length, %K smoothing and %D smoothing adjustable).

### Backtest

- [ ] Footprint strategies tested so far lose after costs on BTC taker fills: the stacked imbalance + absorption combo (180 days, avg -0.21R, `run.ts`) and a 40-setup search over range-extreme absorption, stacked reversal, delta divergence and breakout continuation (`research.ts scan`, BTC Jan-Oct with a 47-day hole, 0 survivors, so the BTC Nov-Dec + ETH holdout was never opened). Maker (limit) entries are built (`maker.ts`, `research.ts maker`) and do not rescue it: resting at the next open saves ~0.08R (train -0.22 to -0.14), pulling back toward the stop makes it worse through adverse selection (fills 41-71%, avg -0.21 to -0.41), still 0 survivors. Zero-cost event study (`event.ts`, 242 patterns: footprint setups, net-flow columns, every UTC hour, session drift/first hour/follow/range break): sessions and hours show nothing (0 of 102 at |t| 2+, biggest 11 bps), net-flow reversal is real but 1 bps. One lead: a stacked-imbalance breakout on 60m columns (`cont:60:12|24`, close beyond the 12/24-column range) is followed by a FALL of ~35 bps over 4h on BTC (n~100, t -3.4, both halves; BTC Nov-Dec same sign, -77 bps but n 11; ETH +5 bps, no replication). Next: pull 2022-2025 BTC trade files (~10 s/day, `fetch.ts`) to test that one lead on 500+ events across regimes; non-footprint inputs (liquidations, OI, funding) if it dies. Do not retune on the Sep-Oct validation; use fresh data. `docs/backtest.md`.

### Product

- [ ] Footprint replay: fill the hours since OKX's last daily file from REST `history-trades` (today is `unpublished` until ~07:30 UTC+8 next day); widget backfill from the same endpoint.
- [ ] Binance adapter in `packages/exchanges`
- [ ] Analytics, Risk pages
- [ ] AI insights: the ask-a-question box (one-shot Gemini read is done, `api/src/insights.ts`); lesson loop once positions sync into the DB (journal note per trade, settled with realized PnL, recent lessons fed into the next read)
- [ ] News: exchange announcements tab (OKX `/api/v5/support/announcements`, public, no key: listings, delistings, suspensions), flagging ones about coins you trade
- [ ] Market Intelligence (`/intelligence`, `lib/intelligence/`, `docs/market-intelligence.md`): phases 1 and 2 are done (page, deterministic state, evidence engines, key levels, qualitative scenario ranking, no percentages). Next: (3) server-side Gemini narrative over the structured analysis only, schema-validated, deterministic fallback, never alters a number; (4) backtest scenarios by labelling history with `outcomeOf`, time-split validation, calibration (Brier, log loss), and only then show probabilities with sample size; (5) check the page on phones and on a live account
- [ ] Sync positions into the DB
- [ ] Persist user prefs (interval, layout, etc.)
- [ ] Signup gating / email verification
