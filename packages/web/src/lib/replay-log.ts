import { BAR_MS, type Bar, type Candle } from '@crypz/exchanges'
import {
  equityReturn,
  replayReducer,
  sessionStats,
  initialReplay,
  type ExitReason,
  type ReplayAction,
  type ReplayState,
  type Side,
} from './replay'

// The session log: one canonical stream of everything that happened, derived from reducer transitions so the
// engine in replay.ts stays untouched. Events carry exact clock times, never a timeframe. A timeframe only enters
// when the log is exported: it picks which OHLCV rows are shown, and each event lands under the last candle that
// had closed when it happened. Same events whatever the timeframe.

type Bar4 = Pick<Candle, 'time' | 'open' | 'high' | 'low' | 'close'>

type Body =
  | { kind: 'session_start' }
  | {
      kind: 'order_placed'
      side: Side
      price: number
      stop: number | null
      target: number | null
      leverage: number
      riskPct: number | null
    }
  | { kind: 'order_moved'; side: Side; from: number; to: number }
  | { kind: 'order_cancelled'; side: Side; price: number }
  | {
      kind: 'order_filled'
      side: Side
      limit: number
      fill: number
      stop: number | null
      target: number | null
      leverage: number
      liq: number
      /** The bar that touched the limit. */
      candle: Bar4
    }
  | {
      kind: 'market_open'
      side: Side
      fill: number
      stop: number | null
      target: number | null
      leverage: number
      liq: number
      replacedLimit: number | null
    }
  | { kind: 'levels_changed'; on: 'order' | 'position'; stop: [number | null, number | null]; target: [number | null, number | null] }
  | {
      kind: 'position_closed'
      reason: ExitReason
      side: Side
      entry: number
      exit: number
      entryTime: number
      leverage: number
      stop: number | null
      target: number | null
      /** Return on margin, %. */
      roe: number
      /** Return on equity, %. */
      equity: number
      r: number | null
      /** The bar that hit the level; null when closed by hand. */
      candle: Bar4 | null
    }
  | { kind: 'reset' }

export type LogEvent = Body & {
  seq: number
  /** The replay clock (ms) when it happened. */
  at: number
  /** The interval being stepped on; the engine judges a bar's high and low, so it can change the outcome. */
  via: Bar | null
}

export type LoggedAction = ReplayAction & { via: Bar }
export type Logged = { replay: ReplayState; log: LogEvent[] }

export const initLogged = (now: number): Logged => ({
  replay: initialReplay(now),
  log: [{ seq: 0, at: now, via: null, kind: 'session_start' }],
})

const ohlc = (k: Candle): Bar4 => ({ time: k.time, open: k.open, high: k.high, low: k.low, close: k.close })

/** What a transition did, as events (without seq and clock). Pure. */
export function eventsFor(prev: ReplayState, a: ReplayAction, next: ReplayState): Body[] {
  const out: Body[] = []
  const closed = next.trades.length > prev.trades.length ? next.trades[next.trades.length - 1] : null
  const close = (candle: Bar4 | null) => {
    if (!closed) return
    out.push({
      kind: 'position_closed',
      reason: closed.reason,
      side: closed.side,
      entry: closed.entry,
      exit: closed.exit,
      entryTime: closed.entryTime,
      leverage: closed.leverage,
      stop: closed.stop,
      target: closed.target,
      roe: closed.pct,
      equity: equityReturn(closed.pct, closed),
      r: closed.r,
      candle,
    })
  }
  switch (a.type) {
    case 'step': {
      const bar = ohlc(a.candle)
      const p = prev.pending
      if (p && !next.pending && next.position)
        out.push({
          kind: 'order_filled',
          side: p.side,
          limit: p.price,
          fill: next.position.entry,
          stop: next.position.stop,
          target: next.position.target,
          leverage: next.position.leverage,
          liq: next.position.liq,
          candle: bar,
        })
      close(bar)
      break
    }
    case 'open':
      if (next.position && !prev.position)
        out.push({
          kind: 'market_open',
          side: next.position.side,
          fill: next.position.entry,
          stop: next.position.stop,
          target: next.position.target,
          leverage: next.position.leverage,
          liq: next.position.liq,
          replacedLimit: prev.pending?.price ?? null,
        })
      break
    case 'order':
      if (next.pending && !prev.pending)
        out.push({
          kind: 'order_placed',
          side: next.pending.side,
          price: next.pending.price,
          stop: next.pending.stop,
          target: next.pending.target,
          leverage: next.pending.leverage,
          riskPct: next.pending.risk?.pct ?? null,
        })
      break
    case 'move':
      if (prev.pending && next.pending && prev.pending.price !== next.pending.price)
        out.push({ kind: 'order_moved', side: prev.pending.side, from: prev.pending.price, to: next.pending.price })
      break
    case 'cancel':
      if (prev.pending) out.push({ kind: 'order_cancelled', side: prev.pending.side, price: prev.pending.price })
      break
    case 'levels': {
      const before = prev.pending ?? prev.position
      const after = next.pending ?? next.position
      if (before && after && (before.stop !== after.stop || before.target !== after.target))
        out.push({
          kind: 'levels_changed',
          on: prev.pending ? 'order' : 'position',
          stop: [before.stop, after.stop],
          target: [before.target, after.target],
        })
      break
    }
    case 'close':
      close(null)
      break
    case 'reset':
      out.push({ kind: 'reset' })
      break
  }
  return out
}

