import type { MavPacket, MessageName } from '../mavlink'
import { E, registry, MSG_ID } from '../mavlink'
import type { Connection } from '../link/Connection'
import { Emitter } from '../util/emitter'
import { distance } from '../util/geo'
import { modeName, modeTable, type ModeDef } from '../data/modes'
import { createVehicleState, emptyGps, type BatteryState, type FirmwareFamily, type GpsState, type StatusText, type VehicleClass, type VehicleState } from './types'
import { CommandManager } from './commands'
import { ParamManager } from './params'
import { MissionManager } from './mission'
import { LogManager } from './logs'
import { FtpClient } from './ftp'
import { CalibrationManager } from './calibration'
import { RC_LIMITS } from './rcCal'

export interface MsgRecord { msg: Record<string, any>; t: number; count: number; hz: number; compid: number; _c: number; _t: number }

export function firmwareFromAutopilot(ap: number): FirmwareFamily {
  if (ap === E.MAV_AUTOPILOT.ARDUPILOTMEGA) return 'ardupilot'
  if (ap === E.MAV_AUTOPILOT.PX4) return 'px4'
  if (ap === E.MAV_AUTOPILOT.INVALID) return 'unknown'
  return 'generic'
}

export function classFromMavType(t: number, fw: FirmwareFamily): VehicleClass {
  const T = E.MAV_TYPE
  switch (t) {
    case T.QUADROTOR: case T.HEXAROTOR: case T.OCTOROTOR: case T.TRICOPTER: case T.COAXIAL:
    case T.DODECAROTOR: case T.DECAROTOR: case T.GENERIC_MULTIROTOR:
      return 'copter'
    case T.HELICOPTER: return fw === 'ardupilot' ? 'heli' : 'heli'
    case T.FIXED_WING: case T.FLAPPING_WING: case T.KITE: case T.PARAFOIL: return 'plane'
    case T.VTOL_TAILSITTER_DUOROTOR: case T.VTOL_TAILSITTER_QUADROTOR: case T.VTOL_TILTROTOR:
    case T.VTOL_FIXEDROTOR: case T.VTOL_TAILSITTER: case T.VTOL_TILTWING: case T.VTOL_RESERVED5:
      return 'vtol'
    case T.GROUND_ROVER: return 'rover'
    case T.SURFACE_BOAT: return 'boat'
    case T.SUBMARINE: return 'sub'
    case T.ANTENNA_TRACKER: return 'tracker'
    case T.AIRSHIP: case T.FREE_BALLOON: return 'blimp'
    default: return 'generic'
  }
}

const isAutopilotHeartbeat = (m: Record<string, any>) =>
  m.autopilot !== E.MAV_AUTOPILOT.INVALID &&
  ![E.MAV_TYPE.GCS, E.MAV_TYPE.ONBOARD_CONTROLLER, E.MAV_TYPE.GIMBAL, E.MAV_TYPE.CAMERA, E.MAV_TYPE.ADSB, E.MAV_TYPE.ODID].includes(m.type)

export { isAutopilotHeartbeat }

/** Messages that may come from any component of the vehicle (gimbal, camera, ADS-B receiver, radio, sensors). Everything else only updates state when sent by the autopilot. */
const ANY_COMPONENT = new Set(['STATUSTEXT', 'ADSB_VEHICLE', 'MOUNT_STATUS', 'GIMBAL_DEVICE_ATTITUDE_STATUS', 'CAMERA_CAPTURE_STATUS', 'CAMERA_FEEDBACK', 'RADIO_STATUS', 'RANGEFINDER', 'DISTANCE_SENSOR', 'OPTICAL_FLOW'])
/** Untimestamped state a lagging redundant link would roll back: taken from the primary link, or from any link while the
 *  primary has not sent that message for HB_TIMEOUT (stalled stream). HEARTBEAT is handled in its case (it drives failover). */
const PRIMARY_ONLY = new Set(['VFR_HUD', 'SYS_STATUS', 'BATTERY_STATUS', 'MISSION_CURRENT'])
/** Timestamped state (ms): the freshest sample wins, whichever link it came on. NaN = unstamped (GPS time_usec 0: no fix yet). */
const STAMP: Record<string, (m: Record<string, any>) => number> = { ATTITUDE: (m) => m.time_boot_ms, GLOBAL_POSITION_INT: (m) => m.time_boot_ms, GPS_RAW_INT: (m) => (m.time_usec ? m.time_usec / 1000 : NaN) }
/** a timestamp this far behind the last applied one is a reboot, not a lagging link */
const REBOOT_JUMP = 10000
/** no autopilot heartbeat for this long = link lost (and, on the primary link, fail over to another link) */
const HB_TIMEOUT = 5000
const G = 9.80665

