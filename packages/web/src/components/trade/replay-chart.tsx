import type { Bar, Candle } from '@crypz/exchanges'
import type {
  IChartApi,
  IPriceLine,
  ISeriesApi,
  ISeriesMarkersPluginApi,
  SeriesMarker,
  Time,
  UTCTimestamp,
} from 'lightweight-charts'
import type { OpenPosition, PendingOrder, ReplayTrade } from '@/lib/replay'

import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { fmtPrice, fmtSigned, fmtSize, signedSize, tone } from '@/lib/format'
import { attachDrawingLayer, createMapper } from '@/components/drawings/layer'
import { attachIndicators } from '@/components/indicators/attach'
import { OhlcReadout } from './ohlc-readout'
import { BiasReadout } from '@/components/indicators/bias-readout'
import type { FootprintData } from '@/components/indicators/footprint-layer'
import { useBias } from '@/components/indicators/use-bias'
import { attachLevelDrag, type Order } from './level-drag'
import {
  createMosaicChart,
  monoFont,
  palette,
  precisionFor,
  snapToChart,
  toBar,
  toChart,
  type Palette,
} from './chart-kit'

type Props = {
  /** Only the revealed candles; the chart never sees the future. */
  candles: Candle[]
  /** Show clock times on the axis (bars shorter than a day). */
  intraday: boolean
  /** Bar length in ms, so drawings can extend past the last candle. */
  barMs: number
  /** Drawings are kept per instrument. */
  symbol: string
  /** The chart's interval, for the bias readout. */
  barLabel: Bar
  /** Closed candles of the bias's higher timeframe, when one is set above the chart's. */
  higher: { bar: Bar; candles: Candle[] } | null
  /** Footprint history to draw, when the indicator is on and its days have loaded. */
  footprint: FootprintData | null
  position: OpenPosition | null
  /** A limit order waiting to fill: its line can be dragged. */
  pending: PendingOrder | null
  trades: ReplayTrade[]
  /** A limit price, or the stop or target of the order or position, was dragged to `price` (already on the right side). */
  onLevel: (which: 'entry' | 'stop' | 'target', price: number) => void
  className?: string
}

type Handles = {
  chart: IChartApi
  timeVisible: (on: boolean) => void
  candles: ISeriesApi<'Candlestick'>
  markers: ISeriesMarkersPluginApi<Time>
  setView: (n: number) => void
  palette: Palette
  lines: IPriceLine[]
  dashed: number
  refreshIndicators: (p?: Palette) => void
  refreshLevels: () => void
  footprintAt: ReturnType<typeof attachIndicators>['footprintAt']
}

