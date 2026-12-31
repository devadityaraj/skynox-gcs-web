// Flight log analyzer: summary metrics & health findings (pure TypeScript).
import { distance } from '../util/geo'
import type { LogData } from './dataflash'

export interface LogFinding {
  area: string
  severity: 'ok' | 'info' | 'warning' | 'critical'
  title: string
  detail: string
}

export interface LogSummary {
  duration: number
  maxAlt: number
  maxSpeed: number
  distance: number
  minVolt: number | null
  maxCurr: number | null
  mahUsed: number | null
  maxVibe: number | null
  internalResistance?: number
  noisePeakHz?: number
  modes: string[]
  messageCount: number
}

export interface LogAnalysis {
  summary: LogSummary
  findings: LogFinding[]
}

const finiteMax = (arr?: number[]) => {
  if (!arr?.length) return 0
  let m = -Infinity
  for (const x of arr) if (Number.isFinite(x) && x > m) m = x
  return Number.isFinite(m) ? m : 0
}

const finiteMin = (arr?: number[]) => {
  if (!arr?.length) return NaN
  let m = Infinity
  for (const x of arr) if (Number.isFinite(x) && x < m) m = x
  return Number.isFinite(m) ? m : NaN
}

export function analyze(log: LogData): LogAnalysis {
  const findings: LogFinding[] = []

  // Altitude
  const ctun = log.types.get('CTUN')
  const pos = log.types.get('POS')
  const baro = log.types.get('BARO')
  const maxAlt = Math.max(
    finiteMax(ctun?.num.Alt),
    finiteMax(pos?.num.RelHomeAlt),
    finiteMax(baro?.num.Alt),
  )

  // GPS speed & distance
  const gps = log.types.get('GPS')
  const maxSpeed = finiteMax(gps?.num.Spd)
  let totalDist = 0
  if (gps?.num.Lat && gps.num.Lng) {
    const lats = gps.num.Lat, lngs = gps.num.Lng, st = gps.num.Status
    let prev: { lat: number; lon: number } | null = null
    for (let i = 0; i < gps.length; i++) {
      if (st && st[i] < 2) continue
      const lat = lats[i], lon = lngs[i]
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) continue
      if (prev) {
        const d = distance(prev, { lat, lon })
        if (d < 500) totalDist += d
      }
      prev = { lat, lon }
    }
    const minSats = finiteMin(gps.num.NSats)
    if (Number.isFinite(minSats) && minSats < 6) {
      findings.push({ area: 'GPS', severity: 'warning', title: 'Low satellite count', detail: `Minimum ${minSats} satellites observed during flight.` })
    } else {
      findings.push({ area: 'GPS', severity: 'ok', title: 'GPS track healthy', detail: `Covered ${totalDist.toFixed(0)} m, peak speed ${maxSpeed.toFixed(1)} m/s.` })
    }
  }

  // Vibration
  const vibe = log.types.get('VIBE')
  let maxVibe: number | null = null
  if (vibe) {
    const peak = Math.max(finiteMax(vibe.num.VibeX), finiteMax(vibe.num.VibeY), finiteMax(vibe.num.VibeZ))
    maxVibe = peak
    if (peak >= 60) {
      findings.push({ area: 'Vibration', severity: 'critical', title: 'Very high vibration', detail: `Peak vibration ${peak.toFixed(1)} m/s² (limit 60). Check props, motors, and FC mounting.` })
    } else if (peak >= 30) {
      findings.push({ area: 'Vibration', severity: 'warning', title: 'Elevated vibration', detail: `Peak vibration ${peak.toFixed(1)} m/s² (target < 30). Inspect balance and isolation.` })
    } else {
      findings.push({ area: 'Vibration', severity: 'ok', title: 'Vibration normal', detail: `Peak vibration ${peak.toFixed(1)} m/s².` })
    }
  }

  // Battery
  const bat = log.types.get('BAT')
  const minVoltRaw = finiteMin(bat?.num.Volt)
  const minVolt = Number.isFinite(minVoltRaw) ? minVoltRaw : null
  const maxCurr = bat?.num.Curr ? finiteMax(bat.num.Curr) : null
  const mahUsed = bat?.num.CurrTot ? finiteMax(bat.num.CurrTot) : null
  if (minVolt !== null && bat?.num.Volt) {
    const maxVolt = finiteMax(bat.num.Volt)
    if (maxVolt > 0 && minVolt < maxVolt * 0.72) {
      findings.push({ area: 'Battery', severity: 'warning', title: 'Large voltage sag', detail: `Dropped from ${maxVolt.toFixed(2)} V to ${minVolt.toFixed(2)} V.` })
    } else {
      findings.push({ area: 'Battery', severity: 'ok', title: 'Battery voltage normal', detail: `Minimum ${minVolt.toFixed(2)} V${mahUsed ? `, used ${mahUsed.toFixed(0)} mAh` : ''}.` })
    }
  }

  // Errors / failsafes
  const errMsgs = log.messages.filter((m) => /failsafe|crash|error|ekf.*bad|unhealthy/i.test(m.text))
  if (errMsgs.length) {
    findings.push({ area: 'Messages', severity: 'warning', title: `${errMsgs.length} warning message(s)`, detail: errMsgs.slice(0, 3).map((m) => m.text).join(' · ') })
  }

  const modes = [...new Set(log.modes.map((m) => m.mode))]
  return {
    summary: {
      duration: log.duration,
      maxAlt,
      maxSpeed,
      distance: totalDist,
      minVolt,
      maxCurr,
      mahUsed,
      maxVibe,
      modes,
      messageCount: log.messages.length,
    },
    findings,
  }
}
