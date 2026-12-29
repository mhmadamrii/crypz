import { mkdir, writeFile } from 'node:fs/promises'
import { okxDays, type Column } from '../../web/src/lib/footprint'
import { loadColumns } from './data'
import { runLimit, type MakerCosts } from './maker'
import { featuresOf, findSetups, mirrorColumns, nameOf, ordersOf, TRIGGERS, type Features, type Trigger } from './sd'
import { afterStop, firstAtOrAfter, runOne, type Bar, type Rules, type Trade } from './sim'
import { mean, rng, summarize } from './stats'
import type { Dir } from './strategy'

// Backtest of the supply and demand model in sd.ts.
//
//   bun src/sd-run.ts                 BTC Jan 1 → Oct 31: train is Jan–Aug, validation Sep–Oct
//   bun src/sd-run.ts holdout "choch 1m s3"
//                                     BTC Nov 1 → Dec 20 and ETH Jun 24 → Dec 20, which the first run never loads
//
// Selection rule, fixed before the first run: a trigger goes to the holdout only with average R after costs above 0
// in train (50+ trades) AND in validation (20+ trades); if several do, the one whose worse half is best.
// The order-flow splits are reported for TAPE, also fixed before the first run.

const TAPE = 'choch 1m s3'
const cache = new URL('../.cache', import.meta.url).pathname
const out = new URL('../out', import.meta.url).pathname
const day = (d: string) => Date.parse(`${d}T12:00:00Z`)
const costs: MakerCosts = { fee: 0.0005, slip: 0.0001, maker: 0.0002 }
const free: MakerCosts = { fee: 0, slip: 0, maker: 0 }
const rules = (rr: number): Rules => ({ rr, hold: 24 * 60, minRisk: 5, maxRisk: 300 })
/** A target closer than the stop is not taken. */
const MIN_RR = 1

const rowStepFor = (price: number, base: number) => {
  const x = price * 0.0002
  const p = 10 ** Math.floor(Math.log10(x))
  return Math.max(
    base,
    [1, 2, 5, 10].map((m) => m * p).find((v) => v >= x * 0.999)!,
  )
}

/** Where the setup and its trigger sat, for drawing it. */
type Marks = {
  zoneTop: number
  zoneBottom: number
  since: number
  touched: number
  decided: number
  level?: number
  levelTime?: number
}

type Result = Trade & { gross: number; rr: number; reach: number; features: Features; marks: Marks }

function trade(
  bars: Bar[],
  dir: Dir,
  order: { time: number; stop: number; limit?: number; wait?: number },
  target: number,
): Omit<Result, 'features' | 'marks'> | null {
  const first = bars[firstAtOrAfter(bars, order.time)]
  if (!first) return null
  const sign = dir === 'long' ? 1 : -1
  const { stop, limit, wait } = order
  const entry = limit ?? first.o * (1 + sign * costs.slip)
  const rr = (sign * (target - entry)) / (sign * (entry - stop))
  if (!(rr >= MIN_RR)) return null
  const run = (c: MakerCosts) => {
    if (limit === undefined) return runOne(bars, order.time, dir, stop, rules(rr), c)
    const res = runLimit(bars, order.time, dir, stop, rules(rr), c, {
      frac: (first.o - limit) / (first.o - stop),
      fill: 'through',
      wait: wait!,
    })
    return res.kind === 'trade' ? res.trade : null
  }
  const net = run(costs)
  const gross = run(free)
  return net && gross ? { ...net, gross: gross.r, rr, reach: reachOf(bars, net, limit !== undefined) } : null
}

/** The furthest the trade went our way, in R, before the stop traded (within a day, whatever the target). */
function reachOf(bars: Bar[], t: Pick<Trade, 'dir' | 'entry' | 'stop' | 'time'>, resting = false) {
  const sign = t.dir === 'long' ? 1 : -1
  const risk = sign * (t.entry - t.stop)
  const i0 = firstAtOrAfter(bars, t.time)
  let best = 0
  for (let i = i0; i < Math.min(bars.length, i0 + rules(1).hold); i++) {
    const b = bars[i]
    if (sign > 0 ? b.l <= t.stop : b.h >= t.stop) break
    // a resting order fills on the way in: what that minute did in our favour may have come before the fill
    if (resting && i === i0) continue
    best = Math.max(best, (sign * ((sign > 0 ? b.h : b.l) - t.entry)) / risk)
  }
  return best
}

