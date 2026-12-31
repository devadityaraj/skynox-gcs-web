// Registers the Command Bus with the app's safety policy and all core commands.
// Feature modules (missions, My Screen, logs, …) register additional commands on import.
import { CommandBus, CommandError, type CommandDef } from '../../core/commandBus'
import * as A from '../../core/vehicle/actions'
import { findMode } from '../../core/data/modes'
import { gcs, useApp, confirmDialog, toast, type Panel } from './app'
import { toggleTheme, useSettings } from './settings'
import { db } from '../platform/bridge'
import type { CalKind } from '../../core/data/calibrations'
import { distance } from '../../core/util/geo'

export const bus = new CommandBus(gcs, {
  confirm: (req) => confirmDialog({ title: req.actor === 'ai' ? `Skynox AI wants to: ${req.title}` : req.title, message: req.message, risk: req.risk, actor: req.actor, danger: req.risk === 'critical' }),
  aiAllowed: (cat) => {
    const p = useSettings.getState().ai.permissions
    return cat === 'read' || cat === 'ui' ? p.read : cat === 'edit' ? p.edit : p.control
  },
  aiEnabled: () => useSettings.getState().ai.enabled,
  role: () => useSettings.getState().role,
  confirmUserRisky: () => useSettings.getState().safety.confirmRisky,
})

// every command is logged (AI actions go to the AI Action Log)
bus.on('run', (r) => db.event(r.actor === 'ai' ? 'ai-action' : 'command', r.actor, { command: r.command, title: r.title, args: r.args, ok: r.ok, error: r.error }))

const V = (ctx: { vehicle: any }) => {
  if (!ctx.vehicle) throw new CommandError('No vehicle connected')
  return ctx.vehicle as NonNullable<typeof gcs.active>
}
const hasPos = (ctx: any) => (ctx.vehicle?.state.pos.valid ? true : 'No GPS position')

