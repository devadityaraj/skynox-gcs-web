// Status strip (bottom bar) chip logic, pure: tone, the quiet short value shown when all is well, the label + detail
// shown when something is abnormal, and the full detail for the tooltip / screen readers. TopBar.tsx renders it.

export type Tone = 'ok' | 'warn' | 'crit' | 'idle'
export interface ChipModel { tone: Tone; label: string; value: string; tip: string }

/** Normal = shown quietly (icon + short value); warn / crit stand out with their label and colour. */
export const isQuiet = (tone: Tone) => tone === 'ok' || tone === 'idle'

/** Strip layout: groups separated by a subtle divider; the right group sits after the spacer. */
export const STATUS_GROUPS = { left: [['link', 'fc'], ['gps', 'ekf', 'radio'], ['battery'], ['prearm']], right: [['timer', 'clock', 'alerts']] } as const

export const FIX = ['No GPS', 'No fix', '2D fix', '3D fix', 'DGPS', 'RTK float', 'RTK fixed', 'Static', 'PPP']

export function gpsChip(g: { fix: number; sats: number; hdop: number; rtk?: number; g2?: number }): ChipModel {
  const tone: Tone = g.fix >= 3 && g.hdop < 2 ? 'ok' : g.fix >= 3 ? 'warn' : g.fix === 0 ? 'idle' : 'crit'
  const fixName = FIX[g.fix] ?? `fix ${g.fix}`
  // quiet: "10 sats", plus the fix only when it adds something (DGPS, RTK); else the fix state up front
  const extra = g.fix === 4 ? ' DGPS' : g.fix === 5 || g.fix === 6 ? ' RTK' : g.fix === 8 ? ' PPP' : ''
  const value = tone === 'ok' ? `${g.sats} sats${extra}` : g.fix === 0 ? 'No GPS' : `${fixName} · ${g.sats} sats${tone === 'warn' ? ` · HDOP ${g.hdop.toFixed(1)}` : ''}`
  const tip = `GPS: ${fixName}\nSatellites ${g.sats}\nHDOP ${g.hdop > 50 ? '—' : g.hdop.toFixed(2)}${g.g2 !== undefined ? `\nGPS2: ${FIX[g.g2] ?? g.g2}` : ''}${g.rtk ? `\nRTK accuracy ${g.rtk.toFixed(2)} m` : ''}`
  return { tone, label: 'GPS', value, tip }
}

export function ekfChip(e: { v: number; ph: number; pv: number; c: number; t: number; vibe: number }): ChipModel {
  const worst = Math.max(e.v, e.ph, e.pv, e.c), has = e.t > 0
  const tone: Tone = !has ? 'idle' : worst > 0.8 ? 'crit' : worst > 0.5 ? 'warn' : 'ok'
  const value = !has ? '—' : tone === 'crit' ? 'Bad' : tone === 'warn' ? 'Warning' : 'OK'
  const tip = `EKF ${!has ? 'no data yet' : value}\nVariances (good < 0.5)\nvelocity ${e.v.toFixed(2)}\npos horiz ${e.ph.toFixed(2)}\npos vert ${e.pv.toFixed(2)}\ncompass ${e.c.toFixed(2)}\nvibration ${e.vibe.toFixed(1)} m/s²`
  return { tone, label: 'EKF', value, tip }
}

export function radioChip(r: { rc: number; tel: number; rem: number; hasRc: boolean }): ChipModel {
  const rcPct = !r.hasRc || r.rc === 255 ? -1 : Math.round((r.rc / 254) * 100)
  const tPct = r.tel < 0 ? -1 : Math.round((Math.min(r.tel, r.rem) / 254) * 100)
  const worst = Math.min(rcPct < 0 ? 100 : rcPct, tPct < 0 ? 100 : tPct)
  const tone: Tone = !r.hasRc ? 'warn' : worst < 30 ? 'crit' : worst < 55 ? 'warn' : 'ok'
  // quiet: "RC 92%"; a weak link names the weak side; no RC is a compact state (full text in the tooltip)
  const rcText = rcPct < 0 ? 'RC OK' : `RC ${rcPct}%`
  const value = !r.hasRc ? 'No RC' : tone === 'ok' ? rcText : rcPct >= 0 && rcPct <= worst ? `RC ${rcPct}%` : `TLM ${tPct}%`
  const tip = `RC receiver: ${r.hasRc ? (rcPct < 0 ? 'signal present (no RSSI)' : rcPct + '%') : 'no signal'}\nTelemetry radio: ${tPct < 0 ? 'n/a' : `${Math.round((r.tel / 254) * 100)}% / remote ${Math.round((r.rem / 254) * 100)}%`}`
  return { tone, label: 'Radio', value, tip }
}

