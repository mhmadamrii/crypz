import { createFileRoute } from '@tanstack/react-router'
import { Review, type ReviewSearch } from '@/components/backtest/review'
import { CANDLE_COUNTS, CAUTIONS, CONFIRMS, REVIEW_BARS, SHOWS, TRIGGER_LABELS } from '@/lib/backtest/review'

// Review of the supply and demand backtest: every simulated entry, its stop and target, on real candles.

const oneOf = <T,>(options: readonly T[], v: unknown) => options.find((o) => o === v)

export const Route = createFileRoute('/(main)/(market)/backtest')({
  head: () => ({ meta: [{ title: 'Backtest · crypz' }] }),
  validateSearch: (s: Record<string, unknown>): ReviewSearch => ({
    entry: oneOf(Object.keys(TRIGGER_LABELS), s.entry),
    choch: oneOf(CONFIRMS, s.choch),
    eq: oneOf(CAUTIONS, s.eq),
    show: oneOf(SHOWS, s.show),
    at: typeof s.at === 'number' ? s.at : undefined,
    tf: oneOf(REVIEW_BARS, s.tf),
    n: oneOf<number>(CANDLE_COUNTS, s.n),
  }),
  component: Backtest,
})

function Backtest() {
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  return (
    <Review
      search={search}
      onSearch={(patch) => void navigate({ search: (s) => ({ ...s, ...patch }), replace: true, resetScroll: false })}
    />
  )
}