type VehicleEvents = {
  change: void
  statustext: StatusText
  mode: { from: string; to: string }
  armed: boolean
  linkLost: void
  linkRegained: void
  heartbeat: void
  landed: void
  takeoff: void
  ready: void
  accelCalPos: number
}

export class Vehicle extends Emitter<VehicleEvents> {
  state: VehicleState
  /** last value of every message type for the inspector and custom widgets. Keyed by name for the autopilot (or the only
   *  component sending it); other components sending the same message are keyed `NAME:compid`. */
  messages = new Map<string, MsgRecord>()
  /** per-message-name packet stream */
  msg = new Emitter<Record<string, MavPacket>>()
  /** monotonically increasing change counter (UI polls once per frame) */
  rev = 0
  cmd: CommandManager
  params: ParamManager
  mission: MissionManager
  logs: LogManager
  ftp: FtpClient
  cal: CalibrationManager
  /** chunked STATUSTEXT being assembled, per link and id */
  private stText = new Map<string, { parts: string[]; sev: number; t: number }>()
  /** recently shown STATUSTEXTs and the links each arrived on, so the copy from a redundant link is dropped */
  private texts: { key: string; links: Set<string>; t: number }[] = []
  private lastTrail = { lat: NaN, lon: NaN }
  private hbWatch?: ReturnType<typeof setInterval>
  private rateTimer?: ReturnType<typeof setInterval>
  private wasArmed = false
  private initDone = false
  /** last time_boot_ms per `link:message`: redundant links lag each other and some firmware stamps messages from different
   *  time bases, so only compare within one link and one message */
  private bootMs = new Map<string, number>()
  /** wall-clock arrival of each bootMs value */
  private bootAt = new Map<string, number>()
  /** wall-clock time of the last detected reboot, so the same reboot seen on several links re-inits once */
  private bootEpoch = -Infinity
  /** wall-clock time of the last autopilot heartbeat per link: liveness counts every link, state only the primary one */
  private hbAt = new Map<string, number>()
  /** the boot (bootEpoch) each `link:message` clock has caught up with: a lagging link still delivers the previous boot for a while */
  private linkBoot = new Map<string, number>()
  /** last applied timestamp per STAMP message, the link it came on and when that link last delivered it */
  private lastStamp = new Map<string, { t: number; link: string; at: number }>()
  /** last time each PRIMARY_ONLY message arrived on the primary link */
  private primaryAt = new Map<string, number>()
  private _conn!: Connection
  /** the link of the packet being dispatched (valid inside `msg` listeners) */
  rxLink: Connection
  name: string

  constructor(conn: Connection, sysid: number, compid: number) {
    super()
    this.state = createVehicleState(sysid, compid, conn.id)
    this.conn = this.rxLink = conn
    this.name = `Vehicle ${sysid}`
    this.cmd = new CommandManager(this)
    this.params = new ParamManager(this)
    this.mission = new MissionManager(this)
    this.logs = new LogManager(this)
    this.ftp = new FtpClient(this)
    this.cal = new CalibrationManager(this)
    this.hbWatch = setInterval(() => this.checkLink(), 1000)
    this.rateTimer = setInterval(() => {
      const now = Date.now()
      for (const r of this.messages.values()) {
        const dt = (now - r._t) / 1000
        if (dt > 0) r.hz = r.hz * 0.5 + ((r.count - r._c) / dt) * 0.5
        r._c = r.count; r._t = now
      }
      if (this.state.armed && this.state.flightStart) this.touch()
    }, 1000)
  }

  /** the primary link: used for sending, and the one untimestamped state comes from */
  get conn() { return this._conn }
  set conn(c: Connection) { this._conn = c; this.state.linkId = c.id }
  get sysid() { return this.state.sysid }
  get compid() { return this.state.compid }
  get firmware() { return this.state.firmware }
  get vclass() { return this.state.vclass }
  get modes(): ModeDef[] { return modeTable(this.state.firmware, this.state.vclass) }
  get isArdupilot() { return this.state.firmware === 'ardupilot' }
  get isPx4() { return this.state.firmware === 'px4' }
  get capabilities() { return this.state.version?.capabilities ?? 0 }
  hasCapability(bit: number) { return (this.capabilities & bit) !== 0 }

  touch() { this.rev++; this.emit('change', undefined) }

  send<N extends MessageName>(name: N, msg: Record<string, any>) {
    this.conn.send(name, { target_system: this.sysid, target_component: this.compid, ...msg })
  }
  onMsg(name: MessageName, fn: (p: MavPacket) => void) { return this.msg.on(name, fn) }

  dispose() {
    clearInterval(this.hbWatch)
    clearInterval(this.rateTimer)
  }

  private checkLink() {
    const s = this.state
    const age = Date.now() - Math.max(...this.hbAt.values())
    if (s.connected && age > HB_TIMEOUT) {
      s.connected = false
      this.emit('linkLost', undefined)
      this.touch()
    }
    if (s.armed && s.flightStart) s.flightTime += 1
    let expired = false
    for (const [k, a] of Object.entries(s.adsb)) if (Date.now() - a.t > 30000) { delete s.adsb[+k]; expired = true }
    if (expired) this.touch()
  }

