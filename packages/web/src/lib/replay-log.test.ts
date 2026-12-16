import { describe, expect, it } from 'vitest'
import type { Candle } from '@crypz/exchanges'
import { formatLog, initLogged, loggedReducer, type Logged, type LoggedAction, type LogMeta } from './replay-log'

const H = 36e5
const T0 = Date.UTC(2025, 0, 1)
const k = (i: number, o: number, h: number, l: number, c: number): Candle => ({ time: T0 + i * H, open: o, high: h, low: l, close: c })

const run = (s: Logged, ...as: LoggedAction[]) => as.reduce(loggedReducer, s)
const step = (c: Candle): LoggedAction => ({ type: 'step', candle: c, closesAt: c.time + H, via: '1H' })

describe('replay log', () => {
  it('starts with a session_start event', () => {
    expect(initLogged(T0).log.map((e) => e.kind)).toEqual(['session_start'])
  })

  it('logs a limit order, its fill and the stop-out in order', () => {
    const s = run(
      initLogged(T0 + H),
      { type: 'order', side: 'long', price: 95, stop: 90, target: 110, leverage: 10, via: '1H' },
      step(k(1, 100, 101, 99, 100)), // not touched
      step(k(2, 100, 100, 94, 96)), // fills at 95
      step(k(3, 96, 97, 89, 90)), // stops out
    )
    expect(s.log.map((e) => e.kind)).toEqual(['session_start', 'order_placed', 'order_filled', 'position_closed'])
    const [, , fill, out] = s.log
    expect(fill).toMatchObject({ kind: 'order_filled', limit: 95, fill: 95, at: T0 + 3 * H })
    expect(out).toMatchObject({ kind: 'position_closed', reason: 'stop', exit: 90, at: T0 + 4 * H })
  })

  it('logs nothing for a step that changes nothing, and for a move to the same price', () => {
    const s = run(initLogged(T0 + H), step(k(1, 1, 2, 1, 2)), { type: 'move', price: 5, via: '1H' })
    expect(s.log).toHaveLength(1)
  })

  it('logs cancel, market open, level edits and a manual close', () => {
    const s = run(
      initLogged(T0 + H),
      { type: 'order', side: 'short', price: 105, stop: 110, target: null, leverage: 5, via: '1H' },
      { type: 'cancel', via: '1H' },
      { type: 'open', side: 'long', candle: k(0, 100, 101, 99, 100), stop: 95, target: null, leverage: 5, via: '1H' },
      { type: 'levels', stop: 96, target: 120, via: '1H' },
      { type: 'close', candle: k(0, 100, 101, 99, 103), via: '1H' },
    )
    expect(s.log.map((e) => e.kind)).toEqual([
      'session_start',
      'order_placed',
      'order_cancelled',
      'market_open',
      'levels_changed',
      'position_closed',
    ])
    expect(s.log.at(-1)).toMatchObject({ reason: 'manual', exit: 103, candle: null })
  })

  describe('export', () => {
    const meta = (bar: LogMeta['bar']): LogMeta => ({ exchange: 'okx', symbol: 'BTC-USDT-SWAP', start: T0, equity: 1000, bar })
    const s = run(
      initLogged(T0 + H),
      { type: 'order', side: 'long', price: 95, stop: 90, target: 110, leverage: 10, via: '1H' },
      step(k(1, 100, 101, 99, 100)),
      step(k(2, 100, 100, 94, 96)),
      step(k(3, 96, 120, 95, 118)),
    )
    const hourly = [k(0, 100, 101, 99, 100), k(1, 100, 101, 99, 100), k(2, 100, 100, 94, 96), k(3, 96, 120, 95, 118)]

    it('lists each event under the candle that had just closed', () => {
      const txt = formatLog(s.log, hourly, meta('1H'), T0 + 4 * H)
      const lines = txt.split('\n')
      const at = (needle: string) => lines.findIndex((l) => l.includes(needle))
      expect(at('ORDER_FILLED')).toBe(at('2025-01-01T02:00Z O=') + 1)
      expect(at('TARGET_HIT')).toBe(at('2025-01-01T03:00Z O=') + 1)
      expect(txt).toContain('trades: 1')
    })

    it('keeps the same events on a coarser timeframe', () => {
      const four = [{ time: T0, open: 100, high: 120, low: 94, close: 118 }]
      const a = formatLog(s.log, hourly, meta('1H'), T0 + 4 * H)
      const b = formatLog(s.log, four, meta('4H'), T0 + 4 * H)
      const events = (t: string) => t.split('\n').filter((l) => l.trimStart().startsWith('>'))
      expect(events(b)).toEqual(events(a))
      expect(b).toContain('timeframe_shown: 4H')
    })

    it('puts events after the last closed candle under the open bar', () => {
      const txt = formatLog(s.log, hourly.slice(0, 2), meta('1H'), T0 + 4 * H)
      expect(txt).toContain('-- open bar (1H), not closed yet --')
    })
  })
})