export function loggedReducer(s: Logged, a: LoggedAction): Logged {
  const replay = replayReducer(s.replay, a)
  const body = eventsFor(s.replay, a, replay)
  if (!body.length) return replay === s.replay ? s : { ...s, replay }
  // a step's events happened as the bar closed (the new clock); everything else happens at the clock as it stood
  const at = a.type === 'step' ? replay.now : s.replay.now
  const log = [...s.log]
  for (const b of body) log.push({ ...b, seq: log.length, at, via: a.via })
  return { replay, log }
}

// ---- export ---------------------------------------------------------------------------------------------------

export type LogMeta = {
  exchange: string
  symbol: string
  /** Replay start (ms). */
  start: number
  /** Optional starting equity; null when the session had none. */
  equity: number | null
  /** The timeframe whose candles are shown. */
  bar: Bar
}

const iso = (ms: number) => new Date(ms).toISOString().slice(0, 16) + 'Z'
const isoS = (ms: number) => new Date(ms).toISOString().replace('.000Z', 'Z')
const n = (v: number | null) => (v === null ? 'none' : String(Number(v.toPrecision(12))))
const sgn = (v: number) => (v >= 0 ? '+' : '') + v.toFixed(2)
const SIDE = (s: Side) => s.toUpperCase()

function describe(e: LogEvent): string {
  switch (e.kind) {
    case 'session_start':
      return 'SESSION_START replay begins; only candles closed by this moment are visible'
    case 'order_placed':
      return `ORDER_PLACED ${SIDE(e.side)} LIMIT price=${n(e.price)} stop=${n(e.stop)} target=${n(e.target)} leverage=${e.leverage}x${e.riskPct !== null ? ` risk=${e.riskPct}%` : ''}`
    case 'order_moved':
      return `ORDER_MOVED ${SIDE(e.side)} LIMIT ${n(e.from)} -> ${n(e.to)}`
    case 'order_cancelled':
      return `ORDER_CANCELLED ${SIDE(e.side)} LIMIT price=${n(e.price)}`
    case 'order_filled':
      return (
        `ORDER_FILLED ${SIDE(e.side)} limit=${n(e.limit)} fill=${n(e.fill)} stop=${n(e.stop)} target=${n(e.target)} ` +
        `leverage=${e.leverage}x liq=${n(e.liq)} touched_by_bar[${e.via}]=${iso(e.candle.time)} ` +
        `O=${n(e.candle.open)} H=${n(e.candle.high)} L=${n(e.candle.low)} C=${n(e.candle.close)}` +
        (e.fill !== e.limit ? ' (gapped through the limit: filled at the open)' : '')
      )
    case 'market_open':
      return (
        `MARKET_OPEN ${SIDE(e.side)} fill=${n(e.fill)} stop=${n(e.stop)} target=${n(e.target)} leverage=${e.leverage}x liq=${n(e.liq)}` +
        (e.replacedLimit !== null ? ` (replaced waiting limit at ${n(e.replacedLimit)})` : '')
      )
    case 'levels_changed':
      return `LEVELS_CHANGED on_${e.on} stop ${n(e.stop[0])} -> ${n(e.stop[1])}, target ${n(e.target[0])} -> ${n(e.target[1])}`
    case 'position_closed': {
      const why =
        e.reason === 'stop'
          ? 'STOP_HIT'
          : e.reason === 'target'
            ? 'TARGET_HIT'
            : e.reason === 'liquidated'
              ? 'LIQUIDATED'
              : 'CLOSED_MANUALLY'
      return (
        `${why} ${SIDE(e.side)} entry=${n(e.entry)} exit=${n(e.exit)} roe=${sgn(e.roe)}% equity=${sgn(e.equity)}% ` +
        `r=${e.r === null ? 'n/a' : sgn(e.r)} held_since=${isoS(e.entryTime)}` +
        (e.candle
          ? ` hit_by_bar[${e.via}]=${iso(e.candle.time)} O=${n(e.candle.open)} H=${n(e.candle.high)} L=${n(e.candle.low)} C=${n(e.candle.close)}`
          : '')
      )
    }
    case 'reset':
      return 'RESET open position and all trades dropped; the clock stays'
  }
}

