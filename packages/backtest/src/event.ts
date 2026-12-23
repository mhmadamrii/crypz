import { mkdir, writeFile } from 'node:fs/promises'
import { okxDays } from '../../web/src/lib/footprint'
import { sessionsBetween, type SessionSpan } from '../../web/src/lib/indicators/sessions'
import { loadColumns } from './data'
import { keyOf, setupSignals, setupsOf } from './features'
import { firstAtOrAfter, type Bar } from './sim'

// Zero-cost event study: does anything predict price at all, before stops, targets and fees?
// For every event (a signal, an hour, a session open ...) we take the move from the next minute's open to the close
// H minutes later, signed by the side the event says (long +, short -), in bps. Real trading needs that to beat the
// round trip: about 12 bps at taker fees and slippage, 4-6 bps with limit orders both ways.
//
//   bun src/event.ts discover        BTC Jan 1 -> Oct 31. Prints the strongest patterns and how many to expect by luck.
//   bun src/event.ts confirm <key>.. The named patterns on BTC Nov 1 -> Dec 20 and ETH Jun 24 -> Dec 20.
//
// Hundreds of patterns are tested at once, so the best few are expected to look good by chance. The tests that count
// are the corrected p-values (Benjamini-Hochberg) and the replication on data the discovery never loaded.

const MIN = 60_000
const DAY = 86_400_000
const cache = new URL('../.cache', import.meta.url).pathname
const out = new URL('../out', import.meta.url).pathname
const day = (d: string) => Date.parse(`${d}T12:00:00Z`)
const TAKER_ROUND_TRIP = 12

type Event = { t: number; dir: 1 | -1; /** minutes; when absent the test's horizon is used */ hold?: number }
type Test = { key: string; group: string; events: Event[]; H: number | 'end' }

const rowStepFor = (price: number, base: number) => {
  const x = price * 0.0002
  const p = 10 ** Math.floor(Math.log10(x))
  return Math.max(base, [1, 2, 5, 10].map((m) => m * p).find((v) => v >= x * 0.999)!)
}

/** Signed move in bps from the open of the minute at `t` to the close `hold` minutes later; null when data is missing. */
function move(bars: Bar[], index: Map<number, number>, e: Event, hold: number) {
  const i = index.get(e.t - (e.t % MIN))
  if (i === undefined) return null
  const j = i + hold - 1
  if (j >= bars.length || bars[j].t - bars[i].t !== (hold - 1) * MIN) return null
  return e.dir * (bars[j].c / bars[i].o - 1) * 1e4
}

export type Result = { n: number; mean: number; t: number; a: number; b: number; days: number }

/** Mean and a t statistic whose standard error is clustered by day, because events within a day are not independent. */
export function study(rs: { r: number; t: number }[], mid: number): Result {
  const n = rs.length
  if (n < 2) return { n, mean: 0, t: 0, a: 0, b: 0, days: 0 }
  const mean = rs.reduce((s, x) => s + x.r, 0) / n
  const clusters = new Map<number, number>()
  for (const x of rs) clusters.set(Math.floor(x.t / DAY), (clusters.get(Math.floor(x.t / DAY)) ?? 0) + (x.r - mean))
  let ss = 0
  for (const s of clusters.values()) ss += s * s
  const se = Math.sqrt(ss) / n
  const half = (xs: { r: number }[]) => (xs.length ? xs.reduce((s, x) => s + x.r, 0) / xs.length : 0)
  return {
    n,
    mean,
    t: se > 0 ? mean / se : 0,
    a: half(rs.filter((x) => x.t < mid)),
    b: half(rs.filter((x) => x.t >= mid)),
    days: clusters.size,
  }
}

/** Two-sided normal p-value (Abramowitz-Stegun 7.1.26). */
export function pValue(t: number) {
  const x = Math.abs(t) / Math.SQRT2
  const k = 1 / (1 + 0.3275911 * x)
  const erfc = k * (0.254829592 + k * (-0.284496736 + k * (1.421413741 + k * (-1.453152027 + k * 1.061405429)))) * Math.exp(-x * x)
  return Math.min(1, erfc)
}

