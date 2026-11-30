import { cn } from '@/lib/utils'

// The one surface every overview item sits on: a header that names it, a body with the content, a footer that says
// what the body adds up to. Nothing inside a card is a card.

export function Card({ className, ...props }: React.ComponentProps<'section'>) {
  return (
    <section
      className={cn(
        'flex min-w-0 scroll-mt-20 flex-col overflow-hidden rounded-xl border border-border bg-card',
        className,
      )}
      {...props}
    />
  )
}

export function CardHeader({
  title,
  aside,
  small,
  className,
}: {
  title: React.ReactNode
  aside?: React.ReactNode
  /** A label-sized title, for the small stat cards. */
  small?: boolean
  className?: string
}) {
  return (
    <header
      className={cn(
        'flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-b border-hairline px-4 sm:px-5',
        small ? 'py-2.5' : 'py-3.5',
        className,
      )}
    >
      {small ? <h3 className="label">{title}</h3> : <h2 className="text-[15px] font-medium tracking-tight">{title}</h2>}
      {aside}
    </header>
  )
}

export function CardContent({ className, ...props }: React.ComponentProps<'div'>) {
  return <div className={cn('min-w-0 flex-1 px-4 py-4 sm:px-5', className)} {...props} />
}

export function CardFooter({ className, ...props }: React.ComponentProps<'footer'>) {
  return (
    <footer
      className={cn(
        'flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-t border-hairline px-4 py-2.5 text-xs text-muted-foreground sm:px-5',
        className,
      )}
      {...props}
    />
  )
}
