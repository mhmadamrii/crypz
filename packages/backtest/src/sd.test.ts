import { expect, test } from 'bun:test'
import type { Column } from '../../web/src/lib/footprint'
import { candlesOf, featuresOf, findSetups, mirrorColumns, ordersOf, TRIGGERS } from './sd'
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
