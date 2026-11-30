import { Hono } from 'hono'
import type { Position } from '@crypz/exchanges'
import { loadOpenPositions, loadPortfolio, type OpenPositions, type Portfolio } from '@crypz/exchanges/server'
import { credentialsFor } from '../connections'
import { requireUser } from '../session'

// Exchange history barely moves between page loads; a short per-user cache keeps OKX rate limits out of reach.
const TTL = 30_000
const cache = new Map<string, { at: number; value: Promise<Portfolio> }>()

export const invalidatePortfolio = (userId: string) => {
  cache.delete(userId)
  held.delete(userId)
  openCache.delete(userId)
}

// Closed positions never change once OKX lists them, so what one load found is kept and the next load asks only for
// what is newer (one request instead of paging the whole history). A full reload still happens now and then, and on
// request, in case a row was ever corrected.
const FULL_RELOAD = 60 * 60_000
const held = new Map<string, { fullAt: number; positions: Position[] }>()

/** The user's portfolio through the short cache; `fresh` skips it and reloads the history in full. Shared with the insights route. */
export function portfolioFor(userId: string, fresh = false) {
  const hit = cache.get(userId)
  if (!hit || Date.now() - hit.at > TTL || fresh) {
    const prior = held.get(userId)
    const incremental = !fresh && !!prior && Date.now() - prior.fullAt < FULL_RELOAD
    const value = credentialsFor(userId)
      .then((connections) => loadPortfolio(connections, incremental ? prior.positions : []))
      .then((p) => {
        held.set(userId, { fullAt: incremental ? prior.fullAt : Date.now(), positions: p.positions })
        return p
      })
    cache.set(userId, { at: Date.now(), value })
    value.catch(() => cache.delete(userId))
  }
  return cache.get(userId)!.value
}

// Open positions move with the market, so they get a much shorter cache: just enough that several tabs or a fast
// poll do not each reach OKX.
const OPEN_TTL = 4_000
const openCache = new Map<string, { at: number; value: Promise<OpenPositions> }>()

function openFor(userId: string) {
  const hit = openCache.get(userId)
  if (!hit || Date.now() - hit.at > OPEN_TTL) {
    const value = credentialsFor(userId).then(loadOpenPositions)
    openCache.set(userId, { at: Date.now(), value })
    value.catch(() => openCache.delete(userId))
  }
  return openCache.get(userId)!.value
}

export const portfolio = new Hono()
  .use(requireUser)
  .get('/', async (c) => c.json(await portfolioFor(c.var.user.id, c.req.query('fresh') === '1')))
  .get('/open', async (c) => c.json(await openFor(c.var.user.id)))
