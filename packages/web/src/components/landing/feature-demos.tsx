import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { series } from './candles'
import { useSeen } from './flap'

// The landing page's feature cards: each one is a small working picture of the feature instead of an icon over a
// paragraph. All of it is synthetic and says so ("Illustration" on the section); the motion is CSS on transform and
// opacity, paused when the grid is off screen, and the two that respond to you (position size, the running trade) are
// a few lines of state.

const tint = (hue: number): CSSProperties => ({ '--h': hue }) as CSSProperties

function Card({
  title,
  body,
  hue,
  demo,
  className,
}: {
  title: string
  body: string
  hue: number
  demo: ReactNode
  className?: string
}) {
  return (
    <li className={className}>
      <article
        style={tint(hue)}
        className="group flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-card transition-[transform,border-color] duration-300 hover:-translate-y-0.5 hover:border-foreground/25"
      >
        <div
          className="demo relative min-h-48 flex-1 overflow-hidden border-b border-hairline p-4 sm:p-5"
          style={{
            backgroundImage:
              'radial-gradient(90% 100% at 15% 0%, oklch(var(--hue-l) 0.15 var(--h) / 0.17), transparent 70%)',
          }}
        >
          {demo}
        </div>
        <div className="flex flex-col gap-1.5 p-5">
          <h3 className="font-display text-lg font-semibold tracking-[-0.02em]">{title}</h3>
          <p className="text-sm text-pretty text-muted-foreground">{body}</p>
        </div>
      </article>
    </li>
  )
}

/** Candles with your trades on them: a long, its entry and exit, a fair value gap and a liquidity pool. */
function CandlesDemo() {
  const W = 420
  const H = 190
  const data = useMemo(() => series(34, 11, (t) => (t < 0.45 ? -0.25 : 0.38), 84_400, 1.2), [])
  const lo = Math.min(...data.map((k) => k.l))
  const hi = Math.max(...data.map((k) => k.h))
  const y = (v: number) => 14 + ((hi - v) / (hi - lo)) * (H - 28)
  const step = W / data.length
  const x = (i: number) => i * step + step / 2
  const entry = 13
  const exit = 27
  const pool = Math.max(...data.slice(2, 12).map((k) => k.h))
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full" role="img" aria-label="Candles with a long trade marked">
      <rect
        x={x(entry - 5)}
        width={step * 5}
        y={y(data[entry - 3].h)}
        height={Math.max(8, Math.abs(y(data[entry - 3].h) - y(data[entry - 5].l)))}
        className="fill-accent-best/20"
      />
      <line x1={0} x2={W} y1={y(pool)} y2={y(pool)} strokeDasharray="4 4" className="stroke-down/60" strokeWidth="1" />
      <text x={W - 4} y={y(pool) - 4} textAnchor="end" className="fill-muted-foreground font-mono text-[9px]">
        LIQUIDITY
      </text>
      {data.map((k, i) => {
        const up = k.c >= k.o
        return (
          <g key={i} className={up ? 'text-up' : 'text-down'}>
            <line x1={x(i)} x2={x(i)} y1={y(k.h)} y2={y(k.l)} stroke="currentColor" strokeWidth="1.2" />
            <rect
              x={x(i) - step * 0.3}
              y={y(Math.max(k.o, k.c))}
              width={step * 0.6}
              height={Math.max(1.5, Math.abs(y(k.o) - y(k.c)))}
              rx="1"
              fill="currentColor"
            />
          </g>
        )
      })}
      <g className="mark" style={{ animationDelay: '0.2s' }}>
        <circle cx={x(entry)} cy={y(data[entry].l) + 12} r="7" className="fill-foreground" />
        <text
          x={x(entry)}
          y={y(data[entry].l) + 15.2}
          textAnchor="middle"
          className="fill-background font-mono text-[9px] font-bold"
        >
          L
        </text>
      </g>
      <g className="mark" style={{ animationDelay: '0.5s' }}>
        <rect x={x(exit) - 24} y={y(data[exit].h) - 24} width="48" height="17" rx="8.5" className="fill-up" />
        <text
          x={x(exit)}
          y={y(data[exit].h) - 12.4}
          textAnchor="middle"
          className="fill-background font-mono text-[10px] font-bold"
        >
          +4.2%
        </text>
      </g>
    </svg>
  )
}

