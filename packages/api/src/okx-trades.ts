import { createInflateRaw } from 'node:zlib'

// OKX's daily trade files folded into minute footprint bars. No database here: the api caches the result in
// Postgres (footprint.ts) and the backtest keeps it on disk. See footprint.ts for how the files are laid out.

export const fileUrl = (symbol: string, day: string) =>
  `https://static.okx.com/cdn/okex/traderecords/trades/daily/${day.replaceAll('-', '')}/${symbol}-trades-${day}.zip`

/** Row size the day is folded at: four digits under the price's magnitude (1 for BTC near 80,000). */
const baseStep = (price: number) => 10 ** (Math.floor(Math.log10(price)) - 4)

type MinuteAcc = {
  open: number
  high: number
  low: number
  close: number
  first: number
  last: number
  levels: Map<number, [buy: number, sell: number]>
}

/** [time, open, high, low, close, [row, buy, sell, …]] */
export type FootprintBar = [number, number, number, number, number, number[]]

export class NotFound extends Error {}

/** The single file in a zip: its compressed bytes and method, read through the central directory. */
function zipEntry(buf: Uint8Array) {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--)
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i
      break
    }
  if (eocd < 0) throw new Error('The trade file is not a zip.')
  const central = view.getUint32(eocd + 16, true)
  if (view.getUint32(central, true) !== 0x02014b50) throw new Error('The trade file zip is damaged.')
  const method = view.getUint16(central + 10, true)
  const size = view.getUint32(central + 20, true)
  const local = view.getUint32(central + 42, true)
  // the local header's name and extra lengths can differ from the central copy's
  const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
  if (method !== 8 && method !== 0) throw new Error(`The trade file uses zip method ${method}.`)
  return { method, data: buf.subarray(start, start + size) }
}

/** Every line of the zipped CSV, inflated as a stream so the 80 MB of text never sits in memory at once. */
async function* lines(entry: { method: number; data: Uint8Array }) {
  const decoder = new TextDecoder()
  let rest = ''
  const chunks: AsyncIterable<Uint8Array> | Uint8Array[] =
    entry.method === 0
      ? [entry.data]
      : (() => {
          const inflate = createInflateRaw()
          inflate.end(entry.data)
          return inflate
        })()
  for await (const chunk of chunks) {
    rest += decoder.decode(chunk, { stream: true })
    const parts = rest.split('\n')
    rest = parts.pop()!
    yield* parts
  }
  if (rest) yield rest
}

/** Download one day and fold it into minute bars. */
export async function buildDay(symbol: string, day: string) {
  const res = await fetch(fileUrl(symbol, day))
  if (res.status === 404) throw new NotFound(`OKX has no trade file for ${symbol} on ${day}.`)
  if (!res.ok) throw new Error(`OKX trade file request failed (${res.status}).`)
  const entry = zipEntry(new Uint8Array(await res.arrayBuffer()))

  const minutes = new Map<number, MinuteAcc>()
  let cols: { side: number; price: number; size: number; time: number } | null = null
  let step = 0
  let trades = 0
  for await (const line of lines(entry)) {
    // older files end lines with CRLF
    const f = line.trimEnd().split(',')
    if (f.length < 2) continue
    if (!cols) {
      // columns by name: OKX has added columns before (`source`, in 2026)
      const at = (name: string) => {
        const i = f.indexOf(name)
        if (i < 0) throw new Error(`The trade file has no ${name} column.`)
        return i
      }
      cols = { side: at('side'), price: at('price'), size: at('size'), time: at('created_time') }
      continue
    }
    const px = Number(f[cols.price])
    const sz = Number(f[cols.size])
    const ts = Number(f[cols.time])
    if (!(px > 0) || !(sz > 0) || !ts) continue
    // older files write the side in capitals
    const side = f[cols.side].toLowerCase() === 'buy' ? 0 : 1
    if (!step) step = baseStep(px)
    const minute = ts - (ts % 60_000)
    let m = minutes.get(minute)
    if (!m) {
      m = { open: px, high: px, low: px, close: px, first: ts, last: ts, levels: new Map() }
      minutes.set(minute, m)
    }
    if (ts < m.first) [m.open, m.first] = [px, ts]
    if (ts >= m.last) [m.close, m.last] = [px, ts]
    if (px > m.high) m.high = px
    if (px < m.low) m.low = px
    const row = Math.floor(px / step + 1e-9)
    const cell = m.levels.get(row) ?? [0, 0]
    cell[side] += sz
    m.levels.set(row, cell)
    trades++
  }
  if (!trades) throw new Error(`The trade file for ${symbol} on ${day} is empty.`)

  // sizes are summed floats; round off the binary dust so the stored JSON stays short
  const round = (n: number) => Math.round(n * 1e8) / 1e8
  const bars: FootprintBar[] = [...minutes]
    .sort((a, b) => a[0] - b[0])
    .map(([time, m]) => [
      time,
      m.open,
      m.high,
      m.low,
      m.close,
      [...m.levels].sort((a, b) => a[0] - b[0]).flatMap(([row, [b, s]]) => [row, round(b), round(s)]),
    ])
  return { step, trades, bars }
}
