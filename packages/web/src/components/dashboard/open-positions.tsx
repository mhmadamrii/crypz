import { ArrowUpRight } from 'lucide-react'
import type { OpenPosition } from '@crypz/exchanges'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { fmtDuration, fmtNum, fmtPct, fmtPrice, fmtSigned, tone } from '@/lib/format'
import { Card, CardContent, CardFooter, CardHeader } from './card'

/** The positions open right now, with the exchange's own mark price, liquidation price and unrealized result. */
export function OpenPositions({
  positions,
  title,
  aside,
  loading,
  error,
  updatedAt,
  className,
}: {
  positions: OpenPosition[]
  title: string
  aside: React.ReactNode
  loading: boolean
  error: string | null
  /** When the numbers were fetched (ms), or null before the first answer. */
  updatedAt: number | null
  className?: string
}) {
  const upl = positions.reduce((s, p) => s + p.unrealizedPnl, 0)
  const margin = positions.reduce((s, p) => s + p.margin, 0)

  return (
    <Card className={className}>
      <CardHeader title={title} aside={aside} />
      <CardContent className="min-h-0 overflow-auto p-0">
        {error ? (
          <p className="px-5 py-10 text-center text-sm text-down">{error}</p>
        ) : loading ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">Loading running trades…</p>
        ) : positions.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">No running trades right now.</p>
        ) : (
          <Table
            containerClassName="overflow-visible"
            className="text-[13px] [&_tbody_tr:last-child]:border-b-0 [&_td:first-child]:pl-5 [&_td:last-child]:pr-5 [&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-card [&_th:first-child]:pl-5 [&_th:last-child]:pr-5"
          >
            <TableHeader>
              <TableRow className="hover:bg-transparent [&>th]:h-9 [&>th]:label [&>th]:font-normal">
                <TableHead>Instrument</TableHead>
                <TableHead>Side</TableHead>
                <TableHead className="text-right">Size</TableHead>
                <TableHead className="text-right">Entry</TableHead>
                <TableHead className="text-right">Mark</TableHead>
                <TableHead className="text-right">Liq</TableHead>
                <TableHead className="text-right">Margin</TableHead>
                <TableHead className="text-right">Held</TableHead>
                <TableHead className="text-right">Unrealized</TableHead>
                <TableHead className="text-right">ROE</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {positions.map((p) => (
                <TableRow key={p.id} className="border-hairline">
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
                  <TableCell className="text-right num">{p.size}</TableCell>
                  <TableCell className="text-right num">{fmtPrice(p.entryPrice)}</TableCell>
                  <TableCell className="text-right num">{fmtPrice(p.markPrice)}</TableCell>
                  <TableCell className="text-right num text-muted-foreground">
                    {p.liqPrice === null ? '–' : fmtPrice(p.liqPrice)}
                  </TableCell>
                  <TableCell className="text-right num text-muted-foreground">{fmtNum(p.margin)}</TableCell>
                  <TableCell className="text-right num text-muted-foreground">
                    {fmtDuration((updatedAt ?? Date.now()) - p.openedAt)}
                  </TableCell>
                  <TableCell className={cn('text-right num font-medium', tone(p.unrealizedPnl))}>
                    {fmtSigned(p.unrealizedPnl, 4)}
                  </TableCell>
                  <TableCell className={cn('text-right num', tone(p.pnlRatio))}>{fmtPct(p.pnlRatio, 2)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
      <CardFooter>
        <span className="num">
          {positions.length} running · margin {fmtNum(margin)} · unrealized{' '}
          <span className={tone(upl)}>{fmtSigned(upl)}</span>
        </span>
        {updatedAt !== null && (
          <span className="num">
            updated{' '}
            {new Date(updatedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
          </span>
        )}
      </CardFooter>
    </Card>
  )
}
