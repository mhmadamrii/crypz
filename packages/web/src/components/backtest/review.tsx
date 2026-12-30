import { useMemo, useState, type KeyboardEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, LoaderCircle, Rows3, X } from 'lucide-react'
import { BAR_MS } from '@crypz/exchanges'
import { PageHeader } from '@/components/app/page-header'
import { Segmented } from '@/components/segmented'
import { Button } from '@/components/ui/button'
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerTitle } from '@/components/ui/drawer'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  CANDLE_COUNTS,
  CAUTIONS,
  CAUTION_LABELS,
  CONFIRMS,
  CONFIRM_LABELS,
  REVIEW_BARS,
  SHOWS,
  SHOW_LABELS,
  TRIGGER_LABELS,
  flagged,
  matches,
  windowOf,
  type Caution,
  type Confirm,
  type ReviewBar,
  type ReviewData,
  type ReviewTrade,
  type Show,
} from '@/lib/backtest/review'
import { useIsMobile } from '@/hooks/use-mobile'
import { fmtDate, fmtDuration, fmtPrice, fmtSigned, tone } from '@/lib/format'
import { MARKET_EXCHANGE, MARKET_EXCHANGE_NAME } from '@/lib/market'
import { backtestCandlesQuery } from '@/lib/queries'
import { cn } from '@/lib/utils'
import { TradeChart } from './trade-chart'

export type ReviewSearch = {
  entry?: string
  choch?: Confirm
  eq?: Caution
  show?: Show
  at?: number
  tf?: ReviewBar
  n?: number
}

const DEFAULT_TRIGGER = 'retest 1m s3'

const dataQuery = {
  queryKey: ['backtest-review'],
  queryFn: async () => (await import('@/lib/backtest/sd-trades.json')).default as unknown as ReviewData,
  staleTime: Infinity,
}

const EXIT = { target: 'TP', stop: 'SL', time: 'Time' } as const
const exitLabel = (t: ReviewTrade) => (t.after ? 'SL→TP' : EXIT[t.reason])

