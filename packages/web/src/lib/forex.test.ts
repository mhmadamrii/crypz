import { describe, expect, it, vi } from 'vitest'
import { fetchForexCandles, isForex } from '@crypz/exchanges'

const rows = [[1000, '1.05', '1.06', '1.04', '1.055', '12']]
const stub = () => vi.fn(async (_url: string, _init?: RequestInit) => ({ ok: true, json: async () => rows }) as Response)

describe('forex candles', () => {
  it('knows the pairs', () => {
    expect(isForex('EUR-USDT')).toBe(true)
    expect(isForex('BTC-USDT-SWAP')).toBe(false)
  })

  it('maps the symbol and interval and parses rows', async () => {
    const f = stub()
    const out = await fetchForexCandles('EUR-USDT', '4H', undefined, f as unknown as typeof fetch)
    const url = new URL(String(f.mock.calls[0][0]))
    expect(url.searchParams.get('symbol')).toBe('EURUSDT')
    expect(url.searchParams.get('interval')).toBe('4h')
    expect(url.searchParams.get('limit')).toBe('300')
    expect(out).toEqual([{ time: 1000, open: 1.05, high: 1.06, low: 1.04, close: 1.055, volume: 12 }])
  })

  it('pages backwards: 100 bars that opened strictly before `before`', async () => {
    const f = stub()
    await fetchForexCandles('GBP-USDT', '1M', 5000, f as unknown as typeof fetch)
    const q = new URL(String(f.mock.calls[0][0])).searchParams
    expect(q.get('endTime')).toBe('4999')
    expect(q.get('limit')).toBe('100')
    expect(q.get('interval')).toBe('1M')
  })

  it('refuses the bars Binance does not have', async () => {
    await expect(fetchForexCandles('EUR-USDT', '2D')).rejects.toThrow('no 2D')
  })
})
