import { mkdir, writeFile } from 'node:fs/promises'
import { okxDays } from '../../web/src/lib/footprint'
import { randomControl } from './control'
import { loadColumns } from './data'
import { keyOf, parseKey, setupSignals, setupsOf, FAMILIES, type Setup } from './features'
import { makerControl, simulateMaker, type Entry, type MakerCosts } from './maker'
import { simulate, type Costs, type Rules, type Trade } from './sim'
import { mean, rng, summarize } from './stats'

// The search for an orderflow strategy with real expectancy. Two stages, kept apart so the last one stays honest:
//
//   scan   BTC Jan 1 → Oct 31. Every setup × target × hold is run once. Train is Jan–Aug, validation is Sep–Oct.
//          Nothing after Oct 31 is loaded here.
//   final  Run once on the survivors: BTC Nov 1 → Dec 20 and ETH Jun 24 → Dec 20, neither of which the scan saw.
//
//   bun src/research.ts scan
//   bun src/research.ts maker                 same setups, entered with a limit order (maker.ts): which entry helps?
//   bun src/research.ts final rev_abs:15:24:3:3:0@3@12 ...      (setup@rr@holdColumns, add @frac@through for a limit entry)
//
// Selection rule, fixed before the scan: top 10 by train average R (50+ trades), keep those with validation average
// R above +0.10 over 20+ trades, rank by the lower of the two, take the best 3 to the final.

const cache = new URL('../.cache', import.meta.url).pathname
const out = new URL('../out', import.meta.url).pathname
const day = (d: string) => Date.parse(`${d}T12:00:00Z`)
const costs: Costs = { fee: 0.0005, slip: 0.0001 }
const makerCosts: MakerCosts = { ...costs, maker: 0.0002 }
const RRS = [2, 3, 5]
const HOLDS = [12, 48]
const rules = (rr: number, hold: number, span: number): Rules => ({ rr, hold: hold * span, minRisk: 15, maxRisk: 400 })
const rowStepFor = (price: number, base: number) => {
  const x = price * 0.0002
  const p = 10 ** Math.floor(Math.log10(x))
  return Math.max(base, [1, 2, 5, 10].map((m) => m * p).find((v) => v >= x * 0.999)!)
}
const sgn = (x: number, d = 2) => `${x >= 0 ? '+' : ''}${x.toFixed(d)}`
const r = (ts: Trade[]) => ts.map((t) => t.r)

async function scan() {
  const days = okxDays(day('2026-01-01'), day('2026-10-31'))
  const { bars, cols, rowStep, missing } = await loadColumns('BTC-USDT-SWAP', days, cache, [15, 60], rowStepFor)
  const cutVal = Date.parse('2026-09-01T00:00:00Z')
  console.log(`BTC-USDT-SWAP 2026-01-01 → 2026-10-31, ${bars.length.toLocaleString()} minutes, rows ${rowStep}, missing ${missing.join(',') || 'none'}`)
  console.log(`train < Sep 1 ≤ validation. ${setupsOf().length} setups × ${RRS.length} targets × ${HOLDS.length} holds\n`)

  type Row = { key: string; setup: Setup; rr: number; hold: number; train: Trade[]; val: Trade[] }
  const rows: Row[] = []
  for (const setup of setupsOf()) {
    const signals = setupSignals(cols.get(setup.span)!, setup, rowStep)
    for (const rr of RRS)
      for (const hold of HOLDS) {
        const trades = simulate(signals, bars, rules(rr, hold, setup.span), costs)
        rows.push({
          key: `${keyOf(setup)}@${rr}@${hold}`,
          setup,
          rr,
          hold,
          train: trades.filter((t) => t.time < cutVal),
          val: trades.filter((t) => t.time >= cutVal),
        })
      }
  }

  const stat = (ts: Trade[]) => ({ n: ts.length, m: mean(r(ts)), win: ts.length ? ts.filter((t) => t.r > 0).length / ts.length : 0 })
  const all = rows.map((x) => ({ ...x, a: stat(x.train), b: stat(x.val) }))
  const eligible = all.filter((x) => x.a.n >= 50)

  console.log('By family (average over every setup in it, all targets and holds): is there anything here at all?')
  for (const f of FAMILIES) {
    const g = eligible.filter((x) => x.setup.family === f)
    console.log(
      `  ${f.padEnd(14)} configs ${String(g.length).padStart(3)}  train avg R ${sgn(mean(g.map((x) => x.a.m)))}  validation avg R ${sgn(mean(g.map((x) => x.b.m)))}  share positive train ${((g.filter((x) => x.a.m > 0).length / g.length) * 100).toFixed(0)}%  val ${((g.filter((x) => x.b.m > 0).length / g.length) * 100).toFixed(0)}%`,
    )
  }
  console.log(
    `\nAll ${eligible.length} configs with 50+ train trades: median train avg R ${sgn(median(eligible.map((x) => x.a.m)))}, median validation ${sgn(median(eligible.map((x) => x.b.m)))}`,
  )

  const top = eligible.sort((x, y) => y.a.m - x.a.m).slice(0, 10)
  console.log('\nTop 10 by train average R:')
  const line = (x: (typeof top)[number]) =>
    `  ${x.key.padEnd(34)} train n ${String(x.a.n).padStart(4)} win ${(x.a.win * 100).toFixed(0).padStart(2)}% avg ${sgn(x.a.m)}R   validation n ${String(x.b.n).padStart(4)} win ${(x.b.win * 100).toFixed(0).padStart(2)}% avg ${sgn(x.b.m)}R`
  for (const x of top) console.log(line(x))

  const survivors = top
    .filter((x) => x.b.n >= 20 && x.b.m > 0.1)
    .sort((x, y) => Math.min(y.a.m, y.b.m) - Math.min(x.a.m, x.b.m))
    .slice(0, 3)
  console.log(`\nSurvivors (validation avg R > +0.10 over 20+ trades): ${survivors.length}`)
  for (const x of survivors) console.log(line(x))
  if (survivors.length) console.log(`\nNext: bun src/research.ts final ${survivors.map((x) => x.key).join(' ')}`)
  else console.log('\nNothing survived. No final run: there is nothing to test.')

  await mkdir(out, { recursive: true })
  await writeFile(`${out}/scan.json`, JSON.stringify(all.map((x) => ({ key: x.key, train: x.a, val: x.b }))))
}