const vehicleCmds: CommandDef[] = [
  { id: 'vehicle.arm', title: 'Arm', description: 'Arm the motors. Pre-arm checks must pass.', category: 'control', risk: 'risky', needsVehicle: true, keywords: ['arm motors', 'start'],
    available: (c) => (c.vehicle?.state.armed ? 'Already armed' : true), describe: () => 'Arm the motors. Propellers may start spinning.', run: (_a, c) => A.arm(V(c)) },
  { id: 'vehicle.disarm', title: 'Disarm', description: 'Disarm the motors (only when landed).', category: 'control', risk: 'normal', needsVehicle: true, inFlightSafe: false,
    available: (c) => (!c.vehicle?.state.armed ? 'Not armed' : true), run: (_a, c) => A.disarm(V(c)) },
  { id: 'vehicle.forceDisarm', title: 'Force disarm', description: 'Disarm immediately, bypassing safety checks. Motors stop even in flight!', category: 'control', risk: 'critical', needsVehicle: true,
    describe: () => 'FORCE DISARM: motors stop immediately even if flying. The vehicle will fall.', run: (_a, c) => A.disarm(V(c), true) },
  { id: 'vehicle.motorKill', title: 'Emergency stop / motor kill', description: 'Kill all motors immediately (flight termination).', category: 'control', risk: 'critical', needsVehicle: true, emergency: true, keywords: ['emergency', 'kill', 'estop'],
    describe: () => 'EMERGENCY STOP: all motors stop now. The vehicle will fall.', run: (_a, c) => A.motorKill(V(c)) },
  { id: 'vehicle.takeoff', title: 'Takeoff', description: 'Arm (if needed) and climb to the given altitude above home.', category: 'control', risk: 'risky', needsVehicle: true,
    args: { altitude: { type: 'number', description: 'Takeoff altitude above home in metres', default: 10, min: 1, max: 500 } },
    available: (c) => (c.vehicle && ['rover', 'boat', 'tracker'].includes(c.vehicle.vclass) ? 'Not supported for this vehicle type' : true),
    describe: (a) => `Arm and take off to ${a.altitude} m above home.`, run: (a, c) => A.takeoff(V(c), a.altitude) },
  { id: 'vehicle.land', title: 'Land', description: 'Land at the current position (planes start the landing sequence).', category: 'control', risk: 'normal', needsVehicle: true, inFlightSafe: true, run: (_a, c) => A.land(V(c)) },
  { id: 'vehicle.rtl', title: 'Return to launch', description: 'Return home (or to the nearest rally point) and land.', category: 'control', risk: 'normal', needsVehicle: true, inFlightSafe: true, keywords: ['rtl', 'return home', 'come back'], run: (_a, c) => A.rtl(V(c)) },
  { id: 'vehicle.pause', title: 'Pause / brake', description: 'Stop and hold position (pauses a mission).', category: 'control', risk: 'normal', needsVehicle: true, inFlightSafe: true, keywords: ['hold', 'brake', 'stop'], run: (_a, c) => A.pause(V(c)) },
  { id: 'vehicle.resume', title: 'Continue mission', description: 'Resume a paused mission.', category: 'control', risk: 'normal', needsVehicle: true, run: (_a, c) => A.resume(V(c)) },
  { id: 'vehicle.setMode', title: 'Set flight mode', description: 'Change flight mode by name (e.g. Loiter, Auto, RTL, Guided).', category: 'control', risk: 'normal', needsVehicle: true,
    args: { mode: { type: 'string', description: 'Flight mode name', required: true } },
    describe: (a, c) => `Change flight mode to ${findMode(c.vehicle?.firmware ?? 'ardupilot', c.vehicle?.vclass ?? 'copter', a.mode)?.name ?? a.mode}.`,
    run: async (a, c) => `Mode: ${await A.setMode(V(c), a.mode)}` },
  { id: 'vehicle.changeSpeed', title: 'Change speed', description: 'Change the target speed (m/s).', category: 'control', risk: 'normal', needsVehicle: true,
    args: { speed: { type: 'number', description: 'Speed in m/s', required: true, min: 0.1, max: 100 } }, run: (a, c) => A.changeSpeed(V(c), a.speed) },
  { id: 'vehicle.changeAltitude', title: 'Change altitude', description: 'Climb/descend to an altitude above home (metres).', category: 'control', risk: 'normal', needsVehicle: true,
    args: { altitude: { type: 'number', description: 'Altitude above home in metres', required: true, min: 1, max: 2000 } }, available: hasPos, run: (a, c) => A.changeAltitude(V(c), a.altitude) },
  { id: 'vehicle.flyTo', title: 'Fly here (Guided)', description: 'Fly to a latitude/longitude in Guided mode.', category: 'control', risk: 'normal', needsVehicle: true,
    args: { lat: { type: 'number', description: 'Latitude', required: true }, lon: { type: 'number', description: 'Longitude', required: true }, altitude: { type: 'number', description: 'Altitude above home (m); default keeps current' } },
    describe: (a, c) => `Fly to ${a.lat.toFixed(6)}, ${a.lon.toFixed(6)}${c.vehicle?.state.pos.valid ? ` (${distance(c.vehicle.state.pos, a).toFixed(0)} m away)` : ''}${a.altitude ? ` at ${a.altitude} m` : ''}.`,
    run: (a, c) => A.flyTo(V(c), a.lat, a.lon, a.altitude) },
  { id: 'vehicle.orbit', title: 'Orbit here', description: 'Orbit a point at a radius and speed.', category: 'control', risk: 'normal', needsVehicle: true,
    args: { lat: { type: 'number', description: 'Centre latitude', required: true }, lon: { type: 'number', description: 'Centre longitude', required: true }, radius: { type: 'number', description: 'Radius (m)', default: 30, min: 5, max: 2000 }, speed: { type: 'number', description: 'Speed (m/s)', default: 3, min: 0.5, max: 40 } },
    run: (a, c) => A.orbit(V(c), a.lat, a.lon, a.radius, a.speed) },
  { id: 'vehicle.setHome', title: 'Set home', description: 'Set the home position to a point, or to the current location if no point given.', category: 'control', risk: 'risky', needsVehicle: true,
    args: { lat: { type: 'number', description: 'Latitude (optional)' }, lon: { type: 'number', description: 'Longitude (optional)' } },
    describe: (a) => (a.lat ? `Move HOME (RTL destination) to ${a.lat.toFixed(6)}, ${a.lon.toFixed(6)}.` : 'Set HOME (RTL destination) to the current vehicle position.'),
    run: (a, c) => A.setHome(V(c), a.lat, a.lon) },
  { id: 'vehicle.setRoi', title: 'Set ROI', description: 'Point the vehicle/camera at a location.', category: 'control', risk: 'safe', needsVehicle: true,
    args: { lat: { type: 'number', description: 'Latitude', required: true }, lon: { type: 'number', description: 'Longitude', required: true } }, run: (a, c) => A.setRoi(V(c), a.lat, a.lon) },
  { id: 'vehicle.clearRoi', title: 'Clear ROI', description: 'Stop pointing at the region of interest.', category: 'control', risk: 'safe', needsVehicle: true, run: (_a, c) => A.clearRoi(V(c)) },
  { id: 'vehicle.reboot', title: 'Reboot flight controller', description: 'Reboot the autopilot.', category: 'control', risk: 'risky', needsVehicle: true, disarmedOnly: true, run: (_a, c) => A.reboot(V(c)) },
  { id: 'vehicle.rebootBootloader', title: 'Reboot to bootloader', description: 'Reboot the autopilot into its bootloader (for flashing).', category: 'control', risk: 'risky', needsVehicle: true, disarmedOnly: true, run: (_a, c) => A.reboot(V(c), true) },
  { id: 'vehicle.gripper', title: 'Gripper', description: 'Grab or release the gripper.', category: 'control', risk: 'normal', needsVehicle: true,
    args: { action: { type: 'string', description: 'grab or release', enum: ['grab', 'release'], required: true } }, run: (a, c) => A.gripper(V(c), a.action === 'grab') },
  { id: 'vehicle.servo', title: 'Set servo', description: 'Set a servo output to a PWM value.', category: 'control', risk: 'normal', needsVehicle: true,
    args: { servo: { type: 'number', description: 'Servo output number', required: true, min: 1, max: 32 }, pwm: { type: 'number', description: 'PWM µs', required: true, min: 500, max: 2500 } }, run: (a, c) => A.setServo(V(c), a.servo, a.pwm) },
  { id: 'vehicle.relay', title: 'Set relay', description: 'Switch a relay on or off.', category: 'control', risk: 'normal', needsVehicle: true,
    args: { relay: { type: 'number', description: 'Relay number (0-based)', required: true, min: 0, max: 15 }, on: { type: 'boolean', description: 'on/off', required: true } }, run: (a, c) => A.setRelay(V(c), a.relay, !!a.on) },
  { id: 'vehicle.parachute', title: 'Parachute', description: 'Enable, disable or release the parachute.', category: 'control', risk: 'critical', needsVehicle: true,
    args: { action: { type: 'string', description: 'enable | disable | release', enum: ['enable', 'disable', 'release'], required: true } },
    describe: (a) => (a.action === 'release' ? 'RELEASE THE PARACHUTE now (motors will stop).' : `${a.action} the parachute.`), run: (a, c) => A.parachute(V(c), a.action) },
  { id: 'vehicle.cameraTrigger', title: 'Take photo', description: 'Trigger the camera shutter.', category: 'control', risk: 'safe', needsVehicle: true, run: (_a, c) => A.cameraTrigger(V(c)) },
  { id: 'vehicle.videoStart', title: 'Start recording (camera)', description: 'Start video recording on the vehicle camera.', category: 'control', risk: 'safe', needsVehicle: true, run: (_a, c) => A.videoStart(V(c)) },
  { id: 'vehicle.videoStop', title: 'Stop recording (camera)', description: 'Stop video recording on the vehicle camera.', category: 'control', risk: 'safe', needsVehicle: true, run: (_a, c) => A.videoStop(V(c)) },
  { id: 'vehicle.gimbal', title: 'Point gimbal', description: 'Set gimbal pitch and yaw angles (degrees).', category: 'control', risk: 'safe', needsVehicle: true,
    args: { pitch: { type: 'number', description: 'Pitch degrees (-90 down)', required: true, min: -135, max: 45 }, yaw: { type: 'number', description: 'Yaw degrees relative to vehicle', default: 0, min: -180, max: 180 } }, run: (a, c) => A.gimbal(V(c), a.pitch, a.yaw) },
  { id: 'vehicle.payloadRelease', title: 'Release payload', description: 'Release the payload (servo configured in Settings → Payload).', category: 'control', risk: 'risky', needsVehicle: true,
    run: (_a, c) => { const p = useSettings.getState().payload; return A.setServo(V(c), p.payloadServo, p.payloadOpenPwm) } },
  { id: 'vehicle.payloadClose', title: 'Close payload latch', description: 'Close the payload latch.', category: 'control', risk: 'normal', needsVehicle: true,
    run: (_a, c) => { const p = useSettings.getState().payload; return A.setServo(V(c), p.payloadServo, p.payloadClosePwm) } },
  { id: 'vehicle.winch', title: 'Winch', description: 'Control the winch (relax, length in metres, or rate in m/s).', category: 'control', risk: 'normal', needsVehicle: true,
    args: { action: { type: 'string', description: 'relax | length | rate', enum: ['relax', 'length', 'rate'], required: true }, value: { type: 'number', description: 'metres or m/s', default: 0 } },
    run: (a, c) => A.winch(V(c), a.action, a.value, useSettings.getState().payload.winchInstance) },
  { id: 'vehicle.lights', title: 'Lights', description: 'Switch the lights relay on/off.', category: 'control', risk: 'safe', needsVehicle: true,
    args: { on: { type: 'boolean', description: 'on/off', required: true } }, run: (a, c) => A.setRelay(V(c), useSettings.getState().payload.lightsRelay, !!a.on) },
  { id: 'vehicle.buzzer', title: 'Buzzer', description: 'Play a tune on the vehicle buzzer (find my drone).', category: 'control', risk: 'safe', needsVehicle: true, run: async (_a, c) => { A.buzzer(V(c)) } },
  { id: 'vehicle.motorTest', title: 'Motor test', description: 'Spin one motor at a throttle % for some seconds. Props must be removed.', category: 'control', risk: 'risky', needsVehicle: true, disarmedOnly: true,
    args: { motor: { type: 'number', description: 'Motor number (1 = A)', required: true, min: 1, max: 12 }, throttle: { type: 'number', description: 'Throttle %', default: 10, min: 0, max: 100 }, seconds: { type: 'number', description: 'Duration s', default: 2, min: 0.5, max: 30 } },
    describe: (a) => `Spin motor ${a.motor} at ${a.throttle}% for ${a.seconds}s. REMOVE PROPELLERS.`, run: (a, c) => A.motorTest(V(c), a.motor, a.throttle, a.seconds) },
  { id: 'vehicle.missionStart', title: 'Start mission', description: 'Switch to Auto and start the uploaded mission.', category: 'control', risk: 'risky', needsVehicle: true,
    run: async (_a, c) => { const v = V(c); await A.setMode(v, v.isPx4 ? 'Mission' : 'AUTO'); if (v.vclass !== 'plane' && !v.state.armed) { await A.arm(v) } } },
  { id: 'vehicle.setWaypoint', title: 'Go to waypoint', description: 'Jump to a mission item number.', category: 'control', risk: 'normal', needsVehicle: true,
    args: { seq: { type: 'number', description: 'Mission item number', required: true, min: 0 } }, run: (a, c) => V(c).mission.setCurrent(a.seq) },
]

