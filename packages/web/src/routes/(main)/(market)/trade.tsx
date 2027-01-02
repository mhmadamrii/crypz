import { useEffect, useMemo } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import { DEFAULT_BAR, DEFAULT_SYMBOL, MARKET_EXCHANGE, symbolBarSearch } from '@/lib/market'
import { usePortfolio } from '@/lib/queries'
import { ArrowUpRight, Rewind } from 'lucide-react'
import { BAR_MS, type Bar } from '@crypz/exchanges'
import { NavDrawer } from '@/components/app/nav-drawer'
import { DrawingToolbar } from '@/components/drawings/toolbar'
import { IndicatorMenu } from '@/components/indicators/menu'
import { drawings } from '@/lib/drawings/store'
import { CandleChart } from '@/components/trade/candle-chart'
import { InstrumentSelect } from '@/components/trade/instrument-select'
import { IntervalBar, useIntervalHotkeys } from '@/components/trade/interval-bar'
import { ThemeToggle } from '@/components/theme-toggle'
import { Button } from '@/components/ui/button'

type Search = { symbol?: string; bar?: Bar }

export const Route = createFileRoute('/(main)/(market)/trade')({
  validateSearch: (s: Record<string, unknown>): Search => symbolBarSearch(s),
  head: () => ({ meta: [{ title: 'Trade · crypz' }] }),
  component: Trade,
})

// Drawings are kept per instrument in memory app-wide (see lib/drawings/store.ts), but only the Trade page
// mirrors them to localStorage, so a refresh here keeps them without Replay/workspace charts picking up the habit.
const DRAWINGS_KEY = 'crypz:trade-drawings'

let hydratedFromStorage = false
function hydrateDrawingsOnce() {
  if (hydratedFromStorage) return
  hydratedFromStorage = true
  try {
    const raw = localStorage.getItem(DRAWINGS_KEY)
    if (raw) drawings.hydrate(JSON.parse(raw))
  } catch {
    // corrupt/blocked storage: start clean rather than crash the page
  }
}

// Full-screen, like Replay: this is where price action gets read, not the exchange's own chart. No sidebar,
// no page header — just the instrument, the drawing tools, the indicators, and the candles.
function Trade() {
  hydrateDrawingsOnce()
  useEffect(() => {
    const unsubscribe = drawings.subscribe(() => {
      try {
        localStorage.setItem(DRAWINGS_KEY, JSON.stringify(drawings.get().bySymbol))
      } catch {
        // storage full/blocked: drawings still work in-memory, just won't survive a refresh
      }
    })
    return () => void unsubscribe()
  }, [])

  const data = usePortfolio()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const set = (patch: Search) => navigate({ search: (s) => ({ ...s, ...patch }), replace: true })
  useIntervalHotkeys((b) => set({ bar: b }))

  const symbol = search.symbol ?? data.positions[0]?.symbol ?? DEFAULT_SYMBOL
  const bar = search.bar ?? DEFAULT_BAR
  // your own closed trades are an optional overlay on the chart: only the account on the market's venue
  const connected = data.exchanges.some((e) => e.id === MARKET_EXCHANGE && e.configured)
  const mine = useMemo(
    () => data.positions.filter((p) => p.exchange === MARKET_EXCHANGE && p.symbol === symbol),
    [data.positions, symbol],
  )
  const exchange = MARKET_EXCHANGE
  const tradeUrl = mine[0]?.tradeUrl ?? `https://www.okx.com/trade-swap/${symbol.toLowerCase()}`

  return (
    <div className="flex h-svh flex-col overflow-hidden">
      <div className="flex h-12 shrink-0 items-center gap-1.5 border-b border-border px-2 sm:gap-3 sm:px-4">
        <span className="hidden label sm:inline">Trade</span>
        <InstrumentSelect value={symbol} onChange={(v) => set({ symbol: v })} className="w-28 sm:w-48" />
        <IntervalBar value={bar} onChange={(v) => set({ bar: v })} className="hidden md:flex" />
        <IndicatorMenu barMs={BAR_MS[bar]} footprint={false} book className="hidden md:inline-flex" />
        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <Button variant="ghost" size="sm" asChild>
            <Link to="/trade/replay" search={{ symbol, bar }}>
              <Rewind />
              <span className="hidden sm:inline">Replay</span>
            </Link>
          </Button>
          <Button variant="ghost" size="sm" asChild>
            <a href={tradeUrl} target="_blank" rel="noreferrer">
              <span className="hidden sm:inline">Trade on OKX</span>
              <ArrowUpRight />
            </a>
          </Button>
          <span className="hidden sm:contents">
            <ThemeToggle />
          </span>
          <NavDrawer exchanges={data.exchanges} />
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col">
        <IntervalBar value={bar} onChange={(v) => set({ bar: v })} fill className="m-3 md:hidden" />
        <div className="flex min-h-0 flex-1">
          <DrawingToolbar symbol={symbol} className="shrink-0 border-r border-border" />
          {/* drawings are kept per instrument and bound when the chart is built, so a new symbol is a new chart */}
          <CandleChart
            key={symbol}
            exchange={exchange}
            symbol={symbol}
            bar={bar}
            positions={mine}
            className="min-w-0 flex-1"
          />
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <i className="size-2.5 bg-foreground" /> Close above open
          </span>
          <span className="flex items-center gap-1.5">
            <i className="size-2.5 shadow-[inset_0_0_0_1px_var(--foreground)]" /> Close below open
          </span>
          {connected && <span className="num">L / S = your entry · square = your exit, toned by result</span>}
          <IndicatorMenu barMs={BAR_MS[bar]} footprint={false} book className="ml-auto md:hidden" />
        </div>
      </div>
    </div>
  )
}
