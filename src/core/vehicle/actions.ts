// High-level vehicle actions used by both the UI buttons and Skynox AI (through the Command Bus).
import { E } from '../mavlink'
import { findMode } from '../data/modes'
import { sleep } from '../util/emitter'
import { bearing, destination, distance } from '../util/geo'
import { CommandError, type CommandResult } from './commands'
import { isAutopilotHeartbeat, type Vehicle } from './Vehicle'

const CMD = E.MAV_CMD
const FORCE_MAGIC = 21196

export class ActionError extends Error {}

async function ok(p: Promise<CommandResult>, what: string) {
  const r = await p
  if (!r.ok) throw new ActionError(`${what} rejected: ${r.resultName}`)
  return r
}

/** Change flight mode by name/key and wait for the heartbeat to confirm. */
export async function setMode(v: Vehicle, name: string): Promise<string> {
  const mode = findMode(v.firmware, v.vclass, name)
  if (!mode) throw new ActionError(`Mode "${name}" is not available on ${v.firmware} ${v.vclass}`)
  if (v.state.customMode === mode.number) return mode.name
  let r: CommandResult
  if (v.isPx4) {
    const main = (mode.number >> 16) & 0xff, sub = (mode.number >> 24) & 0xff
    r = await v.cmd.send(CMD.DO_SET_MODE, [E.MAV_MODE_FLAG.CUSTOM_MODE_ENABLED, main, sub])
  } else {
    r = await v.cmd.send(CMD.DO_SET_MODE, [E.MAV_MODE_FLAG.CUSTOM_MODE_ENABLED, mode.number])
  }
  if (!r.ok && r.result === -1) {
    // fall back to legacy SET_MODE message
    v.conn.send('SET_MODE', { target_system: v.sysid, base_mode: E.MAV_MODE_FLAG.CUSTOM_MODE_ENABLED, custom_mode: mode.number })
  } else if (!r.ok) throw new ActionError(`Mode change to ${mode.name} rejected: ${r.resultName}`)
  const t0 = Date.now()
  while (v.state.customMode !== mode.number) {
    if (Date.now() - t0 > 3000) throw new ActionError(`Vehicle did not enter ${mode.name}`)
    await sleep(50)
  }
  return mode.name
}

export async function arm(v: Vehicle, force = false) {
  await ok(v.cmd.send(CMD.COMPONENT_ARM_DISARM, [1, force ? FORCE_MAGIC : 0], { timeoutMs: 3000, retries: 1 }), 'Arm')
  const t0 = Date.now()
  while (!v.state.armed && Date.now() - t0 < 3000) await sleep(50)
  if (!v.state.armed) throw new ActionError('Vehicle did not arm' + (v.state.prearm.messages[0] ? `: ${v.state.prearm.messages[0]}` : ''))
}

export async function disarm(v: Vehicle, force = false) {
  await ok(v.cmd.send(CMD.COMPONENT_ARM_DISARM, [0, force ? FORCE_MAGIC : 0], { timeoutMs: 3000, retries: 1 }), force ? 'Force disarm' : 'Disarm')
}

/** Emergency motor kill: force disarm (motors stop immediately, even in flight). */
export async function motorKill(v: Vehicle) {
  // An arm/disarm still waiting for its ACK shares ACK 400 with the kill, so its ACK says nothing about the kill: then decide
  // from heartbeats after the kill's ACK (disarmed → done, still armed or none within 3 s → terminate). The primary's count at
  // once (same link as the ACK, in order); another link's once its ATTITUDE clock ran 1 s past the primary's clock at the ACK,
  // so a lagging link's pre-kill "disarmed" never counts. Without ATTITUDE on the primary only its heartbeats count.
  const shared = v.cmd.busy(CMD.COMPONENT_ARM_DISARM)
  const r = await v.cmd.send(CMD.COMPONENT_ARM_DISARM, [0, FORCE_MAGIC], { timeoutMs: 1000, retries: 5, immediate: true })
  if (shared) {
    const primary = v.conn, t = v.clockOf(primary) // a link promoted during the wait must show it caught up, like any other
    const disarmed = await new Promise<boolean>((resolve) => {
      const end = (d: boolean) => { clearTimeout(timer); off(); resolve(d) }
      const timer = setTimeout(() => end(false), 3000)
      const off = v.onMsg('HEARTBEAT', (p) => {
        if (p.compid !== v.compid || !isAutopilotHeartbeat(p.msg) || p.msg.base_mode & E.MAV_MODE_FLAG.SAFETY_ARMED) return
        if (v.rxLink === primary || (t !== undefined && v.caughtUp(v.rxLink, t + 1000))) end(true)
      })
    })
    if (disarmed) return
  } else if (r.ok) return
  await ok(v.cmd.send(CMD.DO_FLIGHTTERMINATION, [1], { timeoutMs: 1000, retries: 3, immediate: true }), 'Flight termination')
}

