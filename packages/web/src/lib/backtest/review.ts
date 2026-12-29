// The trades `pnpm --filter @crypz/backtest sd` writes to sd-trades.json, and how the /backtest page reads them.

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
  /** Stopped trades only: when price still reached the target within a day, and the stop width that needed. */
  after: { minutes: number; room: number } | null
}

export type ReviewData = {
  symbol: string
  from: string
  to: string
  triggers: { key: string; trades: ReviewTrade[] }[]
}

/** The owner's own method first; the rest are the comparisons the backtest ran. */
export const TRIGGER_LABELS: Record<string, string> = {
  'retest 1m s3': '1m CHoCH + retest (my method)',
  'retest 3m s2': '3m CHoCH + retest',
  'choch 1m s2': '1m CHoCH, swing 2',
  'choch 1m s3': '1m CHoCH, swing 3',
  'choch 1m s5': '1m CHoCH, swing 5',
  'choch 3m s2': '3m CHoCH, swing 2',
  'choch 3m s3': '3m CHoCH, swing 3',
  touch: 'Limit at zone, no confirmation',
  burst: 'Volume burst',
  absorb: 'Footprint absorption',
}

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
