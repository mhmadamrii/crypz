import { useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import type { Bucket, Stats } from '@crypz/exchanges'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/utils'
import { FlapCell, useFlap, useSeen, type Tone } from './flap'

// The landing page's proof: a trader's history read off a departures board. One row per coin (or hour, leverage, hold
// time, side), with what it made, how often it won, how many trades, and a verdict. Pick another dimension and the
// board flips to it. The numbers are the same edge breakdown the dashboard computes, here from synthetic sample data.

const ROWS = 7
/** Cells per column; the board is a fixed grid so a change of dimension never moves anything. */
const COLS = { label: 8, net: 7, win: 4, n: 4, verdict: 4 } as const

type Dimension = {
  id: string
  tab: string
  head: string
  buckets: (s: Stats) => Bucket[]
  label: (b: Bucket) => string
}

const DIMENSIONS: Dimension[] = [
  { id: 'asset', tab: 'Coins', head: 'COIN', buckets: (s) => s.byInstrument, label: (b) => b.label },
  { id: 'hour', tab: 'Hours', head: 'HOUR', buckets: (s) => s.byHour, label: (b) => b.label },
  { id: 'lev', tab: 'Leverage', head: 'LEV', buckets: (s) => s.byLeverage, label: (b) => b.label },
  { id: 'hold', tab: 'Hold', head: 'HELD', buckets: (s) => s.byHold, label: (b) => b.label.replace('–', '-') },
  { id: 'side', tab: 'Side', head: 'SIDE', buckets: (s) => s.bySide, label: (b) => b.label },
]

type Cell = { ch: string; tone: Tone }
type Row = { cells: Cell[]; spoken: string[] }

const pad = (s: string, n: number, right = false) =>
  right ? s.slice(-n).padStart(n, ' ') : s.slice(0, n).padEnd(n, ' ')

/** The biggest movers first (by what they made or lost), then best to worst, so edges lead and leaks close the board. */
function pick(buckets: Bucket[]) {
  return [...buckets]
    .filter((b) => b.count > 0)
    .sort((a, b) => Math.abs(b.realized) - Math.abs(a.realized))
    .slice(0, ROWS)
    .sort((a, b) => b.realized - a.realized)
}

function toRow(label: string, b: Bucket): Row {
  const sign: Tone = b.realized > 0 ? 'up' : b.realized < 0 ? 'down' : 'muted'
  const net = `${b.realized < 0 ? '-' : '+'}${Math.abs(b.realized).toFixed(2)}`
  const win = `${Math.round(b.winRate * 100)}%`
  const verdict = b.realized > 0 ? 'EDGE' : b.realized < 0 ? 'LEAK' : 'FLAT'
  const parts: [string, number, Tone, boolean][] = [
    [label.toUpperCase(), COLS.label, 'ink', false],
    [net, COLS.net, sign, true],
    [win, COLS.win, 'muted', true],
    [String(b.count), COLS.n, 'muted', true],
    [verdict, COLS.verdict, sign, false],
  ]
  return {
    spoken: [label, net, win, String(b.count), verdict],
    cells: parts.flatMap(([text, n, tone, right]) => [...pad(text, n, right)].map((ch) => ({ ch, tone }))),
  }
}

const BLANK: Row = {
  spoken: [],
  cells: Object.values(COLS).flatMap((n) => Array.from({ length: n }, () => ({ ch: ' ', tone: 'ink' as Tone }))),
}

export function EdgeBoard({ stats, trades, className }: { stats: Stats; trades: number; className?: string }) {
  const [dim, setDim] = useState(DIMENSIONS[0].id)
  const d = DIMENSIONS.find((x) => x.id === dim)!
  const rows = useMemo(() => {
    const out = pick(d.buckets(stats)).map((b) => toRow(d.label(b), b))
    while (out.length < ROWS) out.push(BLANK)
    return out
  }, [d, stats])

  const [ref, seen] = useSeen<HTMLDivElement>()
  const flat = useMemo(() => rows.flatMap((r) => r.cells), [rows])
  const shown = useFlap(
    flat.map((c) => c.ch),
    seen,
  )
  const perRow = flat.length / ROWS

  // the heads sit over their columns, in the same units as the cells
  const heads = [d.head, 'NET USDT', 'WIN', 'N', 'CALL']

  return (
    <figure ref={ref} className={cn('overflow-hidden rounded-2xl border border-border bg-card', className)}>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-hairline px-4 py-3 sm:px-6">
        <figcaption className="flex items-center gap-2.5 text-sm font-medium">
          <span aria-hidden className="size-2 rounded-full bg-up motion-safe:animate-pulse" />
          Edge board
          <span className="rounded-full bg-accent px-2 py-0.5 label">Sample data</span>
        </figcaption>
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={dim}
          onValueChange={(v) => v && setDim(v)}
          aria-label="What the board shows"
        >
          {DIMENSIONS.map((x) => (
            <ToggleGroupItem
              key={x.id}
              value={x.id}
              className="px-3 text-xs data-[state=on]:bg-foreground data-[state=on]:text-background"
            >
              {x.tab}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      {/* the flaps: 15px type on phones, growing with the screen; the cell grid never changes shape */}
      <div className="overflow-x-auto px-4 py-5 sm:px-6 sm:py-7">
        <div aria-hidden className="mx-auto w-max text-[13px] sm:text-[17px] lg:text-[22px] xl:text-[26px]">
          <div className="mb-[.7em] flex gap-[.9em] font-mono text-[.42em] tracking-[0.12em] text-muted-foreground">
            {Object.values(COLS).map((n, i) => (
              <span
                key={i}
                style={{ width: `calc(${n} * 1.12em + ${n - 1} * .12em)` }}
                className={cn('block', i === 0 || i === 4 ? 'text-left' : 'text-right')}
              >
                {heads[i]}
              </span>
            ))}
          </div>
          <div className="flex flex-col gap-[.3em]">
            {rows.map((_, r) => {
              let at = r * perRow
              return (
                <div key={r} className="flex gap-[.9em]">
                  {Object.values(COLS).map((n, i) => (
                    <div key={i} className="flex gap-[.12em]">
                      {Array.from({ length: n }, () => {
                        const k = at++
                        return <FlapCell key={k} {...shown[k]} tone={flat[k].tone} />
                      })}
                    </div>
                  ))}
                </div>
              )
            })}
          </div>
        </div>

        {/* the same numbers as text, for search engines and screen readers */}
        <table className="sr-only">
          <caption>Sample edge breakdown by {d.tab.toLowerCase()}</caption>
          <thead>
            <tr>
              <th>{d.head}</th>
              <th>Net USDT</th>
              <th>Win rate</th>
              <th>Trades</th>
              <th>Call</th>
            </tr>
          </thead>
          <tbody>
            {rows
              .filter((r) => r.spoken.length)
              .map((r, i) => (
                <tr key={i}>
                  {r.spoken.map((s, j) => (
                    <td key={j}>{s}</td>
                  ))}
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-hairline px-4 py-3 text-xs text-muted-foreground sm:px-6">
        <span className="num">{trades} synthetic trades · your own board fills from your OKX history</span>
        <Link
          to="/login"
          search={{ mode: 'signup' }}
          className="inline-flex items-center gap-1 text-foreground hover:underline"
        >
          Fill it with yours <ArrowRight className="size-3.5" />
        </Link>
      </div>
    </figure>
  )
}