export async function takeoff(v: Vehicle, alt: number) {
  if (!(alt > 0 && alt < 10000)) throw new ActionError('Invalid takeoff altitude')
  if (v.vclass === 'plane') {
    if (v.isArdupilot) await v.params.setAlias('takeoffAlt', alt).catch(() => {})
    await setMode(v, v.isPx4 ? 'Takeoff' : 'TAKEOFF')
    if (!v.state.armed) await arm(v)
    return
  }
  if (v.isPx4) {
    const amsl = (v.state.home?.alt ?? v.state.pos.alt - v.state.pos.relAlt) + alt
    if (!v.state.armed) await arm(v)
    await ok(v.cmd.send(CMD.NAV_TAKEOFF, [-1, 0, 0, NaN, NaN, NaN, amsl], { timeoutMs: 3000 }), 'Takeoff')
    return
  }
  // ArduPilot copter / heli / vtol / sub: GUIDED + arm + NAV_TAKEOFF
  if (v.vclass === 'vtol') {
    await setMode(v, 'GUIDED')
    if (!v.state.armed) await arm(v)
    await ok(v.cmd.send(CMD.NAV_VTOL_TAKEOFF, [0, 0, 0, NaN, 0, 0, alt], { timeoutMs: 3000 }), 'VTOL takeoff')
    return
  }
  await setMode(v, 'GUIDED')
  if (!v.state.armed) await arm(v)
  await ok(v.cmd.send(CMD.NAV_TAKEOFF, [0, 0, 0, 0, 0, 0, alt], { timeoutMs: 3000 }), 'Takeoff')
}

export async function land(v: Vehicle) {
  if (v.isPx4) return void (await setMode(v, 'Land'))
  switch (v.vclass) {
    case 'plane': await ok(v.cmd.send(CMD.DO_LAND_START, []), 'Landing sequence'); return
    case 'vtol': await setMode(v, 'QLAND'); return
    case 'rover': case 'boat': await setMode(v, 'HOLD'); return
    case 'sub': await setMode(v, 'SURFACE'); return
    default: await setMode(v, 'LAND')
  }
}

export async function rtl(v: Vehicle) {
  if (v.isPx4) return void (await setMode(v, 'Return'))
  if (v.vclass === 'sub') return void (await setMode(v, 'SURFACE'))
  await setMode(v, 'RTL')
}

export async function pause(v: Vehicle) {
  const r = await v.cmd.send(CMD.DO_PAUSE_CONTINUE, [0], { retries: 1 })
  if (r.ok) return
  if (v.isPx4) return void (await setMode(v, 'Hold'))
  const fallback = { copter: 'BRAKE', heli: 'BRAKE', plane: 'LOITER', vtol: 'QLOITER', rover: 'HOLD', boat: 'HOLD', sub: 'POSHOLD' } as Record<string, string>
  await setMode(v, fallback[v.vclass] ?? 'LOITER')
}

export async function resume(v: Vehicle) {
  const r = await v.cmd.send(CMD.DO_PAUSE_CONTINUE, [1], { retries: 1 })
  if (!r.ok) await setMode(v, v.isPx4 ? 'Mission' : 'AUTO')
}

export async function changeSpeed(v: Vehicle, speed: number, airspeed = v.vclass === 'plane' || v.vclass === 'vtol') {
  await ok(v.cmd.send(CMD.DO_CHANGE_SPEED, [airspeed ? 0 : 1, speed, -1, 0]), 'Change speed')
}

