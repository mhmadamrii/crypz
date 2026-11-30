import { useMemo, useState } from 'react'
import type { Position } from '@crypz/exchanges'
import { cn } from '@/lib/utils'
import { Card, CardContent, CardFooter, CardHeader } from './card'
import { fmtSigned, startOfDay, tone } from '@/lib/format'

type Session = {
  day: number
  positions: Position[]
  net: number
  wins: number
  elevatedLeverage: boolean
}

type Props = {
  /** Oldest first. */
  positions: Position[]
  focus: string | null
  className?: string
  /** Shown beside the title. */
  aside?: React.ReactNode
}

/** A session run meaningfully hotter than this product's typical ~10x isolated swaps. */
const ELEVATED_LEVERAGE = 20

const fmtDay = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })

function groupSessions(positions: Position[]): Session[] {
  const map = new Map<number, Position[]>()
  for (const p of positions) {
    const day = startOfDay(p.closedAt)
    if (!map.has(day)) map.set(day, [])
    map.get(day)!.push(p)
  }
  return [...map.entries()]
    .sort(([a], [b]) => a - b)
    .map(([day, ps]) => ({
      day,
      positions: ps,
      net: ps.reduce((s, p) => s + p.realizedPnl, 0),
      wins: ps.filter((p) => p.realizedPnl > 0).length,
      elevatedLeverage: ps.some((p) => p.leverage >= ELEVATED_LEVERAGE),
    }))
}

/**
 * One bar per trading session (calendar day) around a zero line: a win session rises above it, a loss session
 * falls below it, both on the same scale, so the picture says which way each day went and by how much. The scale
 * is the real best and worst day, so no bar is clipped; the plot has a fixed height, so it never follows whatever
 * sits beside it as the data is filtered. Violet marks the personal-best session; amber a session at elevated
 * leverage, dotted at the bar's outer end.
 */
export function SessionTrace({ positions, focus, className, aside }: Props) {
  const [hover, setHover] = useState<Session | null>(null)

  const sessions = useMemo(() => groupSessions(positions), [positions])
  // percent of the plot's height below the zero line, and the span the bars share
  const { base, span } = useMemo(() => {
    const up = Math.max(0, ...sessions.map((s) => s.net))
    const down = Math.max(0, ...sessions.map((s) => -s.net))
    const span = up + down || 1
    return { base: (down / span) * 100, span }
  }, [sessions])
  const best = useMemo(
    () => sessions.reduce<Session | null>((b, s) => (s.net > 0 && (!b || s.net > b.net) ? s : b), null),
    [sessions],
  )

  const shown = hover ?? sessions[sessions.length - 1] ?? null
  const inFocus = (s: Session) => !focus || s.positions.some((p) => p.base === focus)

  return (
    <Card className={className}>
      <CardHeader title="Session trace" aside={aside} />
      <CardContent className="pt-6">
        <div
          role="group"
          aria-label={`${sessions.length} trading sessions, oldest first`}
          className="relative flex h-64 min-w-0 items-stretch gap-[2px] sm:h-80 sm:gap-[3px]"
          onMouseLeave={() => setHover(null)}
        >
          {sessions.length ? (
            <>
              {/* the zero line, behind the bars */}
              <i aria-hidden className="absolute inset-x-0 h-px bg-border" style={{ bottom: `${base}%` }} />
              {sessions.map((s, i) => {
                const isBest = best?.day === s.day
                const win = s.net >= 0
                const size = (Math.abs(s.net) / span) * 100
                const edge = { [win ? 'bottom' : 'top']: `${win ? base : 100 - base}%` }
                return (
                  <button
                    key={s.day}
                    type="button"
                    onMouseEnter={() => setHover(s)}
                    onFocus={() => setHover(s)}
                    aria-label={`${fmtDay(s.day)}: ${s.positions.length} trades, ${fmtSigned(s.net)} USDT${isBest ? ', personal best' : ''}${s.elevatedLeverage ? ', elevated leverage' : ''}`}
                    className={cn(
                      'cell-in group relative min-w-[3px] flex-1 rounded-sm transition-opacity duration-300 outline-none hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-ring',
                      !inFocus(s) && 'opacity-20',
                    )}
                    style={{ animationDelay: `${Math.min(i * 10, 900)}ms` }}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        'absolute inset-x-0 min-h-[3px] rounded-[2px] transition-colors',
                        isBest
                          ? 'bg-accent-best'
                          : win
                            ? 'bg-up/80 group-hover:bg-up'
                            : 'bg-down/80 group-hover:bg-down',
                      )}
                      style={{ ...edge, height: `${size}%` }}
                    />
                    {s.elevatedLeverage && (
                      <span
                        aria-hidden
                        className="absolute left-1/2 size-1.5 -translate-x-1/2 rounded-full bg-accent-risk"
                        style={{
                          [win ? 'bottom' : 'top']: `calc(${win ? base : 100 - base}% + ${size}% + 3px)`,
                        }}
                      />
                    )}
                  </button>
                )
              })}
            </>
          ) : (
            <span className="flex h-full w-full items-center justify-center text-sm text-muted-foreground">
              No closed sessions in this range.
            </span>
          )}
        </div>
      </CardContent>

      <CardFooter className="text-sm">
        {shown ? (
          <>
            <span className="num font-medium">{fmtDay(shown.day)}</span>
            <span className="text-muted-foreground">
              {shown.positions.length} trade{shown.positions.length === 1 ? '' : 's'} · {shown.wins}W ·{' '}
              {shown.positions.length - shown.wins}L
            </span>
            {best?.day === shown.day && (
              <span className="rounded-full bg-accent-best/15 px-2 py-0.5 text-xs font-medium text-accent-best">
                Personal best
              </span>
            )}
            {shown.elevatedLeverage && (
              <span className="rounded-full bg-accent-risk/15 px-2 py-0.5 text-xs font-medium text-accent-risk">
                Elevated leverage
              </span>
            )}
            <span className={cn('ml-auto num font-medium', tone(shown.net))}>{fmtSigned(shown.net)}</span>
          </>
        ) : (
          <span className="text-muted-foreground">No closed sessions in this range.</span>
        )}
      </CardFooter>
    </Card>
  )
}

export function SessionTraceLegend() {
  return (
    <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
      <span className="flex items-center gap-1.5">
        <i className="size-2.5 rounded-sm bg-up/70" /> Win session
      </span>
      <span className="flex items-center gap-1.5">
        <i className="size-2.5 rounded-sm bg-down/70" /> Loss session
      </span>
      <span className="flex items-center gap-1.5">
        <i className="size-2.5 rounded-sm bg-accent-best" /> Personal best
      </span>
      <span className="flex items-center gap-1.5">
        <i className="size-1.5 rounded-full bg-accent-risk" /> Elevated leverage
      </span>
    </div>
  )
}
