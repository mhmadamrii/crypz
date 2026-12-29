import { expect, test } from 'bun:test'
import type { Candle } from '../../exchanges/src/types'
import { findSetup } from './setup'

/** Candles from closes, each opening at the previous close with a 0.5 wick either side. */
const path = (closes: number[]): Candle[] =>
  closes.map((close, i) => {
    const open = closes[i - 1] ?? close
    return { time: i * 3.6e6, open, high: Math.max(open, close) + 0.5, low: Math.min(open, close) - 0.5, close }
  })

// flat, rally to a swing high (120.5), pull back to the origin (107.5), break out to 130, drift back
const rally = [...Array<number>(12).fill(100), 104, 110, 116, 120, 116, 112, 108, 112, 118, 124, 129.5]
const o = { swing: 3, fresh: 6 }

test('long: zone is the 50-78.6% pullback of the breaking leg', () => {
  const s = findSetup(path(rally), o)!
  expect(s).toMatchObject({ dir: 'long', level: 120.5, invalid: 107.5, target: 130, status: 'waiting', age: 1 })
  expect(s.zone.top).toBeCloseTo(130 - 0.5 * 22.5)
  expect(s.zone.bottom).toBeCloseTo(130 - 0.786 * 22.5)
  expect(findSetup(path([...rally, 124, 117]), o)!.status).toBe('in-zone')
})

test('short is the mirror of long', () => {
  const long = findSetup(path(rally), o)!
  const short = findSetup(path(rally.map((c) => 200 - c)), o)!
  expect(short).toMatchObject({ dir: 'short', level: 79.5, invalid: 92.5, target: 70, status: 'waiting' })
  expect(short.zone.top).toBeCloseTo(200 - long.zone.bottom)
  expect(short.zone.bottom).toBeCloseTo(200 - long.zone.top)
  expect(short.rr).toBeCloseTo(long.rr)
})

test('dropped when stale or closed beyond the origin', () => {
  expect(findSetup(path(rally), { ...o, fresh: 0 })).toBeNull()
  expect(findSetup(path([...rally, 115, 106]), { ...o, fresh: 20 })?.dir).not.toBe('long')
})
