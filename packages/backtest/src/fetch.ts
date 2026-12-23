import { okxDays } from '../../web/src/lib/footprint'
import { loadMinutes } from './data'

// Download and cache trade history without running a backtest.
//   bun src/fetch.ts BTC-USDT-SWAP 2026-01-01 2026-06-23
const [symbol, from, to] = process.argv.slice(2)
if (!symbol || !from || !to) throw new Error('usage: bun src/fetch.ts SYMBOL FROM TO')
const cache = new URL('../.cache', import.meta.url).pathname
const days = okxDays(Date.parse(`${from}T12:00:00Z`), Date.parse(`${to}T12:00:00Z`))
const { missing } = await loadMinutes(symbol, days, cache)
console.error(`done ${symbol} ${from} → ${to}, missing: ${missing.join(', ') || 'none'}`)
