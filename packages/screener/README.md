# Screener

Finds OKX USDT crypto perpetuals that just broke structure and the area to watch for the retracement. Public market
data only, no API key.

```sh
pnpm screen                                  # 1H, breaks up to 6 closed candles old, >= $10M volume
pnpm screen --bar 4H --type BOS --dir long
pnpm screen --bar 15m --coin BTC,ETH,SOL
pnpm screen --json > setups.json
pnpm screen --help                           # every option
```

| Column        | Meaning                                                                                                                |
| ------------- | ---------------------------------------------------------------------------------------------------------------------- |
| type          | BOS: break with the trend. CHoCH: the break that turned it.                                                            |
| age           | Closed candles since the breaking close.                                                                               |
| status        | `waiting` not back yet, `in-zone` there now, `deep` past 78.6% but the origin holds. `(tapped)`: visited once already. |
| zone 50-78.6% | Pullback of the leg that broke structure.                                                                              |
| invalid       | A close beyond this voids the setup (origin of the leg).                                                               |
| target, rr    | The leg's extreme, and reward/risk from 61.8% with the stop a quarter ATR beyond `invalid`.                            |
| fvg, ob       | Open fair value gaps and live order blocks inside the leg that overlap the zone.                                       |

Structure, gaps and order blocks are the chart's own indicators (`packages/web/src/lib/indicators`), so the levels
match what the Trade and Replay charts draw. It lists candidates; the retracement entry has not been backtested.
