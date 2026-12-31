// Flight mode tables per firmware / vehicle class (data, not UI). Numbers follow the
// public ArduPilot mode enums (ardupilotmega.xml) and PX4 custom_mode encoding.
import type { FirmwareFamily, VehicleClass } from '../vehicle/types'

export interface ModeDef {
  name: string // display name
  key: string // stable id
  number: number // custom_mode
  desc: string
  /** shown in the main flight-mode panel (others available under "More") */
  primary?: boolean
  /** safe to run by AI without a prompt in flight */
  safe?: boolean
  needsGps?: boolean
}

const m = (key: string, number: number, name: string, desc: string, extra: Partial<ModeDef> = {}): ModeDef => ({ key, number, name, desc, ...extra })

export const COPTER_MODES: ModeDef[] = [
  m('STABILIZE', 0, 'Stabilize', 'Self-levels roll/pitch; pilot controls throttle.', { primary: true }),
  m('ALT_HOLD', 2, 'AltHold', 'Holds altitude using barometer; pilot controls position.', { primary: true }),
  m('LOITER', 5, 'Loiter', 'Holds position and altitude using GPS.', { primary: true, safe: true, needsGps: true }),
  m('POSHOLD', 16, 'PosHold', 'Position hold with direct stick feel.', { primary: true, needsGps: true }),
  m('AUTO', 3, 'Auto', 'Flies the uploaded mission.', { primary: true, needsGps: true }),
  m('GUIDED', 4, 'Guided', 'Flies to points commanded by the GCS.', { primary: true, needsGps: true }),
  m('RTL', 6, 'RTL', 'Returns to home (or rally point) and lands.', { primary: true, safe: true, needsGps: true }),
  m('SMART_RTL', 21, 'SmartRTL', 'Returns home retracing the outbound path.', { primary: true, safe: true, needsGps: true }),
  m('LAND', 9, 'Land', 'Lands straight down.', { primary: true, safe: true }),
  m('BRAKE', 17, 'Brake', 'Stops as quickly as possible and holds.', { primary: true, safe: true, needsGps: true }),
  m('CIRCLE', 7, 'Circle', 'Orbits a point at CIRCLE_RADIUS.', { needsGps: true }),
  m('DRIFT', 11, 'Drift', 'Airplane-like coordinated turns.', { needsGps: true }),
  m('SPORT', 13, 'Sport', 'Rate-controlled stabilize with altitude hold.'),
  m('ACRO', 1, 'Acro', 'Rate mode, no self-levelling (experts).'),
  m('FLIP', 14, 'Flip', 'Performs an automated flip.'),
  m('AUTOTUNE', 15, 'Autotune', 'Automatically tunes PID gains in flight.'),
  m('THROW', 18, 'Throw', 'Throw to launch.', { needsGps: true }),
  m('AVOID_ADSB', 19, 'Avoid ADSB', 'Automatic manned-traffic avoidance.'),
  m('GUIDED_NOGPS', 20, 'Guided NoGPS', 'Guided attitude control without GPS.'),
  m('FLOWHOLD', 22, 'FlowHold', 'Position hold using optical flow.'),
  m('FOLLOW', 23, 'Follow', 'Follows another vehicle / GCS.', { needsGps: true }),
  m('ZIGZAG', 24, 'ZigZag', 'Semi-automatic zigzag for spraying.', { needsGps: true }),
  m('SYSTEMID', 25, 'SystemID', 'System identification chirp injection.'),
  m('AUTOROTATE', 26, 'Autorotate', 'Heli autorotation.'),
  m('AUTO_RTL', 27, 'Auto RTL', 'RTL via DO_LAND_START mission section.'),
  m('TURTLE', 28, 'Turtle', 'Flip over after crash.'),
]

