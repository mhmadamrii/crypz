import { parseArgs } from 'node:util'
import { fetchOkxCandles } from '../../exchanges/src/okx-candles'
import { BAR_MS, BARS, type Bar } from '../../exchanges/src/types'
import { findSetup, type Area, type Setup } from './setup'

// Screens OKX USDT-margined crypto perpetuals for a fresh break of structure and its retracement area.
// Public market data only, no API key.

const HELP = `bun run screen [options]

  --bar 1H        candle size: ${BARS.join(' ')}
  --fresh 6       breaks at most this many closed candles old
  --swing 5       swing length, same setting as the chart's market structure
  --min-vol 10    minimum 24h volume, millions of USDT
  --dir long|short
  --type BOS|CHoCH  BOS = with the trend, CHoCH = the break that turned it
  --coin SOL,ETH  only these coins (ignores --min-vol)
  --json          print JSON instead of a table`

const { values: a } = parseArgs({
  options: {
    bar: { type: 'string', default: '1H' },
    fresh: { type: 'string', default: '6' },
    swing: { type: 'string', default: '5' },
    'min-vol': { type: 'string', default: '10' },
    dir: { type: 'string' },
    type: { type: 'string' },
    coin: { type: 'string' },
    json: { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
})

if (a.help) {
  console.log(HELP)
  process.exit(0)
}

const bar = a.bar as Bar
const fresh = Number(a.fresh)
const swing = Number(a.swing)
const minVol = Number(a['min-vol']) * 1e6
if (
  !BARS.includes(bar) ||
  !(fresh >= 0) ||
  !(swing >= 1) ||
  !(minVol >= 0) ||
  (a.dir && !['long', 'short'].includes(a.dir)) ||
  (a.type && !['BOS', 'CHoCH'].includes(a.type))
) {
  console.error(HELP)
  process.exit(1)
}

async function okx<T>(path: string): Promise<T[]> {
  const res = await fetch(`https://www.okx.com/api/v5/${path}`, { signal: AbortSignal.timeout(10_000) })
  const json = (await res.json()) as { code: string; msg: string; data: T[] }
  if (json.code !== '0') throw new Error(`OKX ${json.code}: ${json.msg}`)
  return json.data
}

/** Live USDT perpetuals on crypto (OKX also lists stock and metal swaps), most traded first. */
async function universe() {
  const [instruments, tickers] = await Promise.all([
    okx<{ instId: string; settleCcy: string; state: string; instCategory: string }>('public/instruments?instType=SWAP'),
    okx<{ instId: string; last: string; volCcy24h: string }>('market/tickers?instType=SWAP'),
  ])
  // volCcy24h is in the base coin for linear swaps
  const volume = new Map(tickers.map((t) => [t.instId, Number(t.volCcy24h) * Number(t.last)]))
  const coins = a.coin?.toUpperCase().split(',')
  return instruments
    .filter((i) => i.settleCcy === 'USDT' && i.state === 'live' && i.instCategory === '1')
    .map((i) => ({ symbol: i.instId, volume: volume.get(i.instId) ?? 0 }))
    .filter((i) => (coins ? coins.includes(i.symbol.split('-')[0]) : i.volume >= minVol))
    .sort((x, y) => y.volume - x.volume)
}

async function closedCandles(symbol: string) {
  for (let attempt = 1; ; attempt++) {
    try {
      const candles = await fetchOkxCandles(symbol, bar)
      // the newest candle is still forming; a break only counts on a close
      return candles.filter((c) => c.time + BAR_MS[bar] <= Date.now())
    } catch (err) {
      if (attempt >= 3) throw err
      await Bun.sleep(1000 * attempt)
    }
  }
}

const symbols = await universe()
console.error(`${symbols.length} perpetuals, ${bar}, breaks up to ${fresh} candles old`)

type Row = Setup & { symbol: string; volume: number }
const rows: Row[] = []
const failed: string[] = []
// OKX allows 40 candle requests per 2 s
for (let i = 0; i < symbols.length; i += 10) {
  const started = Date.now()
  await Promise.all(
    symbols.slice(i, i + 10).map(async ({ symbol, volume }) => {
      try {
        const setup = findSetup(await closedCandles(symbol), { swing, fresh })
        if (setup && (!a.dir || setup.dir === a.dir) && (!a.type || setup.type === a.type))
          rows.push({ symbol, volume, ...setup })
      } catch (err) {
        failed.push(`${symbol}: ${(err as Error).message}`)
      }
    }),
  )
  await Bun.sleep(Math.max(0, 600 - (Date.now() - started)))
}

// in the zone first, then the nearest to it
const rank = { 'in-zone': 0, waiting: 1, deep: 2 }
rows.sort((x, y) => rank[x.status] - rank[y.status] || x.distance - y.distance || x.age - y.age)

const px = (v: number) => String(Number(v.toPrecision(5)))
const span = (z: Area) => `${px(z.bottom)}-${px(z.top)}`

if (a.json) console.log(JSON.stringify(rows, null, 2))
else if (!rows.length) console.log('No setups. Try a bigger --fresh, another --bar or a lower --min-vol.')
else {
  console.table(
    rows.map((r) => ({
      coin: r.symbol.replace('-USDT-SWAP', ''),
      dir: r.dir,
      type: r.type,
      age: r.age,
      status: r.status + (r.tapped && r.status === 'waiting' ? ' (tapped)' : ''),
      price: px(r.price),
      'zone 50-78.6%': span(r.zone),
      '61.8%': px(r.golden),
      invalid: px(r.invalid),
      target: px(r.target),
      rr: r.rr.toFixed(1),
      'dist ATR': r.distance.toFixed(1),
      fvg: r.gaps.map(span).join(', '),
      ob: r.blocks.map(span).join(', '),
      'vol $M': Math.round(r.volume / 1e6),
    })),
  )
}
if (failed.length) {
  console.error(`${failed.length} failed:\n${failed.join('\n')}`)
  process.exitCode = 1
}
