import { QueryClient } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// only the query key is needed from the queries module
vi.mock('./queries', () => ({ portfolioQuery: () => ({ queryKey: ['portfolio'] }) }))

import { clearPortfolioCache, persistPortfolio, restorePortfolio } from './portfolio-cache'

const store = new Map<string, string>()
const fake = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  key: (i: number) => [...store.keys()][i] ?? null,
  get length() {
    return store.size
  },
}
beforeEach(() => {
  store.clear()
  vi.stubGlobal('localStorage', fake)
  clearPortfolioCache()
})

const portfolio = { positions: [], accounts: [], exchanges: [], errors: [], fetchedAt: 1 }

describe('portfolio cache', () => {
  it('keeps each fresh portfolio for the signed-in user', () => {
    const client = new QueryClient()
    persistPortfolio(client, 'u1')
    client.setQueryData(['portfolio'], portfolio)
    expect(JSON.parse(store.get('crypz:portfolio:u1')!).data).toEqual(portfolio)
  })

  it('restores it into a new client, marked old so it is refetched', () => {
    store.set('crypz:portfolio:u1', JSON.stringify({ at: 123, data: portfolio }))
    const client = new QueryClient()
    restorePortfolio(client, 'u1')
    expect(client.getQueryData(['portfolio'])).toEqual(portfolio)
    expect(client.getQueryState(['portfolio'])?.dataUpdatedAt).toBe(123)
  })

  it("never shows another user's portfolio", () => {
    store.set('crypz:portfolio:u1', JSON.stringify({ at: 1, data: portfolio }))
    const client = new QueryClient()
    restorePortfolio(client, 'u2')
    expect(client.getQueryData(['portfolio'])).toBeUndefined()
  })

  it('ignores damaged storage', () => {
    store.set('crypz:portfolio:u1', '{nope')
    const client = new QueryClient()
    expect(() => restorePortfolio(client, 'u1')).not.toThrow()
    expect(client.getQueryData(['portfolio'])).toBeUndefined()
  })

  it('forgets everything on log out', () => {
    store.set('crypz:portfolio:u1', 'x')
    store.set('crypz:portfolio:u2', 'y')
    store.set('other', 'z')
    clearPortfolioCache()
    expect([...store.keys()]).toEqual(['other'])
  })
})
