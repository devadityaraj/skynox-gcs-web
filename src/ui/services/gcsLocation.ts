// Operator (GCS) position: OS location service, an external GPS dongle (NMEA over serial), or manual.
import { create } from 'zustand'
import { shallow } from 'zustand/shallow'
import { useSettings } from '../state/settings'
import { makeTransport } from '../platform/transports'
import type { Transport } from '../../core/link/Connection'

export interface GcsPos { lat: number; lon: number; alt: number; accuracy: number; source: string; sats?: number; t: number }
export const useGcsPos = create<{ pos: GcsPos | null; error: string | null }>(() => ({ pos: null, error: null }))

let watchId: number | null = null
let nmea: Transport | null = null
let unsubSettings: (() => void) | null = null

/** Parse NMEA GGA / RMC sentences. */
export function parseNmea(line: string): Partial<GcsPos> | null {
  const s = line.trim()
  if (!s.startsWith('$')) return null
  const star = s.indexOf('*')
  if (star > 0) {
    let cs = 0
    for (let i = 1; i < star; i++) cs ^= s.charCodeAt(i)
    if (cs !== parseInt(s.slice(star + 1, star + 3), 16)) return null
  }
  const f = s.slice(1, star > 0 ? star : undefined).split(',')
  const coord = (v: string, h: string, degLen: number) => {
    if (!v) return NaN
    const d = parseInt(v.slice(0, degLen), 10), m = parseFloat(v.slice(degLen))
    const x = d + m / 60
    return h === 'S' || h === 'W' ? -x : x
  }
  if (/GGA$/.test(f[0])) {
    if (f[6] === '0') return null
    return { lat: coord(f[2], f[3], 2), lon: coord(f[4], f[5], 3), alt: parseFloat(f[9]) || 0, sats: parseInt(f[7], 10), accuracy: (parseFloat(f[8]) || 1) * 2.5 }
  }
  if (/RMC$/.test(f[0]) && f[2] === 'A') return { lat: coord(f[3], f[4], 2), lon: coord(f[5], f[6], 3) }
  return null
}

/** Starts the configured source and restarts it whenever settings.gcsLocation changes (by value: setPath clones every setting). */
export async function startGcsLocation() {
  unsubSettings ??= useSettings.subscribe((n, p) => { if (!shallow(n.gcsLocation, p.gcsLocation)) startGcsLocation() })
  stopGcsLocation()
  useGcsPos.setState({ pos: null, error: null }) // the old source's fix no longer applies
  const g = useSettings.getState().gcsLocation
  if (g.source === 'manual') {
    if (Number.isFinite(g.lat)) useGcsPos.setState({ pos: { lat: g.lat, lon: g.lon, alt: g.alt, accuracy: 0, source: 'manual', t: Date.now() }, error: null })
    return
  }
  if (g.source === 'nmea' && g.nmeaPort) {
    nmea = makeTransport({ type: 'serial', path: g.nmeaPort, baud: g.nmeaBaud })
    let buf = ''
    nmea.onData = (d) => {
      buf += new TextDecoder().decode(d)
      const lines = buf.split(/\r?\n/)
      buf = lines.pop() ?? ''
      for (const l of lines) {
        const p = parseNmea(l)
        if (p && Number.isFinite(p.lat)) {
          const prev = useGcsPos.getState().pos
          useGcsPos.setState({ pos: { lat: p.lat!, lon: p.lon!, alt: p.alt ?? prev?.alt ?? 0, accuracy: p.accuracy ?? prev?.accuracy ?? 5, sats: p.sats ?? prev?.sats, source: 'NMEA GPS', t: Date.now() }, error: null })
        }
      }
    }
    const t = nmea
    try { await t.open() } catch (e) { if (nmea === t) useGcsPos.setState({ error: `NMEA: ${(e as Error).message}` }) } // a restart meanwhile owns the error state
    return
  }
  if ('geolocation' in navigator) {
    watchId = navigator.geolocation.watchPosition(
      (p) => useGcsPos.setState({ pos: { lat: p.coords.latitude, lon: p.coords.longitude, alt: p.coords.altitude ?? 0, accuracy: p.coords.accuracy, source: 'Device location', t: Date.now() }, error: null }),
      (e) => useGcsPos.setState({ error: `Location unavailable (${e.message}). Set the GCS position manually or use an NMEA GPS.` }),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
    )
  }
}

export function stopGcsLocation() {
  if (watchId !== null) navigator.geolocation.clearWatch(watchId)
  watchId = null
  nmea?.close()
  nmea = null
}
