import {
  absorptionsOf,
  columnsOf,
  imbalancesOf,
  type Column,
  type Minute,
} from '../../web/src/lib/footprint'

// Signals from the footprint, using the same detectors the chart draws (lib/footprint.ts). A signal carries the
// moment it becomes knowable (the end of the last column it needs), so the simulator never fills before it.
//
//   absorption: sellers hit into a column's low and it closed back above its outer third, and the next column
//               did not trade below that low (mirror for buyers into the high). Needs the next column finished.
//   stacked:    three or more diagonally imbalanced rows in a row on one side in a column.
//   combo:      absorption, confirmed by a stacked imbalance in the reversal direction (buy stacks after sellers
//               were absorbed at the low) in the column after it (`next`), in the absorption column itself
//               (`same`), or either.
//
// Every signal is "go with the side that won": absorbed sellers or stacked buyers -> long, and the mirror -> short.
// Stop sits just past the extreme of the column that showed it.

export type Mode = 'combo' | 'absorption' | 'stacked'
export type Confirm = 'next' | 'same' | 'either'
export type Dir = 'long' | 'short'

export type Signal = { time: number; dir: Dir; stop: number; column: number }

export type SignalParams = {
  /** Column length in ms. */
  span: number
  /** Price row size. */
  rowStep: number
  /** Imbalance ratio (diagonal). */
  ratio: number
  /** Absorption size as a multiple of the column's median row. */
  factor: number
  confirm: Confirm
}

/** Footprint columns from the whole history; the last one may be unfinished, so it is dropped. */
export function buildColumns(minutes: Map<number, Minute>, p: Pick<SignalParams, 'span' | 'rowStep'>) {
  return columnsOf(minutes, p.span, p.rowStep, Infinity).slice(0, -1)
}

export function signalsOf(cols: Column[], mode: Mode, p: SignalParams): Signal[] {
  const byStart = new Map(cols.map((c) => [c.start, c]))
  const stacked = new Map<number, 'buy' | 'sell' | null>()
  for (const c of cols) {
    let buy = false
    let sell = false
    for (const imb of imbalancesOf(c, 'diagonal', p.ratio).values())
      if (imb.stacked) imb.side === 'buy' ? (buy = true) : (sell = true)
    // stacks on both sides of one column say nothing
    stacked.set(c.start, buy === sell ? null : buy ? 'buy' : 'sell')
  }
  const out: Signal[] = []
  const stopOf = (c: Column, dir: Dir) => (dir === 'long' ? c.low - p.rowStep : c.high + p.rowStep)

  if (mode === 'stacked') {
    for (const c of cols) {
      const s = stacked.get(c.start)
      if (!s) continue
      const dir: Dir = s === 'buy' ? 'long' : 'short'
      out.push({ time: c.start + p.span, dir, stop: stopOf(c, dir), column: c.start })
    }
    return out
  }

  const absorbed = absorptionsOf(cols, p.rowStep, p.factor)
  for (const [start, a] of absorbed) {
    const col = byStart.get(start)!
    const next = byStart.get(start + p.span)
    // a hole in the data between the two columns: the detector paired columns that are not neighbours
    if (!next) continue
    const dir: Dir = a.side === 'bid' ? 'long' : 'short'
    if (mode === 'combo') {
      const want = dir === 'long' ? 'buy' : 'sell'
      const ok =
        p.confirm === 'next'
          ? stacked.get(next.start) === want
          : p.confirm === 'same'
            ? stacked.get(col.start) === want
            : stacked.get(next.start) === want || stacked.get(col.start) === want
      if (!ok) continue
    }
    out.push({ time: next.start + p.span, dir, stop: stopOf(col, dir), column: start })
  }
  return out.sort((a, b) => a.time - b.time)
}
