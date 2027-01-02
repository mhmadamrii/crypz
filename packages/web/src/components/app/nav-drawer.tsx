import { useState } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'
import { Menu } from 'lucide-react'
import type { ExchangeId, ExchangeStatus } from '@crypz/exchanges'
import { ACCOUNT, MARKET, StatusDot } from '@/components/app/app-sidebar'
import { PixelLogo } from '@/components/brand/pixel-logo'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { cn } from '@/lib/utils'

/**
 * The sidebar's links, in a Sheet: for a focus-mode page (Trade, Replay) that has no sidebar to go back to. Opens
 * over the page rather than navigating it away, so one click to check doesn't cost the chart you were reading.
 */
export function NavDrawer({ exchanges }: { exchanges: ExchangeStatus[] }) {
  const [open, setOpen] = useState(false)
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const account: ExchangeId = exchanges.find((e) => e.configured)?.id ?? 'okx'

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="sm">
          <Menu />
          <span className="hidden sm:inline">Menu</span>
        </Button>
      </SheetTrigger>
      <SheetContent side="left" className="w-72 gap-0 p-0 sm:max-w-72">
        <SheetHeader className="h-16 justify-center border-b border-border">
          <SheetTitle asChild>
            <Link to="/" className="flex items-center gap-2.5 font-display font-semibold tracking-[-0.03em]">
              <PixelLogo className="size-8" />
              crypz
            </Link>
          </SheetTitle>
        </SheetHeader>

        <nav className="flex flex-col gap-6 overflow-y-auto p-4">
          <NavGroup label="Market">
            {MARKET.map((item) =>
              'soon' in item ? (
                <span
                  key={item.label}
                  className="flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-muted-foreground/60"
                >
                  <item.icon strokeWidth={1.5} className="size-4" />
                  {item.label}
                  <span className="ml-auto label">Soon</span>
                </span>
              ) : (
                <NavLink key={item.label} to={item.to} active={pathname === item.to} onNavigate={() => setOpen(false)}>
                  <item.icon strokeWidth={1.5} className="size-4" />
                  {item.label}
                </NavLink>
              ),
            )}
          </NavGroup>

          <NavGroup label="Account">
            {ACCOUNT.map((item) =>
              'soon' in item ? (
                <span
                  key={item.label}
                  className="flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-muted-foreground/60"
                >
                  <item.icon strokeWidth={1.5} className="size-4" />
                  {item.label}
                  <span className="ml-auto label">Soon</span>
                </span>
              ) : (
                <NavLink
                  key={item.label}
                  to={item.to}
                  params={{ exchange: account }}
                  active={pathname === item.to.replace('$exchange', account)}
                  onNavigate={() => setOpen(false)}
                >
                  <item.icon strokeWidth={1.5} className="size-4" />
                  {item.label}
                </NavLink>
              ),
            )}
          </NavGroup>

          <NavGroup label="Exchanges">
            {exchanges.map((e) => (
              <NavLink
                key={e.id}
                to="/$exchange/overview"
                params={{ exchange: e.id }}
                active={e.id === account}
                onNavigate={() => setOpen(false)}
              >
                <StatusDot on={e.configured} />
                {e.name}
                <span className={cn('ml-auto label', e.configured && 'text-up')}>{e.configured ? 'Live' : 'Off'}</span>
              </NavLink>
            ))}
          </NavGroup>
        </nav>
      </SheetContent>
    </Sheet>
  )
}

function NavGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="label px-2.5 text-muted-foreground">{label}</span>
      {children}
    </div>
  )
}

function NavLink({
  to,
  params,
  active,
  onNavigate,
  children,
}: {
  to: string
  params?: Record<string, string>
  active: boolean
  onNavigate: () => void
  children: React.ReactNode
}) {
  return (
    <Link
      to={to}
      params={params}
      onClick={onNavigate}
      className={cn(
        'flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm transition-colors hover:bg-accent',
        active && 'bg-accent font-medium',
      )}
    >
      {children}
    </Link>
  )
}
