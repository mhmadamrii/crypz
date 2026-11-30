import { useMemo } from 'react'
import { ArrowRight, X } from 'lucide-react'
import { Link, createFileRoute } from '@tanstack/react-router'
import { computeStats, deriveInsights, type Bucket, type ExchangeId } from '@crypz/exchanges'
import { PageHeader } from '@/components/app/page-header'
import { Card, CardContent, CardFooter, CardHeader } from '@/components/dashboard/card'
import { BreakdownTable } from '@/components/dashboard/breakdown-table'
import { CellStrip } from '@/components/dashboard/cell-strip'
import { CandleChart } from '@/components/trade/candle-chart'
import { EdgeBars } from '@/components/dashboard/edge-bars'
import { EquityCurve } from '@/components/dashboard/equity-curve'
import { Insights } from '@/components/dashboard/insights'
import { PositionsPanel } from '@/components/dashboard/positions-panel'
import { SessionTrace, SessionTraceLegend } from '@/components/dashboard/session-trace'
import { StatStrip } from '@/components/dashboard/stat-strip'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useExchangePortfolio } from '@/lib/queries'
import { cn } from '@/lib/utils'
import { fmtDate, fmtDuration, fmtSigned, tone } from '@/lib/format'

const RANGES = { '7d': 7, '30d': 30, '90d': 90, all: null } as const
type Range = keyof typeof RANGES

type Search = { range?: Range; asset?: string }

export const Route = createFileRoute('/(main)/(account)/$exchange/overview')({
  validateSearch: (s: Record<string, unknown>): Search => ({
    range: typeof s.range === 'string' && s.range in RANGES ? (s.range as Range) : undefined,
    asset: typeof s.asset === 'string' ? s.asset : undefined,
  }),
  head: () => ({ meta: [{ title: 'Overview · crypz' }] }),
  component: Dashboard,
})

/** The best and the worst bucket that has trades, for a footer. */
function Extremes({ buckets }: { buckets: Bucket[] }) {
  const used = buckets.filter((b) => b.count)
  if (used.length < 2) return <span>Not enough trades to compare.</span>
  const best = used.reduce((m, b) => (b.realized > m.realized ? b : m))
  const worst = used.reduce((m, b) => (b.realized < m.realized ? b : m))
  return (
    <span className="num">
      Best {best.label} <span className={tone(best.realized)}>{fmtSigned(best.realized)}</span> · worst {worst.label}{' '}
      <span className={tone(worst.realized)}>{fmtSigned(worst.realized)}</span>
    </span>
  )
}