export function Review({ search, onSearch }: { search: ReviewSearch; onSearch: (patch: ReviewSearch) => void }) {
  const data = useQuery(dataQuery)
  const { entry = DEFAULT_TRIGGER, choch = 'impulse', eq = 'all', show = 'all', tf = '1m', n = 200 } = search
  // a limit resting at the zone waits for no change of character
  const confirms = entry !== 'touch'
  const confirm = confirms ? choch : 'any'
  const [historyOpen, setHistoryOpen] = useState(false)
  const phone = useIsMobile()

  const all = useMemo(
    () =>
      data.data?.triggers.find((t) => t.key === entry && t.confirm === confirm)?.trades.filter((t) => flagged(t, eq)) ??
      [],
    [data.data, entry, confirm, eq],
  )
  const list = useMemo(() => all.filter((t) => matches(t, show)), [all, show])
  // the newest trade until one is picked, or when the picked one is filtered away
  const found = list.findIndex((t) => t.time === search.at)
  const index = found < 0 ? list.length - 1 : found
  const trade = list[index]

  const pick = (i: number) => {
    const next = list[(i + list.length) % list.length]
    if (next) onSearch({ at: next.time })
  }
  // also reaches the drawer: React sends its key events up through the portal
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.defaultPrevented || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
    e.preventDefault()
    pick(index + (e.key === 'ArrowLeft' ? -1 : 1))
  }

  const stops = all.filter((t) => t.reason === 'stop').length
  const net = all.reduce((sum, t) => sum + t.r, 0)
  const stats = [
    ['Trades', String(all.length), ''],
    ['Hit TP', String(all.filter((t) => t.reason === 'target').length), ''],
    ['Stopped', String(stops), ''],
    ['Net after fees', `${fmtSigned(net, 1)}R`, tone(net)],
    ['Stopped, then reached TP', `${all.filter((t) => t.after).length} of ${stops}`, ''],
  ]

  return (
    <>
      <PageHeader title="Backtest" source={MARKET_EXCHANGE_NAME}>
        <Select value={entry} onValueChange={(v) => onSearch({ entry: v, at: undefined })}>
          <SelectTrigger aria-label="Entry model" className="max-w-44 sm:max-w-none">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            {Object.entries(TRIGGER_LABELS).map(([key, label]) => (
              <SelectItem key={key} value={key}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </PageHeader>

      <main className="flex flex-col gap-3 px-4 py-4 sm:px-8" onKeyDown={onKeyDown}>
        {data.isError ? (
          <p className="text-sm text-down">Could not load the backtest trades: {data.error.message}</p>
        ) : !data.data ? (
          <p className="label" aria-busy>
            Loading trades…
          </p>
        ) : (
          <>
            <dl aria-label="Summary" className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
              {stats.map(([label, value, color]) => (
                <div key={label} className="flex items-baseline gap-2">
                  <dt className="label">{label}</dt>
                  <dd className={cn('num text-base font-medium', color)}>{value}</dd>
                </div>
              ))}
            </dl>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <div className="flex items-center gap-2">
                <Button variant="outline" size="icon-sm" aria-label="Previous trade" onClick={() => pick(index - 1)}>
                  <ChevronLeft />
                </Button>
                <span className="num text-[13px]">
                  {index + 1} / {list.length}
                </span>
                <Button variant="outline" size="icon-sm" aria-label="Next trade" onClick={() => pick(index + 1)}>
                  <ChevronRight />
                </Button>
              </div>
              <Segmented label="Timeframe" options={REVIEW_BARS} value={tf} onChange={(v) => onSearch({ tf: v })} />
              {confirms && (
                <div className="flex items-center gap-2">
                  <span className="label">CHoCH</span>
                  <Segmented
                    label="Change of character"
                    options={CONFIRMS}
                    value={choch}
                    format={(c) => CONFIRM_LABELS[c]}
                    onChange={(c) => onSearch({ choch: c })}
                  />
                </div>
              )}
              <div className="flex items-center gap-2">
                <span className="label">Equal highs/lows</span>
                <Segmented
                  label="Equal highs and lows"
                  options={CAUTIONS}
                  value={eq}
                  format={(c) => CAUTION_LABELS[c]}
                  onChange={(c) => onSearch({ eq: c })}
                />
              </div>
              <div className="flex items-center gap-2">
                <span className="label">Candles</span>
                <Segmented label="Candles" options={CANDLE_COUNTS} value={n} onChange={(v) => onSearch({ n: v })} />
              </div>
              <Button variant="outline" size="sm" className="ml-auto" onClick={() => setHistoryOpen(true)}>
                <Rows3 /> History{show === 'all' ? '' : ` · ${SHOW_LABELS[show]}`}
              </Button>
            </div>

            {trade ? (
              <>
                <Candles symbol={data.data.symbol} trade={trade} bar={tf} count={n} />
                <Facts trade={trade} />
              </>
            ) : (
              <p className="border border-border px-4 py-10 text-center text-sm text-muted-foreground">
                No trades match these filters. Change Equal highs/lows here, or the exit filter in History.
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              {data.data.symbol}, {data.data.from} to {data.data.to}. A simulation, not orders you placed.
            </p>

            <Drawer open={historyOpen} onOpenChange={setHistoryOpen} direction={phone ? 'bottom' : 'right'}>
              <DrawerContent className="data-[vaul-drawer-direction=bottom]:h-[80dvh] data-[vaul-drawer-direction=right]:w-full data-[vaul-drawer-direction=right]:sm:max-w-md">
                <div className="flex items-center justify-between gap-4 px-4 pt-4">
                  <DrawerTitle>Entry history</DrawerTitle>
                  <DrawerClose asChild>
                    <Button variant="ghost" size="icon-sm" aria-label="Close history">
                      <X />
                    </Button>
                  </DrawerClose>
                </div>
                <DrawerDescription className="px-4 label">
                  Filled = won · hollow = lost · dot = stopped before reaching TP
                </DrawerDescription>
                <div className="flex flex-col gap-3 p-4">
                  <Segmented
                    label="Show"
                    options={SHOWS}
                    value={show}
                    format={(s) => SHOW_LABELS[s]}
                    onChange={(s) => onSearch({ show: s })}
                  />
                  <div className="flex max-h-32 flex-wrap gap-[3px] overflow-y-auto p-0.5">
                    {list.map((t, i) => (
                      <button
                        key={t.time}
                        type="button"
                        tabIndex={-1}
                        title={`${fmtDate(t.time)} · ${t.dir} · ${fmtSigned(t.r)}R`}
                        aria-label={`Trade ${i + 1}, ${fmtSigned(t.r)}R`}
                        aria-current={i === index}
                        onClick={() => {
                          pick(i)
                          setHistoryOpen(false)
                        }}
                        className={cn(
                          'grid size-3.5 place-items-center border border-foreground/60 aria-current:outline-2 aria-current:outline-offset-1 aria-current:outline-foreground',
                          t.r > 0 && 'border-foreground bg-foreground',
                        )}
                      >
                        {t.after && <i aria-hidden className="size-1 bg-foreground" />}
                      </button>
                    ))}
                  </div>
                </div>
                <History
                  list={list}
                  index={index}
                  onPick={(i) => {
                    pick(i)
                    setHistoryOpen(false)
                  }}
                />
              </DrawerContent>
            </Drawer>
          </>
        )}
      </main>
    </>
  )
}

function Candles({ symbol, trade, bar, count }: { symbol: string; trade: ReviewTrade; bar: ReviewBar; count: number }) {
  const { from, to } = windowOf(trade.time, BAR_MS[bar], count)
  const candles = useQuery(backtestCandlesQuery(MARKET_EXCHANGE, symbol, bar, from, to))
  return (
    <div className="h-[calc(100dvh-12rem)] min-h-[26rem] border border-border">
      {candles.data?.length ? (
        <TradeChart key={`${trade.time}:${bar}:${count}`} candles={candles.data} trade={trade} bar={bar} />
      ) : (
        <div className="grid size-full place-items-center px-6 text-center text-sm text-muted-foreground">
          {candles.isError ? (
            <div className="flex flex-col items-center gap-3">
              <p>Could not load candles: {candles.error.message}</p>
              <Button variant="outline" size="sm" onClick={() => void candles.refetch()}>
                Try again
              </Button>
            </div>
          ) : candles.isSuccess ? (
            <p>{MARKET_EXCHANGE_NAME} has no candles for this window.</p>
          ) : (
            <p className="flex items-center gap-2" aria-busy>
              <LoaderCircle className="size-4 animate-spin" /> Loading {count} candles…
            </p>
          )}
        </div>
      )}
    </div>
  )
}

function Facts({ trade: t }: { trade: ReviewTrade }) {
  const rr = Math.abs((t.target - t.entry) / (t.entry - t.stop))
  const facts = [
    ['Side', t.dir === 'long' ? 'Long' : 'Short'],
    ['Opened', fmtDate(t.time)],
    ['Entry', fmtPrice(t.entry)],
    ['Stop', `${fmtPrice(t.stop)} · ${t.riskBps} bps`],
    ['Target', `${fmtPrice(t.target)} · ${rr.toFixed(1)}R`],
    ['Exit', `${EXIT[t.reason]} after ${fmtDuration(Math.max(60_000, t.exitTime - t.time))}`],
  ]
  return (
    <div className="border border-border">
      <dl className="grid grid-cols-2 gap-px border-b border-border bg-border sm:grid-cols-3">
        {facts.map(([label, value]) => (
          <div key={label} className="bg-background px-3 py-2">
            <dt className="label">{label}</dt>
            <dd className="num text-[13px]">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 px-3 py-3">
        <p className={cn('num text-2xl font-medium', tone(t.r))}>{fmtSigned(t.r)}R</p>
        <p className="num text-xs text-muted-foreground">{fmtSigned(t.gross)}R before fees</p>
        {t.reason === 'stop' && (
          <p className="max-w-prose text-sm text-pretty">
            {t.after
              ? `Price reached the target ${fmtDuration(Math.max(60_000, t.after.minutes * 60_000))} after the stop. Holding on needed a stop ${t.after.room.toFixed(1)}× as wide.`
              : 'Price did not reach the target in the 24 hours after the stop.'}
          </p>
        )}
      </div>
    </div>
  )
}

/** Keeps the picked row in view without scrolling the page. */
function reveal(row: HTMLElement | null) {
  const list = row?.parentElement?.parentElement
  if (!row || !list) return
  const top = row.offsetTop - list.offsetTop
  if (top < list.scrollTop) list.scrollTop = top
  else if (top + row.offsetHeight > list.scrollTop + list.clientHeight)
    list.scrollTop = top + row.offsetHeight - list.clientHeight
}

function History({ list, index, onPick }: { list: ReviewTrade[]; index: number; onPick: (i: number) => void }) {
  const columns = 'grid grid-cols-[1.75rem_minmax(0,1fr)_2.75rem_3rem_3rem] items-center gap-2 px-3'
  return (
    <section aria-label="Trades" className="flex min-h-0 flex-1 flex-col border-t border-border">
      <div className={cn(columns, 'border-b border-border py-2 label')}>
        <span>#</span>
        <span>Opened</span>
        <span>Side</span>
        <span>Exit</span>
        <span className="text-right">Net R</span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <ol>
          {/* newest first */}
          {list
            .map((t, i) => [t, i] as const)
            .reverse()
            .map(([t, i]) => (
              <li key={t.time} ref={i === index ? reveal : undefined}>
                <button
                  type="button"
                  aria-current={i === index}
                  onClick={() => onPick(i)}
                  className={cn(
                    columns,
                    'h-8 w-full border-b border-hairline text-left num text-[13px] hover:bg-accent aria-current:bg-accent',
                  )}
                >
                  <span className="text-muted-foreground">{i + 1}</span>
                  <span className="truncate">{fmtDate(t.time)}</span>
                  <span>{t.dir === 'long' ? 'Long' : 'Short'}</span>
                  <span className="text-muted-foreground">{exitLabel(t)}</span>
                  <span className={cn('text-right', tone(t.r))}>{fmtSigned(t.r)}</span>
                </button>
              </li>
            ))}
        </ol>
      </div>
    </section>
  )
}
