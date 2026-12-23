import { expect, test } from 'bun:test'
import { pValue, qValues, study } from './event'

const DAY = 86_400_000

test('p-values match the normal table', () => {
  expect(pValue(1.96)).toBeCloseTo(0.05, 2)
  expect(pValue(0)).toBeCloseTo(1, 5)
  expect(pValue(3)).toBeCloseTo(0.0027, 3)
})

test('Benjamini-Hochberg: the q of a lone small p among many nulls is not small', () => {
  const ps = [0.01, ...Array.from({ length: 99 }, (_, i) => 0.05 + i * 0.009)]
  const q = qValues(ps)
  expect(q[0]).toBeCloseTo(1, 0) // 0.01 of 100 tests is what luck gives you
  expect(qValues([0.0001, 0.5, 0.9])[0]).toBeCloseTo(0.0003, 4)
})

test('clustered t: many events in one day count as one observation', () => {
  // 40 events, each day's 10 identical: the evidence is 4 days, not 40 trades
  const rs = [3, -1, 3, -1].flatMap((r, d) => Array.from({ length: 10 }, () => ({ r, t: d * DAY + 1 })))
  const clustered = study(rs, 2 * DAY)
  const spread = study(rs.map((x, i) => ({ r: x.r, t: i * DAY })), 20 * DAY)
  expect(clustered.mean).toBeCloseTo(1)
  expect(clustered.days).toBe(4)
  expect(Math.abs(clustered.t)).toBeLessThan(Math.abs(spread.t))
  expect(clustered.a).toBeCloseTo(1) // first half: days 0 and 1
})
