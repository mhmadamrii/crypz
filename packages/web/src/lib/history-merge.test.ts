import { describe, expect, it } from 'vitest'
import type { Position } from '@crypz/exchanges'
import { mergePositions } from '@crypz/exchanges/server'

const pos = (id: string, closedAt: number): Position => ({
  id,
  exchange: 'okx',
  symbol: 'BTC-USDT-SWAP',
  base: 'BTC',
  side: 'long',
  leverage: 10,
  marginMode: 'isolated',
  entryPrice: 1,
  exitPrice: 1,
  size: 1,
  pnl: 0,
  fee: 0,
  funding: 0,
  realizedPnl: 0,
  pnlRatio: 0,
  openedAt: 0,
  closedAt,
  tradeUrl: '',
})

describe('mergePositions', () => {
  it('puts new rows ahead of the held ones, newest close first', () => {
    const out = mergePositions([pos('c', 30), pos('b', 20)], [pos('b', 20), pos('a', 10)])
    expect(out.map((p) => p.id)).toEqual(['c', 'b', 'a'])
  })

  it('counts a row held and fetched again once, taking the fetched one', () => {
    const fetched = { ...pos('b', 20), realizedPnl: 5 }
    const out = mergePositions([fetched], [pos('b', 20)])
    expect(out).toHaveLength(1)
    expect(out[0].realizedPnl).toBe(5)
  })

  it('keeps everything held when nothing new arrived', () => {
    expect(mergePositions([], [pos('a', 10)]).map((p) => p.id)).toEqual(['a'])
  })
})