/** Benjamini-Hochberg q-values: the false discovery rate if you accept everything at least this significant. */
export function qValues(ps: number[]) {
  const order = ps.map((p, i) => [p, i] as const).sort((x, y) => x[0] - y[0])
  const q = new Array<number>(ps.length)
  let prev = 1
  for (let k = order.length - 1; k >= 0; k--) {
    prev = Math.min(prev, (order[k][0] * order.length) / (k + 1))
    q[order[k][1]] = prev
  }
  return q
}

// ---- the patterns ---------------------------------------------------------------------------------------

const sign = (x: number): 1 | -1 | 0 => (x > 0 ? 1 : x < 0 ? -1 : 0)

function sessionTests(bars: Bar[], index: Map<number, number>, from: number, to: number): Test[] {
  const spans = sessionsBetween(from, to).filter((s) => s.start >= from && s.end <= to)
  const priceAt = (t: number) => bars[index.get(t - (t % MIN)) ?? -1]
  const closeBefore = (t: number) => priceAt(t - MIN)?.c
  const tests: Test[] = []
  const add = (group: string, name: string, events: Event[], Hs: (number | 'end')[]) => {
    for (const H of Hs) tests.push({ key: `${group}|${name}|${H}`, group, events, H })
  }
  for (const id of ['asia', 'london', 'newYork'] as const) {
    const mine = spans.filter((s) => s.id === id)
    // hold the whole session, long
    add('session', `${id} drift (long open→close)`, mine.map((s) => ({ t: s.start, dir: 1 as const, hold: (s.end - s.start) / MIN })), ['end'])
    // first hour's direction, followed or faded
    add(
      'session',
      `${id} first hour continues`,
      mine.flatMap((s) => {
        const o = priceAt(s.start)?.o
        const c = closeBefore(s.start + 60 * MIN)
        const d = o && c ? sign(c - o) : 0
        return d ? [{ t: s.start + 60 * MIN, dir: d as 1 | -1, hold: (s.end - s.start) / MIN - 60 }] : []
      }),
      [60, 120, 'end'],
    )
  }
  // the move of the session before, carried into the next one's open; and its range, broken or not
  for (const id of ['asia', 'london', 'newYork'] as const) {
    const ev: Event[] = []
    const brk: Event[] = []
    for (const [k, s] of spans.entries()) {
      if (s.id !== id || k === 0) continue
      const prev: SessionSpan = spans[k - 1]
      const o = priceAt(prev.start)?.o
      const c = closeBefore(s.start)
      const d = o && c ? sign(c - o) : 0
      if (d) ev.push({ t: s.start, dir: d as 1 | -1, hold: (s.end - s.start) / MIN })
      // the range of the session before, up to this open: the first side broken is the event
      const i0 = index.get(prev.start - (prev.start % MIN))
      const i1 = index.get(s.start - (s.start % MIN))
      if (i0 === undefined || i1 === undefined || i1 <= i0) continue
      let hi = -Infinity
      let lo = Infinity
      for (let i = i0; i < i1; i++) (hi = Math.max(hi, bars[i].h)), (lo = Math.min(lo, bars[i].l))
      const end = index.get(s.end - (s.end % MIN)) ?? bars.length
      for (let i = i1; i < Math.min(end, i1 + 240); i++) {
        if (bars[i].h > hi || bars[i].l < lo) {
          // both in one minute is ambiguous, skip it
          if (bars[i].h > hi && bars[i].l < lo) break
          brk.push({ t: bars[i].t + MIN, dir: bars[i].h > hi ? 1 : -1 })
          break
        }
      }
    }
    add('session', `${id} follows the session before`, ev, [60, 240, 'end'])
    add('session', `${id} breaks the session before's range (go with the break)`, brk, [30, 60, 240])
  }
  return tests
}

type Loaded = Awaited<ReturnType<typeof loadColumns>>