const VARIANTS: { frac: number; fill: Entry['fill'] }[] = [0, 0.25, 0.5].flatMap((frac) =>
  (['through', 'touch'] as const).map((fill) => ({ frac, fill })),
)
const entryOf = (frac: number, fill: Entry['fill'], span: number): Entry => ({ frac, fill, wait: 2 * span })

async function scanMaker() {
  const days = okxDays(day('2026-01-01'), day('2026-10-31'))
  const { bars, cols, rowStep } = await loadColumns('BTC-USDT-SWAP', days, cache, [15, 60], rowStepFor)
  const cutVal = Date.parse('2026-09-01T00:00:00Z')
  console.log(`BTC-USDT-SWAP 2026-01-01 → 2026-10-31 (${bars.length.toLocaleString()} minutes), limit entries: maker fee ${makerCosts.maker * 1e4} bps, taker ${costs.fee * 1e4} + slip ${costs.slip * 1e4} on stops and time exits`)
  console.log('limit rests `frac` of the way from the next open to the stop for 2 columns; cancelled if the market runs to the target first\n')

  type Row = { key: string; setup: Setup; v: string; mA: number; mB: number; nA: number; nB: number; winB: number; fill: number }
  const rows: Row[] = []
  const baseline = new Map<string, { a: number; b: number }>()
  for (const setup of setupsOf()) {
    const signals = setupSignals(cols.get(setup.span)!, setup, rowStep)
    for (const rr of RRS)
      for (const hold of HOLDS) {
        const rl = rules(rr, hold, setup.span)
        const base = simulate(signals, bars, rl, costs)
        const baseKey = `${keyOf(setup)}@${rr}@${hold}`
        baseline.set(baseKey, {
          a: mean(r(base.filter((t) => t.time < cutVal))),
          b: mean(r(base.filter((t) => t.time >= cutVal))),
        })
        for (const { frac, fill } of VARIANTS) {
          const run = simulateMaker(signals, bars, rl, makerCosts, entryOf(frac, fill, setup.span))
          const A = run.trades.filter((t) => t.time < cutVal)
          const B = run.trades.filter((t) => t.time >= cutVal)
          rows.push({
            key: `${baseKey}@${frac}@${fill}`,
            setup,
            v: `${frac}/${fill}`,
            mA: mean(r(A)),
            mB: mean(r(B)),
            nA: A.length,
            nB: B.length,
            winB: B.length ? B.filter((t) => t.r > 0).length / B.length : 0,
            fill: run.orders ? run.trades.length / run.orders : 0,
          })
        }
      }
  }

  const elig = rows.filter((x) => x.nA >= 50)
  console.log('Per entry style, over every eligible config (50+ filled train trades). "market" is the same configs entered at market:')
  console.log('  entry (frac/fill)   configs  fill rate   train avg R   validation avg R   share positive train / validation')
  for (const v of ['market', ...VARIANTS.map((x) => `${x.frac}/${x.fill}`)]) {
    const g = v === 'market' ? elig.filter((x) => x.v === '0/through') : elig.filter((x) => x.v === v)
    if (!g.length) continue
    const tr = (x: Row) => (v === 'market' ? baseline.get(x.key.split('@').slice(0, 3).join('@'))!.a : x.mA)
    const va = (x: Row) => (v === 'market' ? baseline.get(x.key.split('@').slice(0, 3).join('@'))!.b : x.mB)
    console.log(
      `  ${v.padEnd(18)}  ${String(g.length).padStart(6)}   ${v === 'market' ? '   n/a ' : `${(median(g.map((x) => x.fill)) * 100).toFixed(0).padStart(5)}% `}   ${sgn(mean(g.map(tr))).padStart(10)}   ${sgn(mean(g.map(va))).padStart(15)}      ${((g.filter((x) => tr(x) > 0).length / g.length) * 100).toFixed(0)}% / ${((g.filter((x) => va(x) > 0).length / g.length) * 100).toFixed(0)}%`,
    )
  }
  console.log('\nPer family, conservative entries only (through fills), mean of the configs:')
  for (const f of FAMILIES) {
    const g = elig.filter((x) => x.setup.family === f && x.v.endsWith('through'))
    if (g.length) console.log(`  ${f.padEnd(14)} configs ${String(g.length).padStart(3)}  train ${sgn(mean(g.map((x) => x.mA)))}  validation ${sgn(mean(g.map((x) => x.mB)))}`)
  }

  const cand = elig.filter((x) => x.v.endsWith('through'))
  const top = cand.sort((x, y) => y.mA - x.mA).slice(0, 10)
  console.log(`\nTop 10 by train average R among ${cand.length} conservative configs:`)
  const line = (x: Row) => `  ${x.key.padEnd(44)} train n ${String(x.nA).padStart(4)} avg ${sgn(x.mA)}R   validation n ${String(x.nB).padStart(4)} win ${(x.winB * 100).toFixed(0).padStart(2)}% avg ${sgn(x.mB)}R   fill ${(x.fill * 100).toFixed(0)}%`
  for (const x of top) console.log(line(x))
  const survivors = top.filter((x) => x.nB >= 20 && x.mB > 0.1).sort((x, y) => Math.min(y.mA, y.mB) - Math.min(x.mA, x.mB)).slice(0, 3)
  console.log(`\nSurvivors (validation avg R > +0.10 over 20+ trades): ${survivors.length}`)
  for (const x of survivors) console.log(line(x))
  if (survivors.length) console.log(`\nNext: bun src/research.ts final ${survivors.map((x) => x.key).join(' ')}`)
  else console.log('\nNothing survived. No final run.')
}

