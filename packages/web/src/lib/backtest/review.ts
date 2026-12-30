// The trades `pnpm --filter @crypz/backtest sd` writes to sd-trades.json, and how the /backtest page reads them.

type Pool = { price: number; start: number }

export type ReviewTrade = {
  dir: 'long' | 'short'
  time: number
  entry: number
  stop: number
  target: number
  exitTime: number
  reason: 'stop' | 'target' | 'time'
  /** Result in R after fees and slippage, and before them. */
  r: number
  gross: number
  riskBps: number
  zoneTop: number
  zoneBottom: number
  since: number
  touched: number
  decided: number
  level: number | null
  levelTime: number | null
  /** Equal highs on a long (equal lows on a short) still resting between the entry and the target. */
  ahead: Pool | null
  /** Equal lows on a long (equal highs on a short) still resting beyond the entry, near the stop. */
  behind: Pool | null
  /** Stopped trades only: when price still reached the target within a day, and the stop width that needed. */
  after: { minutes: number; room: number } | null
}

export type ReviewData = {
  symbol: string
  from: string
  to: string
  triggers: { key: string; confirm: Confirm; trades: ReviewTrade[] }[]
}

/** The owner's own method first; the rest are the comparisons the backtest ran. */
export const TRIGGER_LABELS: Record<string, string> = {
  'retest 1m s3': '1m CHoCH + retest (my method)',
  'choch 1m s3': '1m CHoCH, market',
  'choch 3m s3': '3m CHoCH, market',
  touch: 'Limit at zone, no confirmation',
}

/** How the change of character was confirmed; a limit at the zone has none. */
export const CONFIRMS = ['any', 'impulse'] as const
export type Confirm = (typeof CONFIRMS)[number]
export const CONFIRM_LABELS: Record<Confirm, string> = { any: 'Any close', impulse: 'Impulsive' }

/** The equal highs and lows to be careful of. They tag trades; they never make one. */
export const CAUTIONS = ['all', 'ahead', 'behind', 'clear'] as const
export type Caution = (typeof CAUTIONS)[number]
export const CAUTION_LABELS: Record<Caution, string> = { all: 'All', ahead: 'Ahead', behind: 'At stop', clear: 'Clear' }
export const flagged = (t: ReviewTrade, caution: Caution) =>
  caution === 'all' || (caution === 'clear' ? !t.ahead && !t.behind : !!t[caution])

export const SHOWS = ['all', 'target', 'stop', 'early'] as const
export type Show = (typeof SHOWS)[number]
export const SHOW_LABELS: Record<Show, string> = { all: 'All', target: 'TP', stop: 'SL', early: 'SL → TP' }

export const matches = (t: ReviewTrade, show: Show) =>
  show === 'all' || (show === 'early' ? t.after !== null : t.reason === show)

export const REVIEW_BARS = ['1m', '5m', '15m', '1H'] as const
export type ReviewBar = (typeof REVIEW_BARS)[number]
export const CANDLE_COUNTS = [100, 200, 400, 800, 1500] as const

/** `count` candles with the entry about a third in, so most of the window is what happened next. */
export function windowOf(time: number, barMs: number, count: number) {
  const from = time - (time % barMs) - Math.floor(count * 0.35) * barMs
  return { from, to: from + (count - 1) * barMs }
}