function allTests(d: Loaded, from: number, to: number): Test[] {
  const { bars, cols, rowStep } = d
  const index = new Map(bars.map((b, i) => [b.t, i]))
  const tests: Test[] = []
  // footprint setups from the search, no stops or targets
  for (const setup of setupsOf()) {
    const events = setupSignals(cols.get(setup.span)!, setup, rowStep).map((s) => ({ t: s.time, dir: (s.dir === 'long' ? 1 : -1) as 1 | -1 }))
    for (const H of [5, 15, 30, 60, 240]) tests.push({ key: `fp|${keyOf(setup)}|${H}`, group: 'footprint', events, H })
  }
  // net taker flow in a column: does it carry on (+) or reverse (-)?
  for (const span of [15, 60])
    for (const thr of [0.1, 0.2, 0.3]) {
      const events: Event[] = []
      for (const c of cols.get(span)!) {
        const v = c.buy + c.sell
        const delta = v ? (c.buy - c.sell) / v : 0
        if (Math.abs(delta) >= thr) events.push({ t: c.start + span * MIN, dir: delta > 0 ? 1 : -1 })
      }
      for (const H of [5, 15, 30, 60, 240]) tests.push({ key: `delta|${span}m|${thr}|${H}`, group: 'delta', events, H })
    }
  // each UTC hour, long (the sign of the mean says whether it drifts up or down)
  for (let h = 0; h < 24; h++) {
    const events: Event[] = []
    for (let t = from - (from % DAY); t < to; t += DAY) events.push({ t: t + h * 3_600_000, dir: 1 })
    for (const H of [15, 60, 240]) tests.push({ key: `hour|${String(h).padStart(2, '0')}:00 UTC|${H}`, group: 'hour', events, H })
  }
  return [...tests, ...sessionTests(bars, index, from, to)]
}

function evaluate(tests: Test[], d: Loaded, from: number, to: number) {
  const { bars } = d
  const index = new Map(bars.map((b, i) => [b.t, i]))
  const mid = from + (to - from) / 2
  return tests.map((test) => {
    const rs: { r: number; t: number }[] = []
    for (const e of test.events) {
      if (e.t < from || e.t >= to) continue
      const r = move(bars, index, e, test.H === 'end' ? (e.hold ?? 0) : test.H)
      if (r !== null && (test.H !== 'end' || (e.hold ?? 0) > 0)) rs.push({ r, t: e.t })
    }
    return { test, res: study(rs, mid) }
  })
}

const sgn = (x: number, d = 1) => `${x >= 0 ? '+' : ''}${x.toFixed(d)}`