export function batteryChip(b: { v: number; a: number; pct: number; tr?: number; n: number }, warnPct: number, critPct: number, reserve?: { state: string; needMah: number; marginMah: number; timeHome: number }, fmtDur: (s: number) => string = (s) => `${Math.round(s / 60)} min`): ChipModel {
  let tone: Tone = b.pct < 0 ? (b.v > 0.5 ? 'ok' : 'idle') : b.pct <= critPct ? 'crit' : b.pct <= warnPct ? 'warn' : 'ok'
  if (reserve?.state === 'crit') tone = 'crit'
  else if (reserve?.state === 'warn' && tone === 'ok') tone = 'warn'
  const volts = b.v > 0.5 ? `${b.v.toFixed(1)} V` : 'No reading'
  const value = b.pct >= 0 ? `${b.pct}% · ${volts}` : volts
  const known = reserve && reserve.state !== 'unknown'
  const tip = `Battery ${b.pct >= 0 ? `${b.pct}% remaining` : ''}\n${b.v.toFixed(2)} V${b.a >= 0 ? `  ${b.a.toFixed(1)} A` : ''}${b.tr ? `\n≈ ${fmtDur(b.tr)} left` : ''}${b.n > 1 ? `\n${b.n} batteries` : ''}${known ? `\nReturn home needs ≈ ${Math.round(reserve!.needMah)} mAh (${fmtDur(reserve!.timeHome)})\nMargin after 15% reserve: ${Math.round(reserve!.marginMah)} mAh` : ''}`
  return { tone, label: 'Battery', value, tip }
}

/** Short, readable pre-arm message ("PreArm: Compass not calibrated" → "Compass not calibrated"). */
export const shortPrearm = (m: string) => m.replace(/^(PreArm|Arm|Preflight Fail):\s*/i, '').replace(/\s*\(.*\)$/, '').replace(/^(\w)/, (c) => c.toUpperCase())

export function prearmChip(p: { ok: boolean; msg?: string; all: string[] }): ChipModel {
  const n = p.all.length
  return {
    tone: p.ok ? 'ok' : 'warn',
    label: p.ok ? 'Pre-arm' : `Pre-arm${n > 1 ? ` · ${n} issues` : ''}`,
    value: p.ok ? 'Ready' : p.msg ? shortPrearm(p.msg) : 'Not ready',
    tip: p.ok ? 'Pre-arm checks passed — click for the preflight checklist' : `${p.all.map(shortPrearm).join('\n') || 'Pre-arm checks not passed yet'}\n\nClick to diagnose & fix`,
  }
}

/** Screen-reader name of a chip: always the label and the value, whatever is shown. */
export const chipAria = (m: ChipModel) => `${m.label}: ${m.value}`

// ---------------- the link chip ----------------

/** Link stats as the chip uses them: `loss` is the raw packet loss (the quality thresholds use it unrounded), `lossShown`
 *  its 0.1 % display value, `rate` bytes/s on a 0.1 kB/s grid, `retry` the reconnect countdown (s), `err` the last error. */
export interface LinkStats { loss: number; lossShown: number; rate: number; retry: number; err: string }
export const EMPTY_LINK_STATS: LinkStats = { loss: 0, lossShown: 0, rate: 0, retry: 0, err: '' }
/** Signal bars 0…4 from the raw loss (0 = no open link). */
export const linkQuality = (connected: boolean, loss: number) => (!connected ? 0 : loss > 20 ? 1 : loss > 8 ? 2 : loss > 2 ? 3 : 4)
/** The next stats from the link's raw numbers; the SAME object when nothing shown changes (no re-render for jitter): the
 *  shown loss / rate, the retry countdown, the error, and the quality bucket of the raw loss. */
export function nextLinkStats(prev: LinkStats, raw: { lossPct: number; rxRate: number; nextRetryAt: number; lastError: string; now: number }): LinkStats {
  const next: LinkStats = { loss: raw.lossPct, lossShown: Math.round(raw.lossPct * 10) / 10, rate: Math.round(raw.rxRate / 102.4) * 102.4, retry: Math.max(0, Math.ceil((raw.nextRetryAt - raw.now) / 1000)), err: raw.lastError }
  const same = prev.lossShown === next.lossShown && prev.rate === next.rate && prev.retry === next.retry && prev.err === next.err && linkQuality(true, prev.loss) === linkQuality(true, next.loss)
  return same ? prev : next
}
/** Tone, label and value of the link chip. `vConnected` = the active vehicle's heartbeat is current (undefined = no vehicle):
 *  an open link whose vehicle went quiet is "Link lost · No heartbeat" (crit), whatever the last link quality was. */
export function linkChip(o: { connected: boolean; vConnected: boolean | undefined; retrying: boolean; stats: LinkStats }): { tone: Tone; label: string; value: string; q: number; hbLost: boolean } {
  const { connected, retrying, stats } = o
  const hbLost = connected && o.vConnected === false
  const q = linkQuality(connected, stats.loss)
  const tone: Tone = hbLost || retrying ? 'crit' : !connected ? 'idle' : q <= 1 ? 'crit' : q === 2 ? 'warn' : 'ok'
  const label = hbLost ? 'Link lost' : retrying ? 'Reconnecting' : connected ? 'Link' : 'Disconnected'
  const pct = (100 - stats.lossShown).toFixed(0)
  const value = hbLost ? 'No heartbeat' : retrying ? (stats.retry > 0 ? `Retry in ${stats.retry}s` : 'Trying…') : connected ? (tone === 'ok' ? `${pct}%` : `${pct}% · ${stats.lossShown.toFixed(0)}% loss`) : 'Connect'
  return { tone, label, value, q, hbLost }
}