export const PLANE_MODES: ModeDef[] = [
  m('MANUAL', 0, 'Manual', 'Direct passthrough of RC to surfaces.', { primary: true }),
  m('FLY_BY_WIRE_A', 5, 'FBWA', 'Stabilized flight with roll/pitch limits.', { primary: true }),
  m('FLY_BY_WIRE_B', 6, 'FBWB', 'FBWA plus altitude and speed hold.', { primary: true }),
  m('CRUISE', 7, 'Cruise', 'FBWB with GPS heading lock.', { primary: true, needsGps: true }),
  m('AUTO', 10, 'Auto', 'Flies the uploaded mission.', { primary: true, needsGps: true }),
  m('LOITER', 12, 'Loiter', 'Circles the current position.', { primary: true, safe: true, needsGps: true }),
  m('RTL', 11, 'RTL', 'Returns home and loiters.', { primary: true, safe: true, needsGps: true }),
  m('GUIDED', 15, 'Guided', 'Flies to a GCS-commanded point.', { primary: true, needsGps: true }),
  m('TAKEOFF', 13, 'Takeoff', 'Automatic takeoff.', { primary: true }),
  m('AUTOLAND', 26, 'AutoLand', 'Automatic landing.', { primary: true, safe: true }),
  m('QSTABILIZE', 17, 'QStabilize', 'VTOL stabilize.', { primary: true }),
  m('QHOVER', 18, 'QHover', 'VTOL altitude hold.', { primary: true }),
  m('QLOITER', 19, 'QLoiter', 'VTOL position hold.', { primary: true, safe: true, needsGps: true }),
  m('QLAND', 20, 'QLand', 'VTOL land.', { primary: true, safe: true }),
  m('QRTL', 21, 'QRTL', 'VTOL return and land.', { primary: true, safe: true, needsGps: true }),
  m('STABILIZE', 2, 'Stabilize', 'Wing-levelling only.'),
  m('TRAINING', 3, 'Training', 'Manual with attitude limits.'),
  m('ACRO', 4, 'Acro', 'Rate-based aerobatic mode.'),
  m('CIRCLE', 1, 'Circle', 'Gentle circling (failsafe).'),
  m('AUTOTUNE', 8, 'Autotune', 'Automatic tuning.'),
  m('AVOID_ADSB', 14, 'Avoid ADSB', 'Traffic avoidance.'),
  m('QAUTOTUNE', 22, 'QAutotune', 'VTOL autotune.'),
  m('QACRO', 23, 'QAcro', 'VTOL acro.'),
  m('THERMAL', 24, 'Thermal', 'Soaring thermal centring.'),
  m('LOITER_ALT_QLAND', 25, 'Loiter→QLand', 'Loiter down then QLand.'),
]

export const ROVER_MODES: ModeDef[] = [
  m('MANUAL', 0, 'Manual', 'Direct steering and throttle.', { primary: true }),
  m('ACRO', 1, 'Acro', 'Turn-rate and speed control.', { primary: true }),
  m('STEERING', 3, 'Steering', 'Lateral acceleration and speed control.', { primary: true }),
  m('HOLD', 4, 'Hold', 'Stops the vehicle.', { primary: true, safe: true }),
  m('LOITER', 5, 'Loiter', 'Holds position (boats).', { primary: true, safe: true, needsGps: true }),
  m('AUTO', 10, 'Auto', 'Drives the mission.', { primary: true, needsGps: true }),
  m('GUIDED', 15, 'Guided', 'Drives to GCS points.', { primary: true, needsGps: true }),
  m('RTL', 11, 'RTL', 'Returns home.', { primary: true, safe: true, needsGps: true }),
  m('SMART_RTL', 12, 'SmartRTL', 'Returns along outbound path.', { primary: true, safe: true, needsGps: true }),
  m('FOLLOW', 6, 'Follow', 'Follows another vehicle.', { primary: true, needsGps: true }),
  m('SIMPLE', 7, 'Simple', 'Heading-independent driving.'),
  m('DOCK', 8, 'Dock', 'Precision docking.'),
  m('CIRCLE', 9, 'Circle', 'Circles a point.'),
]

export const SUB_MODES: ModeDef[] = [
  m('MANUAL', 19, 'Manual', 'Direct thruster control.', { primary: true }),
  m('STABILIZE', 0, 'Stabilize', 'Attitude stabilized.', { primary: true }),
  m('ALT_HOLD', 2, 'Depth Hold', 'Holds depth.', { primary: true, safe: true }),
  m('POSHOLD', 16, 'PosHold', 'Holds position.', { primary: true, safe: true }),
  m('AUTO', 3, 'Auto', 'Runs the mission.', { primary: true }),
  m('GUIDED', 4, 'Guided', 'GCS-commanded.', { primary: true }),
  m('SURFACE', 9, 'Surface', 'Returns to the surface.', { primary: true, safe: true }),
  m('ACRO', 1, 'Acro', 'Rate control.'),
  m('CIRCLE', 7, 'Circle', 'Circles a point.'),
  m('SURFTRAK', 21, 'SurfTrak', 'Holds distance above seafloor.'),
  m('MOTORDETECTION', 20, 'Motor Detect', 'Detects thruster directions.'),
]

export const TRACKER_MODES: ModeDef[] = [
  m('MANUAL', 0, 'Manual', 'RC passthrough.', { primary: true }),
  m('STOP', 1, 'Stop', 'Stops tracking.', { primary: true, safe: true }),
  m('SCAN', 2, 'Scan', 'Scans for the vehicle.', { primary: true }),
  m('SERVO_TEST', 3, 'Servo Test', 'Servo test.', { primary: true }),
  m('GUIDED', 4, 'Guided', 'GCS-commanded angles.', { primary: true }),
  m('AUTO', 10, 'Auto', 'Tracks the vehicle.', { primary: true }),
]

