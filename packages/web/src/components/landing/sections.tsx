import { useEffect, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowRight, KeyRound, Radar, ShieldCheck, Table2 } from 'lucide-react'
import { Card, CardContent, CardFooter, CardHeader } from '@/components/dashboard/card'
import { cn } from '@/lib/utils'

// The landing page's longer story, below the board. Every person, quote and figure here is invented to show what the
// page will hold; each one says so on the page ("Placeholder", "Invented example", "Sample") so none passes for real.

/** A running tape of sample verdicts under the hero. Two copies side by side scroll left by exactly one copy. */
const TAPE = [
  ['SOL', 'LEAK', '-13.10'],
  ['HYPE', 'EDGE', '+10.21'],
  ['21:00', 'LEAK', '-33.00'],
  ['BNB', 'EDGE', '+7.89'],
  ['50x', 'LEAK', '-6.69'],
  ['ETH', 'LEAK', '-32.50'],
  ['06:00', 'EDGE', '+4.12'],
  ['ZEC', 'EDGE', '+2.06'],
  ['< 15m', 'EDGE', '+2.98'],
  ['BTC', 'LEAK', '-25.16'],
] as const

export function Tape() {
  const run = (
    <ul className="flex shrink-0 items-center gap-3 pr-3">
      {TAPE.map(([what, verdict, net]) => (
        <li
          key={what}
          className="flex items-center gap-2.5 rounded-full border border-border bg-card px-3.5 py-1.5 text-xs"
        >
          <span className="num font-medium">{what}</span>
          <span className={cn('num', verdict === 'EDGE' ? 'text-up' : 'text-down')}>{net}</span>
          <span
            className={cn(
              'rounded-full px-1.5 py-0.5 num text-[10px] font-medium',
              verdict === 'EDGE' ? 'bg-up/15 text-up' : 'bg-down/15 text-down',
            )}
          >
            {verdict}
          </span>
        </li>
      ))}
    </ul>
  )
  // run only while it is on screen: an off-screen animation is work for nothing
  const ref = useRef<HTMLDivElement>(null)
  const [on, setOn] = useState(true)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => setOn(e.isIntersecting))
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return (
    <div ref={ref} aria-hidden className="group relative overflow-hidden border-y border-border py-3">
      {/* the edges fade into the page */}
      <i className="pointer-events-none absolute inset-y-0 left-0 z-10 w-16 bg-gradient-to-r from-background to-transparent" />
      <i className="pointer-events-none absolute inset-y-0 right-0 z-10 w-16 bg-gradient-to-l from-background to-transparent" />
      <div
        className="tape flex w-max group-hover:[animation-play-state:paused]"
        style={{ animationPlayState: on ? undefined : 'paused' }}
      >
        {run}
        {run}
      </div>
    </div>
  )
}

const STEPS = [
  {
    icon: KeyRound,
    title: 'Connect a read-only key',
    body: 'Paste an OKX API key with read-only permission. It is sealed on our server; the browser never sees it, and it cannot place or move anything.',
    chips: ['read_only', 'no trade', 'no withdraw'],
  },
  {
    icon: Table2,
    title: 'Your history arrives, nothing to log',
    body: 'Closed swap positions, fees, funding and equity come straight from the exchange, newest first. Nothing to type in after a trade.',
    chips: ['entries', 'exits', 'fees', 'funding'],
  },
  {
    icon: Radar,
    title: 'Read the board',
    body: 'Edge by coin, hour, leverage, hold time and side, then a plain-language verdict for each. Click a coin and the whole dashboard narrows to it.',
    chips: ['EDGE', 'LEAK', 'FLAT'],
  },
] as const

export function HowItWorks() {
  return (
    <section className="px-4 py-20 sm:px-8 lg:py-28">
      <div className="mb-10 flex flex-col gap-4 lg:mb-14 lg:max-w-2xl">
        <h2 className="font-display text-4xl leading-[0.98] font-semibold tracking-[-0.035em] text-balance sm:text-5xl">
          From key to verdict in three steps.
        </h2>
        <p className="text-pretty text-muted-foreground">
          No spreadsheet to keep, no trade to log. The exchange already wrote the journal; crypz reads it back to you.
        </p>
      </div>
      <ol className="grid gap-4 lg:grid-cols-3">
        {STEPS.map((s, i) => (
          <li key={s.title}>
            <Card className="h-full">
              <CardHeader title={s.title} aside={<span className="num text-xs text-muted-foreground">0{i + 1}</span>} />
              <CardContent className="flex flex-col gap-5">
                <span className="grid size-10 place-items-center rounded-xl bg-accent">
                  <s.icon className="size-5" strokeWidth={1.5} />
                </span>
                <p className="text-pretty text-muted-foreground">{s.body}</p>
              </CardContent>
              <CardFooter className="justify-start gap-2">
                {s.chips.map((c) => (
                  <span key={c} className="rounded-full bg-accent px-2 py-0.5 num text-[11px] text-foreground">
                    {c}
                  </span>
                ))}
              </CardFooter>
            </Card>
          </li>
        ))}
      </ol>
    </section>
  )
}

