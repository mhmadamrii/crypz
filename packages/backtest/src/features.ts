import { absorptionsOf, imbalancesOf, type Column } from '../../web/src/lib/footprint'
import type { Dir, Signal } from './strategy'

// Orderflow setups for the search. Each looks only at columns up to the signal moment (a range extreme is judged
// against the columns *before* it), and says "go with the side that won":
//
//   rev_abs        absorption at a range extreme: sellers absorbed at an N-column low (long), buyers at a high (short)
//   rev_abs_stack  the same, confirmed by a stacked imbalance in the reversal direction in the next column
//   rev_stack      a column that makes an N-column low and carries stacked buying (mirror at a high)
//   div            delta divergence: an N-column low where net taker flow was buying and the column closed in its
//                  upper half (mirror at a high)
//   cont           stacked imbalance on a close beyond the N-column range: continuation, not reversal
//
// Stop is just past the signal column's extreme.

export const FAMILIES = ['rev_abs', 'rev_abs_stack', 'rev_stack', 'div', 'cont'] as const
export type Family = (typeof FAMILIES)[number]

export type Setup = {
  family: Family
  /** Column length in minutes. */
  span: number
  /** Range the extreme is judged against, in columns. */
  lookback: number
  ratio: number
  factor: number
  /** Net flow needed for the divergence, as a share of the column's volume. */
  delta: number
}

export const keyOf = (s: Setup) => `${s.family}:${s.span}:${s.lookback}:${s.ratio}:${s.factor}:${s.delta}`

export function setupsOf(): Setup[] {
  const out: Setup[] = []
  for (const span of [15, 60])
    for (const lookback of [12, 24]) {
      for (const factor of [3, 5]) out.push({ family: 'rev_abs', span, lookback, ratio: 3, factor, delta: 0 })
      for (const factor of [3, 5]) out.push({ family: 'rev_abs_stack', span, lookback, ratio: 3, factor, delta: 0 })
      for (const ratio of [3, 5]) out.push({ family: 'rev_stack', span, lookback, ratio, factor: 0, delta: 0 })
      for (const delta of [0.1, 0.2]) out.push({ family: 'div', span, lookback, ratio: 0, factor: 0, delta })
      for (const ratio of [3, 5]) out.push({ family: 'cont', span, lookback, ratio, factor: 0, delta: 0 })
    }
  return out
}

export function parseKey(key: string): Setup {
  const [family, span, lookback, ratio, factor, delta] = key.split(':')
  return { family: family as Family, span: +span, lookback: +lookback, ratio: +ratio, factor: +factor, delta: +delta }
}

export function setupSignals(cols: Column[], s: Setup, rowStep: number): Signal[] {
  const span = s.span * 60_000
  const n = cols.length
  const startIndex = new Map(cols.map((c, i) => [c.start, i]))

  // the range before each column: lowest low and highest high of the previous `lookback` columns
  const prevLow = new Array<number>(n).fill(NaN)
  const prevHigh = new Array<number>(n).fill(NaN)
  for (let i = s.lookback; i < n; i++) {
    // a hole in the data inside the range (missing days): no extreme can be judged
    if (cols[i].start - cols[i - s.lookback].start > (s.lookback + 2) * span) continue
    let lo = Infinity
    let hi = -Infinity
    for (let j = i - s.lookback; j < i; j++) {
      lo = Math.min(lo, cols[j].low)
      hi = Math.max(hi, cols[j].high)
    }
    prevLow[i] = lo
    prevHigh[i] = hi
  }

  const stacked = (c: Column): 'buy' | 'sell' | null => {
    let buy = false
    let sell = false
    for (const imb of imbalancesOf(c, 'diagonal', s.ratio).values())
      if (imb.stacked) imb.side === 'buy' ? (buy = true) : (sell = true)
    return buy === sell ? null : buy ? 'buy' : 'sell'
  }
  const stopOf = (c: Column, dir: Dir) => (dir === 'long' ? c.low - rowStep : c.high + rowStep)
  const out: Signal[] = []
  const push = (c: Column, dir: Dir, time: number) => out.push({ time, dir, stop: stopOf(c, dir), column: c.start })

  if (s.family === 'rev_abs' || s.family === 'rev_abs_stack') {
    for (const [start, a] of absorptionsOf(cols, rowStep, s.factor)) {
      const i = startIndex.get(start)!
      const c = cols[i]
      const next = cols[i + 1]
      if (!next || next.start !== start + span || i < s.lookback) continue
      const dir: Dir = a.side === 'bid' ? 'long' : 'short'
      if (dir === 'long' ? !(c.low <= prevLow[i]) : !(c.high >= prevHigh[i])) continue
      if (s.family === 'rev_abs_stack' && stacked(next) !== (dir === 'long' ? 'buy' : 'sell')) continue
      push(c, dir, next.start + span)
    }
    return out.sort((a, b) => a.time - b.time)
  }

  for (let i = s.lookback; i < n; i++) {
    const c = cols[i]
    const time = c.start + span
    if (s.family === 'rev_stack') {
      const st = stacked(c)
      if (st === 'buy' && c.low <= prevLow[i]) push(c, 'long', time)
      else if (st === 'sell' && c.high >= prevHigh[i]) push(c, 'short', time)
    } else if (s.family === 'div') {
      const vol = c.buy + c.sell
      if (!vol) continue
      const delta = (c.buy - c.sell) / vol
      const mid = (c.high + c.low) / 2
      if (c.low <= prevLow[i] && delta >= s.delta && c.close >= mid) push(c, 'long', time)
      else if (c.high >= prevHigh[i] && delta <= -s.delta && c.close <= mid) push(c, 'short', time)
    } else {
      const st = stacked(c)
      if (st === 'buy' && c.close > prevHigh[i]) push(c, 'long', time)
      else if (st === 'sell' && c.close < prevLow[i]) push(c, 'short', time)
    }
  }
  return out
}
