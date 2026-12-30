import { useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  LoaderCircle,
  Minus,
  Pause,
  RotateCcw,
  Play,
  Shuffle,
  StepForward,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react'
import { BAR_MS, type Bar, type ExchangeId } from '@crypz/exchanges'
import { DrawingToolbar } from '@/components/drawings/toolbar'
import { IndicatorMenu } from '@/components/indicators/menu'
import { useFootprintHistory } from '@/components/indicators/use-footprint-history'
import { InstrumentSelect } from '@/components/trade/instrument-select'
import { IntervalBar, useIntervalHotkeys } from '@/components/trade/interval-bar'
import { zoneLabel } from '@/components/trade/chart-kit'
import { ExportLog } from '@/components/trade/export-log'
import { ReplayChart } from '@/components/trade/replay-chart'
import { ThemeToggle } from '@/components/theme-toggle'
import { Button } from '@/components/ui/button'
import { DateTimePicker } from '@/components/ui/date-picker'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { mergeCandles } from '@/lib/candles'
import { DESKTOP } from '@/lib/desktop'
import { DEFAULT_BAR, DEFAULT_SYMBOL, MARKET_EXCHANGE } from '@/lib/market'
import { useIndicators } from '@/lib/indicators/store'
import { DEFAULT_REPLAY_HISTORY, replayCandlesQuery, replayFineQuery } from '@/lib/queries'
import {
  DEFAULT_LEVERAGE,
  equityReturn,
  fineBar,
  formingCandle,
  LEVERAGES,
  levelError,
  liqPrice,
  riskWeight,
  roe,
  sessionStats,
  targetFor,
  type ReplayAction,
  type Side,
} from '@/lib/replay'
import { initLogged, loggedReducer } from '@/lib/replay-log'
import { RiskSection, sizeByRisk } from '@/components/trade/risk-section'
import {
  LOCAL_MINUTE,
  fmtDuration,
  fmtNum,
  fmtPct,
  fmtPrice,
  fmtSigned,
  fmtWhen,
  startOfDay,
  toLocalInput,
  tone,
} from '@/lib/format'
import { cn } from '@/lib/utils'

export type Search = { symbol?: string; bar?: Bar; from?: string; equity?: string; lev?: string; hist?: string }

const SPEEDS = [1, 2, 5, 10] // bars per second
const DAY = 864e5
const MIN_HISTORY = 100
const MAX_HISTORY = 5000

/**
 * The replay screen. It knows nothing of routing: the search state, the instrument list and the exit control come
 * in as props, so the web route and the desktop app can both host it.
 */
export function ReplayPage({
  search,
  set,
  symbols,
  exit,
}: {
  search: Search
  set: (patch: Search) => void
  symbols: string[]
  /** Leaves the replay: a link on the web, absent on desktop. */
  exit: (args: { symbol: string; bar: Bar }) => ReactNode
}) {
  // lives above the keyed session so a new interval or start date keeps the panel as you left it
  const [panel, setPanel] = useState(true)
  useIntervalHotkeys((b) => set({ bar: b }))

  const symbol = search.symbol ?? symbols[0] ?? DEFAULT_SYMBOL
  const bar = search.bar ?? DEFAULT_BAR
  const fromInput = search.from ?? toLocalInput(startOfDay(Date.now() - 30 * DAY))
  const from = new Date(fromInput).getTime()
  const exchange = MARKET_EXCHANGE
  const historyBars = Number(search.hist ?? DEFAULT_REPLAY_HISTORY)
  const onHistoryBars = (n: number) => {
    const clamped = Math.min(MAX_HISTORY, Math.max(MIN_HISTORY, n))
    set({ hist: clamped === DEFAULT_REPLAY_HISTORY ? undefined : String(clamped) })
  }
  // the field shows exactly what was typed; only once typing pauses does it clamp and refetch, so a value like
  // 500 isn't stomped back to the 100 minimum after its first keystroke. The pending commit reads the typed text
  // from a ref, not component state: a plain closure over `histText` would still see whatever it was when that
  // particular keystroke's timer was scheduled, not what was typed after, since React hasn't re-rendered yet.
  const [histText, setHistText] = useState(String(historyBars))
  const histTextRef = useRef(histText)
  const histTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const histEditing = useRef(false)
  if (!histEditing.current && histText !== String(historyBars)) setHistText(String(historyBars))
  useEffect(
    () => () => {
      if (histTimer.current) clearTimeout(histTimer.current)
    },
    [],
  )
  const commitHistory = () => {
    histEditing.current = false
    if (histTimer.current) clearTimeout(histTimer.current)
    const text = histTextRef.current
    const n = Number(text)
    if (text.trim() && Number.isFinite(n)) onHistoryBars(n)
    else setHistText(String(historyBars))
  }
  const onHistoryInput = (v: string) => {
    histEditing.current = true
    histTextRef.current = v
    setHistText(v)
    if (histTimer.current) clearTimeout(histTimer.current)
    histTimer.current = setTimeout(commitHistory, 600)
  }

  const shuffle = () => {
    // anywhere from two years back to two weeks ago, on the hour
    const span = 730 * DAY - 14 * DAY
    const ms = Date.now() - 14 * DAY - Math.random() * span
    set({ from: toLocalInput(Math.floor(ms / 36e5) * 36e5) })
  }

  return (
    <div className="flex h-svh flex-col overflow-hidden">
      <div className="flex h-12 shrink-0 items-center gap-1.5 border-b border-border px-2 sm:gap-3 sm:px-4">
        <span className="hidden label sm:inline">Replay</span>
        <InstrumentSelect value={symbol} onChange={(v) => set({ symbol: v })} className="w-28 sm:w-48" />
        <IntervalBar value={bar} onChange={(v) => set({ bar: v })} className="hidden md:flex" />
        <label className="flex items-center gap-2">
          <span className="hidden label lg:inline">Start</span>
          <DateTimePicker
            id="replay-start"
            value={fromInput}
            max={toLocalInput(Date.now())}
            onChange={(v) => LOCAL_MINUTE.test(v) && set({ from: v })}
            className="h-8 w-36 px-2 text-xs sm:w-[12.75rem] sm:px-3"
            aria-label="Replay start"
            title={`Replay start, in your time zone (${zoneLabel()})`}
          />
        </label>
        <Button variant="outline" size="sm" onClick={shuffle} title="Random start date">
          <Shuffle />
          <span className="hidden xl:inline">Random</span>
        </Button>
        <label className="hidden items-center gap-2 lg:flex">
          <span className="hidden label xl:inline">Candles</span>
          <Input
            type="number"
            inputMode="numeric"
            min={MIN_HISTORY}
            max={MAX_HISTORY}
            step={100}
            value={histText}
            onChange={(e) => onHistoryInput(e.target.value)}
            onBlur={commitHistory}
            onKeyDown={(e) => e.key === 'Enter' && commitHistory()}
            className="h-8 w-20 px-2 num text-xs"
            aria-label="Candles of history loaded before the session start"
            title="How many candles load before the session start"
          />
        </label>
        <IndicatorMenu barMs={BAR_MS[bar]} footprint={!DESKTOP} className="hidden md:inline-flex" />
        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <span className="hidden sm:contents">
            <ThemeToggle />
          </span>
          {exit({ symbol, bar })}
        </div>
      </div>

      {/* a new instrument or start date is a fresh session; a new interval keeps the clock and your trades */}
      <ReplaySession
        key={`${exchange}:${symbol}:${from}`}
        exchange={exchange}
        symbol={symbol}
        bar={bar}
        from={from}
        onBar={(b) => set({ bar: b })}
        historyBars={historyBars}
        equity={search.equity ?? ''}
        onEquity={(v) => set({ equity: v || undefined })}
        leverage={Number(search.lev ?? DEFAULT_LEVERAGE)}
        onLeverage={(n) => set({ lev: n === DEFAULT_LEVERAGE ? undefined : String(n) })}
        panel={panel}
        onPanel={setPanel}
      />
    </div>
  )
}

/** One timeframe's closed candles from the session start, up to the clock; null while `frame` is null or loading. */
function useFrame(exchange: ExchangeId, symbol: string, from: number, now: number, frame: Bar | null) {
  const query = useInfiniteQuery({
    ...replayCandlesQuery(exchange, symbol, frame ?? DEFAULT_BAR, from),
    enabled: !!frame,
  })
  const data = useMemo(() => {
    if (!frame || !query.data || query.isPlaceholderData) return null
    const ms = BAR_MS[frame]
    const all = mergeCandles(query.data.pages)
    // closed bars only: a forming bar would let what reads it change inside the bar
    const closed = all.filter((k, i) => (all[i + 1]?.time ?? k.time + ms) <= now)
    const loadedTo = all.at(-1)?.time ?? 0
    // caught up once the last loaded bar reaches the clock (or there is nothing more to load)
    return { bar: frame, candles: closed, loadedTo, caught: loadedTo + ms > now || !query.hasNextPage }
  }, [frame, query.data, query.isPlaceholderData, query.hasNextPage, now])
  // Page ahead of the clock. An effect because each page that lands can still leave the clock ahead of the data
  // (a long step on a short frame), so the fetch has to re-run until it catches up.
  const behind = !!data && query.hasNextPage && data.loadedTo - now < 10 * BAR_MS[data.bar]
  const { fetchNextPage, isFetchingNextPage } = query
  useEffect(() => {
    if (behind && !isFetchingNextPage) void fetchNextPage()
  }, [behind, isFetchingNextPage, fetchNextPage])
  return data
}

function ReplaySession({
  exchange,
  symbol,
  bar,
  from,
  onBar,
  historyBars,
  equity,
  onEquity,
  leverage,
  onLeverage,
  panel,
  onPanel,
}: {
  exchange: ExchangeId
  symbol: string
  bar: Bar
  from: number
  onBar: (bar: Bar) => void
  /** Candles of history to load before the session start. */
  historyBars: number
  /** Optional starting equity (raw field text); every trade puts the whole balance up as margin. */
  equity: string
  onEquity: (v: string) => void
  /** Leverage for the next order; an open position keeps the leverage it was opened with. */
  leverage: number
  onLeverage: (n: number) => void
  /** Ticket + log column shown, or folded to a rail. */
  panel: boolean
  onPanel: (open: boolean) => void
}) {
  // The clock, position and trades outlive interval switches; only the candle window follows the interval.
  const [{ replay: state, log }, dispatch] = useReducer(loggedReducer, from + BAR_MS[bar], initLogged)
  // every action is logged with the interval it happened on
  const act = (a: ReplayAction) => dispatch({ ...a, via: bar })
  // Each interval loads its window around where the clock stood when you switched to it.
  const [view, setView] = useState({ bar, anchor: state.now })
  if (view.bar !== bar) setView({ bar, anchor: state.now })
  const q = useInfiniteQuery(replayCandlesQuery(exchange, symbol, bar, view.anchor - BAR_MS[bar], historyBars))
  // First load and interval switches show a spinner over the (blurred) chart; stepping and orders wait for it.
  const loading = q.isPending || q.isPlaceholderData
  const candles = useMemo(() => mergeCandles(q.data?.pages ?? []), [q.data])
  // A candle closes when the next one opens (or one bar length later at the edge of what is loaded).
  const closesAt = (i: number) => candles[i + 1]?.time ?? candles[i].time + BAR_MS[bar]
  // The last candle that has fully closed by the clock. A higher interval's forming candle stays hidden: its
  // high and low would leak the future.
  const cursor = useMemo(() => {
    let i = -1
    while (i + 1 < candles.length && (candles[i + 2]?.time ?? candles[i + 1].time + BAR_MS[bar]) <= state.now) i++
    return i
  }, [candles, state.now, bar])
  // the bar the clock sits inside, when it has opened but not closed (higher timeframes between steps)
  const formingBar =
    cursor >= 0 && candles[cursor + 1] && candles[cursor + 1].time < state.now ? candles[cursor + 1] : null
  const fine = formingBar ? fineBar(bar, formingBar.time, state.now) : null
  const fq = useQuery({
    ...replayFineQuery(exchange, symbol, fine ?? bar, formingBar?.time ?? 0, state.now),
    enabled: !!fine,
  })
  const partial = useMemo(
    () => (formingBar && fine && fq.data ? formingCandle(fq.data, BAR_MS[fine], formingBar.time, state.now) : null),
    [formingBar, fine, fq.data, state.now],
  )
  const revealed = useMemo(() => {
    const closed = cursor < 0 ? [] : candles.slice(0, cursor + 1)
    return partial ? [...closed, partial] : closed
  }, [candles, cursor, partial])
  // A higher timeframe, loaded from the session start and paged ahead of the clock, only while the bias indicator
  // reads it.
  const indicatorState = useIndicators()
  const biasFrame = indicatorState.bias.higher
  const higher = useFrame(
    exchange,
    symbol,
    from,
    state.now,
    indicatorState.bias.on && BAR_MS[biasFrame] > BAR_MS[bar] ? biasFrame : null,
  )

  // Footprint from OKX trade history, per OKX day while the indicator is on; days nobody built wait for consent.
  const footprint = useFootprintHistory(exchange, symbol, bar, state.now, revealed)

  // the last price: the forming candle's when there is one, so every timeframe trades at the same price
  const current = cursor < 0 ? undefined : (partial ?? candles[cursor])
  const ended = !candles[cursor + 1] && !q.hasNextPage && q.isSuccess

  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(10)
  const [stop, setStop] = useState('')
  const [target, setTarget] = useState('')
  const [error, setError] = useState<string | null>(null)
  // risk per trade: when on, the size comes from the risk and the stop, and the target from the reward multiple
  const [riskOn, setRiskOn] = useState(false)
  const [riskOpen, setRiskOpen] = useState(false)
  const [riskPct, setRiskPct] = useState(1)
  const [rrText, setRrText] = useState('2')

  // a closed trade clears the ticket (adjusting state while rendering, not in an effect)
  const [settled, setSettled] = useState(0)
  if (settled !== state.trades.length) {
    setSettled(state.trades.length)
    setStop('')
    setTarget('')
  }

  const num = (v: string) => (v.trim() && Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null)

  const advance = () => {
    if (loading) return
    const next = candles[cursor + 1]
    const more = q.hasNextPage && !q.isFetchingNextPage
    if (!next) {
      if (more) void q.fetchNextPage()
      else if (!q.hasNextPage) setPlaying(false)
      return
    }
    act({ type: 'step', candle: next, closesAt: closesAt(cursor + 1) })
    if (candles.length - cursor < 60 && more) void q.fetchNextPage()
  }

  const open = (side: Side) => {
    // wait for the forming candle, so the fill is the same last price every timeframe shows
    if (loading || (fine && fq.isPending) || !current || state.position || state.pending) return
    const s = num(stop)
    let t = num(target)
    let weight: number | undefined
    let risk: { pct: number; rr: number } | null = null
    if (riskOn) {
      const rr = Number(rrText)
      if (s === null) return setError('Set a stop to size by risk.')
      if (!(rr > 0)) return setError('Enter a reward multiple above 0.')
      t = targetFor(side, current.close, s, rr)
      weight = riskWeight(riskPct, current.close, s, leverage)
      risk = { pct: riskPct, rr }
    }
    const err = levelError(side, current.close, s, t)
    setError(err)
    // a limit order, resting at the last price until it is dragged to where you want to be filled
    if (!err) act({ type: 'order', side, price: current.close, stop: s, target: t, leverage, weight, risk })
  }

  /** Skip the wait: fill the waiting order now, at the last price. */
  const fillNow = () => {
    const w = state.pending
    if (w && current)
      act({
        type: 'open',
        side: w.side,
        candle: current,
        stop: w.stop,
        target: w.target,
        leverage: w.leverage,
        weight: w.weight,
      })
  }

  // closing is also cancelling an order that has not filled
  const close = () => {
    if (state.pending) {
      act({ type: 'cancel' })
      setStop('')
      setTarget('')
    } else if (current) act({ type: 'close', candle: current })
  }

  const editLevel = (which: 'stop' | 'target', v: string) => {
    // a risk-sized order's target is the stop and the reward multiple, not an input
    if (which === 'target' && (state.pending?.risk || (riskOn && !state.position))) return
    if (which === 'stop') setStop(v)
    else setTarget(v)
    const o = state.position ?? state.pending
    if (!o || !current) return
    const s = which === 'stop' ? num(v) : o.stop
    const t = which === 'target' ? num(v) : o.target
    // levels are judged against the price the order opens at: the entry, or a waiting order's limit price
    const err = levelError(o.side, state.position ? current.close : state.pending!.price, s, t)
    setError(err)
    if (!err) act({ type: 'levels', stop: s, target: t })
  }

  /** The waiting order's price was dragged. */
  const moveOrder = (price: number) => act({ type: 'move', price })

  // The timer and key handlers outlive renders; they call whatever the latest render defined.
  const live = useRef({ advance, open, close, toggle: () => {} })
  live.current = { advance, open, close, toggle: () => setPlaying((p) => !p && !ended) }

  // Autoplay: one bar per tick.
  useEffect(() => {
    if (!playing) return
    const id = setInterval(() => live.current.advance(), 1000 / speed)
    return () => clearInterval(id)
  }, [playing, speed])

  // Keyboard: Space play/pause, → next bar, B long, S short, X close. Typing in a field never triggers them.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const el = e.target as HTMLElement
      if (el.closest('input, textarea, select, [role="combobox"], [role="listbox"]')) return
      const k = e.key.toLowerCase()
      if (k === ' ') live.current.toggle()
      else if (k === 'arrowright') live.current.advance()
      else if (k === 'b') live.current.open('long')
      else if (k === 's') live.current.open('short')
      else if (k === 'x') live.current.close()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const stats = sessionStats(state.trades)
  const p = state.position
  const w = state.pending
  // % of equity: a risk-sized position only had part of the balance as margin
  const openPct = p && current ? equityReturn(roe(p, current.close), p) : 0
  const openR =
    p && current && p.stop !== null
      ? ((p.side === 'long' ? 1 : -1) * (current.close - p.entry)) / Math.abs(p.entry - p.stop)
      : null

  // Compounding: the whole balance is the margin, so each trade moves it by its return on margin.
  const start = num(equity)
  const balances = state.trades.reduce<number[]>(
    (acc, t) => [...acc, acc[acc.length - 1] * (1 + equityReturn(t.pct, t) / 100)],
    [start ?? 0],
  )
  const closedBalance = balances[balances.length - 1]

  // Risk section: a preview from the stop typed in the ticket, or the figures a waiting order was placed with.
  const rrNum = Number(rrText)
  const stopNum = num(stop)
  const base = symbol.split('-')[0]
  const previewSide: Side | null =
    current && stopNum !== null && stopNum !== current.close ? (stopNum < current.close ? 'long' : 'short') : null
  const sizing =
    w?.risk && w.stop !== null
      ? sizeByRisk({
          side: w.side,
          entry: w.price,
          stop: w.stop,
          leverage: w.leverage,
          pct: w.risk.pct,
          rr: w.risk.rr,
          equity: start ? closedBalance : null,
        })
      : !w && riskOn && current && previewSide && stopNum !== null && rrNum > 0
        ? sizeByRisk({
            side: previewSide,
            entry: current.close,
            stop: stopNum,
            leverage,
            pct: riskPct,
            rr: rrNum,
            equity: start ? closedBalance : null,
          })
        : null
  const riskHint = !riskOn
    ? 'Off: the whole equity is margin. Turn on to size from the risk and the stop.'
    : stopNum === null
      ? 'Enter a stop to see the size.'
      : !(rrNum > 0)
        ? 'Enter a reward multiple above 0.'
        : !start
          ? 'Enter equity to see the size in coins.'
          : null
  // what the stop / target fields show: the order's own levels when they moved away from what was typed
  const shown = (typed: string, level: number | null | undefined) =>
    level != null && level !== num(typed) ? String(level) : typed
  const balance = closedBalance * (1 + openPct / 100)
  const growth = start ? (balance / start - 1) * 100 : 0
  const Trend = growth > 0 ? TrendingUp : growth < 0 ? TrendingDown : Minus

  const blocker = loading
    ? null
    : q.isError
      ? `Could not load candles: ${q.error.message}`
      : cursor < 0 && q.isSuccess
        ? 'No candles before this start date. Pick a later one.'
        : null

  return (
    <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,1fr)_auto] lg:grid-rows-1">
      <section className="flex min-h-0 flex-col">
        <div className="flex min-h-0 flex-1">
          <DrawingToolbar symbol={symbol} className="shrink-0 border-r border-border" />
          <div className="relative min-h-0 flex-1">
            <ReplayChart
              intraday={BAR_MS[bar] < BAR_MS['1D']}
              barMs={BAR_MS[bar]}
              symbol={symbol}
              barLabel={bar}
              higher={higher}
              footprint={footprint.data}
              candles={revealed}
              position={p}
              pending={w}
              trades={state.trades}
              onLevel={(which, price) => (which === 'entry' ? moveOrder(price) : editLevel(which, String(price)))}
              className="absolute inset-0"
            />
            {loading && (
              <div
                role="status"
                className="absolute inset-0 z-20 grid place-items-center bg-background/30 backdrop-blur-[3px]"
              >
                <LoaderCircle className="size-5 text-muted-foreground motion-safe:animate-spin" strokeWidth={1.5} />
                <span className="sr-only">Loading candles</span>
              </div>
            )}
            {blocker && (
              <div className="absolute inset-0 z-20 grid place-items-center bg-background/80 p-6 text-center text-sm text-muted-foreground">
                {blocker}
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-t border-border px-3 py-2 sm:px-4">
          <div className="flex items-center gap-1">
            <Button
              size="sm"
              onClick={() => live.current.toggle()}
              disabled={!current || ended}
              aria-label={playing ? 'Pause' : 'Play'}
              className="w-20"
            >
              {playing ? <Pause /> : <Play />}
              {playing ? 'Pause' : 'Play'}
            </Button>
            <Button variant="outline" size="sm" onClick={advance} disabled={!current || ended} aria-label="Next bar">
              <StepForward />
            </Button>
          </div>
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={String(speed)}
            onValueChange={(v) => v && setSpeed(Number(v))}
            aria-label="Bars per second"
          >
            {SPEEDS.map((s) => (
              <ToggleGroupItem
                key={s}
                value={String(s)}
                className="px-2 num text-xs data-[state=on]:bg-foreground data-[state=on]:text-background"
              >
                {s}×
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <IntervalBar value={bar} onChange={onBar} className="md:hidden" />
          {/* the top bar has no room left on a phone; the menu joins the interval controls here */}
          <IndicatorMenu barMs={BAR_MS[bar]} footprint={!DESKTOP} className="md:hidden" />
          <div className="flex min-w-0 flex-col leading-tight">
            <span className="num text-sm">
              {current ? fmtWhen(current.time) : '–'}
              {/* candles, the clock and the start field all read in the browser's zone */}
              <span
                className="ml-2 text-[11px] text-muted-foreground"
                title="Times are shown in your browser's time zone"
              >
                {zoneLabel(current?.time)}
              </span>
            </span>
            <span className="num text-[11px] text-muted-foreground">
              {ended ? 'End of history' : `+${fmtDuration(state.now - state.start)} · ${bar}`}
              {q.isFetchingNextPage && ' · loading ahead'}
            </span>
          </div>
          <p className="ml-auto hidden num text-[11px] text-muted-foreground xl:block">
            <Kbd>Space</Kbd> play <Kbd>→</Kbd> next <Kbd>B</Kbd> long <Kbd>S</Kbd> short <Kbd>X</Kbd> close
          </p>
        </div>
      </section>

      {!panel ? (
        <aside className="flex shrink-0 border-t border-border lg:border-t-0 lg:border-l">
          {/* the whole strip is the button: full width on phones, full height on desktop */}
          <Button
            variant="ghost"
            onClick={() => onPanel(true)}
            aria-label="Show trade panel"
            className="h-11 w-full lg:h-full lg:w-11 lg:items-end lg:pb-3"
          >
            {/* the panel sits right of the chart on desktop, under it on phones */}
            <ChevronLeft className="hidden lg:block" />
            <ChevronUp className="lg:hidden" />
            <span className="lg:sr-only">Show panel</span>
          </Button>
        </aside>
      ) : (
        <aside className="flex max-h-[42svh] min-h-0 flex-col border-t border-border lg:max-h-none lg:w-80 lg:border-t-0 lg:border-l">
          <dl className="grid shrink-0 grid-cols-4 border-b border-border [&>div]:flex [&>div]:flex-col [&>div]:gap-1 [&>div]:px-3 [&>div]:py-3 [&>div+div]:border-l [&>div+div]:border-hairline">
            <div>
              <dt className="label">Trades</dt>
              <dd className="num text-sm">{stats.count}</dd>
            </div>
            <div>
              <dt className="label">Win</dt>
              <dd className="num text-sm">{stats.winRate === null ? '–' : fmtPct(stats.winRate, 0)}</dd>
            </div>
            <div>
              <dt className="label">Net</dt>
              <dd className={cn('num text-sm', tone(stats.net))}>{stats.count ? `${fmtSigned(stats.net)}%` : '–'}</dd>
            </div>
            <div>
              <dt className="label">Avg R</dt>
              <dd className={cn('num text-sm', tone(stats.avgR ?? 0))}>
                {stats.avgR === null ? '–' : fmtSigned(stats.avgR)}
              </dd>
            </div>
          </dl>

          <div className="flex shrink-0 flex-col gap-3 border-b border-border p-3">
            <div className="flex flex-col gap-1.5">
              <label className="flex flex-col gap-1.5">
                <span className="flex justify-between label">
                  Equity <span className="normal-case">USDT · optional</span>
                </span>
                <Input
                  inputMode="decimal"
                  placeholder="e.g. 1000"
                  value={equity}
                  onChange={(e) => /^\d*\.?\d*$/.test(e.target.value) && onEquity(e.target.value)}
                  className="h-11 num text-base"
                />
              </label>
              {start && (
                <p className="flex items-center gap-2 num text-sm" aria-live="polite">
                  <Trend className={cn('size-4 shrink-0', tone(growth))} aria-hidden />
                  <span className="font-medium">{fmtNum(balance)}</span>
                  <span className={tone(growth)}>{fmtSigned(growth)}%</span>
                  {p && <span className="ml-auto label">incl. open</span>}
                </p>
              )}
            </div>
            {p ? (
              <div className="flex items-center justify-between gap-3">
                <div className="flex flex-col gap-0.5">
                  <span className="flex items-baseline gap-2">
                    <span className="label text-foreground">{p.side}</span>
                    <span className="num text-xs text-foreground">{p.leverage}×</span>
                  </span>
                  <span className="num text-xs whitespace-nowrap text-muted-foreground">
                    @ {fmtPrice(p.entry)} · liq {fmtPrice(p.liq)}
                  </span>
                  <span className={cn('num text-lg font-medium', tone(openPct))}>
                    {fmtSigned(openPct)}%{openR !== null && <span className="ml-2 text-xs">{fmtSigned(openR)}R</span>}
                  </span>
                </div>
                <Button variant="outline" size="sm" onClick={close}>
                  Close <Kbd>X</Kbd>
                </Button>
              </div>
            ) : w ? (
              <>
                <div className="flex items-center justify-between gap-3">
                  <div className="flex flex-col gap-0.5">
                    <span className="flex items-baseline gap-2">
                      <span className="label text-foreground">{w.side === 'long' ? 'buy limit' : 'sell limit'}</span>
                      <span className="num text-xs text-foreground">{w.leverage}×</span>
                    </span>
                    <span className="num text-lg font-medium">{fmtPrice(w.price)}</span>
                    <span className="text-xs text-pretty text-muted-foreground">
                      Drag its line on the chart. It fills when a bar reaches it.
                    </span>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Button variant="outline" size="sm" onClick={fillNow}>
                      Fill now
                    </Button>
                    <Button variant="outline" size="sm" onClick={close}>
                      Cancel <Kbd>X</Kbd>
                    </Button>
                  </div>
                </div>
                {w.risk && (
                  <RiskSection
                    locked
                    on
                    onOn={() => {}}
                    open={riskOpen}
                    onOpen={setRiskOpen}
                    pct={w.risk.pct}
                    onPct={() => {}}
                    rr={String(w.risk.rr)}
                    onRr={() => {}}
                    base={base}
                    sizing={sizing}
                    hint={null}
                  />
                )}
              </>
            ) : (
              <>
                <div className="flex flex-col gap-1.5">
                  <span className="flex justify-between label">
                    Leverage
                    {current && (
                      <span className="normal-case">
                        liq {fmtPrice(liqPrice('long', current.close, leverage))} /{' '}
                        {fmtPrice(liqPrice('short', current.close, leverage))}
                      </span>
                    )}
                  </span>
                  <ToggleGroup
                    type="single"
                    variant="outline"
                    size="sm"
                    value={String(leverage)}
                    onValueChange={(v) => v && onLeverage(Number(v))}
                    aria-label="Leverage"
                    className="w-full"
                  >
                    {LEVERAGES.map((n) => (
                      <ToggleGroupItem
                        key={n}
                        value={String(n)}
                        className="flex-1 num text-xs data-[state=on]:bg-foreground data-[state=on]:text-background"
                      >
                        {n}×
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                </div>
                <RiskSection
                  on={riskOn}
                  onOn={setRiskOn}
                  open={riskOpen}
                  onOpen={setRiskOpen}
                  pct={riskPct}
                  onPct={setRiskPct}
                  rr={rrText}
                  onRr={setRrText}
                  base={base}
                  sizing={sizing}
                  hint={riskHint}
                />
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="outline" onClick={() => open('long')} disabled={!current || ended}>
                    Long <Kbd>B</Kbd>
                  </Button>
                  <Button variant="outline" onClick={() => open('short')} disabled={!current || ended}>
                    Short <Kbd>S</Kbd>
                  </Button>
                </div>
              </>
            )}
            <div className="grid grid-cols-2 gap-2">
              <label className="flex flex-col gap-1">
                <span className="label">Stop</span>
                <Input
                  inputMode="decimal"
                  placeholder="optional"
                  value={shown(stop, (p ?? w)?.stop)}
                  onChange={(e) => editLevel('stop', e.target.value)}
                  className="h-8 num text-sm"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="label">Target</span>
                <Input
                  inputMode="decimal"
                  placeholder={riskOn && !p ? 'from R' : 'optional'}
                  readOnly={riskOn && !p}
                  value={riskOn && !p && !w ? (sizing ? String(sizing.target) : '') : shown(target, (p ?? w)?.target)}
                  onChange={(e) => editLevel('target', e.target.value)}
                  className="h-8 num text-sm"
                />
              </label>
            </div>
            {error ? (
              <p className="text-xs text-down">{error}</p>
            ) : (
              <p className="text-xs text-pretty text-muted-foreground">
                Long and Short place a limit order at the last price{current ? ` (${fmtPrice(current.close)})` : ''}:
                drag its line to where you want filling, with your whole equity as margin: a{' '}
                {fmtNum(100 / (p?.leverage ?? leverage), 1)}% move against you liquidates. A bar that touches both stop
                and target counts as the stop.
              </p>
            )}
          </div>

          {state.trades.length || p ? (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <ol>
                {[...state.trades].reverse().map((t) => (
                  <li
                    key={t.id}
                    className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 border-b border-hairline px-3 py-2 text-[13px]"
                  >
                    <span className="flex items-center gap-2">
                      <span className="num text-xs text-muted-foreground">#{t.id}</span>
                      <span className="label text-foreground">{t.side}</span>
                      <span className="num text-xs text-muted-foreground">{t.leverage}×</span>
                      <span className={cn('label', t.reason === 'liquidated' && 'text-down')}>{t.reason}</span>
                    </span>
                    <span className={cn('text-right num font-medium', tone(t.pct))}>
                      {fmtSigned(equityReturn(t.pct, t))}%
                    </span>
                    <span className="num text-xs text-muted-foreground">
                      {fmtPrice(t.entry)} → {fmtPrice(t.exit)}
                    </span>
                    <span className="text-right num text-xs text-muted-foreground">
                      {start !== null && (
                        <span className={tone(t.pct)}>
                          {fmtSigned((balances[t.id - 1] * equityReturn(t.pct, t)) / 100)} ·
                        </span>
                      )}
                      {t.r === null ? 'no stop' : `${fmtSigned(t.r)}R`}
                    </span>
                  </li>
                ))}
              </ol>
              <ExportLog
                log={log}
                exchange={exchange}
                symbol={symbol}
                from={from}
                now={state.now}
                equity={start}
                initialBar={bar}
              />
              <StartOver trades={state.trades.length} open={!!p || !!w} onConfirm={() => act({ type: 'reset' })} />
            </div>
          ) : (
            <p className="flex-1 p-3 text-xs text-pretty text-muted-foreground">
              Read the chart, take a side, then step forward. Only bars up to the cursor exist here; what comes next
              stays hidden until you reveal it.
            </p>
          )}
          <div className="flex shrink-0 border-t border-border">
            <Button variant="ghost" onClick={() => onPanel(false)} className="h-11 w-full">
              <ChevronRight className="hidden lg:block" />
              <ChevronDown className="lg:hidden" />
              Hide panel
            </Button>
          </div>
        </aside>
      )}
    </div>
  )
}

/** Clears the session's position and trades (so equity is back at the start), asking once before it does. */
function StartOver({ trades, open, onConfirm }: { trades: number; open: boolean; onConfirm: () => void }) {
  const [confirm, setConfirm] = useState(false)
  const what = [trades && `${trades} trade${trades === 1 ? '' : 's'}`, open && 'the open position']
    .filter(Boolean)
    .join(' and ')
  return confirm ? (
    <div className="flex flex-col gap-2 p-3">
      <p className="text-xs text-pretty text-muted-foreground">
        Clear {what}? Equity goes back to where it started; the chart and your inputs stay.
      </p>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" size="sm" onClick={() => setConfirm(false)}>
          Keep
        </Button>
        <Button
          variant="destructive"
          size="sm"
          onClick={() => {
            setConfirm(false)
            onConfirm()
          }}
        >
          Start over
        </Button>
      </div>
    </div>
  ) : (
    <Button variant="ghost" onClick={() => setConfirm(true)} className="h-11 w-full border-b border-hairline">
      <RotateCcw /> Start over
    </Button>
  )
}

function Kbd({ children }: { children: string }) {
  return (
    <kbd className="mx-0.5 inline-grid h-4 min-w-4 place-items-center border border-border px-1 font-mono text-[11px] leading-none text-muted-foreground">
      {children}
    </kbd>
  )
}
