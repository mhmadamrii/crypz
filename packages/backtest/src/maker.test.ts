import { expect, test } from 'bun:test'
import { runLimit, type Entry, type MakerCosts } from './maker'
import type { Bar, Rules } from './sim'

const M = 60_000
const bar = (i: number, o: number, h: number, l: number, c: number): Bar => ({ t: i * M, o, h, l, c })
const free: MakerCosts = { fee: 0, slip: 0, maker: 0 }
const rules: Rules = { rr: 2, hold: 10, minRisk: 0, maxRisk: 1e6 }
// long from open 100, stop 98: limit halfway is 99
const half: Entry = { frac: 0.5, fill: 'through', wait: 5 }

test('fills only when price trades through the limit; target is measured from the limit', () => {
  const bars = [bar(0, 100, 100.2, 99.5, 99.6), bar(1, 99.6, 99.8, 98.9, 99.2), bar(2, 99.2, 102, 99.1, 101.8)]
  const res = runLimit(bars, 0, 'long', 98, rules, free, half)
  if (res.kind !== 'trade') throw new Error(res.kind)
  expect(res.trade.entry).toBe(99)
  expect(res.trade.time).toBe(1 * M)
  expect(res.trade.target).toBe(101) // 99 + 2 * 1
  expect(res.trade.reason).toBe('target')
  expect(res.trade.r).toBeCloseTo(2)
})

test('a touch is not a fill under `through`, but is under `touch`', () => {
  const bars = [bar(0, 100, 100.2, 99, 99.5), bar(1, 99.5, 100, 99.2, 99.8)]
  expect(runLimit(bars, 0, 'long', 98, rules, free, half).kind).toBe('unfilled')
  expect(runLimit(bars, 0, 'long', 98, rules, free, { ...half, fill: 'touch' }).kind).toBe('trade')
})

test('price running to the target level without filling us cancels the order', () => {
  const bars = [bar(0, 100, 100.5, 99.5, 100.4), bar(1, 100.4, 104.5, 100.3, 104), bar(2, 104, 104, 98.5, 99)]
  const res = runLimit(bars, 0, 'long', 98, rules, free, half)
  expect(res).toEqual({ kind: 'unfilled', until: 1 })
})

test('the fill minute can stop us out but cannot reach the target', () => {
  const stopped = [bar(0, 100, 100.5, 97.9, 98.2)]
  const s = runLimit(stopped, 0, 'long', 98, rules, free, half)
  if (s.kind !== 'trade') throw new Error(s.kind)
  expect(s.trade.reason).toBe('stop')
  expect(s.trade.r).toBeCloseTo(-1)
  // fills and rips through the target in the same minute: not counted as a win
  const rip = [bar(0, 100, 103, 98.9, 102.5), bar(1, 100.5, 100.8, 100.2, 100.4)]
  const r = runLimit(rip, 0, 'long', 98, { ...rules, hold: 1 }, free, half)
  if (r.kind !== 'trade') throw new Error(r.kind)
  expect(r.trade.reason).toBe('time')
})

test('fees: maker on entry and target, taker plus slippage on a stop', () => {
  const costs: MakerCosts = { fee: 0.0005, slip: 0.0001, maker: 0.0002 }
  const win = [bar(0, 100, 100.2, 98.9, 99.2), bar(1, 99.2, 101.5, 99.1, 101.2)]
  const w = runLimit(win, 0, 'long', 98, rules, costs, half)
  if (w.kind !== 'trade') throw new Error(w.kind)
  expect(w.trade.r).toBeCloseTo((101 - 99 - 0.0002 * 99 - 0.0002 * 101) / 1)
  const loss = [bar(0, 100, 100.2, 98.9, 99.2), bar(1, 99.2, 99.3, 97.5, 98)]
  const l = runLimit(loss, 0, 'long', 98, rules, costs, half)
  if (l.kind !== 'trade') throw new Error(l.kind)
  const exit = 98 * (1 - 0.0001)
  expect(l.trade.r).toBeCloseTo((exit - 99 - 0.0002 * 99 - 0.0005 * exit) / 1)
})

test('short mirrors long', () => {
  const bars = [bar(0, 100, 100.4, 99.8, 100.2), bar(1, 100.2, 101.1, 100.1, 100.5), bar(2, 100.5, 100.6, 98.5, 98.8)]
  const res = runLimit(bars, 0, 'short', 102, rules, free, half)
  if (res.kind !== 'trade') throw new Error(res.kind)
  expect(res.trade.entry).toBe(101)
  expect(res.trade.target).toBe(99)
  expect(res.trade.reason).toBe('target')
})
