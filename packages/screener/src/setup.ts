import type { Candle } from '../../exchanges/src/types'
import { atr, findGaps } from '../../web/src/lib/indicators/fvg'
import { findZones } from '../../web/src/lib/indicators/order-blocks'
import { marketStructure } from '../../web/src/lib/indicators/structure'

// A fresh break of structure and where to buy (or sell) the pullback. The leg that broke structure runs from its
// origin (the last extreme before the breaking close) to the furthest price since; the retracement area is the
// 50% to 78.6% pullback of that leg, and unfilled fair value gaps and live order blocks inside the leg that overlap
// it are listed as confluence. Swings, breaks, gaps and zones are the chart's own indicators, so what is reported
// here is what the chart draws.

export type Area = { top: number; bottom: number }

export type Setup = {
  dir: 'long' | 'short'
  type: 'BOS' | 'CHoCH'
  /** The swing price that was broken; often retested. */
  level: number
  brokeAt: number
  /** Closed candles since the breaking one (0 = the last closed candle broke it). */
  age: number
  /** waiting: price has not come back yet. in-zone: it is there now. deep: past 78.6%, origin still holds. */
  status: 'waiting' | 'in-zone' | 'deep'
  /** The zone was already visited once since the leg's extreme. */
  tapped: boolean
  price: number
  zone: Area
  golden: number
  /** A close beyond this voids the setup. */
  invalid: number
  /** The leg's extreme: the first target. */
  target: number
  /** Reward over risk from the 61.8% price, stop a quarter ATR beyond the origin. */
  rr: number
  /** ATRs from the current price to the near edge of the zone (0 inside or past it). */
  distance: number
  gaps: Area[]
  blocks: Area[]
}

export type Options = {
  swing: number
  /** Only breaks at most this many closed candles old. */
  fresh: number
}

/** Flips prices top to bottom, so a short is the same arithmetic as a long. */
const mirror = (candles: Candle[]): Candle[] =>
  candles.map((c) => ({ ...c, open: -c.open, high: -c.low, low: -c.high, close: -c.close }))

/** `candles` must all be closed, oldest first. */
export function findSetup(candles: Candle[], o: Options): Setup | null {
  const last = marketStructure(candles, o.swing).breaks.at(-1)
  if (!last || candles.length - 1 - last.index > o.fresh) return null

  const short = last.dir === 'down'
  const up = short ? mirror(candles) : candles
  const sign = short ? -1 : 1
  const price = up[up.length - 1].close
  const range = atr(up)[up.length - 1]

  let origin = last.from.index
  for (let i = origin; i <= last.index; i++) if (up[i].low < up[origin].low) origin = i
  let end = origin
  for (let i = origin; i < up.length; i++) if (up[i].high > up[end].high) end = i

  const low = up[origin].low
  const high = up[end].high
  const size = high - low
  if (!(size > 0) || !(range > 0)) return null
  // a close beyond the origin since the leg started means the move has been given back
  if (up.slice(origin + 1).some((c) => c.close < low)) return null

  const top = high - 0.5 * size
  const bottom = high - 0.786 * size
  const golden = high - 0.618 * size
  const overlaps = (a: Area) => a.bottom <= top && a.top >= bottom
  const gaps = findGaps(up)
    .filter((g) => g.side === 'bull' && g.filledAt === null && g.start >= up[origin].time)
    .map((g) => ({ top: g.openTop, bottom: g.openBottom }))
    .filter(overlaps)
  const blocks = findZones(up, { strength: 1.5, imbalance: false, withTrend: false, swing: o.swing })
    .filter((z) => z.side === 'demand' && z.spentAt === null && z.start >= up[origin].time)
    .filter(overlaps)

  // back to real prices; a mirrored area swaps its edges
  const area = (a: Area): Area => (short ? { top: -a.bottom, bottom: -a.top } : { top: a.top, bottom: a.bottom })

  return {
    dir: short ? 'short' : 'long',
    type: last.type,
    level: last.from.price,
    brokeAt: last.time,
    age: candles.length - 1 - last.index,
    status: price > top ? 'waiting' : price >= bottom ? 'in-zone' : 'deep',
    tapped: up.slice(end + 1).some((c) => c.low <= top),
    price: sign * price,
    zone: area({ top, bottom }),
    golden: sign * golden,
    invalid: sign * low,
    target: sign * high,
    rr: (high - golden) / (golden - low + 0.25 * range),
    distance: Math.max(0, price - top) / range,
    gaps: gaps.map(area),
    blocks: blocks.map(area),
  }
}