export function ReplayChart({
  candles,
  intraday,
  barMs,
  symbol,
  barLabel,
  higher,
  footprint,
  position,
  pending,
  trades,
  onLevel,
  className,
}: Props) {
  const box = useRef<HTMLDivElement>(null)
  const ref = useRef<Handles | null>(null)
  const [ready, setReady] = useState(false)
  const [hover, setHover] = useState<Candle | null>(null)
  const [theme, setTheme] = useState(0)
  const bias = useBias(candles, barLabel, higher)
  const live = useRef({ candles, barMs, bias, footprint, position, pending, onLevel })
  live.current = { candles, barMs, bias, footprint, position, pending, onLevel }

  // 1. Lifecycle: create the chart once, tear it down on unmount.
  useEffect(() => {
    let disposed = false
    let dispose = () => {}
    ;(async () => {
      const lw = await import('lightweight-charts')
      if (disposed || !box.current) return
      const made = createMosaicChart(lw, box.current, (q) => {
        if (ref.current) ref.current.palette = q
        layer.setPalette(q)
        indicators.refresh(q)
        levels.refresh(q)
        setTheme((n) => n + 1)
      })
      const mapper = createMapper(
        made.chart,
        made.candles,
        () => live.current.candles,
        () => live.current.barMs,
      )
      // indicators sit under the candles; drawings above them
      const indicators = attachIndicators({
        chart: made.chart,
        series: made.candles,
        x: mapper.x,
        candles: () => live.current.candles,
        barMs: () => live.current.barMs,
        bias: () => live.current.bias,
        footprint: () => live.current.footprint,
        lw,
        palette: palette(),
      })
      // the stop and target handles read the pointer before the drawing layer does, so a level wins over a drawing
      const levels = attachLevelDrag({
        chart: made.chart,
        series: made.candles,
        el: box.current,
        x: mapper.x,
        order: (): Order | null => {
          const { position: o, pending: w } = live.current
          if (o) return { ...o, pending: false }
          return w
            ? { side: w.side, entry: w.price, entryTime: null, stop: w.stop, target: w.target, pending: true }
            : null
        },
        last: () => live.current.candles.at(-1)?.close,
        onLevel: (which, price) => live.current.onLevel(which, price),
        palette: palette(),
        font: monoFont(),
      })
      const layer = attachDrawingLayer({
        chart: made.chart,
        series: made.candles,
        el: box.current,
        symbol,
        mapper,
        palette: palette(),
      })
      dispose = () => {
        layer.dispose()
        levels.dispose()
        indicators.dispose()
        made.dispose()
      }
      ref.current = {
        chart: made.chart,
        timeVisible: (on) => made.chart.applyOptions({ timeScale: { timeVisible: on } }),
        candles: made.candles,
        markers: lw.createSeriesMarkers(made.candles, []),
        setView: (n) => made.chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - 120), to: n + 8 }),
        palette: palette(),
        lines: [],
        dashed: lw.LineStyle.Dashed,
        refreshIndicators: indicators.refresh,
        refreshLevels: () => levels.refresh(),
        footprintAt: indicators.footprintAt,
      }
      made.chart.subscribeCrosshairMove((param) => {
        const k = param.time ? live.current.candles.find((c) => toChart(c.time) === param.time) : undefined
        setHover(k ?? null)
      })
      setReady(true)
    })()
    return () => {
      disposed = true
      dispose()
      ref.current = null
    }
  }, [])

  // 2. Candles: a step appends one bar; anything else (first load, a new interval) resets the series.
  const shown = useRef({ symbol: '', barLabel: '' as Bar | '', first: 0, length: 0 })
  useEffect(() => {
    const c = ref.current
    if (!c || !candles.length) return
    c.timeVisible(intraday)
    const prev = shown.current
    const sameInterval = prev.symbol === symbol && prev.barLabel === barLabel
    const first = candles[0].time
    const last = candles[candles.length - 1]
    // a step appended one bar, or the forming candle grew or closed in place: the last bar is all that changed
    if (sameInterval && prev.first === first && (candles.length === prev.length || candles.length === prev.length + 1))
      c.candles.update(toBar(last))
    // the interval just changed and candles still show the previous one's data (kept on screen while the new
    // page loads): wait for the real data instead of stamping the new label over the old candles' range, which
    // would poison the next render's bar-change check and strand any drawing outside the fallback "recent bars" view
    else if (!sameInterval && prev.first === first && prev.length === candles.length) return
    else {
      c.candles.applyOptions({ priceFormat: precisionFor(candles[candles.length - 1].close) })
      // only the interval changed mid-replay: drawings and the eye are anchored to real time, so keep the same
      // window instead of snapping to the newest bars and stranding anything drawn outside it off to the left
      const barChanged = !sameInterval && prev.symbol === symbol && prev.length > 0
      const visible = barChanged ? c.chart.timeScale().getVisibleRange() : null
      c.candles.setData(candles.map(toBar))
      // the new interval's history only reaches back so far (a fixed bar count per page): when the old window
      // started earlier than that, the library can't show it and ends up in some in-between state, so show all
      // of what loaded instead of either the unreachable window or the newest-bars fallback
      if (barChanged && visible && (visible.from as UTCTimestamp) >= toChart(first))
        c.chart.timeScale().setVisibleRange(visible)
      else if (barChanged) c.chart.timeScale().setVisibleLogicalRange({ from: 0, to: candles.length + 4 })
      else if (prev.first !== first) c.setView(candles.length)
    }
    shown.current = { symbol, barLabel, first, length: candles.length }
    c.refreshIndicators()
  }, [ready, candles, intraday, symbol, barLabel])

  // the higher timeframe can move the bias, and a footprint day can land, without a new chart candle
  useEffect(() => {
    ref.current?.refreshIndicators()
  }, [ready, bias, footprint?.minutes])

  // 3. Orders: entry/exit markers and the open position's entry, stop and target lines.
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const p = c.palette
    // orders placed on another interval land on the candle that contains them
    const snap = (ms: number) => snapToChart(candles, ms)
    const marks: SeriesMarker<Time>[] = []
    for (const t of trades) {
      marks.push(entryMark(t, p, snap), {
        time: snap(t.exitTime),
        position: t.side === 'long' ? 'aboveBar' : 'belowBar',
        shape: 'square',
        color: t.pct > 0 ? p.up : p.down,
        text: `${fmtSigned(t.pct)}%`,
        size: 1,
      })
    }
    if (position) marks.push(entryMark(position, p, snap))
    c.markers.setMarkers(marks.sort((a, b) => (a.time as number) - (b.time as number)))

    for (const l of c.lines) c.candles.removePriceLine(l)
    c.lines = []
    const line = (price: number, title: string, color: string) =>
      c.lines.push(
        c.candles.createPriceLine({ price, title, color, lineWidth: 1, lineStyle: c.dashed, axisLabelVisible: true }),
      )
    if (position) {
      line(position.entry, position.side === 'long' ? 'Long' : 'Short', p.fg)
      if (position.stop !== null) line(position.stop, 'Stop', p.down)
      if (position.target !== null) line(position.target, 'Target', p.up)
      line(position.liq, 'Liq', p.muted)
    } else if (pending) {
      line(pending.price, pending.side === 'long' ? 'Buy limit' : 'Sell limit', p.fg)
      if (pending.stop !== null) line(pending.stop, 'Stop', p.down)
      if (pending.target !== null) line(pending.target, 'Target', p.up)
    }
    c.refreshLevels()
  }, [ready, theme, trades, position, pending, candles])

  const k = hover ?? candles[candles.length - 1]
  const fp = k && footprint ? ref.current?.footprintAt?.(k.time) : null
  return (
    <div className={cn('relative min-h-0', className)}>
      {k && (
        <OhlcReadout k={k}>
          {fp && (
            <>
              <span>
                Δ <span className={tone(fp.buy - fp.sell)}>{signedSize(fp.buy - fp.sell)}</span>
              </span>
              <span>
                Vol <span className="text-foreground">{fmtSize(fp.buy + fp.sell) || '0'}</span>
              </span>
              {fp.absorbed && (
                <span className={fp.absorbed.side === 'bid' ? 'text-up' : 'text-down'}>
                  {fp.absorbed.side === 'bid' ? 'Bids' : 'Asks'} absorbed {fmtSize(fp.absorbed.size)} at{' '}
                  {fmtPrice(fp.absorbed.price)}
                </span>
              )}
            </>
          )}
        </OhlcReadout>
      )}
      {bias && <BiasReadout bias={bias} chartLabel={barLabel} higherLabel={higher?.bar ?? null} />}
      <div ref={box} className="absolute inset-0 [&[data-cursor]_*]:cursor-[inherit]!" />
    </div>
  )
}

const entryMark = (t: OpenPosition, p: Palette, snap: (ms: number) => Time): SeriesMarker<Time> => ({
  time: snap(t.entryTime),
  position: t.side === 'long' ? 'belowBar' : 'aboveBar',
  shape: t.side === 'long' ? 'arrowUp' : 'arrowDown',
  color: p.fg,
  text: t.side === 'long' ? 'L' : 'S',
  size: 1,
})
