import { cn } from '@/lib/utils'

// The crypz mark: one split-flap tile with a "c" on it. The hinge line through the middle is what makes it a flap,
// and the same tile is what the landing board is made of. Tile in the current text colour, glyph and hinge cut out in
// the page colour.

export function PixelLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn('size-6 shrink-0', className)} aria-hidden>
      <rect x="3" y="1.5" width="18" height="21" rx="4.5" fill="currentColor" />
      <path
        d="M15.6 8.9a4.6 4.6 0 1 0 0 6.2"
        fill="none"
        stroke="var(--background)"
        strokeWidth="2.3"
        strokeLinecap="round"
      />
      <rect x="3" y="11.1" width="18" height="1.8" fill="var(--background)" />
    </svg>
  )
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5 font-display font-semibold tracking-[-0.03em]', className)}>
      <PixelLogo className="size-[1.15em]" />
      crypz
    </span>
  )
}
