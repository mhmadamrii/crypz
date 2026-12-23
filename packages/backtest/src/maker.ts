import { firstAtOrAfter, type Bar, type Costs, type Rules, type Trade } from './sim'
import type { Dir, Signal } from './strategy'

// Entering with a limit order instead of crossing the spread. A signal says "go long"; instead of buying at the
// next open we rest a buy below it, `frac` of the way from that open down to the stop (0 = at the open), and wait.
//
// What makes this honest rather than a free discount:
//   - it fills only if price trades THROUGH the limit (`through`, strictly beyond it), because a resting order
//     only has a queue position, not a promise; `touch` (a trade at the price) is the optimistic bound;
//   - it is cancelled if the market runs to the target level without ever filling us, so the trades that went
//     straight away are lost, and the ones that fill are the ones that came back: adverse selection is built in;
//   - the fill minute can stop us out but never reach the target (we do not know which came first);
//   - a stop out or a time exit is a market order (taker fee + slippage); a target is a limit (maker fee, no slip);
//   - risk and target are measured from the limit price, so a better entry is worth more R, and the stop range
//     filter is judged on the market-entry distance so the same signals are admitted as in the market model.

export type MakerCosts = Costs & { maker: number }
export type Entry = {
  /** 0 = rest at the next open, 0.5 = halfway to the stop. */
  frac: number
  fill: 'through' | 'touch'
  /** Cancel the order after this many minutes. */
  wait: number
}

export type MakerResult =
  | { kind: 'trade'; trade: Trade & { refRiskBps: number }; exitIndex: number }
  | { kind: 'unfilled'; until: number }
  | { kind: 'skipped' }

const MINUTE = 60_000
const GAP = 10 * MINUTE

export function runLimit(
  bars: Bar[],
  signalTime: number,
  dir: Dir,
  stop: number | ((open: number) => number),
  rules: Rules,
  costs: MakerCosts,
  entry: Entry,
): MakerResult {
  const i0 = firstAtOrAfter(bars, signalTime)
  const first = bars[i0]
  if (!first || first.t - signalTime > 5 * MINUTE) return { kind: 'skipped' }
  const sign = dir === 'long' ? 1 : -1
  const ref = first.o
  const stopPx = typeof stop === 'function' ? stop(ref) : stop
  const refRisk = sign * (ref - stopPx)
  const refRiskBps = (refRisk / ref) * 1e4
  if (!(refRisk > 0) || refRiskBps < rules.minRisk || refRiskBps > rules.maxRisk) return { kind: 'skipped' }
  const limit = ref - sign * entry.frac * refRisk
  // where a market entry would have had its target: if price gets there first, the trade ran away without us
  const missed = ref + sign * rules.rr * refRisk

  // wait for the fill
  const lastWait = Math.min(i0 + entry.wait - 1, bars.length - 1)
  let jf = -1
  for (let j = i0; j <= lastWait; j++) {
    if (j > i0 && bars[j].t - bars[j - 1].t > GAP) return { kind: 'unfilled', until: j - 1 }
    const b = bars[j]
    const touched = dir === 'long' ? (entry.fill === 'through' ? b.l < limit : b.l <= limit) : entry.fill === 'through' ? b.h > limit : b.h >= limit
    if (touched) {
      jf = j
      break
    }
    if (dir === 'long' ? b.h >= missed : b.l <= missed) return { kind: 'unfilled', until: j }
  }
  if (jf < 0) return { kind: 'unfilled', until: lastWait }

  const risk = sign * (limit - stopPx)
  const target = limit + sign * rules.rr * risk
  const taker = costs.slip
  let exit = NaN
  let reason: Trade['reason'] = 'time'
  let exitAt = jf
  const last = Math.min(jf + rules.hold, bars.length - 1)
  for (let j = jf; j <= last; j++) {
    exitAt = j
    const b = bars[j]
    if (j > jf && b.t - bars[j - 1].t > GAP) {
      exit = bars[j - 1].c * (1 - sign * taker)
      exitAt = j - 1
      break
    }
    if (dir === 'long' ? b.l <= stopPx : b.h >= stopPx) {
      exit = (j === jf ? stopPx : dir === 'long' ? Math.min(stopPx, b.o) : Math.max(stopPx, b.o)) * (1 - sign * taker)
      reason = 'stop'
      break
    }
    // the fill minute cannot reach the target: which came first is unknown
    if (j > jf && (dir === 'long' ? b.h >= target : b.l <= target)) {
      exit = target
      reason = 'target'
      break
    }
    if (j === last) exit = b.c * (1 - sign * taker)
  }
  if (Number.isNaN(exit)) return { kind: 'unfilled', until: lastWait }
  const exitFee = reason === 'target' ? costs.maker : costs.fee
  const r = (sign * (exit - limit) - costs.maker * limit - exitFee * exit) / risk
  return {
    kind: 'trade',
    exitIndex: exitAt,
    trade: {
      time: bars[jf].t,
      dir,
      entry: limit,
      exit,
      exitTime: bars[exitAt].t,
      stop: stopPx,
      target,
      riskBps: (risk / limit) * 1e4,
      refRiskBps,
      reason,
      r,
    },
  }
}

export type MakerRun = { trades: Trade[]; orders: number }

/** Each signal in time order; one order or position at a time. `orders` counts the ones admitted (filled or not). */
export function simulateMaker(signals: Signal[], bars: Bar[], rules: Rules, costs: MakerCosts, entry: Entry): MakerRun {
  const trades: Trade[] = []
  let orders = 0
  let free = 0
  for (const s of signals) {
    if (firstAtOrAfter(bars, s.time) < free) continue
    const res = runLimit(bars, s.time, s.dir, s.stop, rules, costs, entry)
    if (res.kind === 'skipped') continue
    orders++
    if (res.kind === 'unfilled') free = res.until + 1
    else {
      trades.push(res.trade)
      free = res.exitIndex + 1
    }
  }
  return { trades, orders }
}

/**
 * The same mechanics on random orders: random time and direction, the same stop sizes. What a limit entry earns
 * with no signal at all, which is the bar a signal has to clear (a resting order that fills only on pullbacks is
 * not a free lunch or a free loss on its own).
 */
export function makerControl(
  trades: (Trade & { refRiskBps?: number })[],
  bars: Bar[],
  rules: Rules,
  costs: MakerCosts,
  entry: Entry,
  sets: number,
  rand: () => number,
  mean: (xs: number[]) => number,
) {
  if (!trades.length) return { p: 1, controlMean: 0 }
  const observed = mean(trades.map((t) => t.r))
  const means: number[] = []
  for (let s = 0; s < sets; s++) {
    const rs: number[] = []
    for (const t of trades) {
      const i = (rand() * (bars.length - rules.hold - entry.wait - 1)) | 0
      const dir: Dir = rand() < 0.5 ? 'long' : 'short'
      const sign = dir === 'long' ? 1 : -1
      const bps = t.refRiskBps ?? t.riskBps
      const res = runLimit(bars, bars[i].t, dir, (open) => open * (1 - (sign * bps) / 1e4), rules, costs, entry)
      if (res.kind === 'trade') rs.push(res.trade.r)
    }
    means.push(mean(rs))
  }
  return { p: (means.filter((m) => m >= observed).length + 1) / (sets + 1), controlMean: mean(means) }
}
