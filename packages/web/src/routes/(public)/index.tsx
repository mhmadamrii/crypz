import { useMemo } from 'react'
import { Link, createFileRoute } from '@tanstack/react-router'
import { ArrowRight, Rewind } from 'lucide-react'
import { computeStats, deriveInsights } from '@crypz/exchanges'
import { Card, CardContent, CardFooter, CardHeader } from '@/components/dashboard/card'
import { EdgeBoard } from '@/components/landing/edge-board'
import { FlapLine } from '@/components/landing/flap'
import { Pricing } from '@/components/landing/pricing'
import { Features } from '@/components/landing/feature-demos'
import { Compare, Faq, HowItWorks, Story, Tape, Voices } from '@/components/landing/sections'
import { ReplayBand } from '@/components/landing/replay-band'
import { Button } from '@/components/ui/button'
import { useSignedIn } from '@/lib/auth-client'
import { samplePositions } from '@/lib/sample'
import { SITE_NAME, SITE_URL, seo } from '@/lib/seo'
import { cn } from '@/lib/utils'

export const Route = createFileRoute('/(public)/')({
  head: () => ({
    ...seo({
      title: 'crypz · See where your money went. Trading journal and bar-by-bar replay for crypto traders',
      description:
        'Turn your OKX position history into an honest edge report: win rate, fees, funding, best and worst coins, hours and leverage. Then practise on real candles with bar-by-bar replay and drawing tools.',
      path: '/',
    }),
    scripts: [
      {
        type: 'application/ld+json',
        children: JSON.stringify({
          '@context': 'https://schema.org',
          '@type': 'WebApplication',
          name: SITE_NAME,
          url: SITE_URL,
          applicationCategory: 'FinanceApplication',
          operatingSystem: 'Web',
          description:
            'Trading journal and edge report built from your exchange history, with bar-by-bar replay of real candles.',
          offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        }),
      },
    ],
  }),
  component: Landing,
})

const ROADMAP: { name: string; what: string; state: 'Live' | 'Next' | 'Planned' }[] = [
  { name: 'OKX', what: 'Closed swap positions and account equity, read-only key', state: 'Live' },
  { name: 'Trade chart', what: 'Your entries and exits on the candles', state: 'Live' },
  { name: 'Replay', what: 'Bar-by-bar practice with stops, leverage and drawing tools', state: 'Live' },
  { name: 'Position size', what: 'Size a trade from equity, risk and stop', state: 'Live' },
  { name: 'Binance', what: 'Futures position history', state: 'Next' },
  { name: 'AI insights', what: 'Ask questions about your own trades', state: 'Planned' },
]

/** A status as a pill: green and pulsing while live, outlined while next, faint while planned. */
function StatePill({ state }: { state: (typeof ROADMAP)[number]['state'] }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium',
        state === 'Live' && 'bg-up/15 text-up',
        state === 'Next' && 'text-foreground shadow-[inset_0_0_0_1px_var(--border)]',
        state === 'Planned' && 'bg-accent text-muted-foreground',
      )}
    >
      {state === 'Live' && <i aria-hidden className="size-1.5 rounded-full bg-up motion-safe:animate-pulse" />}
      {state}
    </span>
  )
}

function Ctas({ className }: { className?: string }) {
  // a signed-in visitor already has an account; send them to it instead of the sign-up form
  const signedIn = useSignedIn()
  return (
    <div className={cn('flex flex-wrap gap-3', className)}>
      <Button asChild size="lg" className="rounded-full px-6">
        {signedIn ? (
          <Link to="/$exchange/overview" params={{ exchange: 'okx' }}>
            Open dashboard <ArrowRight />
          </Link>
        ) : (
          <Link to="/login" search={{ mode: 'signup' }}>
            Create account <ArrowRight />
          </Link>
        )}
      </Button>
      <Button asChild size="lg" variant="outline" className="rounded-full px-6">
        <Link to="/trade/replay">
          <Rewind /> Try Replay
        </Link>
      </Button>
    </div>
  )
}

const TAG: Record<string, string> = {
  edge: 'bg-up/15 text-up',
  leak: 'bg-down/15 text-down',
}

