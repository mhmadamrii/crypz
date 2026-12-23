import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { buildDay, NotFound, type FootprintBar } from '../../api/src/okx-trades'
import { minutesOf, type Minute } from '../../web/src/lib/footprint'

// Trade history for the backtest: OKX's daily trade files folded into minute footprint bars (the same fold the
// replay uses), kept on disk one day per file so a day is downloaded once and re-runs are instant.

export type Day = { step: number; trades: number; bars: FootprintBar[] }

export type Loaded = {
  minutes: Map<number, Minute>
  /** The row size OKX's file was folded at (smallest price step the data can show). */
  baseStep: number
  /** Days OKX has no file for; the backtest never trades across the hole they leave. */
  missing: string[]
}

export async function loadDay(cache: string, symbol: string, day: string): Promise<Day | null> {
  const file = `${cache}/${symbol}/${day}.json`
  try {
    return JSON.parse(await readFile(file, 'utf8')) as Day
  } catch {}
  // CACHE_ONLY=1: use what is on disk and never download
  if (process.env['CACHE_ONLY']) return null
  for (let attempt = 1; ; attempt++) {
    try {
      const built = await buildDay(symbol, day)
      await mkdir(`${cache}/${symbol}`, { recursive: true })
      await writeFile(file, JSON.stringify(built))
      return built
    } catch (err) {
      if (err instanceof NotFound) return null
      if (attempt >= 3) throw err
      await new Promise((r) => setTimeout(r, 2000 * attempt))
    }
  }
}

export async function loadMinutes(symbol: string, days: string[], cache: string): Promise<Loaded> {
  const minutes = new Map<number, Minute>()
  const missing: string[] = []
  let baseStep = 0
  for (const [i, day] of days.entries()) {
    const t0 = Date.now()
    const d = await loadDay(cache, symbol, day)
    if (!d) {
      missing.push(day)
      console.error(`[data] ${day} (${i + 1}/${days.length}) no file`)
      continue
    }
    baseStep ||= d.step
    minutesOf(d.bars, d.step, minutes)
    console.error(`[data] ${day} (${i + 1}/${days.length}) ${d.bars.length} minutes ${Date.now() - t0}ms`)
  }
  return { minutes, baseStep, missing }
}

/**
 * Bars and footprint columns for several column lengths, folding one OKX day at a time so the minute-level rows
 * never pile up in memory. A day ends on an hour boundary (16:00 UTC), so columns of 15, 30 and 60 minutes never
 * straddle two days.
 */
export async function loadColumns(
  symbol: string,
  days: string[],
  cache: string,
  spans: number[],
  rowStepFor: (price: number, baseStep: number) => number,
) {
  const { columnsOf } = await import('../../web/src/lib/footprint')
  const bars: { t: number; o: number; h: number; l: number; c: number }[] = []
  const cols = new Map<number, import('../../web/src/lib/footprint').Column[]>(spans.map((s) => [s, []]))
  const missing: string[] = []
  let rowStep = 0
  for (const day of days) {
    const d = await loadDay(cache, symbol, day)
    if (!d) {
      missing.push(day)
      continue
    }
    const minutes = minutesOf(d.bars, d.step)
    for (const [t, m] of [...minutes].sort((a, b) => a[0] - b[0])) bars.push({ t, o: m.open, h: m.high, l: m.low, c: m.close })
    rowStep ||= rowStepFor(d.bars[d.bars.length >> 1][4], d.step)
    for (const s of spans) cols.get(s)!.push(...columnsOf(minutes, s * 60_000, rowStep, Infinity))
  }
  return { bars, cols, rowStep, missing }
}
