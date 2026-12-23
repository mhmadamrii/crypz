// Numbers that say whether a list of trade results (in R) is an edge or luck.

/** Small seeded generator so a run can be repeated exactly. */
export function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)

const stdev = (xs: number[]) => {
  if (xs.length < 2) return 0
  const m = mean(xs)
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1))
}

/** 95% Wilson interval for a win rate: honest at small samples, unlike mean ± 2 sigma. */
export function wilson(wins: number, n: number): [number, number] {
  if (!n) return [0, 0]
  const z = 1.96
  const p = wins / n
  const d = 1 + (z * z) / n
  const c = p + (z * z) / (2 * n)
  const w = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))
  return [(c - w) / d, (c + w) / d]
}

/** 95% bootstrap interval of the mean: resample the trades with replacement. */
export function bootstrapMean(xs: number[], rand: () => number, rounds = 4000): [number, number] {
  if (xs.length < 2) return [0, 0]
  const means: number[] = []
  for (let k = 0; k < rounds; k++) {
    let sum = 0
    for (let i = 0; i < xs.length; i++) sum += xs[(rand() * xs.length) | 0]
    means.push(sum / xs.length)
  }
  means.sort((a, b) => a - b)
  return [means[Math.floor(rounds * 0.025)], means[Math.floor(rounds * 0.975)]]
}

export type Summary = {
  n: number
  wins: number
  winRate: number
  winCI: [number, number]
  /** Mean R per trade, the expectancy. */
  meanR: number
  meanCI: [number, number]
  totalR: number
  profitFactor: number
  avgWin: number
  avgLoss: number
  /** Worst peak-to-trough fall of the running total, in R. */
  maxDD: number
  /** t statistic of the mean: how many standard errors above zero. */
  t: number
}

export function summarize(rs: number[], rand: () => number): Summary {
  const wins = rs.filter((r) => r > 0)
  const losses = rs.filter((r) => r <= 0)
  let run = 0
  let peak = 0
  let maxDD = 0
  for (const r of rs) {
    run += r
    peak = Math.max(peak, run)
    maxDD = Math.max(maxDD, peak - run)
  }
  const sd = stdev(rs)
  const grossLoss = -losses.reduce((a, b) => a + b, 0)
  return {
    n: rs.length,
    wins: wins.length,
    winRate: rs.length ? wins.length / rs.length : 0,
    winCI: wilson(wins.length, rs.length),
    meanR: mean(rs),
    meanCI: bootstrapMean(rs, rand),
    totalR: run,
    profitFactor: grossLoss > 0 ? wins.reduce((a, b) => a + b, 0) / grossLoss : wins.length ? Infinity : 0,
    avgWin: mean(wins),
    avgLoss: mean(losses),
    maxDD,
    t: sd > 0 ? mean(rs) / (sd / Math.sqrt(rs.length)) : 0,
  }
}

/** Growth of an account risking `riskPct` % of equity per trade (compounded). */
export const compound = (rs: number[], riskPct: number) => rs.reduce((eq, r) => eq * (1 + (riskPct / 100) * r), 1) - 1