const median = (xs: number[]) => {
  const s = xs.slice().sort((a, b) => a - b)
  return s.length ? s[s.length >> 1] : 0
}

async function final(keys: string[]) {
  const sets = [
    { name: 'BTC Nov 1 → Dec 20', symbol: 'BTC-USDT-SWAP', warm: '2026-10-01', from: '2026-11-01', to: '2026-12-20' },
    { name: 'ETH Jun 24 → Dec 20', symbol: 'ETH-USDT-SWAP', warm: '2026-06-24', from: '2026-06-24', to: '2026-12-20' },
  ]
  for (const s of sets) {
    const days = okxDays(day(s.warm), day(s.to))
    const { bars, cols, rowStep } = await loadColumns(s.symbol, days, cache, [15, 60], rowStepFor)
    const from = Date.parse(`${s.from}T00:00:00Z`)
    console.log(`\n${s.name}  (${bars.length.toLocaleString()} minutes, rows ${rowStep})`)
    for (const k of keys) {
      const [setupKey, rrS, holdS, fracS, fillS] = k.split('@')
      const setup = parseKey(setupKey)
      const rl = rules(+rrS, +holdS, setup.span)
      const signals = setupSignals(cols.get(setup.span)!, setup, rowStep)
      let trades: Trade[]
      let p: number
      let controlMean: number
      if (fracS === undefined) {
        trades = simulate(signals, bars, rl, costs).filter((t) => t.time >= from)
        ;({ p, controlMean } = randomControl(trades, bars, rl, costs, 500, rng(2)))
      } else {
        const entry = entryOf(+fracS, fillS as Entry['fill'], setup.span)
        trades = simulateMaker(signals, bars, rl, makerCosts, entry).trades.filter((t) => t.time >= from)
        ;({ p, controlMean } = makerControl(trades, bars, rl, makerCosts, entry, 500, rng(2), mean))
      }
      const sum = summarize(r(trades), rng(1))
      console.log(
        `  ${k.padEnd(34)} n ${String(sum.n).padStart(4)}  win ${(sum.winRate * 100).toFixed(0)}%  avg ${sgn(sum.meanR)}R  CI ${sgn(sum.meanCI[0])} … ${sgn(sum.meanCI[1])}  PF ${sum.profitFactor.toFixed(2)}  total ${sgn(sum.totalR, 1)}R  maxDD ${sum.maxDD.toFixed(1)}R  control ${sgn(controlMean)}  p ${p.toFixed(3)}`,
      )
    }
  }
}

const [mode, ...rest] = process.argv.slice(2)
if (mode === 'scan') await scan()
else if (mode === 'maker') await scanMaker()
else if (mode === 'final' && rest.length) await final(rest)
else throw new Error('usage: bun src/research.ts scan | final <setup@rr@hold> ...')
