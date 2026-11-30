import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, X } from 'lucide-react'
import type { Position } from '@crypz/exchanges'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Card, CardContent, CardFooter, CardHeader } from './card'
import { HistoryFilterDialog } from '@/components/dashboard/history-filter-dialog'
import { EMPTY_FILTER, SORT_LABELS, activeChips, applyFilter, type PositionFilter } from '@/lib/position-filter'
import { cn } from '@/lib/utils'
import { fmtDate, fmtDuration, fmtNum, fmtPct, fmtPrice, fmtSigned, tone } from '@/lib/format'

const PAGE = 50

/** Filterable history. Input order does not matter; the filter sorts. */
export function PositionsTable({
  positions,
  title,
  aside,
  className,
}: {
  positions: Position[]
  title: string
  aside?: React.ReactNode
  className?: string
}) {
  const [limit, setLimit] = useState(PAGE)
  const [filter, setFilter] = useState<PositionFilter>(EMPTY_FILTER)
  const filtered = useMemo(() => applyFilter(positions, filter), [positions, filter])
  const chips = activeChips(filter)
  const rows = filtered.slice(0, limit)
  const more = limit < filtered.length
  const scroller = useRef<HTMLDivElement>(null)
  /** The next page of rows, once the list is scrolled near its end. */
  const loadMore = () => setLimit((l) => Math.min(filtered.length, l + PAGE))
  // a page that does not fill the box has no scrollbar to scroll, so top it up until it does
  useEffect(() => {
    const el = scroller.current
    if (el && more && el.scrollHeight <= el.clientHeight + 1) setLimit((l) => l + PAGE)
  }, [limit, more, filtered.length])
  const update = (f: PositionFilter) => {
    setFilter(f)
    setLimit(PAGE)
  }

  const net = filtered.reduce((s, p) => s + p.realizedPnl, 0)
  const wins = filtered.filter((p) => p.realizedPnl > 0).length

  // the filter and the figures for what it leaves belong to the card's header, beside the tabs
  const headerAside = (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
      <dl className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground [&>div]:flex [&>div]:gap-1.5">
        <div>
          <dt>Positions</dt>
          <dd className="num text-foreground">
            {filtered.length}
            {filtered.length !== positions.length && (
              <span className="text-muted-foreground"> / {positions.length}</span>
            )}
          </dd>
        </div>
        <div>
          <dt>Win rate</dt>
          <dd className="num text-foreground">{filtered.length ? fmtPct(wins / filtered.length, 1) : '–'}</dd>
        </div>
        <div>
          <dt>Net</dt>
          <dd className={cn('num', tone(net))}>{fmtSigned(net)}</dd>
        </div>
        {filter.sort !== 'newest' && (
          <div>
            <dt>Sort</dt>
            <dd className="text-foreground">{SORT_LABELS[filter.sort]}</dd>
          </div>
        )}
      </dl>
      <HistoryFilterDialog positions={positions} value={filter} onApply={update} activeCount={chips.length} />
      {aside}
    </div>
  )

  // what is filtered on, only while something is: removable chips under the header
  const toolbar =
    chips.length > 0 ? (
      <div className="flex flex-wrap items-center gap-1.5 border-b border-hairline px-4 py-2.5 sm:px-5">
        {chips.map((c) => (
          <Button
            key={c.key}
            variant="outline"
            size="xs"
            className="num"
            onClick={() => update({ ...filter, ...c.clear })}
            aria-label={`Remove filter ${c.label}`}
          >
            {c.label} <X />
          </Button>
        ))}
        <Button
          variant="ghost"
          size="xs"
          className="text-muted-foreground"
          onClick={() => update({ ...EMPTY_FILTER, sort: filter.sort })}
        >
          Clear all
        </Button>
      </div>
    ) : null

  if (!filtered.length)
    return (
      <Card className={className}>
        <CardHeader title={title} aside={headerAside} />
        <CardContent className="p-0">
          {toolbar}
          <div className="flex flex-col items-center gap-3 p-8 text-center text-sm text-muted-foreground">
            {positions.length ? 'No positions match these filters.' : 'No positions in this range.'}
            {chips.length > 0 && (
              <Button variant="outline" size="sm" onClick={() => update(EMPTY_FILTER)}>
                Clear filters
              </Button>
            )}
          </div>
        </CardContent>
        <CardFooter>
          <span className="num">0 of {positions.length}</span>
        </CardFooter>
      </Card>
    )

  return (
    <Card className={className}>
      <CardHeader title={title} aside={headerAside} />
      {/* the card has a fixed height: the filter bar and the column heads stay put and only the rows scroll */}
      <CardContent className="flex min-h-0 flex-col p-0">
        {toolbar}
        <div
          ref={scroller}
          className="min-h-0 flex-1 overflow-auto"
          onScroll={(e) => {
            const el = e.currentTarget
            if (more && el.scrollHeight - el.scrollTop - el.clientHeight < 240) loadMore()
          }}
        >
          {/* Phones: two-line rows so the result is never off-screen. */}
          <ul className="flex flex-col sm:hidden">
            {rows.map((p) => (
              <li
                key={p.id}
                className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 border-b border-hairline px-4 py-2.5 text-[13px] last:border-b-0 sm:px-5"
              >
                <a href={p.tradeUrl} target="_blank" rel="noreferrer" className="truncate font-medium">
                  {p.symbol}
                </a>
                <span className={cn('text-right num font-medium', tone(p.realizedPnl))}>
                  {fmtSigned(p.realizedPnl, 4)}
                </span>
                <span className="text-xs text-muted-foreground">
                  <span className="label text-foreground">{p.side}</span>{' '}
                  <span className="num">
                    {p.leverage}x · {fmtDate(p.closedAt)}
                  </span>
                </span>
                <span className={cn('text-right num text-xs', tone(p.pnlRatio))}>{fmtPct(p.pnlRatio, 2)}</span>
              </li>
            ))}
          </ul>
          <div className="hidden sm:block">
            {/* flush to the card: the card is the frame, so the table has none of its own */}
            <Table
              containerClassName="overflow-visible"
              className="text-[13px] [&_tbody_tr:last-child]:border-b-0 [&_td:first-child]:pl-5 [&_td:last-child]:pr-5 [&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-card [&_th:first-child]:pl-5 [&_th:last-child]:pr-5"
            >
              <TableHeader>
                <TableRow className="hover:bg-transparent [&>th]:h-9 [&>th]:label [&>th]:font-normal">
                  <TableHead>Closed</TableHead>
                  <TableHead>Instrument</TableHead>
                  <TableHead>Side</TableHead>
                  <TableHead className="text-right">Entry</TableHead>
                  <TableHead className="text-right">Exit</TableHead>
                  <TableHead className="text-right">Size</TableHead>
                  <TableHead className="text-right">Hold</TableHead>
                  <TableHead className="text-right">PnL</TableHead>
                  <TableHead className="text-right">Fee</TableHead>
                  <TableHead className="text-right">Funding</TableHead>
                  <TableHead className="text-right">Realized</TableHead>
                  <TableHead className="text-right">ROE</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((p) => (
                  <TableRow key={p.id} className="border-hairline">
                    <TableCell className="num text-muted-foreground">{fmtDate(p.closedAt)}</TableCell>
                    <TableCell>
                      <a
                        href={p.tradeUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="group inline-flex items-center gap-1 font-medium hover:underline"
                      >
                        {p.symbol}
                        <ArrowUpRight className="size-3.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
                      </a>
                    </TableCell>
                    <TableCell>
                      <span className="label text-foreground">{p.side}</span>{' '}
                      <span className="num text-muted-foreground">{p.leverage}x</span>
                    </TableCell>
                    <TableCell className="text-right num">{fmtPrice(p.entryPrice)}</TableCell>
                    <TableCell className="text-right num">{fmtPrice(p.exitPrice)}</TableCell>
                    <TableCell className="text-right num">{p.size}</TableCell>
                    <TableCell className="text-right num text-muted-foreground">
                      {fmtDuration(p.closedAt - p.openedAt)}
                    </TableCell>
                    <TableCell className={cn('text-right num', tone(p.pnl))}>{fmtSigned(p.pnl, 4)}</TableCell>
                    <TableCell className="text-right num text-muted-foreground">{fmtNum(p.fee, 4)}</TableCell>
                    <TableCell className="text-right num text-muted-foreground">{fmtNum(p.funding, 4)}</TableCell>
                    <TableCell className={cn('text-right num font-medium', tone(p.realizedPnl))}>
                      {fmtSigned(p.realizedPnl, 4)}
                    </TableCell>
                    <TableCell className={cn('text-right num', tone(p.pnlRatio))}>{fmtPct(p.pnlRatio, 2)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      </CardContent>
      <CardFooter>
        <span className="num">
          {rows.length} of {filtered.length}
        </span>
        {more && <span>scroll for more</span>}
      </CardFooter>
    </Card>
  )
}