export const BLIMP_MODES: ModeDef[] = [
  m('LAND', 0, 'Land', 'Stops all motion.', { primary: true, safe: true }),
  m('MANUAL', 1, 'Manual', 'Direct control.', { primary: true }),
  m('VELOCITY', 2, 'Velocity', 'Velocity control.', { primary: true }),
  m('LOITER', 3, 'Loiter', 'Holds position.', { primary: true, safe: true }),
  m('RTL', 4, 'RTL', 'Returns home.', { primary: true, safe: true }),
]

// PX4: custom_mode = (sub_mode << 24) | (main_mode << 16)
const px4 = (main: number, sub = 0) => ((sub << 24) | (main << 16)) >>> 0
export const PX4_MODES: ModeDef[] = [
  m('MANUAL', px4(1), 'Manual', 'Direct manual control.', { primary: true }),
  m('STABILIZED', px4(7), 'Stabilized', 'Self-levelling manual.', { primary: true }),
  m('ALTCTL', px4(2), 'Altitude', 'Altitude hold.', { primary: true }),
  m('POSCTL', px4(3), 'Position', 'Position hold.', { primary: true, needsGps: true }),
  m('AUTO_LOITER', px4(4, 3), 'Hold', 'Holds position.', { primary: true, safe: true, needsGps: true }),
  m('AUTO_MISSION', px4(4, 4), 'Mission', 'Flies the mission.', { primary: true, needsGps: true }),
  m('AUTO_RTL', px4(4, 5), 'Return', 'Returns to launch.', { primary: true, safe: true, needsGps: true }),
  m('AUTO_TAKEOFF', px4(4, 2), 'Takeoff', 'Automatic takeoff.', { primary: true }),
  m('AUTO_LAND', px4(4, 6), 'Land', 'Lands.', { primary: true, safe: true }),
  m('ORBIT', px4(3, 1), 'Orbit', 'Orbits a point.', { primary: true, needsGps: true }),
  m('OFFBOARD', px4(6), 'Offboard', 'External setpoints.', { primary: true }),
  m('ACRO', px4(5), 'Acro', 'Rate mode.', { primary: true }),
  m('AUTO_FOLLOW', px4(4, 8), 'Follow Me', 'Follows the GCS.'),
  m('AUTO_PRECLAND', px4(4, 9), 'Precision Land', 'Precision landing.'),
  m('AUTO_READY', px4(4, 1), 'Ready', 'Auto ready.'),
]

export function modeTable(fw: FirmwareFamily, vc: VehicleClass): ModeDef[] {
  if (fw === 'px4') return PX4_MODES
  if (fw !== 'ardupilot') return []
  switch (vc) {
    case 'copter': case 'heli': return COPTER_MODES
    case 'plane': return PLANE_MODES.filter((x) => !x.key.startsWith('Q') && x.key !== 'LOITER_ALT_QLAND')
    case 'vtol': return PLANE_MODES
    case 'rover': case 'boat': return ROVER_MODES
    case 'sub': return SUB_MODES
    case 'tracker': return TRACKER_MODES
    case 'blimp': return BLIMP_MODES
    default: return []
  }
}

export function modeName(fw: FirmwareFamily, vc: VehicleClass, customMode: number): string {
  const t = modeTable(fw, vc)
  if (fw === 'px4') {
    const main = (customMode >> 16) & 0xff
    const sub = (customMode >> 24) & 0xff
    const exact = t.find((x) => x.number === customMode)
    if (exact) return exact.name
    const mainOnly = t.find((x) => x.number === px4(main))
    return mainOnly ? mainOnly.name : `Mode ${main}.${sub}`
  }
  return t.find((x) => x.number === customMode)?.name ?? (fw === 'ardupilot' ? `Mode ${customMode}` : '—')
}

export function findMode(fw: FirmwareFamily, vc: VehicleClass, query: string): ModeDef | undefined {
  const q = query.toLowerCase().replace(/[\s_-]/g, '')
  const norm = (s: string) => s.toLowerCase().replace(/[\s_→-]/g, '')
  const t = modeTable(fw, vc)
  return t.find((x) => norm(x.name) === q || norm(x.key) === q) ??
    t.find((x) => norm(x.name).startsWith(q) || norm(x.key).startsWith(q)) ??
    (q === 'hold' || q === 'pause' ? t.find((x) => ['LOITER', 'HOLD', 'AUTO_LOITER', 'BRAKE'].includes(x.key)) : undefined) ??
    (q === 'return' || q === 'returntohome' || q === 'home' ? t.find((x) => x.key === 'RTL' || x.key === 'AUTO_RTL') : undefined) ??
    (q === 'mission' ? t.find((x) => x.key === 'AUTO' || x.key === 'AUTO_MISSION') : undefined)
}
