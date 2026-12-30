import type { Candle } from '../../exchanges/src/types'
import { absorptionsOf, imbalancesOf, type Column } from '../../web/src/lib/footprint'
import { findGaps } from '../../web/src/lib/indicators/fvg'
import { findLiquidity, isPool } from '../../web/src/lib/indicators/liquidity'
import { findZones } from '../../web/src/lib/indicators/order-blocks'
import { marketStructure } from '../../web/src/lib/indicators/structure'

// Supply and demand with lower-timeframe confirmation. Everything is written for the long side; a short is the same
// code on the mirrored series (mirrorColumns), with the prices negated back by the caller.
//
//   15m   trend up (last break up, last swing high HH, last swing low HL) and a demand zone (the chart's order
//         block) whose leg broke structure
//   1h    target: the nearest still-open bearish fair value gap above the zone
//   touch the first return into the zone after price has left it, within three days
//   LTF   an entry trigger (TRIGGERS below)
//
// Everything a setup or trigger reads has closed by the time it is used (sd.test.ts checks it).

const MIN = 60_000
const MTF = 15
const HTF = 60
/** 15m swing length, the chart's default. */
const SWING = 5
/** A zone not revisited in this long is forgotten. */
const EXPIRY = 3 * 24 * 60 * MIN
/** A trigger has this long after the touch to appear. */
const WINDOW = 120 * MIN
/** Stop buffer beyond the low or zone, in 15m ATRs. */
const BUFFER = 0.1
/** Equal highs and lows: the chart's loosest settings (at its defaults, 5 and 0.1 ATR, pools are too rare to test). */
const POOLS = { tolerance: 0.2, swing: 3 }
/** An impulsive break: the body's share of the candle, and the candle's range against the 14 before it. */
const BODY = 0.6
const RANGE = 1.2

export type Setup = {
  /** Index of the one-minute column that first traded back into the zone. */
  touch: number
  top: number
  bottom: number
  target: number
  buffer: number
  /** Open time of the zone's base candle. */
  since: number
}

export type Order = {
  /** When the decision is knowable; the fill is at or after this. */
  time: number
  /** Index of the first one-minute column not yet seen at `time`. */
  seen: number
  stop: number
  /** A resting buy and how many minutes it waits; absent = market. */
  limit?: number
  wait?: number
  /** The lower-timeframe swing a change of character broke, and when that swing was. */
  level?: number
  levelTime?: number
}

export function mirrorColumns(m1: Column[]): Column[] {
  return m1.map((c) => ({
    start: c.start,
    cells: new Map([...c.cells].map(([k, [b, s]]) => [-k - 1, [s, b] as [number, number]])),
    buy: c.sell,
    sell: c.buy,
    poc: -c.poc - 1,
    open: -c.open,
    high: -c.low,
    low: -c.high,
    close: -c.close,
    closed: c.closed,
  }))
}

/** One column from several neighbouring ones. */
export function merge(cols: Column[], start = cols[0].start): Column {
  const cells: Column['cells'] = new Map()
  let buy = 0
  let sell = 0
  let high = -Infinity
  let low = Infinity
  for (const c of cols) {
    buy += c.buy
    sell += c.sell
    high = Math.max(high, c.high)
    low = Math.min(low, c.low)
    for (const [k, [b, s]] of c.cells) {
      const cell = cells.get(k) ?? [0, 0]
      cells.set(k, [cell[0] + b, cell[1] + s])
    }
  }
  return { start, cells, buy, sell, poc: 0, open: cols[0].open, high, low, close: cols.at(-1)!.close, closed: true }
}

/** Candles of `minutes` length from one-minute columns; the unfinished last one is dropped. */
export function candlesOf(m1: Column[], minutes: number): Candle[] {
  const span = minutes * MIN
  const out: Candle[] = []
  for (const c of m1) {
    const time = c.start - (c.start % span)
    const last = out.at(-1)
    if (last?.time === time) {
      last.high = Math.max(last.high, c.high)
      last.low = Math.min(last.low, c.low)
      last.close = c.close
    } else out.push({ time, open: c.open, high: c.high, low: c.low, close: c.close })
  }
  const end = m1.length ? m1.at(-1)!.start + MIN : 0
  if (out.length && out.at(-1)!.time + span > end) out.pop()
  return out
}

/** How many items start before `time` (their index bound), by binary search. */
function countBefore<T>(xs: T[], at: (x: T) => number, time: number) {
  let lo = 0
  let hi = xs.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (at(xs[mid]) < time) lo = mid + 1
    else hi = mid
  }
  return lo
}

