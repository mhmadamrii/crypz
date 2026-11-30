import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { ExchangeId, Position } from '@crypz/exchanges'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { openPositionsQuery } from '@/lib/queries'
import { OpenPositions } from './open-positions'
import { PositionsTable } from './positions-table'

type Tab = 'running' | 'history'

/** Running trades and the closed history in one card, told apart by a tab in its header. */
export function PositionsPanel({
  exchange,
  history,
  asset,
  className,
}: {
  exchange: ExchangeId
  history: Position[]
  /** The traced asset, when one is selected: both tabs show it only. */
  asset: string | null
  className?: string
}) {
  const [picked, setPicked] = useState<Tab | null>(null)
  // the running tab is polled only while it is the one on screen
  const open = useQuery(openPositionsQuery(picked !== 'history'))
  const running = (open.data?.positions ?? []).filter((p) => p.exchange === exchange && (!asset || p.base === asset))
  // until someone picks a tab, a running trade is what they most likely came to see
  const tab: Tab = picked ?? (running.length > 0 ? 'running' : 'history')

  const tabs = (
    <ToggleGroup
      type="single"
      variant="outline"
      size="sm"
      value={tab}
      onValueChange={(v) => v && setPicked(v as Tab)}
      aria-label="Positions"
    >
      {(
        [
          ['running', 'Running', open.data ? running.length : null],
          ['history', 'History', history.length],
        ] as const
      ).map(([value, label, count]) => (
        <ToggleGroupItem
          key={value}
          value={value}
          className="gap-1.5 px-3 text-xs data-[state=on]:bg-foreground data-[state=on]:text-background"
        >
          {label}
          {count !== null && <span className="num opacity-70">{count}</span>}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )

  if (tab === 'running')
    return (
      <OpenPositions
        title="Positions"
        aside={tabs}
        positions={running}
        loading={open.isPending}
        error={open.isError ? open.error.message : (open.data?.errors[0]?.message ?? null)}
        updatedAt={open.data?.fetchedAt ?? null}
        className={className}
      />
    )
  return <PositionsTable title="Positions" aside={tabs} positions={history} className={className} />
}