function Landing() {
  const positions = useMemo(() => samplePositions(), [])
  const stats = useMemo(() => computeStats(positions), [positions])
  const insights = useMemo(() => deriveInsights(stats).slice(0, 4), [stats])

  return (
    <div>
      <main>
        <section className="glow px-4 pt-12 pb-14 sm:px-8 lg:pt-20 lg:pb-20">
          <div className="grid gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)] lg:items-end lg:gap-16">
            <h1 className="font-signage text-7xl leading-[0.84] font-bold tracking-[-0.01em] text-balance uppercase sm:text-9xl 2xl:text-[11rem]">
              Where did your money go?
            </h1>
            <div className="flex flex-col gap-6">
              <p className="max-w-[44ch] text-lg text-pretty text-muted-foreground">
                crypz reads your position history straight from the exchange and puts it on one board: the coins that
                pay, the hours that leak, the leverage that burns. No spreadsheets, no manual journal.
              </p>
              <Ctas />
            </div>
          </div>

          <EdgeBoard stats={stats} trades={positions.length} className="mt-12 lg:mt-16" />
        </section>

        <Tape />

        <ReplayBand />

        <HowItWorks />

        <Features />

        <section className="grid gap-10 px-4 py-20 sm:px-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16 lg:py-28">
          <div className="flex flex-col gap-5 lg:sticky lg:top-28 lg:self-start">
            <h2 className="font-display text-4xl leading-[0.98] font-semibold tracking-[-0.035em] text-balance sm:text-5xl">
              Plain verdicts, not another chart.
            </h2>
            <p className="max-w-[40ch] text-pretty text-muted-foreground">
              Leaks and edges written out in a sentence, so you know what to change next session instead of staring at a
              dashboard.
            </p>
          </div>
          <Card>
            <CardHeader
              title="Readouts"
              aside={<span className="rounded-full bg-accent px-2 py-0.5 label">Sample</span>}
            />
            <CardContent className="p-0">
              <ol>
                {insights.map((i, n) => (
                  <li
                    key={n}
                    className="flex items-start gap-4 border-b border-hairline px-4 py-4 last:border-b-0 sm:px-5"
                  >
                    <span
                      className={cn(
                        'mt-0.5 w-12 shrink-0 rounded-md py-0.5 text-center num text-[11px] font-medium uppercase',
                        TAG[i.tone] ?? 'bg-accent text-muted-foreground',
                      )}
                    >
                      {i.tone === 'edge' ? 'Edge' : i.tone === 'leak' ? 'Leak' : 'Note'}
                    </span>
                    <span className="text-pretty">{i.text}</span>
                  </li>
                ))}
              </ol>
            </CardContent>
            <CardFooter>
              <span>All figures on this page are synthetic sample data.</span>
            </CardFooter>
          </Card>
        </section>

        <Story />

        <Compare />

        <Voices />

        <section className="grid gap-10 px-4 pb-20 sm:px-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16 lg:pb-28">
          <h2 className="font-display text-4xl leading-[0.98] font-semibold tracking-[-0.035em] text-balance sm:text-5xl">
            The exchange is the source of truth.
          </h2>
          <Card>
            <CardHeader title="What works today" />
            <CardContent className="p-0">
              <ul className="text-sm">
                {ROADMAP.map((r) => (
                  <li
                    key={r.name}
                    className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-b border-hairline px-4 py-4 last:border-b-0 sm:grid-cols-[9rem_minmax(0,1fr)_auto] sm:px-5"
                  >
                    <span className="font-medium">{r.name}</span>
                    <span className="col-start-1 row-start-2 text-muted-foreground sm:col-start-2 sm:row-start-1">
                      {r.what}
                    </span>
                    <span className="col-start-2 row-start-1 sm:col-start-3">
                      <StatePill state={r.state} />
                    </span>
                  </li>
                ))}
              </ul>
            </CardContent>
            <CardFooter>
              <span>Your API keys stay on the server and never reach the browser.</span>
            </CardFooter>
          </Card>
        </section>

        <Pricing />

        <Faq />

        <section className="px-4 py-24 sm:px-8 lg:py-32">
          <div className="glow flex flex-col items-start gap-10 rounded-3xl border border-border bg-card p-6 sm:p-12 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h2 className="sr-only">Read your own board.</h2>
              <FlapLine
                lines={['READ YOUR', 'OWN BOARD']}
                className="text-[26px] sm:text-[44px] lg:text-[64px] xl:text-[76px]"
              />
            </div>
            <Ctas />
          </div>
        </section>
      </main>
    </div>
  )
}