export function findSetups(m1: Column[]): Setup[] {
  const c15 = candlesOf(m1, MTF)
  const c1h = candlesOf(m1, HTF)
  const ms = marketStructure(c15, SWING)

  // the structure as it stood after each 15m candle closed
  const state: { trend: 'up' | 'down' | null; high: string | null; low: string | null; upBreak: number }[] = []
  let trend: 'up' | 'down' | null = null
  let high: string | null = null
  let low: string | null = null
  let upBreak = -1
  for (let i = 0, s = 0, b = 0; i < c15.length; i++) {
    for (; s < ms.swings.length && ms.swings[s].confirmedAt <= c15[i].time; s++) {
      if (ms.swings[s].kind === 'high') high = ms.swings[s].label
      else low = ms.swings[s].label
    }
    for (; b < ms.breaks.length && ms.breaks[b].index <= i; b++) {
      trend = ms.breaks[b].dir
      if (trend === 'up') upBreak = ms.breaks[b].index
    }
    state.push({ trend, high, low, upBreak })
  }

  const zones = findZones(c15, { strength: 1.5, imbalance: false, withTrend: false, swing: SWING })
  // 15m ATR (plain 14-bar mean range is enough for a stop buffer)
  const atrAt = (i: number) => {
    let sum = 0
    for (let k = Math.max(0, i - 13); k <= i; k++) sum += c15[k].high - c15[k].low
    return sum / Math.min(14, i + 1)
  }

  const out: Setup[] = []
  for (const z of zones) {
    if (z.side !== 'demand') continue
    const known = z.formedAt + MTF * MIN
    let left = false
    let touch = -1
    for (let k = countBefore(m1, (c) => c.start, known); k < m1.length; k++) {
      const c = m1[k]
      if (c.start - known > EXPIRY || (k > 0 && c.start - m1[k - 1].start > 60 * MIN)) break
      if (left && c.low <= z.top) {
        touch = k
        break
      }
      if (c.low > z.top) left = true
      else if (c.low < z.bottom) break
    }
    if (touch < 0) continue

    const t = m1[touch].start
    const i = countBefore(c15, (c) => c.time + MTF * MIN, t + 1) - 1
    const st = state[i]
    const from = countBefore(c15, (c) => c.time, z.start)
    if (!st || st.trend !== 'up' || st.high !== 'HH' || st.low !== 'HL' || st.upBreak < from) continue

    const h = countBefore(c1h, (c) => c.time + HTF * MIN, t + 1)
    const gaps = findGaps(c1h.slice(Math.max(0, h - 500), h)).filter(
      (g) => g.side === 'bear' && g.filledAt === null && g.openBottom > z.top,
    )
    if (!gaps.length) continue
    const target = Math.min(...gaps.map((g) => g.openBottom))
    out.push({ touch, top: z.top, bottom: z.bottom, target, buffer: BUFFER * atrAt(i), since: z.start })
  }
  // two zones touched in the same minute are one trade
  return out.sort((a, b) => a.touch - b.touch).filter((s, i, all) => s.touch !== all[i - 1]?.touch)
}

export type Pool = { price: number; start: number }
/**
 * The equal highs and lows a trade has to be careful of. They never make an entry; they are read once, when the
 * order is decided.
 *
 *   ahead   equal highs between the entry and the take-profit: a place to get swept and turned back before it
 *   behind  equal lows under the entry, no more than a 15m ATR beyond the stop: a run for them takes the stop
 */
export type Caution = { ahead: Pool | null; behind: Pool | null }