/** Both sides of every trigger on one market, one position at a time. */
async function market(symbol: string, warm: string, from: string, to: string) {
  const { bars, cols, rowStep, missing } = await loadColumns(
    symbol,
    okxDays(day(warm), day(to)),
    cache,
    [1],
    rowStepFor,
  )
  const since = Date.parse(`${from}T00:00:00Z`)
  console.log(
    `\n${symbol} ${from} → ${to}, ${bars.length.toLocaleString()} minutes, rows ${rowStep}, missing days ${missing.length}`,
  )
  const results = new Map<string, Result[]>(TRIGGERS.map((t) => [nameOf(t), []]))
  for (const dir of ['long', 'short'] as Dir[]) {
    const sign = dir === 'long' ? 1 : -1
    const m1: Column[] = dir === 'long' ? cols.get(1)! : mirrorColumns(cols.get(1)!)
    const setups = findSetups(m1).filter((s) => m1[s.touch].start >= since)
    console.log(`  ${dir}: ${setups.length} setups (zone touched with a 1h gap as target)`)
    for (const t of TRIGGERS as Trigger[]) {
      for (const { setup, order } of ordersOf(m1, setups, t, rowStep)) {
        const real = {
          ...order,
          stop: sign * order.stop,
          limit: order.limit === undefined ? undefined : sign * order.limit,
        }
        const r = trade(bars, dir, real, sign * setup.target)
        const marks: Marks = {
          // a mirrored zone swaps its edges
          zoneTop: sign > 0 ? setup.top : -setup.bottom,
          zoneBottom: sign > 0 ? setup.bottom : -setup.top,
          since: setup.since,
          touched: m1[setup.touch].start,
          decided: order.time,
          level: order.level === undefined ? undefined : sign * order.level,
          levelTime: order.levelTime,
        }
        if (r) results.get(nameOf(t))!.push({ ...r, marks, features: featuresOf(m1, setup, order, rowStep) })
      }
    }
  }
  for (const [name, list] of results) {
    let busy = 0
    results.set(
      name,
      list
        .sort((a, b) => a.time - b.time)
        .filter((t) => {
          if (t.time < busy) return false
          busy = t.exitTime + 60_000
          return true
        }),
    )
  }
  return { results, bars }
}

const sgn = (x: number) => `${x >= 0 ? '+' : ''}${x.toFixed(2)}`
const median = (xs: number[]) => {
  const s = xs.slice().sort((a, b) => a - b)
  return s.length ? s[s.length >> 1] : 0
}
const line = (ts: Result[]) =>
  ts.length
    ? {
        n: ts.length,
        'win%': Math.round((ts.filter((t) => t.r > 0).length / ts.length) * 100),
        'gross R': sgn(mean(ts.map((t) => t.gross))),
        'net R': sgn(mean(ts.map((t) => t.r))),
      }
    : { n: 0, 'win%': 0, 'gross R': '-', 'net R': '-' }

function overview(title: string, results: Map<string, Result[]>) {
  console.log(`\n${title}`)
  console.table(
    [...results].map(([name, ts]) => ({
      trigger: name,
      ...line(ts),
      'planned RR': median(ts.map((t) => t.rr)).toFixed(1),
      'stop bps': Math.round(median(ts.map((t) => t.riskBps))),
      'gone %': Math.round(median(ts.map((t) => t.features['move already gone at entry'])) * 100),
    })),
  )
}

/**
 * The benchmark is measured, not assumed: the same stop sizes at random minutes and directions on the same bars, so
 * it carries the same one-minute bar and stop-first effects as the triggers do.
 */
function reach(results: Map<string, Result[]>, bars: Bar[]) {
  const rand = rng(1)
  const random = results.get(TAPE)!.flatMap((t) =>
    Array.from({ length: 100 }, () => {
      const b = bars[(rand() * (bars.length - rules(1).hold)) | 0]
      const dir: Dir = rand() < 0.5 ? 'long' : 'short'
      const stop = b.o * (1 - ((dir === 'long' ? 1 : -1) * t.riskBps) / 1e4)
      return { reach: reachOf(bars, { dir, entry: b.o, stop, time: b.t }) }
    }),
  )
  console.log('\nEntry quality, target ignored: share that reached kR before the stop')
  console.table(
    [...results, ['RANDOM entry', random] as const].map(([trigger, ts]) => {
      const share = (k: number) => Math.round((ts.filter((t) => t.reach >= k).length / (ts.length || 1)) * 100)
      return { trigger, n: ts.length, '1R %': share(1), '2R %': share(2), '3R %': share(3) }
    }),
  )
}

/** Each order-flow reading split at the train median (yes/no for flags). Thresholds never come from validation. */
function tape(train: Result[], val: Result[]) {
  console.log(`\nOrder flow at entry, "${TAPE}": does the tape separate winners? (threshold = train median)`)
  const rows = Object.keys(train[0]?.features ?? {}).flatMap((key) => {
    const values = train.map((t) => t.features[key])
    const flag = values.every((v) => v === 0 || v === 1)
    const cut = flag ? 0.5 : median(values)
    return [true, false].map((high) => {
      const pick = (ts: Result[]) => ts.filter((t) => t.features[key] > cut === high)
      const a = line(pick(train))
      const b = line(pick(val))
      return {
        reading: key,
        side: flag ? (high ? 'yes' : 'no') : `${high ? '>' : '<='} ${cut.toFixed(2)}`,
        'train n': a.n,
        'train win%': a['win%'],
        'train gross': a['gross R'],
        'train net': a['net R'],
        'val n': b.n,
        'val win%': b['win%'],
        'val gross': b['gross R'],
        'val net': b['net R'],
      }
    })
  })
  console.table(rows)
}