const paramCmds: CommandDef[] = [
  { id: 'params.get', title: 'Read parameter', description: 'Read a parameter value from the vehicle.', category: 'read', risk: 'safe', needsVehicle: true,
    args: { name: { type: 'string', description: 'Parameter name', required: true } },
    run: async (a, c) => { const v = V(c); const val = v.params.get(a.name) ?? (await v.params.refresh(a.name)); return { name: a.name, value: val } } },
  { id: 'params.set', title: 'Write parameter', description: 'Write a parameter on the vehicle (shows the change first).', category: 'edit', risk: 'risky', needsVehicle: true,
    args: { name: { type: 'string', description: 'Parameter name', required: true }, value: { type: 'number', description: 'New value', required: true } },
    describe: (a, c) => `Change ${a.name}: ${c.vehicle?.params.get(a.name) ?? '?'} → ${a.value}`,
    run: async (a, c) => { const v = V(c); const old = v.params.get(a.name); const nv = await v.params.set(a.name, a.value); return { name: a.name, old, value: nv } },
    undo: async (_a, r, c) => { if (r?.old !== undefined) await V(c).params.set(r.name, r.old) } },
  { id: 'params.setMany', title: 'Write parameters', description: 'Write several parameters at once (diff shown first).', category: 'edit', risk: 'risky', needsVehicle: true,
    args: { values: { type: 'object', description: 'Map of NAME -> value', required: true } },
    describe: (a, c) => Object.entries(a.values as Record<string, number>).map(([k, v]) => `${k}: ${c.vehicle?.params.get(k) ?? '?'} → ${v}`).join('\n'),
    run: async (a, c) => {
      const v = V(c)
      const old: Record<string, number | undefined> = {}
      for (const k of Object.keys(a.values)) old[k] = v.params.get(k)
      const failed = await v.params.setMany(a.values)
      if (failed.length) throw new CommandError(`Failed: ${failed.map((f) => `${f.name} (${f.error})`).join(', ')}`)
      return { old, values: a.values }
    },
    undo: async (_a, r, c) => { const v = V(c); for (const [k, val] of Object.entries(r.old as Record<string, number | undefined>)) if (val !== undefined) await v.params.set(k, val) } },
  { id: 'params.refresh', title: 'Refresh all parameters', description: 'Download the complete parameter list.', category: 'read', risk: 'safe', needsVehicle: true, run: (_a, c) => V(c).params.fetchAll() },
  { id: 'params.resetDefaults', title: 'Reset parameters to defaults', description: 'Reset ALL parameters to firmware defaults (calibration is lost). Reboot required.', category: 'edit', risk: 'critical', needsVehicle: true, disarmedOnly: true,
    describe: () => 'Reset ALL parameters to defaults. All calibration and configuration will be erased.', run: (_a, c) => V(c).params.resetToDefaults() },
  { id: 'params.search', title: 'Search parameters', description: 'Find parameters whose name contains a text.', category: 'read', risk: 'safe', needsVehicle: true,
    args: { query: { type: 'string', description: 'text', required: true } },
    run: async (a, c) => V(c).params.list.filter((p) => p.name.includes(String(a.query).toUpperCase())).slice(0, 40).map((p) => `${p.name}=${p.value}`) },
]

