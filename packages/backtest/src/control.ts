import { runOne, type Bar, type Costs, type Rules, type Trade } from './sim'
import type { Dir } from './strategy'
import { mean } from './stats'

/**
 * The same number of trades taken at random minutes, random direction, with the same stop size in bps and the same
 * rules and costs. `p` is how often that beats the strategy's average R: small means the signal picks better
 * moments than a coin flip does, which is what a profitable edge needs beyond just "the sample went up".
 */
export function randomControl(trades: Trade[], bars: Bar[], rules: Rules, costs: Costs, sets: number, rand: () => number) {
  if (!trades.length) return { p: 1, controlMean: 0 }
  const observed = mean(trades.map((t) => t.r))
  const means: number[] = []
  for (let s = 0; s < sets; s++) {
    const rs: number[] = []
    for (const t of trades) {
      const i = (rand() * (bars.length - rules.hold - 1)) | 0
      const dir: Dir = rand() < 0.5 ? 'long' : 'short'
      const sign = dir === 'long' ? 1 : -1
      const trade = runOne(bars, bars[i].t, dir, (open) => open * (1 - (sign * t.riskBps) / 1e4), rules, costs)
      if (trade) rs.push(trade.r)
    }
    means.push(mean(rs))
  }
  return { p: (means.filter((m) => m >= observed).length + 1) / (sets + 1), controlMean: mean(means) }
}
