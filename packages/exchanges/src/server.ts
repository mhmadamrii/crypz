import { binance } from './binance'
import { okx } from './okx'
import type {
  AccountSnapshot,
  Credentials,
  ExchangeAdapter,
  ExchangeId,
  ExchangeStatus,
  OpenPosition,
  Position,
} from './types'

export const adapters: ExchangeAdapter[] = [okx, binance]

export function getAdapter(id: ExchangeId): ExchangeAdapter {
  const a = adapters.find((x) => x.id === id)
  if (!a) throw new Error(`Unknown exchange ${id}`)
  return a
}

export type Portfolio = {
  exchanges: ExchangeStatus[]
  positions: Position[]
  accounts: AccountSnapshot[]
  errors: { exchange: string; message: string }[]
  fetchedAt: number
}

export type OpenPositions = {
  positions: OpenPosition[]
  errors: { exchange: string; message: string }[]
  fetchedAt: number
}

/** What is open now on every connected exchange, biggest margin first; one failing exchange never blanks the others. */
export async function loadOpenPositions(
  connections: { exchange: ExchangeId; credentials: Credentials }[],
): Promise<OpenPositions> {
  const errors: OpenPositions['errors'] = []
  const positions: OpenPosition[] = []
  await Promise.all(
    connections.map(async ({ exchange, credentials }) => {
      const a = getAdapter(exchange)
      try {
        positions.push(...(await a.fetchOpenPositions(credentials)))
      } catch (e) {
        errors.push({ exchange: a.name, message: e instanceof Error ? e.message : String(e) })
      }
    }),
  )
  positions.sort((a, b) => b.margin - a.margin)
  return { positions, errors, fetchedAt: Date.now() }
}

/** New rows first, then what was already held, each id once, newest close first. */
export function mergePositions(fresh: Position[], held: Position[]): Position[] {
  const seen = new Set<string>()
  return [...fresh, ...held]
    .filter((p) => !seen.has(p.id) && seen.add(p.id))
    .sort((a, b) => b.closedAt - a.closedAt)
}

/**
 * Fetch every connected exchange; one failing exchange never blanks the others. */
export async function loadPortfolio(
  connections: { exchange: ExchangeId; credentials: Credentials }[],
  /** Closed positions already held from an earlier load: only what is newer is fetched, and they stand in if a fetch fails. */
  held: Position[] = [],
): Promise<Portfolio> {
  const errors: Portfolio['errors'] = []
  const positions: Position[] = []
  const accounts: AccountSnapshot[] = []

  await Promise.all(
    connections.map(async ({ exchange, credentials }) => {
      const a = getAdapter(exchange)
      const mine = held.filter((p) => p.exchange === exchange)
      const [pos, acc] = await Promise.allSettled([
        a.fetchClosedPositions(credentials, mine.length ? new Set(mine.map((p) => p.id)) : undefined),
        a.fetchAccount(credentials),
      ])
      if (pos.status === 'fulfilled') positions.push(...mergePositions(pos.value, mine))
      else positions.push(...mine)
      if (pos.status === 'rejected') errors.push({ exchange: a.name, message: String(pos.reason?.message ?? pos.reason) })
      if (acc.status === 'fulfilled') accounts.push(acc.value)
      else errors.push({ exchange: a.name, message: String(acc.reason?.message ?? acc.reason) })
    }),
  )

  positions.sort((a, b) => b.closedAt - a.closedAt)
  const connected = new Set(connections.map((c) => c.exchange))
  return {
    exchanges: adapters.map((a) => ({ id: a.id, name: a.name, configured: connected.has(a.id) })),
    positions,
    accounts,
    errors,
    fetchedAt: Date.now(),
  }
}
