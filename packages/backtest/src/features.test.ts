import { expect, test } from 'bun:test'
import { columnsOf, type Minute } from '../../web/src/lib/footprint'
import { rng } from './stats'
import { setupSignals, setupsOf } from './features'

// A random walk with random footprints, enough to make every setup fire now and then.
function synthetic(minutesCount: number) {
  const rand = rng(7)
  const minutes = new Map<number, Minute>()
  let price = 1000
  for (let i = 0; i < minutesCount; i++) {
    const open = price
    price += (rand() - 0.5) * 6
    const lo = Math.min(open, price) - rand() * 2
    const hi = Math.max(open, price) + rand() * 2
    const levels = new Map<string, [number, number]>()
    for (let p = Math.floor(lo); p <= Math.ceil(hi); p++) {
      // lopsided sizes so imbalances and absorption appear
      const heavy = rand() < 0.3 ? 8 : 1
      levels.set(String(p), [rand() < 0.5 ? rand() * heavy * 5 : rand(), rand() < 0.5 ? rand() * heavy * 5 : rand()])
    }
    minutes.set(i * 60_000, { levels, open, high: hi, low: lo, close: price, first: i * 60_000, last: i * 60_000 + 59_999 })
  }
  return minutes
}

test('no setup reads columns after the moment its signal is stamped', () => {
  const minutes = synthetic(60 * 24 * 12)
  let fired = 0
  for (const span of [15, 60]) {
    const cols = columnsOf(minutes, span * 60_000, 1, Infinity)
    for (const setup of setupsOf().filter((s) => s.span === span)) {
      const full = setupSignals(cols, setup, 1)
      fired += full.length
      for (const cutAt of [cols.length >> 1, (cols.length * 3) >> 2]) {
        const cut = cols[cutAt].start
        const seen = setupSignals(cols.slice(0, cutAt), setup, 1)
        const upTo = full.filter((s) => s.time <= cut)
        expect(seen.map((s) => [s.time, s.dir, s.stop])).toEqual(upTo.map((s) => [s.time, s.dir, s.stop]))
      }
    }
  }
  // the test means nothing if nothing ever fired
  expect(fired).toBeGreaterThan(50)
})