const calCmds: CommandDef[] = [
  { id: 'calibration.run', title: 'Run calibration', description: 'Run one calibration: gyro, accel, level, compass, compass-large, compassmot, baro, airspeed, radio, esc, motor-test, battery, vibration, depth, thruster, leak.', category: 'edit', risk: 'risky', needsVehicle: true, disarmedOnly: true,
    args: { kind: { type: 'string', description: 'Calibration kind', required: true } },
    describe: (a) => `Run ${a.kind} calibration.${['esc', 'motor-test', 'compassmot', 'thruster'].includes(a.kind) ? ' Motors will spin — check propellers!' : ''}`,
    run: async (a, c) => { useApp.getState().openCC('calibration'); const r = await V(c).cal.run(a.kind as CalKind); if (!r.ok) throw new CommandError(r.message); return r.message } },
  { id: 'calibration.cancel', title: 'Cancel calibration', description: 'Cancel the running calibration.', category: 'edit', risk: 'safe', needsVehicle: true, run: async (_a, c) => V(c).cal.cancel() },
]

const PANELS: Record<string, Panel> = { firmware: 'firmware', video: 'video', myscreen: 'myScreen', logs: 'logs', ai: 'ai', settings: 'settings', preflight: 'preflight', identity: 'identity', fleet: 'fleet', connect: 'connect', fpv: 'fpv', training: 'training' }
export const CC_TABS = ['setup', 'calibration', 'parameters', 'failsafe', 'mission', 'geofence', 'motors', 'radio', 'modes', 'sensors', 'tuning', 'autopid', 'power', 'telemetry', 'camera', 'logs', 'advanced', 'pro'] as const

