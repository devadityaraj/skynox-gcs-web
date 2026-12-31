// Link health (Control Center → Telemetry & Links): colour thresholds, the SiK dBm scale, stale detection, the metric
// table the cards render, and sparkline paths from Connection.history. Pure: no React, no DOM.
import { HISTORY_LEN, type LinkRadio, type LinkSample, type LinkStats } from '../../../core/link/Connection'

export type Level = 'ok' | 'warn' | 'crit'

/** Colour thresholds (owner spec). `good` says which side is healthy; `ok` and `warn` are the boundaries.
 *  - quality %:        ≥ 80 ok · 50–80 warn · < 50 crit
 *  - packet loss %:    < 2 ok · 2–10 warn · > 10 crit
 *  - latency ms:       < 150 ok · 150–500 warn · > 500 crit
 *  - signal dBm (SiK): ≥ −90 ok · −90…−105 warn · < −105 crit */
export const THRESHOLDS = {
  quality: { good: 'high', ok: 80, warn: 50 },
  loss: { good: 'low', ok: 2, warn: 10 },
  latency: { good: 'low', ok: 150, warn: 500 },
  signal: { good: 'high', ok: -90, warn: -105 },
} as const
export type Graded = keyof typeof THRESHOLDS

/** ok / warn / crit for a value, or null when there is no value. */
export function level(m: Graded, v: number | null): Level | null {
  if (v === null || !Number.isFinite(v)) return null
  const t = THRESHOLDS[m]
  if (t.good === 'high') return v >= t.ok ? 'ok' : v >= t.warn ? 'warn' : 'crit'
  return v < t.ok ? 'ok' : v <= t.warn ? 'warn' : 'crit'
}
/** The word next to a coloured value, so colour is never the only signal. */
export const LEVEL_WORD: Record<Level, string> = { ok: 'Good', warn: 'Fair', crit: 'Poor' }

/** SiK raw RSSI → dBm, the scale core's linkQuality() uses (Connection.ts: dBm = raw / 1.9 − 127). */
export const sikDbm = (raw: number) => raw / 1.9 - 127
/** The weaker of local / remote RSSI in dBm (remrssi 0 = no remote report), like core's history rssi. */
export const weakDbm = (r: LinkRadio) => sikDbm(r.remrssi > 0 ? Math.min(r.rssi, r.remrssi) : r.rssi)

/** A RADIO_STATUS older than this is ignored, as in core (Connection.ts weakRssi). */
export const RADIO_FRESH_MS = 5000

/** No packet for longer than this = stale (the card greys out). Core zeroes qualityPct after the same 2 s. */
export const STALE_MS = 2000
/** Whole seconds since the last packet when stale, else null. lastRx 0 = nothing received yet (also stale). */
export const staleSec = (lastRx: number, now: number): number | null => (now - lastRx > STALE_MS ? Math.floor((now - lastRx) / 1000) : null)

export interface Metric {
  id: string; label: string; unit: string; digits: number
  /** what the number means, for the tooltip and screen readers (short lines: the tooltip keeps line breaks) */
  tip: string
  graded?: Graded
  /** live value from the stats, and the same quantity from a 1 Hz history sample; null = unknown */
  value: (s: LinkStats) => number | null
  sample: (h: LinkSample) => number | null
  /** bar and sparkline scale: lo…hi, hi grows to the 60 s peak unless fixed */
  lo: number; hi: number; fixed?: boolean
}

const kb = (b: number) => b / 1024
export const METRICS: Metric[] = [
  { id: 'signal', label: 'Signal', unit: 'dBm', digits: 0, graded: 'signal', lo: -120, hi: -70, fixed: true,
    tip: 'Radio signal strength, the weaker of the local and\nremote radio (RADIO_STATUS). Needs a SiK-type radio.',
    // like core's history rssi: a RADIO_STATUS older than 5 s no longer counts (radio.t is Date.now() at receipt)
    value: (s) => (s.radio && Date.now() - s.radio.t < RADIO_FRESH_MS ? weakDbm(s.radio) : null), sample: (h) => (h.rssi === null ? null : sikDbm(h.rssi)) },
  { id: 'quality', label: 'Link quality', unit: '%', digits: 0, graded: 'quality', lo: 0, hi: 100, fixed: true,
    tip: '100 minus packet loss, capped by the signal when the\nradio reports it. 0 after 2 s without a packet.',
    value: (s) => s.qualityPct, sample: (h) => h.quality },
  { id: 'loss', label: 'Packet loss', unit: '%', digits: 1, graded: 'loss', lo: 0, hi: 20,
    tip: 'Share of MAVLink packets lost in the last second\n(gaps in the sequence numbers).',
    value: (s) => s.lossPct, sample: (h) => h.lossPct },
  { id: 'latency', label: 'Latency', unit: 'ms', digits: 0, graded: 'latency', lo: 0, hi: 600,
    tip: 'Round trip GCS → vehicle → GCS (TIMESYNC, once a second).\nValue smoothed; the sparkline shows each ping.\nBlank until the vehicle answers.',
    value: (s) => s.latencySmoothMs, sample: (h) => h.latencyMs },
  { id: 'in', label: 'Data in', unit: 'KB/s', digits: 1, lo: 0, hi: 1,
    tip: 'Bytes received on this link per second.', value: (s) => kb(s.rxRate), sample: (h) => kb(h.rxRate) },
  { id: 'out', label: 'Data out', unit: 'KB/s', digits: 2, lo: 0, hi: 0.5,
    tip: 'Bytes sent on this link per second.', value: (s) => kb(s.txRate), sample: (h) => kb(h.txRate) },
  { id: 'msgs', label: 'Messages', unit: 'msg/s', digits: 0, lo: 0, hi: 10,
    tip: 'MAVLink messages received per second.', value: (s) => s.pktRate, sample: (h) => h.pktRate },
]

/** Upper end of a metric's scale: its default, or the 60 s peak when that is higher (unless fixed). */
export function scaleHi(m: Metric, hist: readonly LinkSample[]): number {
  if (m.fixed) return m.hi
  let hi = m.hi
  for (const h of hist) { const v = m.sample(h); if (v !== null && v > hi) hi = v }
  return hi
}
/** 0…1 bar fill; 0 for no value. */
export const fraction = (v: number | null, lo: number, hi: number) => (v === null || !Number.isFinite(v) || hi <= lo ? 0 : Math.min(1, Math.max(0, (v - lo) / (hi - lo))))

export const fmtValue = (v: number | null, digits: number) => (v === null || !Number.isFinite(v) ? '—' : v.toFixed(digits))

/** Sparkline width in viewBox units: one unit per 1 Hz sample, newest at the right edge. */
export const SPARK_W = HISTORY_LEN - 1, SPARK_H = 20
/** SVG path through the samples (oldest first), right-aligned so the newest is at x = SPARK_W; a null starts a new
 *  segment, so gaps stay gaps. A lone point between gaps draws nothing. */
export function sparkPath(vals: readonly (number | null)[], lo: number, hi: number): string {
  const n = vals.length, span = hi > lo ? hi - lo : 1
  let d = '', pen = false
  vals.forEach((v, i) => {
    if (v === null || !Number.isFinite(v)) { pen = false; return }
    const x = SPARK_W - (n - 1 - i), y = SPARK_H - ((Math.min(hi, Math.max(lo, v)) - lo) / span) * SPARK_H
    d += `${pen ? 'L' : d ? ' M' : 'M'}${+x.toFixed(2)} ${+y.toFixed(2)}`
    pen = true
  })
  return d
}
