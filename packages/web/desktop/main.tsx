import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ReplayPage, type Search } from '@/components/trade/replay-page'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { POPULAR_INSTRUMENTS } from '@/lib/queries'
import '@/styles.css'

// The desktop app is the replay and nothing else: no router, no login, no crypz API. The search state the web keeps
// in the URL lives here, in memory, and is kept between launches.
const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } })
const KEY = 'crypz-desktop-replay'

const load = (): Search => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Search
  } catch {
    return {}
  }
}

function App() {
  const [search, setSearch] = useState<Search>(load)
  const set = (patch: Search) =>
    setSearch((s) => {
      const next = { ...s, ...patch }
      try {
        localStorage.setItem(KEY, JSON.stringify(next))
      } catch {}
      return next
    })
  return <ReplayPage search={search} set={set} symbols={POPULAR_INSTRUMENTS} exit={() => null} />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={150}>
        <App />
      </TooltipProvider>
      <Toaster />
    </QueryClientProvider>
  </StrictMode>,
)