const uiCmds: CommandDef[] = [
  { id: 'ui.openTab', title: 'Open Control Center tab', description: `Open a tab of the Skynox control center: ${CC_TABS.join(', ')}.`, category: 'ui', risk: 'safe',
    args: { tab: { type: 'string', description: 'tab id', required: true, enum: [...CC_TABS] }, highlight: { type: 'string', description: 'optional item to highlight' } },
    run: async (a) => useApp.getState().openCC(a.tab, a.highlight) },
  { id: 'ui.openPanel', title: 'Open panel', description: `Open a screen: ${Object.keys(PANELS).join(', ')}.`, category: 'ui', risk: 'safe',
    args: { panel: { type: 'string', description: 'panel', required: true, enum: Object.keys(PANELS) } }, run: async (a) => useApp.getState().open(PANELS[a.panel]) },
  { id: 'ui.closeAll', title: 'Close all panels', description: 'Return to the flight view.', category: 'ui', risk: 'safe', run: async () => useApp.setState({ panels: {} }) },
  { id: 'ui.setUnits', title: 'Change units', description: 'Switch display units.', category: 'ui', risk: 'safe',
    args: { units: { type: 'string', description: 'metric | imperial | nautical | aviation', enum: ['metric', 'imperial', 'nautical', 'aviation'], required: true } }, run: async (a) => useSettings.getState().set({ units: a.units }) },
  { id: 'ui.setUiMode', title: 'Change experience level', description: 'Beginner, Standard or Expert mode.', category: 'ui', risk: 'safe',
    args: { mode: { type: 'string', description: 'beginner | standard | expert', enum: ['beginner', 'standard', 'expert'], required: true } }, run: async (a) => useSettings.getState().set({ uiMode: a.mode }) },
  { id: 'ui.toggleTheme', title: 'Toggle Night theme', description: 'Switch between the Light and Night themes.', category: 'ui', risk: 'safe', keywords: ['dark mode', 'night', 'light', 'theme'],
    run: async () => { toggleTheme(); return { theme: useSettings.getState().ui.theme } } },
  { id: 'ui.toggleFollow', title: 'Follow vehicle on map', description: 'Toggle map follow mode.', category: 'ui', risk: 'safe', run: async () => useSettings.getState().setPath('map.follow', !useSettings.getState().map.follow) },
  { id: 'ui.setMapLayer', title: 'Change map layer', description: 'light (muted street), satellite, osm (street), topo (terrain), or hybrid.', category: 'ui', risk: 'safe',
    args: { layer: { type: 'string', description: 'layer', required: true, enum: ['light', 'satellite', 'osm', 'topo', 'hybrid'] } },
    run: async (a) => { const s = useSettings.getState(); if (a.layer === 'hybrid') { s.setPath('map.provider', 'satellite'); s.setPath('map.labels', true) } else s.setPath('map.provider', a.layer) } },
]

