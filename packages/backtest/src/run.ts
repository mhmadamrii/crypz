import { mkdir, writeFile } from 'node:fs/promises'
import { okxDays } from '../../web/src/lib/footprint'
import { loadMinutes } from './data'
import { barsOf, simulate, type Costs, type Rules, type Trade } from './sim'
import { buildColumns, signalsOf, type Confirm, type Dir, type Mode, type SignalParams } from './strategy'
import { randomControl } from './control'
import { compound, mean, rng, summarize, type Summary } from './stats'

// Backtest of the footprint strategy on OKX trade history.
//   bun src/run.ts --symbol BTC-USDT-SWAP --days 90
// See docs/backtest.md for what the verdict means and what it does not.

const UTC8 = 8 * 3_600_000
const DAY = 86_400_000

const args = new Map<string, string>()
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i]
  if (!a.startsWith('--')) throw new Error(`Unexpected argument ${a}`)
  const [k, v] = a.slice(2).split('=')
  args.set(k, v ?? process.argv[++i])
}
const num = (k: string, d: number) => {
  const v = args.get(k)
  if (v === undefined) return d
  const n = Number(v)
  if (!Number.isFinite(n)) throw new Error(`--${k} must be a number`)
  return n
}

const symbol = args.get('symbol') ?? 'BTC-USDT-SWAP'
const cache = args.get('cache') ?? new URL('../.cache', import.meta.url).pathname
const out = args.get('out') ?? new URL('../out', import.meta.url).pathname

/** The newest OKX day whose file is up (a day ends 16:00 UTC and the file follows by ~23:59 UTC). */
function lastPublished(now: number) {
  let t = now
  for (;;) {
    const day = new Date(t + UTC8).toISOString().slice(0, 10)
    if (Date.parse(`${day}T23:59:00Z`) <= now) return day
    t -= DAY
  }
}
const to = args.get('to') ?? lastPublished(Date.now())
const from = args.get('from') ?? new Date(Date.parse(`${to}T12:00:00Z`) - (num('days', 90) - 1) * DAY).toISOString().slice(0, 10)
const days = okxDays(Date.parse(`${from}T12:00:00Z`), Date.parse(`${to}T12:00:00Z`))

const rules: Rules = { rr: num('rr', 2), hold: num('hold', 180), minRisk: num('minRisk', 10), maxRisk: num('maxRisk', 150) }
const costs: Costs = { fee: num('fee', 5) / 1e4, slip: num('slip', 1) / 1e4 }
const confirm = (args.get('confirm') ?? 'next') as Confirm
if (!['next', 'same', 'either'].includes(confirm)) throw new Error('--confirm is next, same or either')
const split = num('split', 0.6)
const controls = num('controls', 500)
const riskPct = num('risk', 1)
const seed = num('seed', 1)

/** 1, 2 or 5 times a power of ten, the smallest one at or above `x`. */
const nice = (x: number) => {
  const p = 10 ** Math.floor(Math.log10(x))
  return ([1, 2, 5, 10].map((m) => m * p).find((v) => v >= x * 0.999) as number)
}