/** Replay: candles exist only up to the cursor; move across the card and the next bars appear, move back and they go. */
function ReplayDemo() {
  const data = useMemo(() => series(26, 5, (t) => (t < 0.5 ? 0.3 : -0.3), 84_400, 1), [])
  const W = 300
  const H = 150
  const lo = Math.min(...data.map((k) => k.l))
  const hi = Math.max(...data.map((k) => k.h))
  const y = (v: number) => 10 + ((hi - v) / (hi - lo)) * (H - 20)
  const step = W / data.length
  const START = 0
  const [n, setN] = useState(START)
  const at = (clientX: number, el: Element) => {
    const r = el.getBoundingClientRect()
    setN(Math.min(data.length, Math.max(START, Math.floor(((clientX - r.left) / r.width) * data.length))))
  }
  return (
    <div
      className="relative h-full cursor-col-resize touch-pan-y"
      tabIndex={0}
      role="group"
      aria-label="Replay: move across, or use the arrow keys, to reveal the next bars"
      onPointerMove={(e) => at(e.clientX, e.currentTarget)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') setN((v) => Math.min(data.length, v + 1))
        else if (e.key === 'ArrowLeft') setN((v) => Math.max(START, v - 1))
        else return
        e.preventDefault()
      }}
    >
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-full w-full"
        role="img"
        aria-label="Candles revealed one bar at a time"
      >
        {data.slice(0, n).map((k, i) => (
          <g key={i} className={k.c >= k.o ? 'text-up' : 'text-down'}>
            <line
              x1={i * step + step / 2}
              x2={i * step + step / 2}
              y1={y(k.h)}
              y2={y(k.l)}
              stroke="currentColor"
              strokeWidth="1.2"
            />
            <rect
              x={i * step + step * 0.2}
              y={y(Math.max(k.o, k.c))}
              width={step * 0.6}
              height={Math.max(1.5, Math.abs(y(k.o) - y(k.c)))}
              rx="1"
              fill="currentColor"
            />
          </g>
        ))}
        <line x1={n * step} x2={n * step} y1="0" y2={H} className="stroke-foreground" strokeWidth="1.5" />
        <rect x={n * step} y="0" width={W - n * step} height={H} className="fill-foreground/[0.04]" />
      </svg>
      <span aria-hidden className="pointer-events-none absolute right-1 bottom-1 num text-[10px] text-muted-foreground">
        {n === 0 ? 'move across to reveal →' : n < data.length ? 'keep going →' : 'all revealed'}
      </span>
    </div>
  )
}