/** An invented trader, to show what finding a leak looks like end to end. */
export function Story() {
  const rows: [string, string, string, 'down' | 'up' | 'muted'][] = [
    ['Trades 21:00–23:00', '38', '14', 'muted'],
    ['Win rate', '31%', '57%', 'up'],
    ['Net (USDT)', '-31.40', '+2.10', 'up'],
    ['Leverage on those trades', '20x', '10x', 'muted'],
  ]
  return (
    <section className="grid gap-10 px-4 pb-20 sm:px-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16 lg:pb-28">
      <div className="flex flex-col gap-5">
        <span className="w-fit rounded-full bg-accent px-2.5 py-1 label">Invented example</span>
        <h2 className="font-quote text-4xl leading-[1.02] tracking-[-0.02em] text-balance sm:text-5xl">
          The 21:00 problem.
        </h2>
        <p className="max-w-[44ch] text-pretty text-muted-foreground">
          Rin trades swaps after work. Her week looked fine: some big wins, some small losses. The Hours tab said
          otherwise. Two evening hours, one third of the trades, nearly all of the losses, and the leverage creeping up
          when she was tired.
        </p>
        <p className="max-w-[44ch] text-pretty text-muted-foreground">
          She did not change her strategy. She capped leverage at 10x and stopped taking new entries after 21:00 for
          three weeks. This is what the board showed afterwards.
        </p>
      </div>
      <Card>
        <CardHeader
          title="Rin, before and after"
          aside={<span className="rounded-full bg-accent px-2 py-0.5 label">Synthetic</span>}
        />
        <CardContent className="p-0">
          <div className="grid grid-cols-[minmax(0,1fr)_5.5rem_5.5rem] gap-x-3 border-b border-hairline px-4 py-2.5 label sm:px-5">
            <span />
            <span className="text-right">Before</span>
            <span className="text-right">After</span>
          </div>
          {rows.map(([what, before, after, tone]) => (
            <div
              key={what}
              className="grid grid-cols-[minmax(0,1fr)_5.5rem_5.5rem] items-center gap-x-3 border-b border-hairline px-4 py-3.5 text-sm last:border-b-0 sm:px-5"
            >
              <span>{what}</span>
              <span className="text-right num text-muted-foreground">{before}</span>
              <span className={cn('text-right num font-medium', tone === 'up' && 'text-up')}>{after}</span>
            </div>
          ))}
        </CardContent>
        <CardFooter>
          <span>
            Rin and her numbers are made up. They show the shape of a finding, not a result you should expect.
          </span>
        </CardFooter>
      </Card>
    </section>
  )
}

const COMPARE: { row: string; sheet: string; exchange: string; crypz: string }[] = [
  { row: 'Entering trades', sheet: 'By hand, after each one', exchange: 'Automatic', crypz: 'Automatic' },
  { row: 'Edge by coin, hour, leverage', sheet: 'Pivot tables you build', exchange: 'Not shown', crypz: 'One board' },
  { row: 'Fees and funding in the result', sheet: 'If you remember', exchange: 'Per trade', crypz: 'In every figure' },
  { row: 'Your trades on the chart', sheet: 'Screenshots', exchange: 'One trade at a time', crypz: 'All of them' },
  { row: 'Practise without risk', sheet: 'No', exchange: 'No', crypz: 'Bar-by-bar replay' },
  { row: 'A verdict in plain words', sheet: 'No', exchange: 'No', crypz: 'Yes' },
]