function Dashboard() {
  const { exchange } = Route.useParams()
  const data = useExchangePortfolio(exchange)
  const { range = 'all', asset = null } = Route.useSearch()
  const navigate = Route.useNavigate()
  const setSearch = (patch: Search) =>
    navigate({ search: (s) => ({ ...s, ...patch }), replace: true, resetScroll: false })

  const inRange = useMemo(() => {
    const days = RANGES[range]
    const from = days ? data.fetchedAt - days * 864e5 : 0
    return data.positions.filter((p) => p.closedAt >= from)
  }, [data, range])

  const stats = useMemo(() => computeStats(inRange), [inRange])
  const chronological = useMemo(() => [...inRange].reverse(), [inRange])
  const focused = useMemo(() => (asset ? inRange.filter((p) => p.base === asset) : inRange), [inRange, asset])
  // Corridor focus: everything below the overview reads the selected asset only.
  const fStats = useMemo(() => (asset ? computeStats(focused) : stats), [asset, focused, stats])
  const insights = useMemo(() => deriveInsights(fStats, { singleAsset: !!asset }), [fStats, asset])
  const scope = asset ? `${asset} only` : null
  const chartPos = focused[0] ?? null
  const setFocus = (a: string | null) => setSearch({ asset: a ?? undefined })

  return (
    <>
      <PageHeader
        title="Overview"
        source={data.exchange?.name}
        lead={
          asset && (
            <Button variant="outline" size="xs" onClick={() => setFocus(null)} className="num">
              {asset} <X aria-label="Clear focus" />
            </Button>
          )
        }
      >
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={range}
          onValueChange={(v) => v && setSearch({ range: v === 'all' ? undefined : (v as Range) })}
          aria-label="Time range"
        >
          {(Object.keys(RANGES) as Range[]).map((r) => (
            <ToggleGroupItem
              key={r}
              value={r}
              className="px-2.5 num text-xs uppercase data-[state=on]:bg-foreground data-[state=on]:text-background"
            >
              {r}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </PageHeader>

      <main className="flex w-full flex-col gap-6 px-4 py-6 sm:px-8">
        {data.errors.map((e, i) => (
          <p key={i} className="rounded-xl border border-down/40 bg-down/10 px-4 py-3 num text-sm text-down">
            {e.exchange}: {e.message}
          </p>
        ))}

        <section id="overview" className="flex scroll-mt-20 flex-col gap-6">
          <StatStrip accounts={data.accounts} stats={stats} />
          <SessionTrace
            positions={chronological}
            focus={asset}
            aside={
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
                <span className="num text-xs text-muted-foreground">{stats.count} closed positions</span>
                <SessionTraceLegend />
              </div>
            }
          />
        </section>

        <section id="chart" className="grid scroll-mt-20 gap-6 xl:grid-cols-2">
          <EdgeBars
            title="Edge by asset"
            aside={<span className="text-xs text-muted-foreground">Top 12 by impact · select to trace</span>}
            buckets={stats.byInstrument}
            focus={asset}
            onFocus={setFocus}
            limit={12}
          />
          <Insights insights={insights} scope={scope} request={{ exchange, days: RANGES[range], asset }} />
        </section>

        <Card>
          <CardHeader
            title={<span className="num">{chartPos?.symbol ?? 'No instrument'}</span>}
            aside={
              chartPos && (
                <Button variant="ghost" size="xs" asChild>
                  <Link to="/trade" search={{ symbol: chartPos.symbol }}>
                    Open in Trade <ArrowRight />
                  </Link>
                </Button>
              )
            }
          />
          {chartPos ? (
            <CandleChart
              exchange={chartPos.exchange}
              symbol={chartPos.symbol}
              bar="4H"
              positions={focused.filter((p) => p.symbol === chartPos.symbol)}
              className="h-96"
            />
          ) : (
            <p className="grid h-96 place-items-center text-sm text-muted-foreground">No trades in this range.</p>
          )}
          <CardFooter>
            <span className="num">
              4H ·{' '}
              {chartPos
                ? `${focused.filter((p) => p.symbol === chartPos.symbol).length} trades marked`
                : 'nothing to mark'}
            </span>
          </CardFooter>
        </Card>

        <section id="timing" className="flex scroll-mt-20 flex-col gap-6">
          <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,1fr)]">
            <Card>
              <CardHeader
                title={asset ? `Hour of day · ${asset}` : 'Hour of day'}
                aside={<span className="text-xs text-muted-foreground">By open time, your timezone</span>}
              />
              <CardContent>
                <CellStrip buckets={fStats.byHour} tick={(_, i) => (i % 3 === 0 ? String(i).padStart(2, '0') : '')} />
              </CardContent>
              <CardFooter>
                <Extremes buckets={fStats.byHour} />
              </CardFooter>
            </Card>
            <Card>
              <CardHeader title="Weekday" />
              <CardContent>
                <CellStrip buckets={fStats.byWeekday} />
              </CardContent>
              <CardFooter>
                <Extremes buckets={fStats.byWeekday} />
              </CardFooter>
            </Card>
          </div>
          {/* two columns of equal height: the short tables stack, so the pair matches the long one beside them */}
          <div className="grid gap-6 md:grid-cols-2">
            <div className="grid grid-rows-[auto_1fr] gap-6">
              <BreakdownTable title="Long vs short" name="Side" buckets={fStats.bySide} />
              <BreakdownTable title="Hold time" buckets={fStats.byHold} />
            </div>
            <BreakdownTable title="Leverage" buckets={fStats.byLeverage} />
          </div>
        </section>

        <div className="grid gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <EquityCurve
            title={asset ? `Cumulative realized PnL · ${asset}` : 'Cumulative realized PnL'}
            curve={fStats.curve}
            maxDrawdown={fStats.maxDrawdown}
          />
          <Card>
            <CardHeader title={asset ? `Streaks & extremes · ${asset}` : 'Streaks & extremes'} />
            <CardContent className="py-0">
              <dl className="grid grid-cols-2 text-sm [&>div]:flex [&>div]:flex-col [&>div]:gap-1 [&>div]:border-b [&>div]:border-hairline [&>div]:py-3 [&>div:nth-child(odd)]:pr-4 [&>div:nth-last-child(-n+2)]:border-b-0">
                <div>
                  <dt className="label">Avg win</dt>
                  <dd className="num text-up">{fmtSigned(fStats.avgWin, 3)}</dd>
                </div>
                <div>
                  <dt className="label">Avg loss</dt>
                  <dd className="num text-down">{fmtSigned(fStats.avgLoss, 3)}</dd>
                </div>
                <div>
                  <dt className="label">Payoff ratio</dt>
                  <dd className="num">{fStats.payoff.toFixed(2)}</dd>
                </div>
                <div>
                  <dt className="label">Current streak</dt>
                  <dd className="num">
                    {fStats.currentStreak.kind
                      ? `${fStats.currentStreak.length} ${fStats.currentStreak.kind === 'win' ? 'W' : 'L'}`
                      : '–'}
                  </dd>
                </div>
                <div>
                  <dt className="label">Longest win run</dt>
                  <dd className="num">{fStats.maxWinStreak}</dd>
                </div>
                <div>
                  <dt className="label">Longest loss run</dt>
                  <dd className="num">{fStats.maxLossStreak}</dd>
                </div>
                <div>
                  <dt className="label">Avg hold · win / loss</dt>
                  <dd className="num">
                    {fmtDuration(fStats.avgHoldWinMs)} / {fmtDuration(fStats.avgHoldLossMs)}
                  </dd>
                </div>
                <div>
                  <dt className="label">Max drawdown</dt>
                  <dd className="num text-down">−{fStats.maxDrawdown.toFixed(2)}</dd>
                </div>
                {[fStats.best, fStats.worst].map((p, i) =>
                  p ? (
                    <div key={i}>
                      <dt className="label">{i ? 'Worst trade' : 'Best trade'}</dt>
                      <dd className="flex flex-col">
                        <span className={cn('num', tone(p.realizedPnl))}>{fmtSigned(p.realizedPnl, 3)}</span>
                        <span className="text-xs text-muted-foreground">
                          {p.symbol} · {fmtDate(p.closedAt)}
                        </span>
                      </dd>
                    </div>
                  ) : null,
                )}
              </dl>
            </CardContent>
            <CardFooter>
              <span className="num">{fStats.count} closed positions in range</span>
            </CardFooter>
          </Card>
        </div>

        <section id="history" className="scroll-mt-20">
          <PositionsPanel
            key={`${range}-${asset}`}
            exchange={exchange as ExchangeId}
            history={focused}
            asset={asset}
            className="h-[40rem] max-h-[85dvh]"
          />
        </section>

        <footer className="flex flex-wrap justify-between gap-2 border-t border-border pt-6 text-xs text-muted-foreground">
          <span className="num">Synced {fmtDate(data.fetchedAt)} · history as far back as the exchange returns it</span>
          <span>Binance connection coming next</span>
        </footer>
      </main>
    </>
  )
}