/** A running trade that moves: mark price walks, the result and the distance to liquidation follow. */
function RunningDemo() {
  const [ref, seen] = useSeen<HTMLDivElement>()
  const [mark, setMark] = useState(60_004.5)
  useEffect(() => {
    if (!seen || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const id = setInterval(() => setMark((m) => Math.round((m + (Math.random() - 0.48) * 34) * 10) / 10), 1500)
    return () => clearInterval(id)
  }, [seen])
  const entry = 59_933
  const size = 0.04
  const upl = (mark - entry) * size
  const roe = ((mark - entry) / entry) * 10 * 100
  const liq = 54_198.1
  const toLiq = ((mark - liq) / mark) * 100
  const up = upl >= 0
  return (
    <div ref={ref} className="flex h-full flex-col justify-between gap-4">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 num text-sm font-medium">
          <i aria-hidden className="size-2 rounded-full bg-up motion-safe:animate-pulse" />
          BTC-USDT-SWAP
        </span>
        <span className="rounded-full bg-up/15 px-2 py-0.5 num text-[11px] text-up">LONG 10x</span>
      </div>
      <div>
        <p className={cn('num text-4xl font-medium tracking-tight transition-colors', up ? 'text-up' : 'text-down')}>
          {upl >= 0 ? '+' : '-'}
          {Math.abs(upl).toFixed(4)}
        </p>
        <p className="mt-1 num text-xs text-muted-foreground">
          mark {mark.toLocaleString('en-US', { minimumFractionDigits: 1 })} · ROE{' '}
          <span className={up ? 'text-up' : 'text-down'}>{roe.toFixed(2)}%</span>
        </p>
      </div>
      <div>
        <div className="mb-1.5 flex justify-between num text-[11px] text-muted-foreground">
          <span>liq {liq.toLocaleString('en-US')}</span>
          <span>{toLiq.toFixed(1)}% away</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-accent">
          <div
            className="h-full rounded-full bg-gradient-to-r from-down via-accent-risk to-up transition-[width] duration-700"
            style={{ width: `${Math.min(100, toLiq * 4)}%` }}
          />
        </div>
      </div>
    </div>
  )
}

/** Scenarios ranked by evidence: filled segments say how much backs each, never a percentage. */
function IntelDemo() {
  const [ref, seen] = useSeen<HTMLDivElement>()
  const rows = [
    { name: 'Range holds', rank: 'Favored', fill: 4, tone: 'bg-up', tag: 'bg-up/15 text-up' },
    {
      name: 'Breakout above resistance',
      rank: 'Possible',
      fill: 2,
      tone: 'bg-accent-risk',
      tag: 'bg-accent-risk/15 text-accent-risk',
    },
    { name: 'Breakdown through support', rank: 'Less likely', fill: 1, tone: 'bg-down', tag: 'bg-down/15 text-down' },
  ]
  return (
    <div ref={ref} className="flex h-full flex-col justify-center gap-3.5">
      {rows.map((r, i) => (
        <div key={r.name} className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-medium">{r.name}</span>
            <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-medium', r.tag)}>{r.rank}</span>
          </div>
          <div className="flex gap-1">
            {Array.from({ length: 5 }, (_, s) => (
              <i
                key={s}
                className={cn(
                  'h-2 flex-1 origin-left rounded-full bg-accent transition-transform duration-500',
                  s < r.fill && cn(r.tone, seen ? 'scale-x-100' : 'scale-x-0'),
                )}
                style={{ transitionDelay: `${i * 160 + s * 70}ms` }}
              />
            ))}
          </div>
        </div>
      ))}
      <p className="num text-[11px] text-muted-foreground">evidence behind each, from fixed rules</p>
    </div>
  )
}

/** A workspace grid: tiles of different sizes, one lifted as if being dragged into place. */
function WidgetsDemo() {
  const bids = [78, 64, 52, 40, 30]
  const asks = [34, 46, 58, 72, 86]
  return (
    <div className="grid h-full grid-cols-3 grid-rows-2 gap-2.5">
      <div className="col-span-2 flex flex-col justify-center gap-1 rounded-lg border border-border bg-background/70 p-2.5">
        {asks.map((w, i) => (
          <i key={i} className="h-1.5 rounded-full bg-down/60" style={{ width: `${w}%`, marginLeft: 'auto' }} />
        ))}
        {bids.map((w, i) => (
          <i key={i} className="h-1.5 rounded-full bg-up/60" style={{ width: `${w}%`, marginLeft: 'auto' }} />
        ))}
      </div>
      <div className="widget-lift flex flex-col justify-between rounded-lg border border-foreground/30 bg-card p-2.5 shadow-lg shadow-black/20">
        <span className="label">Funding</span>
        <span className="num text-lg text-up">+0.010%</span>
      </div>
      <div className="rounded-lg border border-border bg-background/70 p-2.5">
        <svg viewBox="0 0 60 28" className="h-full w-full" aria-hidden>
          <path
            d="M0 22 L10 18 L20 20 L30 9 L40 12 L50 4 L60 7"
            fill="none"
            strokeWidth="1.6"
            className="stroke-accent-best"
            strokeLinejoin="round"
          />
        </svg>
      </div>
      <div className="col-span-2 flex items-end gap-1 rounded-lg border border-border bg-background/70 p-2.5">
        {[30, 55, 20, 80, 45, 25, 65, 38, 90, 28, 50, 70].map((h, i) => (
          <i
            key={i}
            className={cn('flex-1 rounded-sm', i % 3 === 1 ? 'bg-down/70' : 'bg-up/70')}
            style={{ height: `${h}%` }}
          />
        ))}
      </div>
    </div>
  )
}

/** A position-size calculator you can move: the risk slider changes the size and the margin. */
function SizeDemo() {
  const [risk, setRisk] = useState(1)
  const equity = 1000
  const stop = 1.5
  const riskUsd = (equity * risk) / 100
  const notional = riskUsd / (stop / 100)
  return (
    <div className="flex h-full flex-col justify-between gap-3">
      <div className="flex items-end justify-between">
        <div>
          <p className="label">Position</p>
          <p className="num text-3xl font-medium tracking-tight">${Math.round(notional).toLocaleString('en-US')}</p>
        </div>
        <div className="text-right num text-xs text-muted-foreground">
          <p>
            margin at 10x <span className="text-foreground">${Math.round(notional / 10)}</span>
          </p>
          <p>
            you lose <span className="text-down">${riskUsd.toFixed(2)}</span> at the stop
          </p>
        </div>
      </div>
      <label className="flex flex-col gap-2">
        <span className="flex justify-between num text-xs text-muted-foreground">
          <span>risk per trade</span>
          <span className="text-foreground">
            {risk.toFixed(2)}% of ${equity.toLocaleString('en-US')}
          </span>
        </span>
        <input
          type="range"
          min={0.25}
          max={3}
          step={0.25}
          value={risk}
          onChange={(e) => setRisk(Number(e.target.value))}
          aria-label="Risk per trade, percent of equity"
          className="size-range"
        />
        <span className="flex justify-between num text-[11px] text-muted-foreground">
          <span>stop {stop}% away</span>
          <span>drag it</span>
        </span>
      </label>
    </div>
  )
}

/** A run of closes as dots, the longest losing run bracketed, and the drawdown it dug. */
function StreaksDemo() {
  const [ref, seen] = useSeen<HTMLDivElement>()
  const dots = useMemo(() => {
    let s = 9
    const r = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296
    const out = Array.from({ length: 40 }, () => r() > 0.46)
    for (let i = 17; i < 23; i++) out[i] = false
    return out
  }, [])
  // the longest losing run, to bracket
  let best = { at: 0, len: 0 }
  for (let i = 0, run = 0; i < dots.length; i++) {
    run = dots[i] ? 0 : run + 1
    if (run > best.len) best = { at: i - run + 1, len: run }
  }
  return (
    <div ref={ref} className="flex h-full flex-col justify-between gap-4">
      <div className="grid grid-cols-[repeat(20,minmax(0,1fr))] gap-1.5">
        {dots.map((win, i) => (
          <i
            key={i}
            className={cn(
              'aspect-square rounded-full transition-[opacity,transform] duration-500',
              win ? 'bg-up' : 'bg-down',
              seen ? 'scale-100 opacity-100' : 'scale-50 opacity-0',
              i >= best.at &&
                i < best.at + best.len &&
                'ring-2 ring-foreground/70 ring-offset-2 ring-offset-transparent',
            )}
            style={{ transitionDelay: `${i * 22}ms` }}
          />
        ))}
      </div>
      <div className="flex items-end justify-between gap-4">
        <div>
          <p className="label">Longest loss run</p>
          <p className="num text-2xl font-medium">{best.len}</p>
        </div>
        <svg viewBox="0 0 120 40" className="h-10 w-28" aria-hidden>
          <path d="M0 6 L24 10 L44 8 L60 30 L76 34 L96 20 L120 24 L120 40 L0 40 Z" className="fill-down/20" />
          <path
            d="M0 6 L24 10 L44 8 L60 30 L76 34 L96 20 L120 24"
            fill="none"
            strokeWidth="1.6"
            className="stroke-down"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    </div>
  )
}

/** A question that types itself and an answer that cites its figures, on a loop. */
function AskDemo() {
  return (
    <div className="flex h-full flex-col justify-center gap-3">
      <div className="ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-foreground px-3.5 py-2 text-sm text-background">
        <span className="ask-type inline-block overflow-hidden align-bottom whitespace-nowrap">Why was March red?</span>
      </div>
      <div className="ask-answer max-w-[92%] rounded-2xl rounded-bl-md border border-border bg-background/80 px-3.5 py-2.5 text-sm text-pretty">
        ETH took 41 trades at a 46% win rate and lost more than any other coin.
        <span className="mt-2 flex flex-wrap gap-1.5">
          <span className="rounded-full bg-down/15 px-2 py-0.5 num text-[11px] text-down">ETH −32.50</span>
          <span className="rounded-full bg-accent px-2 py-0.5 num text-[11px] text-muted-foreground">
            from your stats
          </span>
        </span>
      </div>
    </div>
  )
}

export function Features() {
  // the demos animate only while the grid is on screen
  const ref = useRef<HTMLDivElement>(null)
  const [live, setLive] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => setLive(e.isIntersecting), { rootMargin: '80px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return (
    <section className="px-4 pb-20 sm:px-8 lg:pb-28">
      <div className="mb-10 flex flex-wrap items-end justify-between gap-4 lg:mb-14">
        <div className="flex flex-col gap-4 lg:max-w-2xl">
          <h2 className="font-display text-4xl leading-[0.98] font-semibold tracking-[-0.035em] text-balance sm:text-5xl">
            Review, rehearse, then trade.
          </h2>
          <p className="text-pretty text-muted-foreground">
            One desk for what you did, what is open, and what you should practise next.
          </p>
        </div>
        <span className="rounded-full bg-accent px-2.5 py-1 label">Illustrations · synthetic data</span>
      </div>
      <div ref={ref} data-live={live} className="feature-grid">
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
          <Card
            className="sm:col-span-2 lg:col-span-4"
            hue={295}
            title="Your trades on the candles"
            body="Every entry and exit marked on the chart, with fair value gaps, order blocks, liquidity pools, sweeps, market structure and sessions one click away."
            demo={<CandlesDemo />}
          />
          <Card
            className="sm:col-span-2 lg:col-span-2"
            hue={215}
            title="Replay any day"
            body="Candles arrive a bar at a time. Place a limit, drag it, set a stop. Nothing past the cursor exists until you step."
            demo={<ReplayDemo />}
          />
          <Card
            className="lg:col-span-2"
            hue={160}
            title="Running trades, live"
            body="What is open right now, with mark, liquidation price and unrealized result, refreshed every ten seconds."
            demo={<RunningDemo />}
          />
          <Card
            className="lg:col-span-2"
            hue={75}
            title="Market intelligence"
            body="Trend, volatility and key levels read by fixed rules, with scenarios ranked by how much evidence backs them."
            demo={<IntelDemo />}
          />
          <Card
            className="sm:col-span-2 lg:col-span-2"
            hue={335}
            title="A workspace of widgets"
            body="Order-book liquidity, footprint, funding, liquidations and more, arranged on a grid you keep."
            demo={<WidgetsDemo />}
          />
          <Card
            className="lg:col-span-2"
            hue={190}
            title="Position size"
            body="Equity, risk and stop in, size and liquidation out. Free, no account."
            demo={<SizeDemo />}
          />
          <Card
            className="lg:col-span-2"
            hue={45}
            title="Streaks, drawdown, payoff"
            body="Average win against average loss, your longest runs, and the drawdown that shaped your curve."
            demo={<StreaksDemo />}
          />
          <Card
            className="sm:col-span-2 lg:col-span-2"
            hue={255}
            title="Ask about your trades"
            body="An AI reading of your own stats that cites only figures it was given, and says when it cannot."
            demo={<AskDemo />}
          />
        </ul>
      </div>
    </section>
  )
}
