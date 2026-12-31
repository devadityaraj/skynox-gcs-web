// Every bindable telemetry signal (used by widgets, charts, expressions and the AI).
import type { VehicleState } from '../../core/vehicle/types'
import type { Vehicle } from '../../core/vehicle/Vehicle'
import type { Quantity } from '../../core/units'
import { distance, formatCoord, toMGRS, toUTM, approxDeclination } from '../../core/util/geo'
import { registry } from '../../core/mavlink'
import { gcs } from '../state/app'

export interface Signal { id: string; label: string; q: Quantity; unit?: string; get: (s: VehicleState, v: Vehicle) => number; decimals?: number; min?: number; max?: number; group: string }
const R2D = 180 / Math.PI
const b0 = (s: VehicleState) => s.battery[0]
const b1 = (s: VehicleState) => s.battery[1]
const rho = (h: number) => 1.225 * Math.pow(Math.max(0.1, 1 - 2.25577e-5 * h), 4.2559)

const S: Signal[] = [
  { id: 'groundspeed', label: 'Ground speed', q: 'speed', get: (s) => s.vfr.groundspeed, group: 'Flight', min: 0, max: 30 },
  { id: 'airspeed', label: 'Air speed', q: 'speed', get: (s) => s.vfr.airspeed, group: 'Flight', min: 0, max: 40 },
  { id: 'tas', label: 'True airspeed', q: 'speed', get: (s) => s.vfr.airspeed * Math.sqrt(1.225 / rho(Number.isFinite(s.pos.alt) ? s.pos.alt : 0)), group: 'Flight', min: 0, max: 40 },
  { id: 'vspeed', label: 'Vertical speed', q: 'vspeed', get: (s) => s.vfr.climb, group: 'Flight', min: -5, max: 5 },
  { id: 'alt_rel', label: 'Altitude (relative)', q: 'altitude', get: (s) => s.pos.relAlt, group: 'Flight', min: 0, max: 120 },
  { id: 'alt_amsl', label: 'Altitude (AMSL)', q: 'altitude', get: (s) => s.pos.alt, group: 'Flight' },
  { id: 'alt_terrain', label: 'Altitude (terrain/AGL)', q: 'altitude', get: (s) => s.terrain?.currentHeight ?? s.rangefinder?.distance ?? NaN, group: 'Flight', min: 0, max: 120 },
  { id: 'heading', label: 'Heading', q: 'none', unit: '°', get: (s) => s.vfr.heading, decimals: 0, group: 'Flight', min: 0, max: 360 },
  { id: 'cog', label: 'Course over ground', q: 'none', unit: '°', get: (s) => s.gps.cog, decimals: 0, group: 'Flight', min: 0, max: 360 },
  { id: 'roll', label: 'Roll', q: 'none', unit: '°', get: (s) => s.att.roll * R2D, group: 'Flight', min: -60, max: 60 },
  { id: 'pitch', label: 'Pitch', q: 'none', unit: '°', get: (s) => s.att.pitch * R2D, group: 'Flight', min: -45, max: 45 },
  { id: 'yaw', label: 'Yaw', q: 'none', unit: '°', get: (s) => ((s.att.yaw * R2D) + 360) % 360, decimals: 0, group: 'Flight', min: 0, max: 360 },
  { id: 'yaw_rate', label: 'Yaw rate', q: 'none', unit: '°/s', get: (s) => s.att.yawspeed * R2D, group: 'Flight', min: -180, max: 180 },
  { id: 'throttle', label: 'Throttle', q: 'none', unit: '%', get: (s) => s.vfr.throttle, decimals: 0, group: 'Flight', min: 0, max: 100 },
  { id: 'climb_target', label: 'Climb rate target', q: 'vspeed', get: (_s, v) => { const m = v.messages.get('POSITION_TARGET_GLOBAL_INT')?.msg; return m ? -m.vz : NaN }, group: 'Flight' },
  { id: 'wind_speed', label: 'Wind speed', q: 'speed', get: (s) => s.wind.speed, group: 'Flight', min: 0, max: 20 },
  { id: 'wind_dir', label: 'Wind direction', q: 'none', unit: '°', get: (s) => s.wind.dir, decimals: 0, group: 'Flight', min: 0, max: 360 },
  { id: 'dist_home', label: 'Distance to home', q: 'distance', get: (s) => (s.home && s.pos.valid ? distance(s.home, s.pos) : NaN), decimals: 0, group: 'Navigation', min: 0, max: 2000 },
  { id: 'dist_wp', label: 'Distance to next waypoint', q: 'distance', get: (s) => s.nav.wpDist, decimals: 0, group: 'Navigation', min: 0, max: 1000 },
  { id: 'wp_current', label: 'Current waypoint', q: 'none', get: (s) => s.mission.current, decimals: 0, group: 'Navigation' },
  { id: 'flight_time', label: 'Time of flight', q: 'none', unit: 's', get: (s) => s.flightTime, decimals: 0, group: 'Navigation' },
  { id: 'eta_home', label: 'Time to home', q: 'none', unit: 's', get: (s) => (s.home && s.pos.valid && s.vfr.groundspeed > 0.5 ? distance(s.home, s.pos) / s.vfr.groundspeed : NaN), decimals: 0, group: 'Navigation' },
  { id: 'mission_pct', label: 'Mission progress', q: 'none', unit: '%', get: (s) => (s.mission.total > 1 ? (100 * s.mission.current) / (s.mission.total - 1) : NaN), decimals: 0, group: 'Navigation', min: 0, max: 100 },
  { id: 'xtrack', label: 'Cross-track error', q: 'distance', get: (s) => s.nav.xtrackError, group: 'Navigation', min: -20, max: 20 },
  { id: 'alt_error', label: 'Altitude error', q: 'altitude', get: (s) => s.nav.altError, group: 'Navigation', min: -20, max: 20 },
  { id: 'aspd_error', label: 'Airspeed error', q: 'speed', get: (s) => s.nav.aspdError, group: 'Navigation', min: -10, max: 10 },
  { id: 'nav_bearing', label: 'Navigation bearing', q: 'none', unit: '°', get: (s) => s.nav.navBearing, decimals: 0, group: 'Navigation' },
  { id: 'target_bearing', label: 'Target bearing', q: 'none', unit: '°', get: (s) => s.nav.targetBearing, decimals: 0, group: 'Navigation' },
  { id: 'g_load', label: 'G load', q: 'none', unit: 'g', get: (s) => Math.hypot(s.imu.xacc, s.imu.yacc, s.imu.zacc) / 1000, decimals: 2, group: 'Instruments', min: 0, max: 4 },
  { id: 'lat_accel', label: 'Lateral acceleration', q: 'none', unit: 'g', get: (s) => s.imu.yacc / 1000, decimals: 2, group: 'Instruments', min: -1, max: 1 },
  { id: 'rpm', label: 'Motor RPM (avg)', q: 'none', unit: 'rpm', get: (s) => { const r = s.esc.filter((e) => e?.rpm > 0); return r.length ? r.reduce((a, e) => a + e.rpm, 0) / r.length : NaN }, decimals: 0, group: 'Instruments', min: 0, max: 30000 },
  { id: 'battery_voltage', label: 'Battery voltage', q: 'none', unit: 'V', get: (s) => b0(s)?.voltage ?? NaN, decimals: 2, group: 'Battery', min: 9, max: 26 },
  { id: 'battery_current', label: 'Battery current', q: 'none', unit: 'A', get: (s) => b0(s)?.current ?? NaN, decimals: 1, group: 'Battery', min: 0, max: 80 },
  { id: 'battery_pct', label: 'Battery remaining', q: 'none', unit: '%', get: (s) => b0(s)?.remaining ?? NaN, decimals: 0, group: 'Battery', min: 0, max: 100 },
  { id: 'battery_mah', label: 'mAh consumed', q: 'none', unit: 'mAh', get: (s) => b0(s)?.consumed ?? NaN, decimals: 0, group: 'Battery' },
  { id: 'battery_wh', label: 'Wh consumed', q: 'none', unit: 'Wh', get: (s) => b0(s)?.energy ?? NaN, decimals: 1, group: 'Battery' },
  { id: 'battery_power', label: 'Power', q: 'none', unit: 'W', get: (s) => (b0(s) ? b0(s).voltage * Math.max(0, b0(s).current) : NaN), decimals: 0, group: 'Battery', min: 0, max: 1500 },
  { id: 'cell_imbalance', label: 'Cell imbalance', q: 'none', unit: 'mV', get: (s) => { const c = b0(s)?.cells ?? []; return c.length > 1 ? (Math.max(...c) - Math.min(...c)) * 1000 : NaN }, decimals: 0, group: 'Battery', min: 0, max: 200 },
  { id: 'battery_temp', label: 'Battery temperature', q: 'temperature', get: (s) => b0(s)?.temperature ?? NaN, group: 'Battery', min: 0, max: 70 },
  { id: 'battery_time', label: 'Battery time remaining', q: 'none', unit: 's', get: (s, v) => { const b = b0(s); if (!b) return NaN; if (b.timeRemaining) return b.timeRemaining; const cap = v.params.getAlias('battCapacity') ?? 0; return cap && b.current > 0.5 && b.remaining >= 0 ? ((cap * b.remaining) / 100 / (b.current * 1000)) * 3600 : NaN }, decimals: 0, group: 'Battery' },
  { id: 'battery2_voltage', label: 'Battery 2 voltage', q: 'none', unit: 'V', get: (s) => b1(s)?.voltage ?? NaN, decimals: 2, group: 'Battery' },
  { id: 'battery2_pct', label: 'Battery 2 remaining', q: 'none', unit: '%', get: (s) => b1(s)?.remaining ?? NaN, decimals: 0, group: 'Battery' },
  { id: 'vcc', label: 'Board voltage (Vcc)', q: 'none', unit: 'V', get: (s) => (Number.isFinite(s.power.vcc) ? s.power.vcc : s.hw.vcc), decimals: 2, group: 'Battery', min: 4, max: 5.5 },
  { id: 'vservo', label: 'Servo rail voltage', q: 'none', unit: 'V', get: (s) => s.power.vservo, decimals: 2, group: 'Battery', min: 4, max: 8.5 },
  { id: 'gps_fix', label: 'GPS fix type', q: 'none', get: (s) => s.gps.fix, decimals: 0, group: 'GPS' },
  { id: 'gps_sats', label: 'Satellites', q: 'none', get: (s) => s.gps.sats, decimals: 0, group: 'GPS', min: 0, max: 30 },
  { id: 'hdop', label: 'HDOP', q: 'none', get: (s) => s.gps.hdop, decimals: 2, group: 'GPS', min: 0, max: 5 },
  { id: 'vdop', label: 'VDOP', q: 'none', get: (s) => s.gps.vdop, decimals: 2, group: 'GPS', min: 0, max: 5 },
  { id: 'gps_hacc', label: 'GPS horizontal accuracy', q: 'distance', get: (s) => s.gps.hAcc, decimals: 2, group: 'GPS', min: 0, max: 5 },
  { id: 'gps_vacc', label: 'GPS vertical accuracy', q: 'distance', get: (s) => s.gps.vAcc, decimals: 2, group: 'GPS', min: 0, max: 5 },
  { id: 'gps2_sats', label: 'GPS2 satellites', q: 'none', get: (s) => s.gps2?.sats ?? NaN, decimals: 0, group: 'GPS' },
  { id: 'rtk_baseline', label: 'RTK baseline', q: 'distance', get: (s) => s.rtk?.baseline ?? NaN, decimals: 2, group: 'GPS' },
  { id: 'trail_length', label: 'Breadcrumb trail length', q: 'distance', get: (s) => s.odometer, decimals: 0, group: 'GPS' },
  { id: 'vibe_x', label: 'Vibration X', q: 'none', unit: 'm/s²', get: (s) => s.vibe.x, group: 'Sensors', min: 0, max: 60 },
  { id: 'vibe_y', label: 'Vibration Y', q: 'none', unit: 'm/s²', get: (s) => s.vibe.y, group: 'Sensors', min: 0, max: 60 },
  { id: 'vibe_z', label: 'Vibration Z', q: 'none', unit: 'm/s²', get: (s) => s.vibe.z, group: 'Sensors', min: 0, max: 60 },
  { id: 'clipping', label: 'Clipping (total)', q: 'none', get: (s) => s.vibe.clip[0] + s.vibe.clip[1] + s.vibe.clip[2], decimals: 0, group: 'Sensors' },
  { id: 'mag_field', label: 'Compass field strength', q: 'none', unit: 'mG', get: (s) => Math.hypot(s.imu.xmag, s.imu.ymag, s.imu.zmag), decimals: 0, group: 'Sensors', min: 0, max: 800 },
  { id: 'gyro_bias', label: 'Gyro bias (norm)', q: 'none', unit: 'rad/s', get: (_s, v) => { const m = v.messages.get('SENSOR_OFFSETS')?.msg; return m ? Math.hypot(m.gyro_cal_x, m.gyro_cal_y, m.gyro_cal_z) : NaN }, decimals: 4, group: 'Sensors' },
  { id: 'accel_offset', label: 'Accel offsets (norm)', q: 'none', unit: 'm/s²', get: (_s, v) => { const x = v.params.get('INS_ACCOFFS_X'), y = v.params.get('INS_ACCOFFS_Y'), z = v.params.get('INS_ACCOFFS_Z'); return x !== undefined ? Math.hypot(x, y ?? 0, z ?? 0) : NaN }, decimals: 3, group: 'Sensors' },
  { id: 'baro_press', label: 'Barometer pressure', q: 'none', unit: 'hPa', get: (s) => s.baro.press, decimals: 1, group: 'Sensors' },
  { id: 'baro_temp', label: 'Barometer temperature', q: 'temperature', get: (s) => s.baro.temp, group: 'Sensors' },
  { id: 'imu_temp', label: 'IMU temperature', q: 'temperature', get: (s) => s.imu.temp, group: 'Sensors', min: 0, max: 85 },
  { id: 'rangefinder', label: 'Rangefinder distance', q: 'distance', get: (s) => s.rangefinder?.distance ?? NaN, decimals: 2, group: 'Sensors', min: 0, max: 40 },
  { id: 'flow_quality', label: 'Optical flow quality', q: 'none', get: (s) => s.flow?.quality ?? NaN, decimals: 0, group: 'Sensors', min: 0, max: 255 },
  { id: 'cpu_load', label: 'CPU load', q: 'none', unit: '%', get: (s) => s.sys.load, decimals: 0, group: 'Sensors', min: 0, max: 100 },
  { id: 'free_ram', label: 'Free memory', q: 'none', unit: 'B', get: (s) => s.hw.freemem, decimals: 0, group: 'Sensors' },
  { id: 'board_temp', label: 'Board temperature', q: 'temperature', get: (_s, v) => { const m = v.messages.get('MCU_STATUS')?.msg; return m ? m.MCU_temperature / 100 : NaN }, group: 'Sensors', min: 0, max: 85 },
  { id: 'loop_rate', label: 'Loop rate', q: 'none', unit: 'Hz', get: (_s, v) => v.params.get('SCHED_LOOP_RATE') ?? NaN, decimals: 0, group: 'Sensors' },
  { id: 'esc_temp', label: 'ESC temperature (max)', q: 'temperature', get: (s) => { const t = s.esc.filter((e) => e).map((e) => e.temp); return t.length ? Math.max(...t) : NaN }, group: 'Sensors', min: 0, max: 110 },
  { id: 'rc_rssi', label: 'RC RSSI', q: 'none', unit: '%', get: (s) => (s.rc.rssi === 255 ? NaN : (s.rc.rssi / 254) * 100), decimals: 0, group: 'Radio', min: 0, max: 100 },
  { id: 'tlm_rssi', label: 'Telemetry RSSI', q: 'none', unit: '%', get: (s) => (s.link ? (s.link.rssi / 254) * 100 : NaN), decimals: 0, group: 'Radio', min: 0, max: 100 },
  { id: 'tlm_snr', label: 'Telemetry SNR', q: 'none', unit: 'dB', get: (s) => (s.link ? (s.link.rssi - s.link.noise) / 1.9 : NaN), decimals: 0, group: 'Radio' },
  { id: 'link_quality', label: 'Link quality', q: 'none', unit: '%', get: (_s, v) => 100 - v.conn.stats.lossPct, decimals: 0, group: 'Radio', min: 0, max: 100 },
  { id: 'packet_loss', label: 'Packet loss', q: 'none', unit: '%', get: (_s, v) => v.conn.stats.lossPct, decimals: 1, group: 'Radio', min: 0, max: 50 },
  { id: 'data_rate', label: 'Data rate', q: 'none', unit: 'kbps', get: (_s, v) => (v.conn.stats.rxRate * 8) / 1000, decimals: 1, group: 'Radio' },
  { id: 'latency', label: 'Latency (RTT)', q: 'none', unit: 'ms', get: (_s, v) => v.conn.stats.latencySmoothMs ?? NaN, decimals: 0, group: 'Radio', min: 0, max: 1000 },
  { id: 'hb_age', label: 'Heartbeat age', q: 'none', unit: 's', get: (s) => (s.lastHeartbeat ? (Date.now() - s.lastHeartbeat) / 1000 : NaN), decimals: 1, group: 'Radio', min: 0, max: 5 },
  { id: 'gimbal_pitch', label: 'Gimbal pitch', q: 'none', unit: '°', get: (s) => s.gimbal?.pitch ?? NaN, group: 'Outputs' },
  { id: 'gimbal_yaw', label: 'Gimbal yaw', q: 'none', unit: '°', get: (s) => s.gimbal?.yaw ?? NaN, group: 'Outputs' },
  { id: 'photo_count', label: 'Photo count', q: 'none', get: (s) => s.camera?.imageCount ?? NaN, decimals: 0, group: 'Outputs' },
  { id: 'odometer', label: 'Odometer', q: 'distance', get: (s) => s.odometer, decimals: 0, group: 'Status' },
  { id: 'max_alt', label: 'Max altitude (flight)', q: 'altitude', get: (s) => s.maxAlt, decimals: 0, group: 'Status' },
  { id: 'max_speed', label: 'Max speed (flight)', q: 'speed', get: (s) => s.maxSpeed, group: 'Status' },
  { id: 'declination', label: 'Magnetic declination', q: 'none', unit: '°', get: (s, v) => { const d = v.params.get('COMPASS_DEC'); return d !== undefined && d !== 0 ? d * R2D : s.pos.valid ? approxDeclination(s.pos.lat, s.pos.lon) : NaN }, decimals: 1, group: 'Environment' },
]
for (let i = 1; i <= 16; i++) S.push({ id: `rc${i}`, label: `RC channel ${i}`, q: 'none', unit: 'µs', get: (s) => s.rc.channels[i - 1] ?? NaN, decimals: 0, group: 'Radio', min: 900, max: 2100 })
for (let i = 1; i <= 16; i++) S.push({ id: `servo${i}`, label: `Servo output ${i}`, q: 'none', unit: 'µs', get: (s) => s.servo[i - 1] ?? NaN, decimals: 0, group: 'Outputs', min: 900, max: 2100 })