  /** Called after the first autopilot heartbeat, and again after the autopilot reboots. */
  private initialize() {
    this.initDone = true
    this.requestStreams()
    this.cmd.requestMessage(MSG_ID.AUTOPILOT_VERSION).catch(() => {
      this.cmd.send(E.MAV_CMD.REQUEST_AUTOPILOT_CAPABILITIES, [1], { retries: 1 }).catch(() => {})
    })
    this.cmd.requestMessage(MSG_ID.HOME_POSITION).catch(() => this.cmd.send(E.MAV_CMD.GET_HOME_POSITION, [], { retries: 1 }).catch(() => {}))
    this.emit('ready', undefined)
  }

  streamRates: Record<string, number> = { RAW_SENSORS: 2, EXTENDED_STATUS: 2, RC_CHANNELS: 2, RAW_CONTROLLER: 2, POSITION: 5, EXTRA1: 10, EXTRA2: 5, EXTRA3: 2 }

  requestStreams(rates = this.streamRates) {
    this.streamRates = rates
    if (this.isArdupilot) {
      for (const [k, hz] of Object.entries(rates)) {
        const id = (E.MAV_DATA_STREAM as any)[k]
        if (id === undefined) continue
        this.send('REQUEST_DATA_STREAM', { req_stream_id: id, req_message_rate: hz, start_stop: hz > 0 ? 1 : 0 })
      }
    } else if (this.isPx4) {
      // PX4 streams by default; ensure the important ones are fast enough
      const want: [number, number][] = [[MSG_ID.ATTITUDE, 20], [MSG_ID.GLOBAL_POSITION_INT, 5], [MSG_ID.VFR_HUD, 5], [MSG_ID.GPS_RAW_INT, 2], [MSG_ID.SYS_STATUS, 2], [MSG_ID.BATTERY_STATUS, 1], [MSG_ID.RC_CHANNELS, 2]]
      for (const [id, hz] of want) this.cmd.send(E.MAV_CMD.SET_MESSAGE_INTERVAL, [id, 1e6 / hz], { retries: 0, noAck: true }).catch(() => {})
    }
  }

  /** SET_MESSAGE_INTERVAL for one message: hz > 0 pins that rate, hz <= 0 stops it (interval -1), 'default' (interval 0)
   *  hands it back to the autopilot. ArduPilot then sends it at its SRx stream rate again (GCS_MAVLINK::
   *  get_default_interval_for_ap_message, i.e. what requestStreams set); PX4 goes back to its own default for the stream,
   *  which may differ from the rate requestStreams asked for. Use 'default' to undo a temporary boost. */
  setMessageRate(msgId: number, hz: number | 'default') {
    return this.cmd.send(E.MAV_CMD.SET_MESSAGE_INTERVAL, [msgId, hz === 'default' ? 0 : hz <= 0 ? -1 : 1e6 / hz])
  }

  /** The autopilot owns the plain message name; another component gets `NAME:compid` unless it is the only sender. */
  private msgKey(p: MavPacket) {
    const rec = this.messages.get(p.name)
    if (!rec || rec.compid === p.compid) return p.name
    if (p.compid !== this.compid) return `${p.name}:${p.compid}`
    this.messages.set(`${p.name}:${rec.compid}`, rec)
    this.messages.delete(p.name)
    return p.name
  }

