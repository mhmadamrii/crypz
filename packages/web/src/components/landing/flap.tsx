import { memo, useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'

// A split-flap display, the kind that clatters through its letters to a new destination. Each cell steps one glyph
// per tick towards its target, the way the real drums do, so a change reads as a board refreshing. Everything moves on
// transform only, the cells are memoised and only the ones that are still moving re-render, so a full board costs a
// few hundred small elements for about a second and nothing at rest. Under reduced motion the board just shows its
// values. On the server every cell is blank: the board flips in on the client, and a visually hidden table (written
// by the caller) carries the content for search engines and screen readers.

const GLYPHS = ' ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789+-.%/:<>'
const N = GLYPHS.length
const TICK = 52
/** The most glyphs a cell flips through to arrive; further away it starts that close, like a drum that was set ahead. */
const MAX_FLIPS = 12

const glyph = (c: string) => Math.max(0, GLYPHS.indexOf(c))

export type Tone = 'ink' | 'up' | 'down' | 'muted'

type CellState = { ch: string; prev: string; tick: number }

/** What each cell shows now, flipping towards `target` once `run` is true. */
export function useFlap(target: readonly string[], run: boolean): CellState[] {
  const cur = useRef<number[]>([])
  const prev = useRef<number[]>([])
  const ticks = useRef<number[]>([])
  const [, render] = useState(0)
  const key = target.join('')

  useEffect(() => {
    if (!run) return
    const want = target.map(glyph)
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const wait: number[] = []
    cur.current = want.map((t, i) => {
      if (reduce) return t
      const from = cur.current[i] ?? 0
      const away = (t - from + N) % N
      wait[i] = i % 9
      return away > MAX_FLIPS ? (t - MAX_FLIPS + N) % N : from
    })
    prev.current = want.map((_, i) => cur.current[i])
    ticks.current = want.map((_, i) => ticks.current[i] ?? 0)
    render((n) => n + 1)
    if (reduce) return
    const timer = setInterval(() => {
      let moving = false
      for (let i = 0; i < want.length; i++) {
        if (cur.current[i] === want[i]) continue
        moving = true
        if (wait[i] > 0) {
          wait[i]--
          continue
        }
        prev.current[i] = cur.current[i]
        cur.current[i] = (cur.current[i] + 1) % N
        ticks.current[i]++
      }
      render((n) => n + 1)
      if (!moving) clearInterval(timer)
    }, TICK)
    return () => clearInterval(timer)
    // the target is compared by what it spells, not by array identity
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run, key])

  return target.map((_, i) => ({
    ch: GLYPHS[cur.current[i] ?? 0],
    prev: GLYPHS[prev.current[i] ?? 0],
    tick: ticks.current[i] ?? 0,
  }))
}

/** True once the element has been on screen, so a board below the fold starts flipping when it is reached. */
export function useSeen<T extends Element>() {
  const ref = useRef<T>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || seen) return
    if (typeof IntersectionObserver === 'undefined') return setSeen(true)
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setSeen(true)
          io.disconnect()
        }
      },
      { threshold: 0.25 },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [seen])
  return [ref, seen] as const
}

/** One tile: the new glyph's top half under a falling leaf of the old one, and the new bottom half landing under it. */
export const FlapCell = memo(function FlapCell({ ch, prev, tick, tone = 'ink' }: CellState & { tone?: Tone }) {
  return (
    <span className="flap" data-tone={tone} aria-hidden>
      <span className="flap-half flap-top">
        <b>{ch}</b>
      </span>
      <span className="flap-half flap-bottom">
        <b>{tick > 0 ? prev : ch}</b>
      </span>
      {tick > 0 && (
        <>
          <span key={`o${tick}`} className="flap-half flap-top flap-out">
            <b>{prev}</b>
          </span>
          <span key={`i${tick}`} className="flap-half flap-bottom flap-in">
            <b>{ch}</b>
          </span>
        </>
      )}
    </span>
  )
})

/** Words set as flaps, wrapping at spaces; flips in when scrolled to. `lines` are fixed so the cells stay put. */
export function FlapLine({ lines, className }: { lines: string[]; className?: string }) {
  const [ref, seen] = useSeen<HTMLDivElement>()
  const flat = lines.flatMap((l) => [...l.toUpperCase()])
  const cells = useFlap(flat, seen)
  let at = 0
  return (
    <div ref={ref} aria-hidden className={cn('flex flex-col gap-[.35em]', className)}>
      {lines.map((l, row) => (
        <div key={row} className="flex gap-[.2em]">
          {[...l.toUpperCase()].map((c, col) => {
            const cell = cells[at++]
            return c === ' ' ? <span key={col} className="w-[.5em]" /> : <FlapCell key={col} {...cell} />
          })}
        </div>
      ))}
    </div>
  )
}
