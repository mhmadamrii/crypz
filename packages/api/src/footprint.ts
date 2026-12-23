import { db } from '@crypz/db'
import { buildDay, NotFound, type FootprintBar } from './okx-trades'

export type { FootprintBar }

// Footprint history for replay: taker buy and sell size per price row per minute, folded from OKX's daily trade
// files and cached in Postgres one day at a time. Nothing is downloaded until someone asks for a day; past trades
// never change, so a built day is kept for good.
//
// OKX publishes one zip per instrument per day at a CDN path its data-download page links to (undocumented, so it
// may move). A day there is a UTC+8 day, 16:00 to 16:00 UTC, and appears around 23:30 UTC the same date. Each row
// is one trade with the taker's side and the size in contracts, the unit the live trades feed uses too. Files
// before 2021-11 list every trade twice, once per side, so they cannot tell buyers from sellers and are refused.

export const FIRST_DAY = '2021-11-01'
const UTC8 = 8 * 3_600_000

/** The OKX day (UTC+8 calendar date) a moment falls in. */
export const okxDay = (ms: number) => new Date(ms + UTC8).toISOString().slice(0, 10)

/** When OKX's file for `day` should be up: the day ends at 16:00 UTC and the file follows by about 7.5 hours. */
export const publishedBy = (day: string) => Date.parse(`${day}T23:59:00Z`)

// ---- the build queue ----------------------------------------------------------------------------------------
// One build at a time: a day is a 5–15 MB download and a few seconds of parsing, and the api shares its box with
// the database. The queue lives in this process; a row left pending by a restart is picked up again the next time
// someone asks for it.

const EXCHANGE = 'okx'
const queue: { symbol: string; day: string }[] = []
const queued = new Set<string>()
let running = false

const keyOf = (symbol: string, day: string) => `${symbol}|${day}`

function enqueue(symbol: string, day: string) {
  const key = keyOf(symbol, day)
  if (queued.has(key)) return
  queued.add(key)
  queue.push({ symbol, day })
  void pump()
}

async function pump() {
  if (running) return
  running = true
  while (queue.length) {
    const { symbol, day } = queue.shift()!
    const where = { exchange_symbol_day: { exchange: EXCHANGE, symbol, day } }
    try {
      const built = await buildDay(symbol, day)
      await db().footprintDay.update({ where, data: { status: 'ready', error: null, ...built } })
    } catch (err) {
      const message = err instanceof NotFound ? err.message : `Could not build this day: ${(err as Error).message}`
      console.error(`[footprint] ${symbol} ${day}:`, (err as Error).message)
      await db()
        .footprintDay.update({ where, data: { status: 'failed', error: message } })
        .catch(() => {})
    } finally {
      queued.delete(keyOf(symbol, day))
    }
  }
  running = false
}

export type FootprintDayResult =
  | { status: 'ready'; day: string; step: number; bars: FootprintBar[] }
  | { status: 'pending'; day: string }
  | { status: 'unpublished'; day: string; at: number }
  | { status: 'failed'; day: string; error: string }
  /** Never built, and not built now: the caller only peeked. */
  | { status: 'missing'; day: string }

/**
 * A day's footprint if it is built; otherwise starts building it and says so. `peek` only reads: a day nobody has
 * built comes back `missing` and nothing is downloaded, so a client can ask freely and build only on consent.
 * `retry` rebuilds a failed day. A day OKX has not published yet is never stored, so it is tried again once due.
 */
export async function footprintDay(
  symbol: string,
  day: string,
  { retry = false, peek = false } = {},
): Promise<FootprintDayResult> {
  const at = publishedBy(day)
  if (Date.now() < at) return { status: 'unpublished', day, at }
  const where = { exchange_symbol_day: { exchange: EXCHANGE, symbol, day } }
  const row = await db().footprintDay.findUnique({ where })
  if (row?.status === 'ready') return { status: 'ready', day, step: row.step!, bars: row.bars as FootprintBar[] }
  if (row?.status === 'failed' && !retry) return { status: 'failed', day, error: row.error ?? 'Could not build.' }
  if (!row && peek) return { status: 'missing', day }
  if (!row) {
    // two requests for the same new day race here; the loser's insert is skipped and it just waits on the winner
    await db().footprintDay.createMany({
      data: [{ exchange: EXCHANGE, symbol, day, status: 'pending' }],
      skipDuplicates: true,
    })
  } else if (row.status === 'failed') {
    await db().footprintDay.update({ where, data: { status: 'pending', error: null } })
  }
  enqueue(symbol, day)
  return { status: 'pending', day }
}
