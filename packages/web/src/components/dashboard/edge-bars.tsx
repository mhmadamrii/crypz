import { useState } from 'react'
import type { Bucket } from '@crypz/exchanges'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardFooter, CardHeader } from './card'
import { cn } from '@/lib/utils'
import { fmtPct, fmtSigned, tone } from '@/lib/format'

type Props = {
  buckets: Bucket[]
  focus: string | null
  onFocus?: (key: string | null) => void
  /** Show only the N rows with the largest absolute impact until expanded. */
  limit?: number
  /** First column header. */
  name?: string
  title: string
  aside?: React.ReactNode
  /** What the footer calls one row, in the plural. */
  noun?: string
}

// Phones: label row on top, the bar gets its own full-width line. sm+: one row, bar in the middle.
const ROW =
  'grid grid-cols-[minmax(0,1fr)_5rem_3rem_2.5rem] gap-x-3 sm:grid-cols-[5.5rem_minmax(0,1fr)_5.5rem_3rem_2.5rem]'

/** Diverging bars around zero: right = net profit, left = net loss. Rows toggle corridor focus. */
export function EdgeBars({ buckets, focus, onFocus, limit, name = 'Asset', title, aside, noun = 'assets' }: Props) {
  const [expanded, setExpanded] = useState(false)
  const cut = !expanded && limit && buckets.length > limit
  const keep = cut
    ? new Set(
        [...buckets]
          .sort((a, b) => Math.abs(b.realized) - Math.abs(a.realized))
          .slice(0, limit)
          .map((b) => b.key),
      )
    : null
  const rows = keep ? buckets.filter((b) => keep.has(b.key) || b.key === focus) : buckets
  const max = Math.max(...buckets.map((b) => Math.abs(b.realized)), 1e-9)
  const Row = onFocus ? 'button' : 'div'
  const net = buckets.reduce((s, b) => s + b.realized, 0)

  return (
    <Card>
      <CardHeader title={title} aside={aside} />
      <CardContent className="flex flex-col p-0">
        <div className={cn(ROW, 'border-b border-border px-4 pt-3 pb-2 label sm:px-5')}>
          <span>{name}</span>
          <span className="hidden text-center sm:block">Net</span>
          <span className="text-right">USDT</span>
          <span className="text-right">Win</span>
          <span className="text-right">N</span>
        </div>
        {rows.map((b) => {
          const w = (Math.abs(b.realized) / max) * 50
          const active = focus === b.key
          return (
            <Row
              key={b.key}
              {...(onFocus
                ? { type: 'button' as const, 'aria-pressed': active, onClick: () => onFocus(active ? null : b.key) }
                : {})}
              className={cn(
                ROW,
                'items-center gap-y-2 border-b border-hairline px-4 py-2.5 text-left text-sm transition-colors duration-200 sm:px-5',
                onFocus && 'hover:bg-accent/60',
                focus && !active && 'opacity-35',
                active && 'bg-accent',
              )}
            >
              <span className="flex items-center gap-2 font-medium">
                <i
                  className={cn('size-1.5 shrink-0 rounded-full', active ? 'bg-accent-best' : 'bg-transparent')}
                  aria-hidden
                />
                {b.label}
              </span>
              <span className="relative order-last col-span-full h-2 sm:order-none sm:col-span-1">
                <i className="absolute inset-y-[-3px] left-1/2 w-px bg-border" />
                <i
                  className={cn('absolute inset-y-0 rounded-full', b.realized >= 0 ? 'bg-up' : 'bg-down')}
                  style={b.realized >= 0 ? { left: '50%', width: `${w}%` } : { right: '50%', width: `${w}%` }}
                />
              </span>
              <span className={cn('text-right num', tone(b.realized))}>{fmtSigned(b.realized)}</span>
              <span className="text-right num text-muted-foreground">{fmtPct(b.winRate, 0)}</span>
              <span className="text-right num text-muted-foreground">{b.count}</span>
            </Row>
          )
        })}
      </CardContent>
      <CardFooter>
        <span className="num">
          {rows.length} of {buckets.length} {noun} · net <span className={tone(net)}>{fmtSigned(net)}</span>
        </span>
        {limit && buckets.length > limit && (
          <Button variant="ghost" size="xs" onClick={() => setExpanded((e) => !e)}>
            {expanded ? `Top ${limit} only` : `Show all ${buckets.length}`}
          </Button>
        )}
      </CardFooter>
    </Card>
  )
}