async function main() {
  console.error(`${symbol}: ${days.length} OKX days, ${from} → ${to}`)
  const { minutes, baseStep, missing } = await loadMinutes(symbol, days, cache)
  if (!minutes.size) throw new Error('No trade data. Check the symbol (OKX swap names look like BTC-USDT-SWAP).')
  const bars = barsOf(minutes)
  const price = bars[bars.length >> 1].c
  // a row about 1.5 bps of price, never finer than the file's own step
  const rowStep = args.has('step') ? num('step', 0) : Math.max(baseStep, nice(price * 0.00015))
  const sp: SignalParams = { span: num('span', 5) * 60_000, rowStep, ratio: num('ratio', 3), factor: num('factor', 3), confirm }

  const cols = buildColumns(minutes, sp)
  const t0 = bars[0].t
  const t1 = bars.at(-1)!.t
  const cut = t0 + (t1 - t0) * split

  console.log(`\n${symbol}  ${new Date(t0).toISOString().slice(0, 10)} → ${new Date(t1).toISOString().slice(0, 10)}  (${bars.length.toLocaleString()} minutes, ${cols.length.toLocaleString()} columns of ${sp.span / 60000}m)`)
  if (missing.length) console.log(`missing days (no OKX file): ${missing.join(', ')}`)
  console.log(`rows ${rowStep}  imbalance ratio ${sp.ratio}x  absorption ${sp.factor}x median  confirm ${confirm}`)
  console.log(`stop beyond the signal column's extreme, target ${rules.rr}R, max hold ${rules.hold}m, stop ${rules.minRisk}-${rules.maxRisk} bps`)
  console.log(`costs per side: fee ${costs.fee * 1e4} bps + slippage ${costs.slip * 1e4} bps (target fills pay no slippage)`)
  console.log(`in-sample / out-of-sample cut at ${new Date(cut).toISOString().slice(0, 10)} (${Math.round(split * 100)}%). Defaults were fixed before looking at results; nothing is tuned here.\n`)

  const modes: Mode[] = ['combo', 'absorption', 'stacked']
  const results = new Map<Mode, { trades: Trade[]; all: Summary; ins: Summary; oos: Summary; p: number; controlMean: number }>()
  for (const mode of modes) {
    const signals = signalsOf(cols, mode, sp)
    const trades = simulate(signals, bars, rules, costs)
    const rand = rng(seed)
    const rs = trades.map((t) => t.r)
    const all = summarize(rs, rand)
    const ins = summarize(trades.filter((t) => t.time < cut).map((t) => t.r), rand)
    const oos = summarize(trades.filter((t) => t.time >= cut).map((t) => t.r), rand)
    const { p, controlMean } = randomControl(trades, bars, rules, costs, controls, rng(seed + 1))
    results.set(mode, { trades, all, ins, oos, p, controlMean })
    console.log(`${mode}: ${signals.length} signals → ${trades.length} trades`)
  }

  console.log('')
  const head = ['strategy', 'trades', 'win%', 'win% 95% CI', 'avg R', 'avg R 95% CI', 'total R', 'PF', 'max DD', `${riskPct}%/trade`]
  const rows = [...results].map(([mode, { all, trades }]) => [
    mode,
    String(all.n),
    pct(all.winRate),
    `${pct(all.winCI[0])}–${pct(all.winCI[1])}`,
    sgn(all.meanR),
    `${sgn(all.meanCI[0])} … ${sgn(all.meanCI[1])}`,
    sgn(all.totalR, 1),
    all.profitFactor.toFixed(2),
    `${all.maxDD.toFixed(1)}R`,
    `${(compound(trades.map((t) => t.r), riskPct) * 100).toFixed(1)}%`,
  ])
  table([head, ...rows])

  console.log('\nOut-of-sample check and random control (same number of trades, random time and direction, same stop sizes):')
  table([
    ['strategy', 'IS trades', 'IS avg R', 'OOS trades', 'OOS avg R', 'OOS avg R CI', 'control avg R', 'p (control ≥ strategy)'],
    ...[...results].map(([mode, r]) => [
      mode,
      String(r.ins.n),
      sgn(r.ins.meanR),
      String(r.oos.n),
      sgn(r.oos.meanR),
      `${sgn(r.oos.meanCI[0])} … ${sgn(r.oos.meanCI[1])}`,
      sgn(r.controlMean),
      r.p.toFixed(3),
    ]),
  ])

  const main = results.get('combo')!
  console.log('\nCombo by direction and month (avg R, trades):')
  for (const dir of ['long', 'short'] as Dir[]) {
    const ts = main.trades.filter((t) => t.dir === dir)
    console.log(`  ${dir.padEnd(6)} ${sgn(mean(ts.map((t) => t.r)))}R  (${ts.length})`)
  }
  const byMonth = new Map<string, number[]>()
  for (const t of main.trades) {
    const m = new Date(t.time).toISOString().slice(0, 7)
    byMonth.set(m, [...(byMonth.get(m) ?? []), t.r])
  }
  for (const [m, rs] of byMonth) console.log(`  ${m}  ${sgn(mean(rs))}R  (${rs.length})`)
  const why = new Map<string, number>()
  for (const t of main.trades) why.set(t.reason, (why.get(t.reason) ?? 0) + 1)
  console.log(`  exits: ${[...why].map(([k, v]) => `${k} ${v}`).join(', ')}`)

  // The verdict is about the combo only: it is the strategy named up front. The other two are diagnostics, and
  // judging three at once would raise the odds that one looks good by chance.
  const { all, oos, p } = main
  const checks: [string, boolean][] = [
    [`at least 100 trades (${all.n})`, all.n >= 100],
    [`average R above 0 over everything (${sgn(all.meanR)})`, all.meanR > 0],
    [`average R above 0 out of sample (${sgn(oos.meanR)}, ${oos.n} trades)`, oos.n >= 30 && oos.meanR > 0],
    [`95% interval of average R clear of 0 (low end ${sgn(all.meanCI[0])})`, all.meanCI[0] > 0],
    [`beats random entries with the same stops (p ${p.toFixed(3)} < 0.05)`, p < 0.05],
  ]
  console.log('\nVerdict for combo (stacked imbalance + absorption):')
  for (const [label, ok] of checks) console.log(`  ${ok ? '✔' : '✘'} ${label}`)
  const pass = checks.every(([, ok]) => ok)
  console.log(
    pass
      ? '\nEVIDENCE OF EDGE on this sample, after costs. Not a guarantee: repeat on other coins and other months before trusting it.'
      : '\nNOT PROVEN. Do not trade this as is.' +
          (all.n < 100 ? ' Too few trades to say anything; load more days (--days 365).' : ''),
  )

  await mkdir(out, { recursive: true })
  const file = `${out}/${symbol}-${from}-${to}-combo.csv`
  await writeFile(
    file,
    ['time,dir,entry,exit,stop,target,riskBps,reason,r', ...main.trades.map((t) => [new Date(t.time).toISOString(), t.dir, t.entry, t.exit, t.stop, t.target, t.riskBps.toFixed(1), t.reason, t.r.toFixed(3)].join(','))].join('\n'),
  )
  console.log(`\ntrades: ${file}`)
}


const pct = (x: number) => `${(x * 100).toFixed(1)}%`
const sgn = (x: number, d = 3) => `${x >= 0 ? '+' : ''}${x.toFixed(d)}`
function table(rows: string[][]) {
  const w = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)))
  for (const r of rows) console.log('  ' + r.map((c, i) => (i ? c.padStart(w[i]) : c.padEnd(w[i]))).join('  '))
}

await main()