async function discover() {
  const days = okxDays(day('2026-01-01'), day('2026-10-31'))
  const d = await loadColumns('BTC-USDT-SWAP', days, cache, [15, 60], rowStepFor)
  const from = Date.parse('2026-01-01T00:00:00Z')
  const to = Date.parse('2026-11-01T00:00:00Z')
  const rows = evaluate(allTests(d, from, to), d, from, to).filter((x) => x.res.n >= 30)
  const q = qValues(rows.map((x) => pValue(x.res.t)))
  const ranked = rows.map((x, i) => ({ ...x, p: pValue(x.res.t), q: q[i] })).sort((x, y) => Math.abs(y.res.t) - Math.abs(x.res.t))

  console.log(`BTC-USDT-SWAP Jan 1 → Oct 31 (${d.bars.length.toLocaleString()} minutes). ${rows.length} patterns with 30+ events.`)
  console.log(`Taker round trip costs about ${TAKER_ROUND_TRIP} bps, so a pattern needs a mean move well past that.`)
  const over = (t: number) => ranked.filter((x) => Math.abs(x.res.t) >= t).length
  console.log(`Patterns with |t| ≥ 2: ${over(2)}   ≥ 3: ${over(3)}   ≥ 3.7: ${over(3.7)}.   By luck alone expect ${(rows.length * 0.0455).toFixed(0)}, ${(rows.length * 0.0027).toFixed(1)} and ${(rows.length * 0.0002).toFixed(2)}.\n`)

  console.log('Strongest 20 (mean bps per event, signed by the pattern\'s side; first/second half; q = corrected p):')
  console.log('  ' + ['pattern'.padEnd(64), 'n'.padStart(5), 'mean'.padStart(7), 'first'.padStart(7), 'second'.padStart(7), 't'.padStart(6), 'q'.padStart(6), 'net@12bps'.padStart(10)].join(' '))
  for (const x of ranked.slice(0, 20))
    console.log(
      '  ' +
        [
          x.test.key.padEnd(64),
          String(x.res.n).padStart(5),
          sgn(x.res.mean).padStart(7),
          sgn(x.res.a).padStart(7),
          sgn(x.res.b).padStart(7),
          sgn(x.res.t, 2).padStart(6),
          x.q.toFixed(2).padStart(6),
          sgn(Math.abs(x.res.mean) - TAKER_ROUND_TRIP).padStart(10),
        ].join(' '),
    )

  const byGroup = new Map<string, typeof ranked>()
  for (const x of ranked) byGroup.set(x.test.group, [...(byGroup.get(x.test.group) ?? []), x])
  console.log('\nBy group: patterns, with |t| ≥ 2, and the largest |mean| bps:')
  for (const [g, xs] of byGroup)
    console.log(`  ${g.padEnd(10)} ${String(xs.length).padStart(4)}  ${String(xs.filter((x) => Math.abs(x.res.t) >= 2).length).padStart(3)}  ${Math.max(...xs.map((x) => Math.abs(x.res.mean))).toFixed(1)}`)

  // fixed before looking: corrected q < 0.10, both halves the same sign as the whole, mean beyond the 12 bps round trip
  const cand = ranked.filter((x) => x.q < 0.1 && Math.sign(x.res.a) === Math.sign(x.res.mean) && Math.sign(x.res.b) === Math.sign(x.res.mean))
  console.log(`\nCandidates (q < 0.10 and both halves agree in sign): ${cand.length}`)
  for (const x of cand) console.log(`  ${x.test.key}   mean ${sgn(x.res.mean)} bps  t ${sgn(x.res.t, 2)}  q ${x.q.toFixed(3)}`)
  if (cand.length) console.log(`\nNext: bun src/event.ts confirm ${cand.slice(0, 5).map((x) => `"${x.test.key}"`).join(' ')}`)
  await mkdir(out, { recursive: true })
  await writeFile(`${out}/event-discover.json`, JSON.stringify(ranked.map((x) => ({ key: x.test.key, ...x.res, p: x.p, q: x.q }))))
}

async function confirm(keys: string[]) {
  const sets = [
    { name: 'BTC Nov 1 → Dec 20 (never seen)', symbol: 'BTC-USDT-SWAP', warm: '2026-10-01', from: '2026-11-01', to: '2026-12-21' },
    { name: 'ETH Jun 24 → Dec 20 (other coin, correlated with BTC)', symbol: 'ETH-USDT-SWAP', warm: '2026-06-24', from: '2026-06-24', to: '2026-12-21' },
  ]
  for (const s of sets) {
    const d = await loadColumns(s.symbol, okxDays(day(s.warm), day(s.to)), cache, [15, 60], rowStepFor)
    const from = Date.parse(`${s.from}T00:00:00Z`)
    const to = Date.parse(`${s.to}T00:00:00Z`)
    const rows = evaluate(allTests(d, from, to), d, from, to).filter((x) => keys.includes(x.test.key))
    console.log(`\n${s.name}`)
    for (const x of rows) console.log(`  ${x.test.key.padEnd(64)} n ${String(x.res.n).padStart(4)}  mean ${sgn(x.res.mean).padStart(6)} bps  t ${sgn(x.res.t, 2)}`)
    for (const k of keys) if (!rows.some((x) => x.test.key === k)) console.log(`  ${k}  not found or too few events`)
  }
}

if (import.meta.main) {
  const [mode, ...rest] = process.argv.slice(2)
  if (mode === 'discover') await discover()
  else if (mode === 'confirm' && rest.length) await confirm(rest)
  else throw new Error('usage: bun src/event.ts discover | confirm <pattern key> ...')
}
