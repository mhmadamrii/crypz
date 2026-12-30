import { expect, test } from 'bun:test'
import type { Column } from '../../web/src/lib/footprint'
import { candlesOf, cautionOf, featuresOf, findSetups, impulsive, mirrorColumns, ordersOf, TRIGGERS } from './sd'
import { afterStop } from './sim'
import { rng } from './stats'

/** A random walk of one-minute columns with a few footprint rows each, trending in long swings. */
function walk(n: number, seed: number): Column[] {
  const rand = rng(seed)
  let price = 1000
  let drift = 0
  return Array.from({ length: n }, (_, i) => {
    if (i % 600 === 0) drift = (rand() - 0.5) * 0.3
    const open = price
    price += drift + (rand() - 0.5) * 3
    const high = Math.max(open, price) + rand()
    const low = Math.min(open, price) - rand()
    const cells: Column['cells'] = new Map()
    let buy = 0
    let sell = 0
    for (let k = Math.floor(low); k <= Math.floor(high); k++) {
      const cell: [number, number] = [rand() ** 4 * 100, rand() ** 4 * 100]
      cells.set(k, cell)
      buy += cell[0]
      sell += cell[1]
    }
    return { start: i * 60_000, cells, buy, sell, poc: 0, open, high, low, close: price, closed: true }
  })
}

const m1 = walk(250_000, 7)

test('candles aggregate the minutes and drop the unfinished one', () => {
  const c = candlesOf(m1.slice(0, 31), 15)
  expect(c).toHaveLength(2)
  expect(c[1]).toMatchObject({ time: 15 * 60_000, open: m1[15].open, close: m1[29].close })
})

test('mirroring twice is the identity', () => {
  const twice = mirrorColumns(mirrorColumns(m1.slice(0, 50)))
  expect(twice.map((c) => [c.open, c.high, c.low, c.close, c.buy, [...c.cells]])).toEqual(
    m1.slice(0, 50).map((c) => [c.open, c.high, c.low, c.close, c.buy, [...c.cells]]),
  )
})

test('no lookahead: cutting the future off changes no setup, order or feature already made', () => {
  const cut = 180_000
  const past = m1.slice(0, cut)
  const full = findSetups(m1)
  expect(full.filter((s) => s.touch < cut).length).toBeGreaterThan(5)
  expect(findSetups(past)).toEqual(full.filter((s) => s.touch < cut))

  for (const t of TRIGGERS) {
    const seen = ordersOf(m1, full, t, 1).filter((o) => o.order.seen < cut - 200)
    const then = ordersOf(past, findSetups(past), t, 1).filter((o) => o.order.seen < cut - 200)
    expect(then).toEqual(seen)
    for (const { setup, order } of seen.slice(0, 20))
      expect(featuresOf(m1.slice(0, order.seen + 1), setup, order, 1)).toEqual(featuresOf(m1, setup, order, 1))
  }
}, 120_000)

test('after a stop: reports the later target hit and the stop width it needed', () => {
  const bar = (i: number, h: number, l: number) => ({ t: i * 60_000, o: l, h, l, c: h })
  const t = { dir: 'long' as const, entry: 100, stop: 98, target: 106, exitTime: 0 }
  // stopped in minute 0 (its high does not count), dips to 96, then reaches the target in minute 2
  expect(afterStop([bar(0, 107, 98), bar(1, 99, 96), bar(2, 106, 99)], t)).toEqual({ minutes: 2, room: 2 })
  expect(afterStop([bar(0, 107, 98), bar(1, 105, 96)], t)).toBeNull()
})

test('an impulsive break needs a full, wide candle and a second close beyond the level', () => {
  const candle = (open: number, high: number, low: number, close: number) => ({ time: 0, open, high, low, close })
  const quiet = Array.from({ length: 14 }, () => candle(100, 101, 99, 100))
  const broke = (move: ReturnType<typeof candle>, next = candle(103, 104, 102, 103)) =>
    impulsive([...quiet, move, next], 14, 101)

  expect(broke(candle(100, 103.5, 99.8, 103))).toBe(true)
  // mostly wick
  expect(broke(candle(100, 106, 99, 102))).toBe(false)
  // no wider than the candles before it
  expect(broke(candle(100.5, 101.6, 100.4, 101.5))).toBe(false)
  // the next candle falls back under the level
  expect(broke(candle(100, 103.5, 99.8, 103), candle(103, 103, 100, 100.5))).toBe(false)
  // the next candle has not closed yet
  expect(impulsive([...quiet, candle(100, 103.5, 99.8, 103)], 14, 101)).toBe(false)
})

test('no lookahead: impulsive entries and the equal highs/lows beside them', () => {
  const cut = 180_000
  const past = m1.slice(0, cut)
  const full = findSetups(m1)
  const before = cautionOf(past)
  const now = cautionOf(m1)
  let entries = 0
  let flagged = 0
  for (const t of TRIGGERS) {
    for (const impulse of [false, true]) {
      const seen = ordersOf(m1, full, t, 1, impulse).filter((o) => o.order.seen < cut - 200)
      if (impulse) {
        expect(ordersOf(past, findSetups(past), t, 1, true).filter((o) => o.order.seen < cut - 200)).toEqual(seen)
        if ('ltf' in t) entries += seen.length
      }
      for (const { setup, order } of seen) {
        const caution = now(setup, order, setup.target)
        expect(before(setup, order, setup.target)).toEqual(caution)
        flagged += Number(!!(caution.ahead || caution.behind))
      }
    }
  }
  expect(entries).toBeGreaterThan(0)
  expect(flagged).toBeGreaterThan(0)
}, 120_000)

test('equal highs count as ahead only short of the take-profit', () => {
  const full = findSetups(m1)
  const caution = cautionOf(m1)
  let ahead = 0
  for (const { setup, order } of ordersOf(m1, full, TRIGGERS[0], 1)) {
    const near = caution(setup, order, setup.target).ahead
    if (!near) continue
    ahead++
    expect(caution(setup, order, near.price - 0.01).ahead?.price ?? -Infinity).toBeLessThan(near.price)
  }
  expect(ahead).toBeGreaterThan(0)
})