export const SIGNALS = new Map(S.map((x) => [x.id, x]))
export const signalList = S

export const textSignals: Record<string, (s: VehicleState, v: Vehicle) => string> = {
  flight_mode: (s) => s.mode,
  armed: (s) => (s.armed ? 'ARMED' : 'DISARMED'),
  system_status: (s) => registry.enumName('MAV_STATE', s.systemStatus),
  gps_fix_text: (s) => ['No GPS', 'No fix', '2D fix', '3D fix', 'DGPS', 'RTK float', 'RTK fixed', 'Static', 'PPP'][s.gps.fix] ?? String(s.gps.fix),
  latlon: (s) => (s.pos.valid ? formatCoord(s.pos.lat, s.pos.lon, 'decimal') : '—'),
  latlon_dms: (s) => (s.pos.valid ? formatCoord(s.pos.lat, s.pos.lon, 'dms') : '—'),
  mgrs: (s) => (s.pos.valid ? toMGRS(s.pos.lat, s.pos.lon) : '—'),
  utm: (s) => { if (!s.pos.valid) return '—'; const u = toUTM(s.pos.lat, s.pos.lon); return `${u.zone}${u.band} ${u.easting.toFixed(0)} ${u.northing.toFixed(0)}` },
  home: (s) => (s.home ? formatCoord(s.home.lat, s.home.lon) : 'Not set'),
  gps2: (s) => (s.gps2 ? `${['No GPS', 'No fix', '2D', '3D', 'DGPS', 'RTK float', 'RTK fixed'][s.gps2.fix] ?? s.gps2.fix} · ${s.gps2.sats} sats` : 'No GPS2'),
  rtk: (s) => (s.rtk ? `${s.gps.fix >= 6 ? 'FIXED' : s.gps.fix === 5 ? 'FLOAT' : 'none'} · ${s.rtk.baseline.toFixed(2)} m · ${s.rtk.nsats} sats` : s.gps.fix >= 5 ? (s.gps.fix === 6 ? 'RTK FIXED' : 'RTK FLOAT') : 'No RTK'),
  link_type: (_s, v) => v.conn.config.type.toUpperCase() + ` · ${v.conn.label}`,
  prearm: (s) => (s.armed ? 'Armed' : s.prearm.ok ? 'Ready to arm' : s.prearm.messages[0] ?? 'Not ready'),
  airspeed_health: (_s, v) => { const bit = 16; const sys = v.state.sys; return !(sys.present & bit) ? 'Not fitted' : sys.health & bit ? 'Healthy' : 'UNHEALTHY' },
  landed_state: (_s, v) => { const m = v.messages.get('EXTENDED_SYS_STATE')?.msg; return m ? registry.enumName('MAV_LANDED_STATE', m.landed_state) : '—' },
  vtol_state: (_s, v) => { const m = v.messages.get('EXTENDED_SYS_STATE')?.msg; return m ? registry.enumName('MAV_VTOL_STATE', m.vtol_state) : '—' },
}

/** Resolve a value for a widget binding: signal id, MAVLink field (MSG.field), parameter, or expression. */
export function readBinding(b: { signal?: string; message?: string; field?: string; param?: string }, v: Vehicle | null): number | string | undefined {
  if (!v) return undefined
  if (b.signal) { const s = SIGNALS.get(b.signal); if (s) return s.get(v.state, v); const t = textSignals[b.signal]; if (t) return t(v.state, v) }
  if (b.message && b.field) {
    const m = v.messages.get(b.message)?.msg
    if (!m) return undefined
    const path = b.field.split(/[.[\]]/).filter(Boolean)
    let x: any = m
    for (const p of path) x = x?.[p]
    return x
  }
  if (b.param) return v.params.get(b.param)
  return undefined
}

export const activeV = () => gcs.active
