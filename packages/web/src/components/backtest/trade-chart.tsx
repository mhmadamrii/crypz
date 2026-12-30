import { useEffect, useRef } from 'react'
import { BAR_MS, type Candle } from '@crypz/exchanges'
import type { IPriceLine, SeriesMarker, Time } from 'lightweight-charts'
import { createMapper } from '@/components/drawings/layer'
import {
  createMosaicChart,
  monoFont,
  palette,
  precisionFor,
  snapToChart,
  toBar,
  type Palette,
} from '@/components/trade/chart-kit'
import type { ReviewBar, ReviewTrade } from '@/lib/backtest/review'
import { fmtSigned } from '@/lib/format'
import { attachTradeLayer } from './trade-layer'

/**
 * The candles around one trade. Built once for what it is given: the parent keys it by trade, timeframe and candle
 * count, so there is nothing to keep in step afterwards.
 */
export function TradeChart({ candles, trade, bar }: { candles: Candle[]; trade: ReviewTrade; bar: ReviewBar }) {
  const box = useRef<HTMLDivElement>(null)

  // imperative chart: created on mount, removed on unmount
  useEffect(() => {
    let disposed = false
    let dispose = () => {}
    ;(async () => {
      const lw = await import('lightweight-charts')
      if (disposed || !box.current) return
      let lines: IPriceLine[] = []
      const made = createMosaicChart(lw, box.current, (next) => {
        layer.refresh(next)
        paint(next)
      })
      const { chart, candles: series } = made
      const sign = trade.dir === 'long' ? 1 : -1
      const prices = [trade.entry, trade.stop, trade.target]
      for (const pool of [trade.ahead, trade.behind]) if (pool) prices.push(pool.price)
      if (trade.after) prices.push(trade.entry - sign * trade.after.room * sign * (trade.entry - trade.stop))
      series.applyOptions({
        priceLineVisible: false,
        lastValueVisible: false,
        priceFormat: precisionFor(trade.entry),
        // price lines do not stretch the axis, so the target and stop are kept in view by hand
        autoscaleInfoProvider: (original: () => { priceRange: { minValue: number; maxValue: number } } | null) => {
          const base = original()
          if (!base) return base
          return {
            ...base,
            priceRange: {
              minValue: Math.min(base.priceRange.minValue, ...prices),
              maxValue: Math.max(base.priceRange.maxValue, ...prices),
            },
          }
        },
      })
      series.setData(candles.map(toBar))
      chart.applyOptions({ timeScale: { timeVisible: true } })

      const barMs = BAR_MS[bar]
      const mapper = createMapper(
        chart,
        series,
        () => candles,
        () => barMs,
      )
      const layer = attachTradeLayer(series, trade, mapper.x, barMs, palette(), monoFont())
      const markers = lw.createSeriesMarkers(series, [])
      const paint = (p: Palette) => {
        for (const line of lines) series.removePriceLine(line)
        lines = (
          [
            [trade.target, 'TP', p.up],
            [trade.entry, 'Entry', p.fg],
            [trade.stop, 'SL', p.down],
          ] as const
        ).map(([price, title, color]) =>
          series.createPriceLine({ price, title, color, lineWidth: 1, lineStyle: 0, axisLabelVisible: true }),
        )

        const long = trade.dir === 'long'
        const last = candles.at(-1)!.time + barMs
        const mark = (ms: number, m: Omit<SeriesMarker<Time>, 'time'>) =>
          ms >= candles[0].time && ms < last ? [{ ...m, time: snapToChart(candles, ms) } as SeriesMarker<Time>] : []
        markers.setMarkers(
          [
            ...mark(trade.touched, {
              position: long ? 'belowBar' : 'aboveBar',
              shape: 'circle',
              color: p.muted,
              text: 'Zone',
            }),
            ...mark(trade.time, {
              position: long ? 'belowBar' : 'aboveBar',
              shape: long ? 'arrowUp' : 'arrowDown',
              color: p.fg,
              text: long ? 'Long' : 'Short',
            }),
            ...mark(trade.exitTime, {
              position: long ? 'aboveBar' : 'belowBar',
              shape: 'square',
              color: trade.r > 0 ? p.up : p.down,
              text: `${fmtSigned(trade.r)}R`,
            }),
          ].sort((a, b) => (a.time as number) - (b.time as number)),
        )
      }
      paint(palette())
      chart.timeScale().setVisibleLogicalRange({ from: -1, to: candles.length + 2 })
      dispose = () => {
        layer.dispose()
        made.dispose()
      }
    })()
    return () => {
      disposed = true
      dispose()
    }
  }, [candles, trade, bar])

  return <div ref={box} className="size-full" />
}