export function Compare() {
  return (
    <section className="px-4 pb-20 sm:px-8 lg:pb-28">
      <Card>
        <CardHeader
          title="Next to what you use now"
          aside={<span className="rounded-full bg-accent px-2 py-0.5 label">Generalised</span>}
        />
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[40rem] text-left text-sm">
            <thead>
              <tr className="border-b border-hairline label [&>th]:px-4 [&>th]:py-3 [&>th]:font-normal sm:[&>th]:px-5">
                <th />
                <th>A spreadsheet</th>
                <th>The exchange’s history tab</th>
                <th className="text-foreground">crypz</th>
              </tr>
            </thead>
            <tbody>
              {COMPARE.map((c) => (
                <tr
                  key={c.row}
                  className="border-b border-hairline last:border-b-0 [&>td]:px-4 [&>td]:py-3.5 sm:[&>td]:px-5"
                >
                  <th scope="row" className="px-4 py-3.5 font-medium sm:px-5">
                    {c.row}
                  </th>
                  <td className="text-muted-foreground">{c.sheet}</td>
                  <td className="text-muted-foreground">{c.exchange}</td>
                  <td className="font-medium">{c.crypz}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
        <CardFooter>
          <span>A fair summary of the usual setups, not a review of any one product.</span>
        </CardFooter>
      </Card>
    </section>
  )
}

const VOICES = [
  {
    quote: 'I thought I was bad at BTC. I was bad at 3 a.m. The hours tab showed me in about four seconds.',
    name: 'Maya Okonkwo',
    role: 'Swing trader · BTC, ETH',
    hue: 295,
  },
  {
    quote: 'Replay with a draggable limit is the first practice tool that felt like placing a real order.',
    name: 'Kenji Aoyama',
    role: 'Futures trader · SOL, HYPE',
    hue: 215,
  },
  {
    quote: 'Fees and funding in every number. My “profitable” month was not. Better to know.',
    name: 'Aleksandra Wrona',
    role: 'Scalper · 10x isolated',
    hue: 45,
  },
] as const

/** A generated stand-in for a face: a head and shoulders in the person's own hue. Not a photograph of anyone. */
function Avatar({ hue, name }: { hue: number; name: string }) {
  return (
    <svg
      viewBox="0 0 40 40"
      role="img"
      aria-label={`Illustrated avatar for ${name}`}
      className="size-10 shrink-0 overflow-hidden rounded-full"
      style={{ '--h': hue } as React.CSSProperties}
    >
      <rect width="40" height="40" className="fill-[oklch(0.86_0.07_var(--h))] dark:fill-[oklch(0.42_0.1_var(--h))]" />
      <circle cx="20" cy="16" r="7" className="fill-[oklch(0.5_0.14_var(--h))] dark:fill-[oklch(0.8_0.12_var(--h))]" />
      <path
        d="M5 40c1-9 7-14 15-14s14 5 15 14z"
        className="fill-[oklch(0.5_0.14_var(--h))] dark:fill-[oklch(0.8_0.12_var(--h))]"
      />
    </svg>
  )
}

export function Voices() {
  return (
    <section className="px-4 pb-20 sm:px-8 lg:pb-28">
      <div className="mb-10 flex flex-wrap items-end justify-between gap-4 lg:mb-14">
        <h2 className="max-w-xl font-display text-4xl leading-[0.98] font-semibold tracking-[-0.035em] text-balance sm:text-5xl">
          What traders say.
        </h2>
        <span className="rounded-full bg-accent px-2.5 py-1 label">
          Placeholder quotes and invented people, not real users
        </span>
      </div>
      <ul className="grid gap-4 lg:grid-cols-3">
        {VOICES.map((v) => (
          <li key={v.name}>
            <Card className="h-full">
              <CardContent className="flex h-full flex-col justify-between gap-8 py-6">
                <blockquote className="font-quote text-xl leading-snug text-pretty">“{v.quote}”</blockquote>
                <div className="flex items-center gap-3">
                  <Avatar hue={v.hue} name={v.name} />
                  <div className="flex flex-col leading-tight">
                    <span className="text-sm font-medium">{v.name}</span>
                    <span className="text-xs text-muted-foreground">{v.role}</span>
                  </div>
                </div>
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
    </section>
  )
}

const FAQ = [
  [
    'Can crypz trade or withdraw from my account?',
    'No. It asks for a read-only key, which OKX itself will not let place orders or move funds. The key is sealed on our server and never sent to your browser.',
  ],
  [
    'Which exchanges work?',
    'OKX today, for USDT swap positions. Binance futures is next. Replay and the Trade chart need no exchange at all, only free market data.',
  ],
  [
    'How far back does my history go?',
    'As far as OKX returns it, which is about three months of closed positions. Keeping history longer than that is on the list for the Desk plan.',
  ],
  ['Is replay free?', 'Yes. Replay, the position size calculator and the public tools need no account and no key.'],
  [
    'How are the verdicts decided?',
    'By fixed rules over your own numbers: what a coin, hour or leverage made after fees and funding, and how often it won. The AI reading, when you ask for it, only cites figures that are in your stats.',
  ],
  [
    'Is this financial advice?',
    'No. It is an analytical aid for reviewing your own trading. It never tells you to buy or sell, and nothing in it is guaranteed.',
  ],
] as const

export function Faq() {
  return (
    <section className="grid gap-10 px-4 py-20 sm:px-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16 lg:py-28">
      <div className="flex flex-col gap-5 lg:sticky lg:top-28 lg:self-start">
        <h2 className="font-display text-4xl leading-[0.98] font-semibold tracking-[-0.035em] text-balance sm:text-5xl">
          Questions, answered.
        </h2>
        <p className="max-w-[40ch] text-pretty text-muted-foreground">
          The short version of how keys, data and verdicts work.
        </p>
        <Link
          to="/tools/position-size"
          className="inline-flex w-fit items-center gap-1.5 text-sm text-foreground hover:underline"
        >
          <ShieldCheck className="size-4" strokeWidth={1.5} /> Try a free tool first <ArrowRight className="size-3.5" />
        </Link>
      </div>
      <div className="flex flex-col gap-3">
        {FAQ.map(([q, a]) => (
          <details
            key={q}
            className="group rounded-xl border border-border bg-card px-4 py-1 open:pb-4 sm:px-5 [&_summary::-webkit-details-marker]:hidden"
          >
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-3.5 font-medium">
              {q}
              <span
                aria-hidden
                className="grid size-6 shrink-0 place-items-center rounded-full bg-accent num text-sm transition-transform group-open:rotate-45"
              >
                +
              </span>
            </summary>
            <p className="max-w-[60ch] text-pretty text-muted-foreground">{a}</p>
          </details>
        ))}
      </div>
    </section>
  )
}