/** Guided "fly here" using DO_REPOSITION (falls back to SET_POSITION_TARGET_GLOBAL_INT). */
export async function flyTo(v: Vehicle, lat: number, lon: number, relAlt?: number) {
  const alt = relAlt ?? (Number.isFinite(v.state.pos.relAlt) ? Math.max(v.state.pos.relAlt, 5) : 20)
  const r = await v.cmd.send(CMD.DO_REPOSITION, [-1, E.MAV_DO_REPOSITION_FLAGS.CHANGE_MODE, 0, NaN, lat * 1e7, lon * 1e7, alt], { int: true, frame: E.MAV_FRAME.GLOBAL_RELATIVE_ALT_INT })
  if (r.ok) return
  if (!v.isArdupilot) throw new CommandError(r)
  if (!/GUIDED/i.test(v.state.mode)) await setMode(v, 'GUIDED')
  v.send('SET_POSITION_TARGET_GLOBAL_INT', {
    time_boot_ms: 0, coordinate_frame: E.MAV_FRAME.GLOBAL_RELATIVE_ALT_INT, type_mask: 0b0000111111111000,
    lat_int: Math.round(lat * 1e7), lon_int: Math.round(lon * 1e7), alt,
  })
}

export async function changeAltitude(v: Vehicle, relAlt: number) {
  if (v.vclass === 'plane' || v.vclass === 'vtol') {
    await ok(v.cmd.send(CMD.DO_CHANGE_ALTITUDE, [relAlt, E.MAV_FRAME.GLOBAL_RELATIVE_ALT]), 'Change altitude')
    return
  }
  if (!v.state.pos.valid) throw new ActionError('No position fix')
  await flyTo(v, v.state.pos.lat, v.state.pos.lon, relAlt)
}

export async function orbit(v: Vehicle, lat: number, lon: number, radius = 30, speed = 3, relAlt?: number) {
  const alt = relAlt ?? Math.max(v.state.pos.relAlt || 0, 10)
  if (v.isPx4) {
    await ok(v.cmd.send(CMD.DO_ORBIT, [radius, speed, 0, NaN, lat * 1e7, lon * 1e7, alt], { int: true }), 'Orbit')
    return
  }
  if (v.vclass === 'plane' || v.vclass === 'vtol') {
    await v.params.setAlias('loiterRadius', radius).catch(() => {})
    await flyTo(v, lat, lon, alt)
    return
  }
  // ArduCopter: try DO_ORBIT, otherwise approach to radius facing centre and enter CIRCLE
  const r = await v.cmd.send(CMD.DO_ORBIT, [radius, speed, 0, NaN, lat * 1e7, lon * 1e7, alt], { int: true, retries: 0 })
  if (r.ok) return
  const here = { lat: v.state.pos.lat, lon: v.state.pos.lon }
  const brgFromCentre = distance(here, { lat, lon }) > 1 ? bearing({ lat, lon }, here) : 180
  const start = destination({ lat, lon }, brgFromCentre, radius)
  await v.params.setAlias('circleRadius', radius).catch(() => {})
  await v.params.set('CIRCLE_RATE', ((speed / radius) * 180) / Math.PI).catch(() => {})
  await flyTo(v, start.lat, start.lon, alt)
  const t0 = Date.now()
  while (distance(v.state.pos, start) > 3 && Date.now() - t0 < 120000) await sleep(250)
  await ok(v.cmd.send(CMD.CONDITION_YAW, [(brgFromCentre + 180) % 360, 30, 0, 0]), 'Yaw to centre')
  await sleep(2000)
  await setMode(v, 'CIRCLE')
}

export async function setHome(v: Vehicle, lat?: number, lon?: number, altAmsl?: number) {
  if (lat === undefined || lon === undefined) {
    await ok(v.cmd.send(CMD.DO_SET_HOME, [1]), 'Set home')
  } else {
    await ok(v.cmd.send(CMD.DO_SET_HOME, [0, 0, 0, 0, lat, lon, altAmsl ?? v.state.home?.alt ?? 0]), 'Set home')
  }
  v.cmd.requestMessage(242).catch(() => {})
}

export async function setRoi(v: Vehicle, lat: number, lon: number, alt = 0) {
  const r = await v.cmd.send(CMD.DO_SET_ROI_LOCATION, [0, 0, 0, 0, lat, lon, alt])
  if (!r.ok) await ok(v.cmd.send(CMD.DO_SET_ROI, [E.MAV_ROI.LOCATION, 0, 0, 0, lat, lon, alt]), 'Set ROI')
}

