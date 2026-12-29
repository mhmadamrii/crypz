import type { Bar, Candle } from './types'

// Forex is not on OKX. Binance lists the major currencies against USDT on spot, which tracks the dollar pair
// closely, and its public klines need no key and answer cross-origin, so the browser reads them directly.
// They are USDT-quoted proxies, not interbank prices, and the history is shallow for the newer pairs.

export const FOREX_PAIRS = ['XAU-USDT', 'EUR-USDT', 'GBP-USDT', 'AUD-USDT'] as const

export const isForex = (symbol: string) => (FOREX_PAIRS as readonly string[]).includes(symbol)

const BASE_URL = 'https://api.binance.com'

// Binance has no XAUUSDT: XAUT (Tether Gold, 1 token = 1 troy oz) is the closest spot proxy.
const BINANCE_SYMBOL: Record<string, string> = { 'XAU-USDT': 'XAUTUSDT' }

// Binance spells the same intervals in lower case; 2D and 3M do not exist there.
const binanceBar = (bar: Bar): string => {
  if (bar === '2D' || bar === '3M') throw new Error(`Forex has no ${bar} bars; pick another timeframe.`)
  return bar.replace('H', 'h').replace('D', 'd').replace('W', 'w')
}

/**
 * Same contract as the OKX fetch: no `before` is the latest 300 bars; with it, the 100 bars that opened before it
 * (ms, exclusive). Oldest first.
 */
export async function fetchForexCandles(
  symbol: string,
  bar: Bar,
  before?: number,
  doFetch: typeof fetch = fetch,
): Promise<Candle[]> {
  if (!isForex(symbol)) throw new Error(`${symbol} is not a forex pair`)
  const params = new URLSearchParams({
    symbol: BINANCE_SYMBOL[symbol] ?? symbol.replace('-', ''),
    interval: binanceBar(bar),
    limit: before ? '100' : '300',
    ...(before ? { endTime: String(before - 1) } : {}),
  })
  const res = await doFetch(`${BASE_URL}/api/v3/klines?${params}`, { signal: AbortSignal.timeout(8000) })
  if (!res.ok) throw new Error(`Binance answered ${res.status} for ${symbol}`)
  const rows = (await res.json()) as (string | number)[][]
  return rows.map((r) => ({
    time: Number(r[0]),
    open: Number(r[1]),
    high: Number(r[2]),
    low: Number(r[3]),
    close: Number(r[4]),
    volume: Number(r[5]),
  }))
}