const readCmds: CommandDef[] = [
  { id: 'vehicle.status', title: 'Vehicle status', description: 'Summarise the vehicle state: mode, armed, battery, GPS, altitude, position, link, health.', category: 'read', risk: 'safe', needsVehicle: true,
    run: async (_a, c) => {
      const s = V(c).state
      const b = s.battery[0]
      return {
        vehicle: `${s.firmware} ${s.vclass}`, mode: s.mode, armed: s.armed, connected: s.connected,
        battery: b ? { voltage: +b.voltage.toFixed(2), current: +b.current.toFixed(1), remaining: b.remaining } : null,
        gps: { fix: s.gps.fix, sats: s.gps.sats, hdop: s.gps.hdop }, altitudeRel: +(s.pos.relAlt || 0).toFixed(1), groundspeed: +s.vfr.groundspeed.toFixed(1),
        position: s.pos.valid ? { lat: +s.pos.lat.toFixed(7), lon: +s.pos.lon.toFixed(7) } : null, home: s.home,
        distanceHome: s.home && s.pos.valid ? Math.round(distance(s.home, s.pos)) : null, prearmOk: s.prearm.ok, prearmMessages: s.prearm.messages.slice(0, 6),
        unhealthySensors: V(c).sensorsUnhealthy, ekfFlags: s.ekf.flags, vibration: s.vibe, flightTime: s.flightTime,
      }
    } },
  { id: 'vehicle.messages', title: 'Recent vehicle messages', description: 'Return the most recent STATUSTEXT messages from the autopilot.', category: 'read', risk: 'safe', needsVehicle: true,
    args: { count: { type: 'number', description: 'how many', default: 15 } },
    run: async (a, c) => V(c).state.statustext.slice(-a.count).map((m) => `[${m.severity}] ${m.text}`) },
  { id: 'vehicle.select', title: 'Select vehicle', description: 'Make another connected vehicle (by system id) active.', category: 'ui', risk: 'safe',
    args: { sysid: { type: 'number', description: 'system id', required: true } },
    run: async (a) => { const v = gcs.vehicles.get(a.sysid); if (!v) throw new CommandError(`No vehicle ${a.sysid}`); gcs.setActive(v) } },
]

