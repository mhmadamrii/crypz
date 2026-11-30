import type { QueryClient } from '@tanstack/react-query'
import { portfolioQuery } from './queries'

// The last portfolio, kept in this browser per signed-in user, so a return visit paints from it at once while the
// fresh one loads. It is scoped by user id and removed on log out: the history is private, and another account on
// the same browser must never see it. Browser storage can be blocked or full; every use of it is optional.

const key = (userId: string) => `crypz:portfolio:${userId}`
const KEY_PREFIX = 'crypz:portfolio:'

type Stored = { at: number; data: unknown }

/** Put the stored portfolio into the query cache, marked as old so it is refetched straight away. */
export function restorePortfolio(client: QueryClient, userId: string) {
  const queryKey = portfolioQuery().queryKey
  if (client.getQueryData(queryKey)) return
  try {
    const raw = localStorage.getItem(key(userId))
    if (!raw) return
    const stored = JSON.parse(raw) as Stored
    if (typeof stored.at !== 'number' || !stored.data) return
    client.setQueryData(queryKey, stored.data as never, { updatedAt: stored.at })
  } catch {
    // unreadable or blocked: start without it
  }
}

let watching: string | null = null

/** Write every fresh portfolio the cache receives, for this user. Safe to call on every navigation. */
export function persistPortfolio(client: QueryClient, userId: string) {
  if (watching === userId) return
  watching = userId
  const queryKey = portfolioQuery().queryKey
  client.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success') return
    const q = event.query
    if (q.queryKey.length !== queryKey.length || q.queryKey[0] !== queryKey[0] || q.queryKey.length !== 1) return
    try {
      localStorage.setItem(
        key(userId),
        JSON.stringify({ at: q.state.dataUpdatedAt, data: q.state.data } satisfies Stored),
      )
    } catch {
      // full or blocked: the next visit just loads from the network
    }
  })
}

/** Forget every stored portfolio (log out). */
export function clearPortfolioCache() {
  watching = null
  try {
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))
    for (const k of keys) if (k?.startsWith(KEY_PREFIX)) localStorage.removeItem(k)
  } catch {
    // nothing to clear
  }
}
