import type { Minute } from '../../web/src/lib/footprint'
import type { Dir, Signal } from './strategy'

// Fills a signal on one-minute candles. Conservative on purpose:
//   - entry is the open of the first minute at or after the signal, with slippage against us;
//   - the entry minute's own high and low count, so a stop inside it is hit;
//   - a minute that touches both stop and target is a loss (the stop is taken first);
//   - a stop that gaps through fills at the open, not at the stop price;
//   - fees are charged both sides at the taker rate; a target is a limit order so it pays no slippage;
//   - one position at a time.
// Results are in R: 1R is the distance from entry to the stop, so a loss is about -1 before costs.

export type Bar = { t: number; o: number; h: number; l: number; c: number }
/** Fractions of price, per side: 0.0005 is 5 bps. */
export type Costs = { fee: number; slip: number }
export type Rules = {
  /** Target distance in multiples of the stop distance. */
  rr: number
  /** Close at market after this many minutes. */
  hold: number
  /** Skip a trade whose stop is nearer or farther than this, in bps of price. */
  minRisk: number
  maxRisk: number
}

export type Trade = {
  time: number
  dir: Dir
  entry: number
  exit: number
  exitTime: number
  stop: number
  target: number
  /** Stop distance as bps of entry. */
  riskBps: number
  reason: 'stop' | 'target' | 'time'
  /** Result in R after fees and slippage. */
  r: number
}

export const barsOf = (minutes: Map<number, Minute>): Bar[] =>
  [...minutes]
    .sort((a, b) => a[0] - b[0])
    .map(([t, m]) => ({ t, o: m.open, h: m.high, l: m.low, c: m.close }))

/** Index of the first bar at or after `time`. */
export function firstAtOrAfter(bars: Bar[], time: number) {
  let lo = 0
  let hi = bars.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (bars[mid].t < time) lo = mid + 1
    else hi = mid
  }
  return lo
}

const MINUTE = 60_000
/** A silence this long inside a trade is a hole in the data; close at the last price seen before it. */
const GAP = 10 * MINUTE

/**
 * One trade from `signalTime`, or null when it cannot be taken (no bar soon after, the stop is on the wrong side
 * of the entry, or the stop distance is outside the allowed range).
 */
export function runOne(
  bars: Bar[],
  signalTime: number,
  dir: Dir,
  stop: number | ((entryOpen: number) => number),
  rules: Rules,
  costs: Costs,
): (Trade & { exitIndex: number }) | null {
  const i0 = firstAtOrAfter(bars, signalTime)
  const first = bars[i0]
  if (!first || first.t - signalTime > 5 * MINUTE) return null
  const sign = dir === 'long' ? 1 : -1
  const entry = first.o * (1 + sign * costs.slip)
  const stopPx = typeof stop === 'function' ? stop(first.o) : stop
  const risk = sign * (entry - stopPx)
  if (!(risk > 0)) return null
  const riskBps = (risk / entry) * 1e4
  if (riskBps < rules.minRisk || riskBps > rules.maxRisk) return null
  const target = entry + sign * rules.rr * risk

  let exit = NaN
  let reason: Trade['reason'] = 'time'
  let exitAt = i0
  const last = Math.min(i0 + rules.hold - 1, bars.length - 1)
  for (let j = i0; j <= last; j++) {
    exitAt = j
    const b = bars[j]
    if (j > i0 && b.t - bars[j - 1].t > GAP) {
      exit = bars[j - 1].c * (1 - sign * costs.slip)
      exitAt = j - 1
      break
    }
    const stopped = dir === 'long' ? b.l <= stopPx : b.h >= stopPx
    if (stopped) {
      // a gap through the stop fills at the open
      const fill = dir === 'long' ? Math.min(stopPx, b.o) : Math.max(stopPx, b.o)
      exit = fill * (1 - sign * costs.slip)
      reason = 'stop'
      break
    }
    if (dir === 'long' ? b.h >= target : b.l <= target) {
      exit = target
      reason = 'target'
      break
    }
    if (j === last) exit = b.c * (1 - sign * costs.slip)
  }
  if (Number.isNaN(exit)) return null
  const r = (sign * (exit - entry) - costs.fee * (entry + exit)) / risk
  return { time: first.t, dir, entry, exit, exitTime: bars[exitAt].t, stop: stopPx, target, riskBps, reason, r, exitIndex: exitAt }
}

/** Takes each signal in time order, skipping any that arrive while a trade is open. */
export function simulate(signals: Signal[], bars: Bar[], rules: Rules, costs: Costs): Trade[] {
  const trades: Trade[] = []
  let free = 0
  for (const s of signals) {
    const t = runOne(bars, s.time, s.dir, s.stop, rules, costs)
    if (!t) continue
    const i0 = firstAtOrAfter(bars, s.time)
    if (i0 < free) continue
    const { exitIndex, ...trade } = t
    trades.push(trade)
    free = exitIndex + 1
  }
  return trades
}

/**
 * After a stop: did price still reach the target within a day, and how wide would the stop have had to be to get
 * there (in multiples of the one used)? Null when it never got there. The stop minute itself cannot count as
 * reaching the target: which came first is unknown.
 */
export function afterStop(bars: Bar[], t: Pick<Trade, 'dir' | 'entry' | 'stop' | 'target' | 'exitTime'>) {
  const sign = t.dir === 'long' ? 1 : -1
  const risk = sign * (t.entry - t.stop)
  const i0 = firstAtOrAfter(bars, t.exitTime)
  let worst = 0
  for (let i = i0; i < bars.length && bars[i].t - t.exitTime <= 24 * 60 * MINUTE; i++) {
    const b = bars[i]
    if (i > i0 && b.t - bars[i - 1].t > GAP) break
    worst = Math.max(worst, (sign * (t.entry - (sign > 0 ? b.l : b.h))) / risk)
    if (i > i0 && (sign > 0 ? b.h >= t.target : b.l <= t.target))
      return { minutes: (b.t - t.exitTime) / MINUTE, room: worst }
  }
  return null
}