/**
 * The log as plain text for another reader (a person or an AI). `candles` are `meta.bar` candles that had closed by
 * `now`. Each event is listed under the last candle that had closed at its moment, so the same log reads the same on
 * every timeframe; events after the last closed candle go under "open bar".
 */
export function formatLog(log: LogEvent[], candles: Candle[], meta: LogMeta, now: number): string {
  const ms = BAR_MS[meta.bar]
  const shown = candles.filter((k) => k.time + ms > meta.start && k.time + ms <= now)
  // which candle an event is listed under: the one containing the instant just before it
  const slot = (at: number) => Math.floor((at - 1) / ms) * ms
  const byBar = new Map<number, LogEvent[]>()
  const tail: LogEvent[] = []
  const first = shown[0]?.time ?? 0
  const lastClosed = shown.at(-1)?.time ?? -Infinity
  for (const e of log) {
    // before the first shown candle (a coarser frame than the one the session began on) joins that candle
    const t = Math.max(slot(e.at), first)
    if (t > lastClosed) tail.push(e)
    else byBar.set(t, [...(byBar.get(t) ?? []), e])
  }
  const line = (e: LogEvent) => `  > ${isoS(e.at)} ${describe(e)}`
  const trades = log.filter((e): e is LogEvent & { kind: 'position_closed' } => e.kind === 'position_closed')
  const stats = sessionStats(
    trades.map((t, i) => ({
      id: i + 1,
      side: t.side,
      entry: t.entry,
      entryTime: t.entryTime,
      stop: t.stop,
      target: t.target,
      leverage: t.leverage,
      liq: 0,
      exit: t.exit,
      exitTime: t.at,
      reason: t.reason,
      pct: t.roe,
      r: t.r,
    })),
  )

  const out: string[] = [
    '# CRYPZ REPLAY LOG v1',
    `exchange: ${meta.exchange}`,
    `instrument: ${meta.symbol}`,
    `timeframe_shown: ${meta.bar}`,
    `session_start_utc: ${isoS(meta.start)}`,
    `replay_clock_utc: ${isoS(now)}`,
    `starting_equity: ${meta.equity === null ? 'not set' : meta.equity}`,
    '',
    '## How to read this',
    '- Times are UTC. A candle row is OHLC for a candle that had closed by the replay clock; volume is not recorded.',
    '- Each ">" line is an event, listed under the last candle that had closed when it happened.',
    '- The event stream is identical on every timeframe; only the candle rows change with timeframe_shown.',
    '- Fill rules: a limit fills on the first bar whose range touches it (a gap through it fills at the open); the',
    '  filling bar is not also checked against stop and target. A bar that spans both stop and target counts as the',
    '  stop (the worse case). A stop gapped through fills at the open. Liquidation costs the whole margin.',
    '- roe = return on margin; equity = return on equity (margin share applied); r = result in multiples of the initial stop distance.',
    '- `via`/`bar[...]` names the interval the user was stepping on when the engine judged that bar.',
    '',
    `## Candles (${meta.bar}) and events`,
  ]
  for (const k of shown) {
    out.push(`${iso(k.time)} O=${n(k.open)} H=${n(k.high)} L=${n(k.low)} C=${n(k.close)}`)
    for (const e of byBar.get(k.time) ?? []) out.push(line(e))
  }
  if (tail.length) {
    out.push(`-- open bar (${meta.bar}), not closed yet --`)
    for (const e of tail) out.push(line(e))
  }
  out.push('', '## Summary')
  out.push(`trades: ${stats.count}`)
  if (stats.count) {
    out.push(`win_rate: ${((stats.winRate ?? 0) * 100).toFixed(1)}%`)
    out.push(`net_equity_return_sum: ${sgn(stats.net)}%`)
    if (stats.avgR !== null) out.push(`avg_r: ${sgn(stats.avgR)}`)
  }
  return out.join('\n') + '\n'
}
