import { Suspense, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Outlet, createFileRoute, redirect, useRouterState } from '@tanstack/react-router'
import { AppSidebar } from '@/components/app/app-sidebar'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
import { authClient } from '@/lib/auth-client'
import { persistPortfolio, restorePortfolio } from '@/lib/portfolio-cache'
import { portfolioQuery } from '@/lib/queries'
import { Skeleton } from '@/components/ui/skeleton'

// Shared shell for every signed-in page. It renders in the browser only (ssr: false): the session cookie belongs
// to the API's domain, so the browser is the one that can prove who is asking. The shell never waits for the
// portfolio: the loader only starts that request, the sidebar draws at once, and the page area shows a skeleton
// until the portfolio is there (or paints straight away from the copy kept from the last visit).
export const Route = createFileRoute('/(main)')({
  ssr: false,
  // signed-in pages are private: keep them out of search results
  head: () => ({ meta: [{ name: 'robots', content: 'noindex, nofollow' }] }),
  beforeLoad: async ({ location, context }) => {
    // the session is asked for once in a while, not on every page change
    const session = await context.queryClient.ensureQueryData({
      queryKey: ['session'],
      queryFn: async () => (await authClient.getSession()).data ?? null,
      staleTime: 5 * 60_000,
    })
    if (!session) {
      context.queryClient.removeQueries({ queryKey: ['session'] })
      throw redirect({ to: '/login', search: { redirect: location.href } })
    }
    restorePortfolio(context.queryClient, session.user.id)
    persistPortfolio(context.queryClient, session.user.id)
    return { user: session.user }
  },
  // start the request and move on: awaiting it would hold the whole shell on the slowest call
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(portfolioQuery())
  },
  pendingComponent: () => (
    <main className="grid min-h-dvh place-items-center label" aria-busy>
      Loading your desk…
    </main>
  ),
  component: AppLayout,
  errorComponent: ({ error }) => (
    <main className="grid min-h-dvh place-items-center p-6">
      <div className="max-w-md border border-border p-6">
        <h1 className="font-medium">Could not load your portfolio</h1>
        <p className="mt-2 num text-sm text-down">{error instanceof Error ? error.message : String(error)}</p>
        <p className="mt-4 text-sm text-muted-foreground">Check that the API is running, then reload.</p>
      </div>
    </main>
  ),
})

function AppLayout() {
  const { data } = useQuery(portfolioQuery())
  const { user } = Route.useRouteContext()
  // Decide from the matches being rendered, not the URL: the URL flips first, while the previous page (whose header
  // has a SidebarTrigger) is still on screen, and that page would then render outside the provider.
  const focusMode = useRouterState({
    select: (s) =>
      s.matches.some(
        (m) => m.routeId === '/(main)/(market)/trade_/replay' || m.routeId === '/(main)/(market)/trade',
      ),
  })
  // Replay and Trade are focus modes: no sidebar at all, their own header carries the way out.
  const [open, setOpen] = useState(true)
  if (focusMode) return <Outlet />
  return (
    <SidebarProvider open={open} onOpenChange={setOpen}>
      <AppSidebar exchanges={data?.exchanges ?? []} user={user} />
      <SidebarInset className="min-w-0">
        {/* Market pages need no key; Account pages gate themselves in (account)/$exchange */}
        <Suspense fallback={<PageSkeleton />}>
          <Outlet />
        </Suspense>
      </SidebarInset>
    </SidebarProvider>
  )
}

/** What the page area shows while the portfolio loads: the shape of a page, so nothing jumps when it lands. */
function PageSkeleton() {
  return (
    <div aria-busy aria-label="Loading" className="flex flex-col">
      <div className="flex h-14 items-center border-b border-border px-4 sm:px-8">
        <Skeleton className="h-5 w-32" />
      </div>
      <div className="flex flex-col gap-6 px-4 py-6 sm:px-8">
        <div className="grid grid-cols-2 gap-6 lg:grid-cols-[1.6fr_repeat(4,1fr)]">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className={i === 0 ? 'col-span-2 h-32 lg:col-span-1' : 'h-32'} />
          ))}
        </div>
        <Skeleton className="h-96" />
        <div className="grid gap-6 xl:grid-cols-2">
          <Skeleton className="h-80" />
          <Skeleton className="h-80" />
        </div>
      </div>
    </div>
  )
}
