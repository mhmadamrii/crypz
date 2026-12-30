import type { ISeriesApi } from 'lightweight-charts'
import { attachPaneLayer } from '@/components/indicators/pane-layer'
import { withAlpha, type Palette } from '@/components/trade/chart-kit'
import type { ReviewTrade } from '@/lib/backtest/review'

// One backtest trade behind the candles: the zone in ink (green and red are kept for the money), the distance to the
// target and to the stop as two washes from the entry, the lower-timeframe level that broke, and, for a trade that
// was stopped and then went our way, how far the stop would have had to sit.

export function attachTradeLayer(
  series: ISeriesApi<'Candlestick'>,
  trade: ReviewTrade,
  x: (time: number) => number | null,
  barMs: number,
  palette: Palette,
  font: string,
) {
  const sign = trade.dir === 'long' ? 1 : -1
  return attachPaneLayer(series, 'bottom', palette, (ctx, p) => {
    const y = (price: number) => series.priceToCoordinate(price)
    const box = (from: number, to: number, a: number, b: number, fill: string) => {
      const x1 = x(from)
      const x2 = x(to)
      const y1 = y(a)
      const y2 = y(b)
      if (x1 === null || x2 === null || y1 === null || y2 === null) return null
      const rect = [x1, Math.min(y1, y2), Math.max(1, x2 - x1), Math.abs(y2 - y1)] as const
      ctx.fillStyle = fill
      ctx.fillRect(...rect)
      return rect
    }
    const level = (
      from: number,
      to: number,
      price: number,
      color: string,
      dash: number[],
      text: string,
      below = false,
    ) => {
      const x1 = x(from)
      const x2 = x(to)
      const at = y(price)
      if (x1 === null || x2 === null || at === null) return
      ctx.strokeStyle = color
      ctx.setLineDash(dash)
      ctx.beginPath()
      ctx.moveTo(x1, Math.round(at) + 0.5)
      ctx.lineTo(x2, Math.round(at) + 0.5)
      ctx.stroke()
      ctx.setLineDash([])
      ctx.fillStyle = color
      // a level that began left of the window keeps its name in view
      ctx.fillText(text, Math.max(0, x1) + 4, below ? at + 12 : at - 4)
    }
    ctx.font = `10px ${font}`
    ctx.lineWidth = 1
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'

    // at least a dozen bars wide, so a stop hit within the entry candle still shows
    const end = Math.max(trade.exitTime, trade.time + 12 * barMs)
    const zone = box(trade.since, end, trade.zoneTop, trade.zoneBottom, withAlpha(p.fg, 0.1))
    if (zone) {
      ctx.strokeStyle = withAlpha(p.fg, 0.5)
      ctx.setLineDash([4, 3])
      ctx.strokeRect(...zone)
      ctx.setLineDash([])
      ctx.fillStyle = withAlpha(p.fg, 0.7)
      ctx.fillText(trade.dir === 'long' ? 'Demand' : 'Supply', zone[0] + 4, zone[1] + zone[3] + 12)
    }
    box(trade.time, end, trade.entry, trade.target, withAlpha(p.up, 0.13))
    box(trade.time, end, trade.entry, trade.stop, withAlpha(p.down, 0.2))
    // highs are labelled above their line, lows under it
    const pool = (at: ReviewTrade['ahead'], high: boolean) => {
      if (at) level(at.start, end, at.price, p.fg, [1, 2], high ? 'Equal highs' : 'Equal lows', !high)
    }
    pool(trade.ahead, sign > 0)
    pool(trade.behind, sign < 0)
    if (trade.level !== null && trade.levelTime !== null)
      level(trade.levelTime, trade.decided, trade.level, withAlpha(p.fg, 0.8), [3, 3], 'CHoCH')
    if (trade.after) {
      const needed = trade.entry - sign * trade.after.room * sign * (trade.entry - trade.stop)
      const reached = trade.exitTime + trade.after.minutes * 60_000
      // the label sits on the far side from the stop's own line
      level(trade.exitTime, reached, needed, p.down, [1, 3], 'stop that would have held', sign > 0)
      level(trade.exitTime, reached, trade.target, p.up, [1, 3], 'TP reached later')
    }
  })
}