export async function clearRoi(v: Vehicle) {
  const r = await v.cmd.send(CMD.DO_SET_ROI_NONE, [0])
  if (!r.ok) await v.cmd.send(CMD.DO_SET_ROI, [E.MAV_ROI.NONE])
}

export const reboot = (v: Vehicle, bootloader = false) => ok(v.cmd.send(CMD.PREFLIGHT_REBOOT_SHUTDOWN, [bootloader ? 3 : 1], { retries: 1 }), 'Reboot')
export const setServo = (v: Vehicle, servo: number, pwm: number) => ok(v.cmd.send(CMD.DO_SET_SERVO, [servo, pwm]), `Servo ${servo}`)
export const setRelay = (v: Vehicle, relay: number, on: boolean) => ok(v.cmd.send(CMD.DO_SET_RELAY, [relay, on ? 1 : 0]), `Relay ${relay}`)
export const gripper = (v: Vehicle, grab: boolean, instance = 1) => ok(v.cmd.send(CMD.DO_GRIPPER, [instance, grab ? 1 : 0]), grab ? 'Gripper grab' : 'Gripper release')
export const parachute = (v: Vehicle, action: 'enable' | 'disable' | 'release') => ok(v.cmd.send(CMD.DO_PARACHUTE, [action === 'disable' ? 0 : action === 'enable' ? 1 : 2]), 'Parachute')
export const winch = (v: Vehicle, action: 'relax' | 'length' | 'rate', value = 0, instance = 1) =>
  ok(v.cmd.send(CMD.DO_WINCH, [instance, action === 'relax' ? 0 : action === 'length' ? 1 : 2, action === 'length' ? value : 0, action === 'rate' ? value : 0]), 'Winch')

export async function cameraTrigger(v: Vehicle) {
  const r = await v.cmd.send(CMD.IMAGE_START_CAPTURE, [0, 0, 1, 0], { retries: 1, targetComp: 0 })
  if (!r.ok) await ok(v.cmd.send(CMD.DO_DIGICAM_CONTROL, [0, 0, 0, 0, 1, 0, 0]), 'Camera trigger')
}
export const videoStart = (v: Vehicle) => ok(v.cmd.send(CMD.VIDEO_START_CAPTURE, [0, 0], { targetComp: 0 }), 'Start video')
export const videoStop = (v: Vehicle) => ok(v.cmd.send(CMD.VIDEO_STOP_CAPTURE, [0], { targetComp: 0 }), 'Stop video')

export async function gimbal(v: Vehicle, pitch: number, yaw: number) {
  const r = await v.cmd.send(CMD.DO_GIMBAL_MANAGER_PITCHYAW, [pitch, yaw, NaN, NaN, 0, 0, 0], { retries: 1 })
  if (!r.ok) await ok(v.cmd.send(CMD.DO_MOUNT_CONTROL, [pitch, 0, yaw, 0, 0, 0, E.MAV_MOUNT_MODE.MAVLINK_TARGETING]), 'Gimbal')
}

export function buzzer(v: Vehicle, tune = 'MFT240L8 O4aO5dc O4aO5dc') {
  v.send('PLAY_TUNE', { tune: tune.slice(0, 30), tune2: tune.slice(30, 230) })
}

export const motorTest = (v: Vehicle, motor: number, throttlePct: number, seconds: number, count = 0) =>
  ok(v.cmd.send(CMD.DO_MOTOR_TEST, [motor, E.MOTOR_TEST_THROTTLE_TYPE.MOTOR_TEST_THROTTLE_PERCENT, throttlePct, seconds, count, 0], { timeoutMs: 3000 }), `Motor ${motor} test`)

export function rcOverride(v: Vehicle, channels: number[]) {
  const m: Record<string, number> = {}
  for (let i = 0; i < 18; i++) m[`chan${i + 1}_raw`] = channels[i] ?? (i < 8 ? 0 : 65534)
  v.send('RC_CHANNELS_OVERRIDE', m)
}

/** MANUAL_CONTROL for joystick-as-RC (x pitch, y roll, z throttle 0..1000, r yaw; -1000..1000). */
export function manualControl(v: Vehicle, x: number, y: number, z: number, r: number, buttons = 0) {
  v.conn.send('MANUAL_CONTROL', { target: v.sysid, x, y, z, r, buttons })
}
