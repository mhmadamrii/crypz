import { createFileRoute } from '@tanstack/react-router'
import { useExchangePortfolio } from '@/lib/queries'
import { PageHeader } from '@/components/app/page-header'
import { PositionsPanel } from '@/components/dashboard/positions-panel'

export const Route = createFileRoute('/(main)/(account)/$exchange/positions')({
  head: () => ({ meta: [{ title: 'Positions · crypz' }] }),
  component: Positions,
})

function Positions() {
  const { exchange } = Route.useParams()
  const { positions, fetchedAt, exchange: status } = useExchangePortfolio(exchange)
  return (
    <>
      <PageHeader title="Positions" source={status?.name} />
      <main className="flex h-[calc(100dvh-4.25rem)] min-h-[28rem] w-full flex-col gap-4 px-4 py-6 sm:px-8">
        <p className="text-sm text-muted-foreground">
          What is running now, and every closed position {status?.name ?? 'the exchange'} returns. Filter, sort, and
          open any instrument there.
        </p>
        {/* the page is one screen tall and the card takes what is left of it: a fixed table, scrolling inside */}
        <PositionsPanel exchange={exchange} history={positions} asset={null} className="min-h-0 flex-1" />
        <p className="border-t border-border pt-4 num text-xs text-muted-foreground">
          Synced {new Date(fetchedAt).toLocaleString('en-GB')}
        </p>
      </main>
    </>
  )
}