  /** Main packet dispatcher. `link` is the link the packet arrived on (redundant links). */
  handle(p: MavPacket, link: Connection = this.conn) {
    this.rxLink = link
    const key = this.msgKey(p)
    let rec = this.messages.get(key)
    if (!rec) { rec = { msg: p.msg, t: p.time, count: 0, hz: 0, compid: p.compid, _c: 0, _t: p.time }; this.messages.set(key, rec) }
    rec.msg = p.msg; rec.t = p.time; rec.count++; rec.compid = p.compid
    this.msg.emit(p.name, p)
    const s = this.state
    const m = p.msg
    const fromAutopilot = p.compid === this.compid
    if (!fromAutopilot && !ANY_COMPONENT.has(p.name)) { this.touch(); return }
    if (fromAutopilot && (p.name === 'ATTITUDE' || p.name === 'SYSTEM_TIME' || p.name === 'GLOBAL_POSITION_INT')) {
      // time since boot going backwards = the autopilot rebooted: redo streams, version and home on the next heartbeat
      const t = m.time_boot_ms, clock = `${link.id}:${p.name}`, prev = this.bootMs.get(clock)
      if (prev === undefined || t + 2000 < prev) { // first boot clock on this link, or it restarted
        if (prev !== undefined && Math.abs(Date.now() - t - this.bootEpoch) > REBOOT_JUMP) { this.bootEpoch = Date.now() - t; this.initDone = false }
        this.linkBoot.set(clock, this.bootEpoch)
      }
      this.bootMs.set(clock, t); this.bootAt.set(clock, p.time)
    }
    // redundant links lag each other. Timestamped state: the freshest sample wins from any link, so neither a lagging link
    // nor a primary whose streams stalled can hold it back. Other time-ordered state comes from the primary link (`conn`,
    // used for sending) while it hears the autopilot, so a stale heartbeat or status from a slower link can't roll it back.
    const primaryUp = this.conn.state === 'connected'
    const secondary = link !== this.conn && primaryUp && p.time - (this.hbAt.get(this.conn.id) ?? -Infinity) <= HB_TIMEOUT
    const stamp = STAMP[p.name]?.(m)
    if (stamp !== undefined) {
      // only another link's sample can be stale: one link's own clock going back is a replay seek or a reboot. That link's stamp
      // holds only while it keeps delivering the message: GPS_RAW_INT's time_usec is the last fix (constant without a new fix, 0
      // before the first fix of this boot, so another link's unstamped sample is stale while a live link has a fix)
      const last = this.lastStamp.get(p.name)
      if (this.behind(link, p.name) || (last && last.link !== link.id && p.time - last.at <= HB_TIMEOUT && (Number.isNaN(stamp) || (stamp <= last.t && last.t - stamp <= REBOOT_JUMP)))) { this.touch(); return }
      if (!Number.isNaN(stamp)) this.lastStamp.set(p.name, { t: stamp, link: link.id, at: p.time })
    } else if (PRIMARY_ONLY.has(p.name)) {
      if (link === this.conn) this.primaryAt.set(p.name, p.time)
      else if (primaryUp && p.time - (this.primaryAt.get(p.name) ?? -Infinity) <= HB_TIMEOUT) { this.touch(); return }
    }
    switch (p.name) {
      case 'HEARTBEAT': {
        if (!isAutopilotHeartbeat(m)) break
        this.hbAt.set(link.id, p.time)
        const wasConnected = s.connected
        s.connected = true
        if (!wasConnected) this.emit('linkRegained', undefined)
        // a link whose boot clock runs over 1 s ahead of the primary's (run on while its ATTITUDE stalls) is fresher: switch (back) to it
        const fresher = !this.behind(link, 'ATTITUDE') && (this.bootMs.get(`${link.id}:ATTITUDE`) ?? -Infinity) > (this.clockOf(this.conn) ?? Infinity) + 1000
        if (secondary && !fresher) break
        this.conn = link // failover: the primary went quiet (or lags), this link takes over (sending too)
        s.lastHeartbeat = p.time
        s.autopilot = m.autopilot
        s.mavType = m.type
        s.firmware = firmwareFromAutopilot(m.autopilot)
        s.vclass = classFromMavType(m.type, s.firmware)
        s.baseMode = m.base_mode
        s.systemStatus = m.system_status
        s.mavlinkVersion = p.version
        const armed = (m.base_mode & E.MAV_MODE_FLAG.SAFETY_ARMED) !== 0
        if (armed !== s.armed) {
          s.armed = armed
          if (armed) { s.flightStart = Date.now(); s.maxAlt = 0; s.maxSpeed = 0; s.maxDist = 0 }
          this.emit('armed', armed)
          if (!armed && this.wasArmed) this.emit('landed', undefined)
          this.wasArmed = armed
        }
        const newMode = modeName(s.firmware, s.vclass, m.custom_mode)
        if (m.custom_mode !== s.customMode || s.mode !== newMode) {
          const from = s.mode
          s.customMode = m.custom_mode
          s.mode = newMode
          if (from !== '—') this.emit('mode', { from, to: newMode })
        }
        this.emit('heartbeat', undefined)
        if (!this.initDone) this.initialize()
        break
      }
      case 'ATTITUDE':
        s.att.roll = m.roll; s.att.pitch = m.pitch; s.att.yaw = m.yaw
        s.att.rollspeed = m.rollspeed; s.att.pitchspeed = m.pitchspeed; s.att.yawspeed = m.yawspeed
        s.att.t = p.time
        break
      case 'GLOBAL_POSITION_INT': {
        const lat = m.lat / 1e7, lon = m.lon / 1e7
        s.pos.lat = lat; s.pos.lon = lon
        s.pos.alt = m.alt / 1000; s.pos.relAlt = m.relative_alt / 1000
        s.pos.vx = m.vx / 100; s.pos.vy = m.vy / 100; s.pos.vz = m.vz / 100
        if (m.hdg !== 65535) s.pos.hdg = m.hdg / 100
        s.pos.valid = !(m.lat === 0 && m.lon === 0)
        s.pos.t = p.time
        if (s.pos.valid) {
          if (Number.isFinite(this.lastTrail.lat)) {
            const d = distance(this.lastTrail, { lat, lon })
            if (d > 0.5 && d < 500) {
              s.odometer += d
              s.trail.push([lon, lat, s.pos.relAlt])
              if (s.trail.length > 20000) s.trail.splice(0, s.trail.length - 20000)
              this.lastTrail = { lat, lon }
            } else if (d >= 500) this.lastTrail = { lat, lon }
          } else { this.lastTrail = { lat, lon }; s.trail.push([lon, lat, s.pos.relAlt]) }
          if (s.armed) {
            s.maxAlt = Math.max(s.maxAlt, s.pos.relAlt)
            s.maxSpeed = Math.max(s.maxSpeed, Math.hypot(s.pos.vx, s.pos.vy))
            if (s.home) s.maxDist = Math.max(s.maxDist, distance(s.home, s.pos))
          }
        }
        break
      }
      case 'VFR_HUD':
        Object.assign(s.vfr, { airspeed: m.airspeed, groundspeed: m.groundspeed, heading: m.heading, throttle: m.throttle, alt: m.alt, climb: m.climb })
        break
      case 'GPS_RAW_INT': this.updateGps(s.gps, m); break
      case 'GPS2_RAW': s.gps2 = s.gps2 ?? emptyGps(); this.updateGps(s.gps2, m); break
      case 'GPS_RTK': case 'GPS2_RTK':
        s.rtk = { baseline: Math.hypot(m.baseline_a_mm, m.baseline_b_mm, m.baseline_c_mm) / 1000, accuracy: m.accuracy / 1000, iar: m.iar_num_hypotheses, health: m.rtk_health, rate: m.rtk_rate, nsats: m.nsats }
        break
      case 'SYS_STATUS': {
        Object.assign(s.sys, { load: m.load / 10, present: m.onboard_control_sensors_present, enabled: m.onboard_control_sensors_enabled, health: m.onboard_control_sensors_health, dropRate: m.drop_rate_comm / 100, errorsComm: m.errors_comm })
        const b = this.battery(0)
        if (m.voltage_battery !== 65535) b.voltage = m.voltage_battery / 1000
        b.current = m.current_battery === -1 ? -1 : m.current_battery / 100
        b.remaining = m.battery_remaining
        const bit = E.MAV_SYS_STATUS_SENSOR.MAV_SYS_STATUS_PREARM_CHECK
        if (m.onboard_control_sensors_present & bit) {
          const ok = (m.onboard_control_sensors_health & bit) !== 0
          if (ok && !s.prearm.ok) s.prearm.messages = []
          s.prearm.ok = ok
        }
        break
      }
      case 'BATTERY_STATUS': {
        const b = this.battery(m.id)
        const cells = [...m.voltages, ...(m.voltages_ext ?? [])].filter((v: number) => v !== 65535 && v !== 0 && v !== 65534).map((v: number) => v / 1000)
        if (cells.length > 1) { b.cells = cells; if (m.id !== 0 || !b.voltage) b.voltage = cells.reduce((a: number, c: number) => a + c, 0) }
        else if (cells.length === 1 && (m.id !== 0 || !b.voltage)) b.voltage = cells[0]
        if (m.id !== 0) { b.current = m.current_battery === -1 ? -1 : m.current_battery / 100; b.remaining = m.battery_remaining }
        b.consumed = m.current_consumed
        b.energy = m.energy_consumed === -1 ? 0 : (m.energy_consumed * 100) / 3600
        b.temperature = m.temperature === 32767 ? NaN : m.temperature / 100
        b.timeRemaining = m.time_remaining ?? 0
        b.chargeState = m.charge_state ?? 0
        b.type = m.type; b.function = m.battery_function
        break
      }
      case 'RC_CHANNELS': {
        // only channels the link delivers: the first `chancount` (max 18 in RC_CHANNELS), up to the first UINT16_MAX
        // ("unused"); anything beyond is absent (channels[n - 1] === undefined), never 0 or NaN. See rcCal.channelHasData.
        const ch: number[] = []
        for (let i = 1; i <= Math.min(m.chancount, RC_LIMITS.mavlink) && m[`chan${i}_raw`] !== 65535; i++) ch.push(m[`chan${i}_raw`])
        s.rc = { channels: ch, rssi: m.rssi, count: m.chancount, t: p.time }
        break
      }
      case 'SERVO_OUTPUT_RAW': {
        const base = m.port * 16
        for (let i = 1; i <= 16; i++) { const v = m[`servo${i}_raw`]; if (v !== undefined) s.servo[base + i - 1] = v }
        break
      }
      case 'EKF_STATUS_REPORT':
        Object.assign(s.ekf, { flags: m.flags, velVar: m.velocity_variance, posHVar: m.pos_horiz_variance, posVVar: m.pos_vert_variance, compassVar: m.compass_variance, terrainVar: m.terrain_alt_variance, airspeedVar: m.airspeed_variance ?? 0, t: p.time })
        break
      case 'ESTIMATOR_STATUS':
        Object.assign(s.ekf, { flags: m.flags, velVar: m.vel_ratio, posHVar: m.pos_horiz_ratio, posVVar: m.pos_vert_ratio, compassVar: m.mag_ratio, terrainVar: m.hagl_ratio, airspeedVar: m.tas_ratio, t: p.time })
        break
      case 'VIBRATION':
        s.vibe = { x: m.vibration_x, y: m.vibration_y, z: m.vibration_z, clip: [m.clipping_0, m.clipping_1, m.clipping_2] }
        break
      case 'WIND':
        s.wind = { dir: (m.direction + 360) % 360, speed: m.speed, vz: m.speed_z }
        break
      case 'WIND_COV':
        s.wind = { dir: ((Math.atan2(-m.wind_y, -m.wind_x) * 180) / Math.PI + 360) % 360, speed: Math.hypot(m.wind_x, m.wind_y), vz: m.wind_z }
        break
      case 'NAV_CONTROLLER_OUTPUT':
        s.nav = { navRoll: m.nav_roll, navPitch: m.nav_pitch, navBearing: m.nav_bearing, targetBearing: m.target_bearing, wpDist: m.wp_dist, altError: m.alt_error, aspdError: m.aspd_error, xtrackError: m.xtrack_error }
        break
      case 'MISSION_CURRENT':
        s.mission.current = m.seq
        if (m.total !== undefined && m.total !== 65535) s.mission.total = m.total
        s.mission.state = m.mission_state ?? 0
        break
      case 'MISSION_ITEM_REACHED': s.mission.reached = m.seq; break
      case 'HOME_POSITION':
        s.home = { lat: m.latitude / 1e7, lon: m.longitude / 1e7, alt: m.altitude / 1000 }
        break
      case 'TERRAIN_REPORT':
        s.terrain = { height: m.terrain_height, currentHeight: m.current_height, pending: m.pending, loaded: m.loaded }
        break
      case 'RANGEFINDER': s.rangefinder = { distance: m.distance, voltage: m.voltage }; break
      case 'DISTANCE_SENSOR':
        if (m.orientation === 25) s.rangefinder = { distance: m.current_distance / 100, voltage: NaN }
        break
      case 'OPTICAL_FLOW': s.flow = { quality: m.quality, flowX: m.flow_comp_m_x, flowY: m.flow_comp_m_y, distance: m.ground_distance }; break
      case 'SCALED_IMU': case 'RAW_IMU': case 'HIGHRES_IMU':
        if (p.name === 'RAW_IMU' && this.messages.get('SCALED_IMU')?.compid === this.compid) break
        if (p.name === 'HIGHRES_IMU') { // SI units → mG, mrad/s, mgauss like SCALED_IMU
          const a = 1000 / G
          Object.assign(s.imu, { xacc: m.xacc * a, yacc: m.yacc * a, zacc: m.zacc * a, xgyro: m.xgyro * 1000, ygyro: m.ygyro * 1000, zgyro: m.zgyro * 1000, xmag: m.xmag * 1000, ymag: m.ymag * 1000, zmag: m.zmag * 1000 })
        } else Object.assign(s.imu, { xacc: m.xacc, yacc: m.yacc, zacc: m.zacc, xgyro: m.xgyro, ygyro: m.ygyro, zgyro: m.zgyro, xmag: m.xmag, ymag: m.ymag, zmag: m.zmag })
        if (m.temperature !== undefined && m.temperature !== 0) s.imu.temp = p.name === 'HIGHRES_IMU' ? m.temperature : m.temperature / 100
        break
      case 'SCALED_PRESSURE':
        s.baro = { press: m.press_abs, temp: m.temperature / 100, diffPress: m.press_diff }
        break
      case 'HWSTATUS': s.hw.vcc = m.Vcc / 1000; s.hw.i2cerr = m.I2Cerr; break
      case 'MEMINFO': s.hw.freemem = m.freemem32 || m.freemem; break
      case 'POWER_STATUS': s.power = { vcc: m.Vcc / 1000, vservo: m.Vservo / 1000, flags: m.flags }; break
      case 'MCU_STATUS': s.hw.vcc = m.MCU_voltage / 1000; break
      case 'ESC_TELEMETRY_1_TO_4': case 'ESC_TELEMETRY_5_TO_8': case 'ESC_TELEMETRY_9_TO_12': {
        const base = p.name === 'ESC_TELEMETRY_1_TO_4' ? 0 : p.name === 'ESC_TELEMETRY_5_TO_8' ? 4 : 8
        for (let i = 0; i < 4; i++) s.esc[base + i] = { rpm: m.rpm[i], temp: m.temperature[i], voltage: m.voltage[i] / 100, current: m.current[i] / 100 }
        break
      }
      case 'MOUNT_STATUS': s.gimbal = { pitch: m.pointing_a / 100, roll: m.pointing_b / 100, yaw: m.pointing_c / 100 }; break
      case 'GIMBAL_DEVICE_ATTITUDE_STATUS': {
        const [w, x, y, z] = m.q
        s.gimbal = {
          roll: (Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y)) * 180) / Math.PI,
          pitch: (Math.asin(Math.max(-1, Math.min(1, 2 * (w * y - z * x)))) * 180) / Math.PI,
          yaw: (Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)) * 180) / Math.PI,
        }
        break
      }
      case 'CAMERA_CAPTURE_STATUS':
        s.camera = { recording: m.video_status === 1, imageCount: m.image_count ?? 0, interval: m.image_interval, recordingTime: m.recording_time_ms / 1000 }
        break
      case 'CAMERA_FEEDBACK':
        s.camera = { ...(s.camera ?? { recording: false, interval: 0, recordingTime: 0, imageCount: 0 }), imageCount: m.img_idx }
        break
      case 'RADIO_STATUS':
        s.link = { rssi: m.rssi, remrssi: m.remrssi, noise: m.noise, remnoise: m.remnoise, rxerrors: m.rxerrors, fixed: m.fixed, txbuf: m.txbuf }
        break
      case 'ADSB_VEHICLE':
        s.adsb[m.ICAO_address] = { icao: m.ICAO_address, callsign: m.callsign?.trim() || m.ICAO_address.toString(16).toUpperCase(), lat: m.lat / 1e7, lon: m.lon / 1e7, alt: m.altitude / 1000, heading: m.heading / 100, speed: m.hor_velocity / 100, vspeed: m.ver_velocity / 100, emitter: m.emitter_type, t: p.time, squawk: m.squawk }
        break
      case 'AUTOPILOT_VERSION': this.handleVersion(m); break
      case 'STATUSTEXT': this.handleStatusText(p, link); break
      case 'MAG_CAL_PROGRESS': {
        const e = { compass: m.compass_id, pct: m.completion_pct, status: m.cal_status, attempt: m.attempt, direction: { x: m.direction_x, y: m.direction_y, z: m.direction_z } }
        const i = s.magCal.findIndex((x) => x.compass === m.compass_id)
        if (i >= 0) s.magCal[i] = e
        else s.magCal.push(e)
        break
      }
      case 'COMMAND_LONG':
        if (m.command === E.MAV_CMD.ACCELCAL_VEHICLE_POS) {
          s.accelCalPos = m.param1
          this.emit('accelCalPos', m.param1)
        }
        break
    }
    this.touch()
  }

  private updateGps(g: GpsState, m: Record<string, any>) {
    g.fix = m.fix_type
    g.sats = m.satellites_visible === 255 ? 0 : m.satellites_visible
    g.hdop = m.eph === 65535 ? 99.99 : m.eph / 100
    g.vdop = m.epv === 65535 ? 99.99 : m.epv / 100
    g.lat = m.lat / 1e7; g.lon = m.lon / 1e7; g.alt = m.alt / 1000
    g.vel = m.vel === 65535 ? 0 : m.vel / 100
    g.cog = m.cog === 65535 ? 0 : m.cog / 100
    if (m.h_acc) g.hAcc = m.h_acc / 1000
    if (m.v_acc) g.vAcc = m.v_acc / 1000
    if (m.yaw) g.yaw = m.yaw / 100
  }

  battery(id: number): BatteryState {
    let b = this.state.battery.find((x) => x.id === id)
    if (!b) {
      b = { id, voltage: 0, current: -1, remaining: -1, consumed: 0, energy: 0, temperature: NaN, cells: [], timeRemaining: 0, chargeState: 0, type: 0, function: 0 }
      this.state.battery.push(b)
      this.state.battery.sort((a, c) => a.id - c.id)
    }
    return b
  }

  /** a link was removed: drop what was kept about it */
  forgetLink(link: Connection) {
    this.hbAt.delete(link.id)
    for (const m of [this.bootMs, this.bootAt, this.linkBoot]) for (const k of m.keys()) if (k.startsWith(`${link.id}:`)) m.delete(k)
    for (const [k, s] of this.lastStamp) if (s.link === link.id) this.lastStamp.delete(k)
  }

  /** the link has not caught up with the latest reboot yet, judged by this message's clock; for an unclocked message
   *  (GPS_RAW_INT) by the link's most recent clock, as one link delivers in order */
  private behind(link: Connection, name: string) {
    let b = this.linkBoot.get(`${link.id}:${name}`)
    if (b === undefined) for (const [k, e] of this.linkBoot) if (k.startsWith(`${link.id}:`)) b = Math.max(b ?? -Infinity, e)
    return (b ?? this.bootEpoch) < this.bootEpoch
  }

  /** the vehicle's time since boot (ms) as seen on this link now: its last autopilot ATTITUDE stamp, run on by the time since
   *  it arrived (a stalled stream can't drag it back); undefined without ATTITUDE on this link or before it caught up with a reboot */
  clockOf(link: Connection) {
    const k = `${link.id}:ATTITUDE`, t = this.bootMs.get(k), at = this.bootAt.get(k)
    return t === undefined || at === undefined || this.behind(link, 'ATTITUDE') ? undefined : t + Date.now() - at
  }
  /** the link has delivered ATTITUDE of the current boot stamped `t` or later: what it reports from now on was sent after t */
  caughtUp(link: Connection, t: number) { return !this.behind(link, 'ATTITUDE') && (this.bootMs.get(`${link.id}:ATTITUDE`) ?? -Infinity) >= t }

  private handleStatusText(p: MavPacket, link: Connection) {
    const m = p.msg
    let text: string = m.text
    if (m.id) {
      // chunked statustext (MAVLink 2): concatenate until a chunk shorter than 50 chars
      const id = `${link.id}:${m.id}`
      const c = this.stText.get(id) ?? { parts: [], sev: m.severity, t: p.time }
      c.parts[m.chunk_seq] = text
      this.stText.set(id, c)
      if (text.length >= 50) return
      text = c.parts.join('')
      this.stText.delete(id)
    }
    // redundant links deliver each text once per link (up to a few seconds apart): show it once, but keep real repeats
    const key = `${p.compid}:${m.severity}:${text}`
    this.texts = this.texts.filter((x) => p.time - x.t <= HB_TIMEOUT)
    const copy = this.texts.find((x) => x.key === key && !x.links.has(link.id))
    if (copy) { copy.links.add(link.id); return }
    this.texts.push({ key, links: new Set([link.id]), t: p.time })
    const st: StatusText = { time: p.time, severity: m.severity, text, sysid: p.sysid, compid: p.compid }
    const s = this.state
    s.statustext.push(st)
    if (s.statustext.length > 500) s.statustext.splice(0, s.statustext.length - 500)
    if (/^(PreArm|Arm|Preflight Fail|Arming denied)\s*[:!]/i.test(text)) {
      const msg = text.replace(/^(PreArm|Preflight Fail|Prearm):\s*/i, '')
      s.prearm.messages = [msg, ...s.prearm.messages.filter((x) => x !== msg)].slice(0, 12)
      if (/^(PreArm|Preflight Fail)/i.test(text)) s.prearm.ok = false
    }
    this.emit('statustext', st)
  }

  private handleVersion(m: Record<string, any>) {
    const sw = m.flight_sw_version >>> 0
    const typeByte = sw & 0xff
    const releaseType = typeByte === 255 ? 'official' : typeByte >= 192 ? 'rc' : typeByte >= 128 ? 'beta' : typeByte >= 64 ? 'alpha' : 'dev'
    const ver = `${(sw >>> 24) & 0xff}.${(sw >>> 16) & 0xff}.${(sw >>> 8) & 0xff}`
    const asHash = (arr: number[]) => {
      const printable = arr.every((b) => b === 0 || /[0-9a-fA-F]/.test(String.fromCharCode(b)))
      if (printable && arr.some((b) => b)) return String.fromCharCode(...arr.filter((b) => b))
      return [...arr].reverse().map((b) => b.toString(16).padStart(2, '0')).join('')
    }
    this.state.version = {
      capabilities: Number(m.capabilities),
      flightSwVersion: sw,
      middlewareSwVersion: m.middleware_sw_version,
      osSwVersion: m.os_sw_version,
      boardVersion: m.board_version,
      vendorId: m.vendor_id,
      productId: m.product_id,
      uid: m.uid,
      uid2: (m.uid2 ?? []).map((b: number) => b.toString(16).padStart(2, '0')).join(''),
      flightCustomVersion: asHash(m.flight_custom_version),
      middlewareCustomVersion: asHash(m.middleware_custom_version),
      osCustomVersion: asHash(m.os_custom_version),
      versionString: `${ver}${releaseType === 'official' ? '' : '-' + releaseType}`,
      releaseType,
    }
    if (this.params) this.params.bytewise = (Number(m.capabilities) & E.MAV_PROTOCOL_CAPABILITY.PARAM_ENCODE_BYTEWISE) !== 0
  }

  // ---- convenience getters used by UI / AI
  get sensorsUnhealthy(): string[] {
    const s = this.state.sys
    const bad = s.present & s.enabled & ~s.health
    return registry.bitmaskNames('MAV_SYS_STATUS_SENSOR', bad >>> 0).map((n) => n.replace(/^_/, '').replace('MAV_SYS_STATUS_', ''))
  }
}
