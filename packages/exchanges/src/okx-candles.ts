import { BAR_MS, type Bar, type Candle } from './types'

// OKX candles are public market data: no key, no node APIs, so this runs in a browser or the desktop app as well
// as on the server. Fetch is a parameter so the desktop shell can pass one that is not bound by CORS.

const BASE_URL = 'https://www.okx.com'

// OKX's 6H-and-up bars default to Hong Kong time; the -utc variants close on UTC boundaries like every other venue.
export const okxBar = (bar: Bar) => (BAR_MS[bar] >= BAR_MS['6H'] ? `${bar}utc` : bar)

const num = (v: string) => (v === '' || v == null ? 0 : Number(v))

/** Latest bars come from /candles (up to 300); older pages (those before `before`, ms) from /history-candles (100 per call). Oldest first. */
export async function fetchOkxCandles(
  symbol: string,
  bar: Bar,
  before?: number,
  doFetch: typeof fetch = fetch,
): Promise<Candle[]> {
  const params = new URLSearchParams({
    instId: symbol,
    bar: okxBar(bar),
    limit: before ? '100' : '300',
    ...(before ? { after: String(before) } : {}),
  })
  const path = before ? '/api/v5/market/history-candles' : '/api/v5/market/candles'
  // OKX occasionally holds a request open; give up so the caller gets an error it can retry
  const res = await doFetch(`${BASE_URL}${path}?${params}`, { signal: AbortSignal.timeout(8000) })
  const json = (await res.json()) as { code: string; msg: string; data: string[][] }
  if (json.code !== '0') throw new Error(`OKX ${json.code}: ${json.msg}`)
  return json.data
    .map((r): Candle => ({
      time: num(r[0]),
      open: num(r[1]),
      high: num(r[2]),
      low: num(r[3]),
      close: num(r[4]),
      volume: num(r[5]),
    }))
    .reverse()
}