const fleetCmds: CommandDef[] = [
  { id: 'fleet.rtlAll', title: 'RTL all vehicles', description: 'Command every connected vehicle to return to launch.', category: 'control', risk: 'risky', inFlightSafe: true,
    describe: () => `Send RTL to all ${gcs.vehicles.size} vehicles.`,
    run: async () => { const r = await Promise.allSettled([...gcs.vehicles.values()].map((v) => A.rtl(v))); return `${r.filter((x) => x.status === 'fulfilled').length}/${r.length} vehicles returning` } },
  { id: 'fleet.landAll', title: 'Land all vehicles', description: 'Command every connected vehicle to land.', category: 'control', risk: 'risky', inFlightSafe: true,
    describe: () => `Send LAND to all ${gcs.vehicles.size} vehicles.`,
    run: async () => { const r = await Promise.allSettled([...gcs.vehicles.values()].map((v) => A.land(v))); return `${r.filter((x) => x.status === 'fulfilled').length}/${r.length} vehicles landing` } },
  { id: 'fleet.pauseAll', title: 'Hold all vehicles', description: 'Command every vehicle to stop and hold.', category: 'control', risk: 'normal', inFlightSafe: true,
    run: async () => { await Promise.allSettled([...gcs.vehicles.values()].map((v) => A.pause(v))) } },
]

bus.registerAll([...vehicleCmds, ...paramCmds, ...calCmds, ...uiCmds, ...readCmds, ...fleetCmds])

// toast vehicle acknowledgements for mode changes (success/failure driven by ACK)
bus.on('run', (r) => { if (!r.ok && r.actor !== 'user' && r.error && !/cancelled/.test(r.error)) toast('warn', r.title, r.error) })
