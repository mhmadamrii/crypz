import { expect, test } from 'bun:test'
import type { Minute } from '../../web/src/lib/footprint'
import { runOne, simulate, type Bar, type Costs, type Rules } from './sim'
import { buildColumns, signalsOf, type SignalParams } from './strategy'
import { bootstrapMean, rng, summarize, wilson } from './stats'

const M = 60_000
const free: Costs = { fee: 0, slip: 0 }
const rules: Rules = { rr: 2, hold: 10, minRisk: 0, maxRisk: 1e6 }
const bar = (i: number, o: number, h: number, l: number, c: number): Bar => ({ t: i * M, o, h, l, c })

test('long reaches its target: +rr R', () => {
  const bars = [bar(0, 100, 100.5, 99.8, 100), bar(1, 100, 103, 99.9, 102)]
  const t = runOne(bars, 0, 'long', 99, rules, free)!
  expect(t.reason).toBe('target')
  expect(t.r).toBeCloseTo(2)
})

test('a minute touching stop and target is a loss', () => {
  const bars = [bar(0, 100, 103, 98.5, 100)]
  const t = runOne(bars, 0, 'long', 99, rules, free)!
  expect(t.reason).toBe('stop')
  expect(t.r).toBeCloseTo(-1)
})

test('short mirrors long, and a gap through the stop fills at the open', () => {
  const bars = [bar(0, 100, 100.2, 99.9, 100), bar(1, 102, 102.5, 101.5, 102)]
  const t = runOne(bars, 0, 'short', 101, rules, free)!
  expect(t.reason).toBe('stop')
  expect(t.exit).toBe(102)
  expect(t.r).toBeCloseTo(-2)
})

test('time exit closes at the last close', () => {
  const bars = Array.from({ length: 20 }, (_, i) => bar(i, 100, 100.4, 99.7, 100.2))
  const t = runOne(bars, 0, 'long', 99, { ...rules, hold: 5 }, free)!
  expect(t.reason).toBe('time')
  expect(t.exitTime).toBe(4 * M)
  expect(t.r).toBeCloseTo(0.2)
})

test('costs eat R: fee both sides and slippage against us', () => {
  const bars = [bar(0, 100, 103, 99.9, 102)]
  const t = runOne(bars, 0, 'long', 99, rules, { fee: 0.0005, slip: 0.0001 })!
  expect(t.entry).toBeCloseTo(100.01)
  expect(t.r).toBeLessThan(2)
  expect(t.r).toBeCloseTo((t.exit - t.entry - 0.0005 * (t.entry + t.exit)) / (t.entry - 99))
})

test('a stop on the wrong side, or outside the risk range, is not taken', () => {
  const bars = [bar(0, 100, 101, 99, 100)]
  expect(runOne(bars, 0, 'long', 101, rules, free)).toBeNull()
  expect(runOne(bars, 0, 'long', 99, { ...rules, maxRisk: 50 }, free)).toBeNull()
})

test('signals during an open trade are skipped', () => {
  const bars = Array.from({ length: 30 }, (_, i) => bar(i, 100, 100.4, 99.7, 100.2))
  const sig = (m: number) => ({ time: m * M, dir: 'long' as const, stop: 99, column: 0 })
  const trades = simulate([sig(0), sig(2), sig(12)], bars, { ...rules, hold: 10 }, free)
  expect(trades.map((t) => t.time / M)).toEqual([0, 12])
})

test('stats: wilson stays inside 0..1 and bootstrap brackets the mean', () => {
  const [lo, hi] = wilson(6, 10)
  expect(lo).toBeGreaterThan(0.26)
  expect(hi).toBeLessThan(0.89)
  const rs = [2, -1, -1, 2, -1, 2, -1, -1, 2, -1]
  const [a, b] = bootstrapMean(rs, rng(1))
  expect(a).toBeLessThan(0.2)
  expect(b).toBeGreaterThan(0.2)
  const s = summarize(rs, rng(1))
  expect(s.totalR).toBeCloseTo(2)
  expect(s.maxDD).toBeCloseTo(2)
})

// a column with buyers stacked on three rows (each ten times the selling just below it)
const stackedMinute = (open: number): Minute => ({
  levels: new Map([
    ['100', [1, 1]],
    ['101', [10, 1]],
    ['102', [10, 1]],
    ['103', [10, 1]],
    ['104', [1, 1]],
  ]),
  open,
  high: 104,
  low: 100,
  close: 104,
  first: open,
  last: open + 59_999,
})

const params: SignalParams = { span: 5 * M, rowStep: 1, ratio: 3, factor: 3, confirm: 'next' }

test('stacked buying gives a long at the end of its column, stop under the low', () => {
  const minutes = new Map<number, Minute>([
    [0, stackedMinute(0)],
    [5 * M, stackedMinute(5 * M)],
    [10 * M, stackedMinute(10 * M)],
  ])
  const cols = buildColumns(minutes, params)
  expect(cols).toHaveLength(2) // the last column is unfinished and dropped
  const s = signalsOf(cols, 'stacked', params)
  expect(s.map((x) => [x.time / M, x.dir, x.stop])).toEqual([
    [5, 'long', 99],
    [10, 'long', 99],
  ])
  // no absorption in these columns, so the combo is empty
  expect(signalsOf(cols, 'combo', params)).toEqual([])
})
