// Smart Preflight Check: automatic go / no-go checklist (Skynox Pro Tool #4).
import type { Vehicle } from '../vehicle/Vehicle'
import { runParamDoctor } from './paramDoctor'
import { versionCompare } from './identity'

export type Light = 'green' | 'amber' | 'red'
export interface PreflightItem { id: string; label: string; light: Light; detail: string; manual?: boolean }

export function preflight(v: Vehicle, opts: { fenceUploaded?: boolean; missionUploaded?: boolean; latestVersion?: string; propsConfirmed?: boolean; windLimit?: number; battWarnPct?: number } = {}): { items: PreflightItem[]; overall: Light } {
  const s = v.state
  const items: PreflightItem[] = []
  const add = (id: string, label: string, light: Light, detail: string, manual = false) => items.push({ id, label, light, detail, manual })
  const b = s.battery[0]
  if (!b) add('battery', 'Battery', 'amber', 'No battery data')
  else {
    const cells = b.cells.length > 1 ? b.cells : null
    const perCell = cells ? Math.min(...cells) : b.voltage / Math.max(1, Math.round(b.voltage / 3.85))
    const pct = b.remaining
    const light: Light = (pct >= 0 && pct < (opts.battWarnPct ?? 30)) || perCell < 3.6 ? 'red' : (pct >= 0 && pct < 70) || perCell < 3.85 ? 'amber' : 'green'
    add('battery', 'Battery', light, `${b.voltage.toFixed(2)} V${pct >= 0 ? `, ${pct}%` : ''}, ~${perCell.toFixed(2)} V/cell`)
  }
  const g = s.gps
  const needGps = !['sub'].includes(s.vclass)
  if (needGps) add('gps', 'GPS lock', g.fix >= 3 && g.sats >= 8 && g.hdop < 1.5 ? 'green' : g.fix >= 3 ? 'amber' : 'red', `${['No GPS', 'No fix', '2D', '3D', 'DGPS', 'RTK float', 'RTK fixed'][g.fix] ?? g.fix}, ${g.sats} sats, HDOP ${g.hdop.toFixed(2)}`)
  const magOk = (s.sys.health & 4) !== 0 || !(s.sys.present & 4)
  add('compass', 'Compass consistency', !magOk ? 'red' : s.ekf.compassVar > 0.8 ? 'red' : s.ekf.compassVar > 0.5 ? 'amber' : 'green', `Compass variance ${s.ekf.compassVar.toFixed(2)}${magOk ? '' : ', sensor unhealthy'}`)
  const ekfWorst = Math.max(s.ekf.velVar, s.ekf.posHVar, s.ekf.posVVar)
  add('ekf', 'EKF / navigation', s.ekf.t === 0 ? 'amber' : ekfWorst > 0.8 ? 'red' : ekfWorst > 0.5 ? 'amber' : 'green', s.ekf.t ? `Worst variance ${ekfWorst.toFixed(2)}` : 'No EKF report')
  const rcOk = s.rc.count > 0 && s.rc.channels.some((c) => c > 900 && c < 2100)
  const rssi = s.rc.rssi === 255 ? -1 : (s.rc.rssi / 254) * 100
  add('rc', 'RC link', !rcOk ? 'red' : rssi >= 0 && rssi < 50 ? 'amber' : 'green', rcOk ? `${s.rc.count} channels${rssi >= 0 ? `, RSSI ${rssi.toFixed(0)}%` : ''}` : 'No RC input detected')
  const doctor = runParamDoctor(v)
  const fsIssues = doctor.filter((d) => /failsafe/i.test(d.title))
  add('failsafe', 'Failsafe values', fsIssues.some((d) => d.severity === 'critical') ? 'red' : fsIssues.length ? 'amber' : 'green', fsIssues.length ? fsIssues.map((d) => d.title).join('; ') : 'RC, battery and GCS failsafes configured')
  const fenceOn = (v.params.getAlias('fenceEnable') ?? 0) !== 0
  add('fence', 'Geofence', fenceOn && opts.fenceUploaded !== false ? 'green' : 'amber', fenceOn ? (opts.fenceUploaded ? 'Enabled and uploaded' : 'Enabled') : 'Geofence disabled')
  add('props', 'Propeller direction check', opts.propsConfirmed ? 'green' : 'amber', opts.propsConfirmed ? 'Confirmed by pilot' : 'Confirm props are correct type/direction and tight', true)
  const ver = s.version?.versionString
  add('firmware', 'Firmware age', !ver ? 'amber' : opts.latestVersion && versionCompare(opts.latestVersion, ver) > 0 ? 'amber' : 'green', ver ? (opts.latestVersion && versionCompare(opts.latestVersion, ver) > 0 ? `${ver} (latest ${opts.latestVersion})` : `${ver}${opts.latestVersion ? ' — current' : ''}`) : 'Unknown version')
  const crit = doctor.filter((d) => d.severity === 'critical')
  add('params', 'Parameter sanity', crit.length ? 'red' : doctor.some((d) => d.severity === 'warning') ? 'amber' : 'green', crit.length ? crit.map((d) => d.title).join('; ') : `${doctor.length} advisory items`)
  const vib = Math.max(s.vibe.x, s.vibe.y, s.vibe.z)
  add('vibration', 'Vibration', vib > 60 ? 'red' : vib > 30 ? 'amber' : 'green', `${vib.toFixed(1)} m/s² peak`)
  add('prearm', 'Autopilot pre-arm checks', s.prearm.ok ? 'green' : 'red', s.prearm.ok ? 'Passed' : s.prearm.messages[0] ?? 'Not passed')
  add('home', 'Home position', s.home ? 'green' : 'amber', s.home ? 'Set' : 'Not set yet')
  if (opts.missionUploaded !== undefined) add('mission', 'Mission uploaded', opts.missionUploaded ? 'green' : 'amber', opts.missionUploaded ? `${s.mission.total} items on vehicle` : 'Planned mission not uploaded')
  const logBit = 16777216
  if (s.sys.present & logBit) add('logging', 'Logging / SD card', (s.sys.health & logBit) ? 'green' : 'red', (s.sys.health & logBit) ? 'Healthy' : 'Logging unhealthy')
  if (s.wind.speed > 0) add('wind', 'Wind estimate', s.wind.speed > (opts.windLimit ?? 10) ? 'red' : s.wind.speed > (opts.windLimit ?? 10) * 0.7 ? 'amber' : 'green', `${s.wind.speed.toFixed(1)} m/s from ${s.wind.dir.toFixed(0)}°`)
  add('link', 'Telemetry link', !s.connected ? 'red' : v.conn.stats.lossPct > 10 ? 'amber' : 'green', `${(100 - v.conn.stats.lossPct).toFixed(0)}% packets`)
  const overall: Light = items.some((i) => i.light === 'red') ? 'red' : items.some((i) => i.light === 'amber') ? 'amber' : 'green'
  return { items, overall }
}