export function cautionOf(m1: Column[]) {
  const c15 = candlesOf(m1, MTF)
  const pools = findLiquidity(c15, POOLS).levels.filter(isPool)

  /** `target` is the take-profit the order goes out with, which may sit well short of the setup's 1h gap. */
  return (setup: Setup, order: Order, target: number): Caution => {
    // the last 15m candle closed by the decision, and the first minute after it
    const i = countBefore(c15, (c) => c.time + MTF * MIN, order.time + 1) - 1
    if (i < 0) return { ahead: null, behind: null }
    const now = c15[i].time
    const from = countBefore(m1, (c) => c.start, now + MTF * MIN)
    const entry = order.limit ?? m1[order.seen - 1].close
    const atr = setup.buffer / BUFFER

    const resting = (side: 'high' | 'low'): Pool[] =>
      pools.flatMap((l) => {
        if (l.side !== side || l.formedAt > now || (l.takenAt !== null && l.takenAt <= now)) return []
        // a pool's price moves as equals join it: only the ones already revealed count
        const prices = l.swings.filter((s) => s.confirmedAt <= now).map((s) => s.price)
        const price = side === 'high' ? Math.max(...prices) : Math.min(...prices)
        for (let k = from; k < order.seen; k++) if (side === 'high' ? m1[k].high > price : m1[k].low < price) return []
        return [{ price, start: l.start }]
      })
    const nearest = (xs: Pool[]) =>
      xs.reduce<Pool | null>((a, b) => (!a || Math.abs(b.price - entry) < Math.abs(a.price - entry) ? b : a), null)

    return {
      ahead: nearest(resting('high').filter((p) => p.price > entry && p.price < target)),
      behind: nearest(resting('low').filter((p) => p.price < entry && p.price >= order.stop - atr)),
    }
  }
}

/**
 * A break made by a move, not a poke: a full-bodied up candle wider than usual closes beyond the level, and the
 * next candle closes beyond it too.
 */
export function impulsive(candles: Candle[], i: number, level: number) {
  const c = candles[i]
  const next = candles[i + 1]
  if (!next || i < 14) return false
  let usual = 0
  for (let k = i - 14; k < i; k++) usual += (candles[k].high - candles[k].low) / 14
  const range = c.high - c.low
  return c.close - c.open >= BODY * range && range >= RANGE * usual && c.close > level && next.close > level
}

export type Trigger =
  { kind: 'touch' } | { kind: 'choch' | 'retest'; ltf: number; swing: number } | { kind: 'burst' | 'absorb' }

export const nameOf = (t: Trigger) => ('ltf' in t ? `${t.kind} ${t.ltf}m s${t.swing}` : t.kind)

export const TRIGGERS: Trigger[] = [
  // no confirmation: a resting buy at the top of the zone
  { kind: 'touch' },
  // the first 1m close above the prior high, on buying, with twice the usual volume
  { kind: 'burst' },
  // footprint absorption of sellers on 5m columns
  { kind: 'absorb' },
  // lower-timeframe change of character, market entry
  { kind: 'choch', ltf: 1, swing: 2 },
  { kind: 'choch', ltf: 1, swing: 3 },
  { kind: 'choch', ltf: 1, swing: 5 },
  { kind: 'choch', ltf: 3, swing: 2 },
  { kind: 'choch', ltf: 3, swing: 3 },
  // change of character, then a resting buy at the lower-timeframe demand it left
  { kind: 'retest', ltf: 1, swing: 3 },
  { kind: 'retest', ltf: 3, swing: 2 },
]

const lowest = (m1: Column[], from: number, to: number) => {
  let k = from
  for (let i = from + 1; i < to; i++) if (m1[i].low < m1[k].low) k = i
  return k
}

/** Five-minute columns from `from` minutes on, only those finished before column index `to`. */
function fives(m1: Column[], from: number, to: number) {
  const span = 5 * MIN
  const groups = new Map<number, Column[]>()
  const end = m1[to - 1].start + MIN
  for (let i = from; i < to; i++) {
    const start = m1[i].start - (m1[i].start % span)
    if (start + span > end) break
    groups.set(start, [...(groups.get(start) ?? []), m1[i]])
  }
  // the first group may have begun before `from`
  const first = m1[from].start - (m1[from].start % span)
  for (let i = from - 1; i >= 0 && m1[i].start >= first; i--) groups.get(first)?.unshift(m1[i])
  return [...groups].map(([start, cols]) => merge(cols, start))
}

/**
 * The order each setup places under a trigger, or nothing if the trigger never comes. With `impulse`, a change of
 * character counts only when `impulsive` says so, and the decision waits for the candle after it.
 */
