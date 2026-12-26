import { Link, createFileRoute } from '@tanstack/react-router'
import { X } from 'lucide-react'
import { ReplayPage, type Search } from '@/components/trade/replay-page'
import { Button } from '@/components/ui/button'
import { LEVERAGES } from '@/lib/replay'
import { LOCAL_MINUTE } from '@/lib/format'
import { symbolBarSearch } from '@/lib/market'
import { useInstruments } from '@/lib/queries'
import { searchText } from '@/lib/search'

export const Route = createFileRoute('/(main)/(market)/trade_/replay')({
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...symbolBarSearch(s),
    from: typeof s.from === 'string' && LOCAL_MINUTE.test(s.from) ? s.from : undefined,
    equity: /^\d*\.?\d*$/.test(searchText(s.equity) ?? 'x') ? searchText(s.equity) : undefined,
    lev: LEVERAGES.map(String).includes(searchText(s.lev) ?? '') ? searchText(s.lev) : undefined,
    hist: /^\d+$/.test(searchText(s.hist) ?? 'x') ? searchText(s.hist) : undefined,
  }),
  head: () => ({ meta: [{ title: 'Replay · crypz' }] }),
  component: Replay,
})

function Replay() {
  const symbols = useInstruments()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const set = (patch: Search) => navigate({ search: (s) => ({ ...s, ...patch }), replace: true })
  return (
    <ReplayPage
      search={search}
      set={set}
      symbols={symbols}
      exit={({ symbol, bar }) => (
        <Button variant="ghost" size="sm" asChild>
          <Link to="/trade" search={{ symbol, bar }}>
            <X />
            <span className="hidden sm:inline">Exit replay</span>
          </Link>
        </Button>
      )}
    />
  )
}
