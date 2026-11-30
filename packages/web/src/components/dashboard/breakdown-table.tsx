import type { Bucket } from '@crypz/exchanges'
import { cn } from '@/lib/utils'
import { Card, CardContent, CardFooter, CardHeader } from './card'
import { fmtPct, fmtSigned, tone } from '@/lib/format'

export function BreakdownTable({
  title,
  buckets,
  name = 'Bucket',
  className,
}: {
  title: string
  buckets: Bucket[]
  /** First column header. */
  name?: string
  className?: string
}) {
  const rows = buckets.filter((b) => b.count)
  const total = rows.reduce((s, b) => s + b.count, 0)
  const net = rows.reduce((s, b) => s + b.realized, 0)
  return (
    <Card className={className}>
      <CardHeader title={title} />
      <CardContent className="flex flex-col">
        {/* the table takes the card's spare height, spreading its rows, so cards side by side stay level */}
        <table className="w-full flex-1 text-sm">
          <thead>
            <tr className="border-b border-border label [&>th]:pb-2 [&>th]:font-normal">
              <th className="text-left">{name}</th>
              <th className="text-right">N</th>
              <th className="text-right">Win</th>
              <th className="text-right">Net USDT</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((b) => (
              <tr key={b.key} className="border-b border-hairline last:border-0 [&>td]:py-2">
                <td>{b.label}</td>
                <td className="text-right num text-muted-foreground">{b.count}</td>
                <td className="text-right num text-muted-foreground">{fmtPct(b.winRate, 0)}</td>
                <td className={cn('text-right num', tone(b.realized))}>{fmtSigned(b.realized)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
      <CardFooter>
        <span className="num">
          {total} positions · net <span className={tone(net)}>{fmtSigned(net)}</span>
        </span>
      </CardFooter>
    </Card>
  )
}
