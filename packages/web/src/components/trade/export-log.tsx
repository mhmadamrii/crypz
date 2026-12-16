import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Download, LoaderCircle } from 'lucide-react'
import { toast } from 'sonner'
import { BARS, BAR_MS, type Bar, type Candle, type ExchangeId } from '@crypz/exchanges'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { mergeCandles } from '@/lib/candles'
import { replayCandlesQuery } from '@/lib/queries'
import { formatLog, type LogEvent } from '@/lib/replay-log'
import { saveText } from '@/lib/save-file'

const MAX_PAGES = 400

/** Closed candles of `bar` from the session start up to the clock, paging until the data reaches it. */
async function loadFrame(qc: ReturnType<typeof useQueryClient>, ex: ExchangeId, symbol: string, bar: Bar, from: number, now: number) {
  const opts = replayCandlesQuery(ex, symbol, bar, from)
  let candles: Candle[] = []
  for (let pages = 1; pages <= MAX_PAGES; pages++) {
    const data = await qc.fetchInfiniteQuery({ ...opts, pages })
    candles = mergeCandles(data.pages)
    const last = candles.at(-1)?.time ?? 0
    if (last + BAR_MS[bar] > now || data.pages.length < pages) break
  }
  return candles
}

/**
 * Exports the session log as .txt. The timeframe only picks which candle rows are listed; the events are the
 * same log whatever it is, so every export of one session agrees.
 */
export function ExportLog({
  log,
  exchange,
  symbol,
  from,
  now,
  equity,
  initialBar,
}: {
  log: LogEvent[]
  exchange: ExchangeId
  symbol: string
  from: number
  now: number
  equity: number | null
  initialBar: Bar
}) {
  const qc = useQueryClient()
  const [bar, setBar] = useState<Bar>(initialBar)
  const [busy, setBusy] = useState(false)

  const run = async () => {
    setBusy(true)
    try {
      const candles = await loadFrame(qc, exchange, symbol, bar, from, now)
      const text = formatLog(log, candles, { exchange, symbol, start: from, equity, bar }, now)
      const day = new Date(from).toISOString().slice(0, 10)
      await saveText(`replay-${symbol}-${day}-${bar}.txt`, text)
    } catch (e) {
      toast.error(e instanceof Error ? `Could not export the log: ${e.message}` : 'Could not export the log.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex items-center gap-2 border-b border-hairline px-3 py-2">
      <span className="label">Log</span>
      <Select value={bar} onValueChange={(v) => setBar(v as Bar)} disabled={busy}>
        <SelectTrigger size="sm" className="w-20 rounded-none num text-xs" aria-label="Export timeframe">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {BARS.map((b) => (
            <SelectItem key={b} value={b} className="num text-xs">
              {b}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button variant="outline" size="sm" onClick={run} disabled={busy} className="ml-auto rounded-none">
        {busy ? <LoaderCircle className="animate-spin" /> : <Download />}
        Export .txt
      </Button>
    </div>
  )
}