export function ordersOf(
  m1: Column[],
  setups: Setup[],
  t: Trigger,
  rowStep: number,
  impulse = false,
): { setup: Setup; order: Order }[] {
  const ltf = 'ltf' in t ? candlesOf(m1, t.ltf) : null
  const chochs =
    'ltf' in t ? marketStructure(ltf!, t.swing).breaks.filter((b) => b.type === 'CHoCH' && b.dir === 'up') : []

  const out: { setup: Setup; order: Order }[] = []
  for (const setup of setups) {
    const t0 = setup.touch
    const start = m1[t0].start
    const floor = setup.bottom - setup.buffer
    /** The zone failed: a minute closed under it before the decision. */
    const failed = (to: number) => m1.slice(t0, to).some((c) => c.close < floor)
    const market = (to: number): Order => ({
      time: m1[to - 1].start + MIN,
      seen: to,
      stop: m1[lowest(m1, t0, to)].low - setup.buffer,
    })

    if (t.kind === 'touch') {
      out.push({ setup, order: { time: start, seen: t0, stop: floor, limit: setup.top, wait: 5 } })
      continue
    }

    if (t.kind === 'choch' || t.kind === 'retest') {
      const span = t.ltf * MIN
      let n = countBefore(chochs, (x) => x.time + span, start + MIN + 1)
      // a break that was not a move is not a change of character: keep waiting for one that is
      if (impulse) while (chochs[n] && !impulsive(ltf!, chochs[n].index, chochs[n].from.price)) n++
      const b = chochs[n]
      if (!b) continue
      // the close that settles it
      const done = (impulse ? ltf![b.index + 1].time : b.time) + span
      if (done - start > WINDOW) continue
      const to = countBefore(m1, (c) => c.start, done)
      if (failed(to)) continue
      const order = { ...market(to), level: b.from.price, levelTime: b.from.time }
      if (t.kind === 'retest') {
        const origin = m1[lowest(m1, t0, to)].start
        const base = ltf![countBefore(ltf!, (c) => c.time, origin + 1) - 1]
        order.limit = Math.min(base.high, m1[to - 1].close)
        order.wait = 60
      }
      out.push({ setup, order })
      continue
    }

    for (let k = t0; k < m1.length && m1[k].start - start <= WINDOW; k++) {
      let hit = false
      if (t.kind === 'burst') {
        const c = m1[k]
        if (k > t0 && c.close > m1[k - 1].high && c.buy > c.sell) {
          let avg = 0
          for (let j = Math.max(0, k - 20); j < k; j++) avg += (m1[j].buy + m1[j].sell) / 20
          hit = c.buy + c.sell >= 2 * avg
        }
      } else if ((m1[k].start + MIN) % (5 * MIN) === 0) {
        // the column before the one just finished is now confirmed
        const cols = fives(m1, Math.max(0, k - 9), k + 1).slice(-2)
        hit =
          cols.length === 2 &&
          cols[0].start + 5 * MIN > start &&
          absorptionsOf(cols, rowStep).get(cols[0].start)?.side === 'bid'
      }
      if (m1[k].close < floor) break
      if (hit) {
        out.push({ setup, order: market(k + 1) })
        break
      }
    }
  }
  return out
}

export type Features = Record<string, number>

/** What the tape looked like when the order was placed. Reads nothing at or after `order.seen`. */
export function featuresOf(m1: Column[], setup: Setup, order: Order, rowStep: number): Features {
  const to = order.seen
  const k = lowest(m1, setup.touch, to)
  const sum = (from: number, end: number, f: (c: Column) => number) => {
    let s = 0
    for (let i = Math.max(0, from); i < end; i++) s += f(m1[i])
    return s
  }
  const delta = (from: number, end: number) =>
    sum(from, end, (c) => c.buy - c.sell) / (sum(from, end, (c) => c.buy + c.sell) || 1)
  const volume = (from: number, end: number) =>
    sum(from, end, (c) => c.buy + c.sell) / Math.max(1, end - Math.max(0, from))
  const cols = fives(m1, Math.max(0, k - 9), to)
  const stacked = m1
    .slice(k, to)
    .some((c) => [...imbalancesOf(c, 'diagonal', 3).values()].some((i) => i.stacked && i.side === 'buy'))
  const last = m1[to - 1].close
  const low = m1[k].low
  const hour = new Date(m1[to - 1].start).getUTCHours()
  return {
    'delta of the turn (low → entry)': delta(k, to),
    'delta of the drop (15m into low)': delta(k - 15, k + 1),
    'volume of the turn vs prior hour': volume(k, to) / (volume(k - 60, k) || 1),
    'absorption at the low': [...absorptionsOf(cols, rowStep).values()].some((a) => a.side === 'bid') ? 1 : 0,
    'stacked imbalance in the turn': stacked ? 1 : 0,
    'move already gone at entry': (last - low) / (setup.target - low),
    'minutes from touch to entry': to - setup.touch,
    'depth into zone': (setup.top - low) / (setup.top - setup.bottom || 1),
    'New York hours (13-21 UTC)': hour >= 13 && hour < 21 ? 1 : 0,
  }
}