/** The trades the web app's /backtest page draws (candles it fetches itself). */
async function writeReview(results: Map<string, Result[]>, bars: Bar[]) {
  const px = (v: number) => Math.round(v * 10) / 10
  const data = {
    symbol: 'BTC-USDT-SWAP',
    from: '2026-01-01',
    to: '2026-10-31',
    triggers: [...results].map(([key, trades]) => ({
      key,
      trades: trades.map((t) => ({
        dir: t.dir,
        time: t.time,
        entry: px(t.entry),
        stop: px(t.stop),
        target: px(t.target),
        exitTime: t.exitTime,
        reason: t.reason,
        r: Number(t.r.toFixed(2)),
        gross: Number(t.gross.toFixed(2)),
        riskBps: Math.round(t.riskBps),
        zoneTop: px(t.marks.zoneTop),
        zoneBottom: px(t.marks.zoneBottom),
        since: t.marks.since,
        decided: t.marks.decided,
        touched: t.marks.touched,
        level: t.marks.level === undefined ? null : px(t.marks.level),
        levelTime: t.marks.levelTime ?? null,
        after: t.reason === 'stop' ? afterStop(bars, t) : null,
      })),
    })),
  }
  await writeFile(new URL('../../web/src/lib/backtest/sd-trades.json', import.meta.url), JSON.stringify(data))
}

async function search() {
  const { results, bars } = await market('BTC-USDT-SWAP', '2026-01-01', '2026-01-01', '2026-10-31')
  const cut = Date.parse('2026-09-01T00:00:00Z')
  const half = (before: boolean) =>
    new Map([...results].map(([k, ts]) => [k, ts.filter((t) => t.time < cut === before)]))
  const train = half(true)
  const val = half(false)
  overview('TRAIN (Jan–Aug). gross = before fees and slippage, net = after', train)
  overview('VALIDATION (Sep–Oct)', val)
  reach(results, bars)
  tape(train.get(TAPE)!, val.get(TAPE)!)

  const survivors = [...results.keys()]
    .map((k) => ({ k, a: train.get(k)!, b: val.get(k)! }))
    .filter((x) => x.a.length >= 50 && x.b.length >= 20)
    .map((x) => ({ k: x.k, worse: Math.min(mean(x.a.map((t) => t.r)), mean(x.b.map((t) => t.r))) }))
    .filter((x) => x.worse > 0)
    .sort((a, b) => b.worse - a.worse)
  console.log(
    survivors.length
      ? `\nSurvivors: ${survivors.map((s) => s.k).join(', ')}\nNext: bun src/sd-run.ts holdout "${survivors[0].k}"`
      : '\nNo trigger is positive after costs in both halves. The holdout stays closed.',
  )

  await mkdir(out, { recursive: true })
  await writeFile(
    `${out}/sd-trades.csv`,
    [
      'trigger,time,dir,entry,stop,target,exit,reason,riskBps,rr,grossR,netR',
      ...[...results].flatMap(([k, ts]) =>
        ts.map((t) =>
          [
            k,
            new Date(t.time).toISOString(),
            t.dir,
            t.entry,
            t.stop,
            t.target,
            t.exit,
            t.reason,
            t.riskBps.toFixed(1),
            t.rr.toFixed(2),
            t.gross.toFixed(3),
            t.r.toFixed(3),
          ].join(','),
        ),
      ),
    ].join('\n'),
  )
  await writeReview(results, bars)
  console.log(
    `\n${bars.length.toLocaleString()} minutes; every trade: ${out}/sd-trades.csv, on a chart: the web app's /backtest`,
  )
}

async function holdout(name: string) {
  if (!TRIGGERS.some((t) => nameOf(t) === name)) throw new Error(`unknown trigger: ${TRIGGERS.map(nameOf).join(', ')}`)
  for (const [symbol, warm, from] of [
    ['BTC-USDT-SWAP', '2026-10-01', '2026-11-01'],
    ['ETH-USDT-SWAP', '2026-06-24', '2026-06-24'],
  ]) {
    const { results } = await market(symbol, warm, from, '2026-12-20')
    const ts = results.get(name)!
    const s = summarize(
      ts.map((t) => t.r),
      rng(1),
    )
    console.log(`  ${name}:`, line(ts), `95% CI of net R ${sgn(s.meanCI[0])} … ${sgn(s.meanCI[1])}`)
  }
}

const [command, name] = process.argv.slice(2)
await (command === 'holdout' ? holdout(name) : search())
