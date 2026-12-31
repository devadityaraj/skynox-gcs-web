// Background services started at boot: per-vehicle setup on connect (params + snapshot backup,
// mission/fence/rally download, stream rates), voice & sound alerts, API bridge.
import { gcs, toast, useApp } from '../state/app'
import { useSettings } from '../state/settings'
import { db } from '../platform/bridge'
import { logLine } from '../state/console'
import { downloadPlan } from '../mission/planStore'
import type { Vehicle } from '../../core/vehicle/Vehicle'

// ---------------- voice & sound alerts ----------------
let lastSpoken = new Map<string, number>()
let audioCtx: AudioContext | null = null
function beep(freq: number, ms: number, vol = 0.12) {
  if (!useSettings.getState().alerts.sound) return
  try {
    audioCtx ??= new AudioContext()
    const o = audioCtx.createOscillator(), g = audioCtx.createGain()
    o.frequency.value = freq; g.gain.value = vol
    o.connect(g).connect(audioCtx.destination)
    o.start(); o.stop(audioCtx.currentTime + ms / 1000)
  } catch { /* audio unavailable */ }
}
export function say(key: string, text: string, priority: 'low' | 'high' | 'critical' = 'low') {
  const a = useSettings.getState().alerts
  const phrase = a.phrases[key] ?? text
  const now = Date.now()
  if ((lastSpoken.get(key) ?? 0) > now - (priority === 'critical' ? 4000 : 10000)) return
  lastSpoken.set(key, now)
  if (priority !== 'low') beep(priority === 'critical' ? 880 : 660, priority === 'critical' ? 350 : 180)
  if (!a.voice || !('speechSynthesis' in window)) return
  const u = new SpeechSynthesisUtterance(phrase)
  u.rate = 1.08
  if (priority === 'critical') speechSynthesis.cancel()
  speechSynthesis.speak(u)
}

// ---------------- per-vehicle setup ----------------
async function onVehicle(v: Vehicle) {
  const s = useSettings.getState()
  v.on('mode', ({ to }) => say('mode', `Mode ${to}`))
  v.on('armed', (a) => say('armed', a ? 'Armed' : 'Disarmed', 'high'))
  // the "Telemetry lost" crit is keyed so it clears itself when heartbeats come back (it is never auto-dismissed otherwise)
  let lost = false
  v.on('linkLost', () => { lost = true; say('linkLost', 'Telemetry lost', 'critical'); toast('crit', 'Telemetry lost', `No heartbeat from vehicle ${v.sysid}`, undefined, undefined, `link-lost:${v.sysid}`) })
  v.on('linkRegained', () => {
    say('linkRegained', 'Telemetry regained', 'high')
    useApp.getState().dismissKey(`link-lost:${v.sysid}`) // also clears one left by a previous Vehicle with this sysid
    if (!lost) return // the first heartbeat also counts as "regained"
    lost = false; toast('ok', 'Telemetry restored', `Heartbeat from vehicle ${v.sysid} is back`)
  })
  v.on('statustext', (t) => {
    if (t.severity <= Math.min(3, s.alerts.minSeverity)) { say(`st:${t.text}`, t.text.replace(/^PreArm: /, 'Pre arm: '), t.severity <= 2 ? 'critical' : 'high'); if (t.severity <= 2) toast('crit', 'Autopilot', t.text) }
  })
  let battState = 0
  v.on('change', () => {
    const b = v.state.battery[0]
    if (!b || b.remaining < 0 || !v.state.armed) return
    const a = useSettings.getState().alerts
    const st = b.remaining <= a.batteryCritPct ? 2 : b.remaining <= a.batteryWarnPct ? 1 : 0
    if (st > battState) say('battery', st === 2 ? `Battery critical, ${b.remaining} percent` : `Battery low, ${b.remaining} percent`, st === 2 ? 'critical' : 'high')
    battState = st
  })
  await new Promise((r) => v.once('ready', () => r(null)))
  v.requestStreams(s.connection.streamRates)
  if (s.connection.autoParams && (v.isArdupilot || v.isPx4 || v.firmware === 'generic')) {
    try {
      await v.params.fetchAll()
      const snapshot = Object.fromEntries(v.params.list.map((p) => [p.name, p.value]))
      const key = `${v.state.version?.uid2 || v.state.version?.uid || v.sysid}`
      await db.set('paramSnapshots', `${key}:${Date.now()}`, { vehicle: v.name, firmware: v.state.version?.versionString, time: Date.now(), params: snapshot })
      logLine(6, 'GCS', `${v.params.count} parameters loaded — snapshot saved`)
      const doctor = await import('./paramDoctorHook').catch(() => null)
      doctor?.afterParams(v)
    } catch (e) { logLine(3, 'GCS', `Parameter download failed: ${(e as Error).message}`) }
  }
  if (s.connection.autoMission && gcs.active === v) {
    for (const k of ['mission', 'fence', 'rally'] as const) {
      try { await downloadPlan(k) } catch (e) { logLine(5, 'GCS', `${k} download: ${(e as Error).message}`) }
    }
  }
}

// link latency: each Connection pings TIMESYNC itself (stats.latencyMs / latencySmoothMs), so no GCS-wide ping here

export function startServices() {
  gcs.on('vehicleAdded', (v) => { onVehicle(v).catch(() => {}) })
}
