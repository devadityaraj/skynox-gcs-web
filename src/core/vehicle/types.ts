export type FirmwareFamily = 'ardupilot' | 'px4' | 'betaflight' | 'inav' | 'emuflight' | 'rotorflight' | 'generic' | 'unknown'
export type VehicleClass = 'copter' | 'heli' | 'plane' | 'vtol' | 'rover' | 'boat' | 'sub' | 'tracker' | 'blimp' | 'fpv' | 'generic'

export interface BatteryState {
  id: number
  voltage: number // V
  current: number // A (-1 unknown)
  remaining: number // % (-1 unknown)
  consumed: number // mAh
  energy: number // Wh consumed
  temperature: number // °C (NaN unknown)
  cells: number[] // V per cell
  timeRemaining: number // s (0 unknown)
  chargeState: number
  type: number
  function: number
}

export interface GpsState {
  fix: number // GPS_FIX_TYPE
  sats: number
  hdop: number
  vdop: number
  lat: number
  lon: number
  alt: number
  vel: number // m/s
  cog: number // deg
  hAcc: number // m
  vAcc: number // m
  yaw?: number
}

export interface StatusText { time: number; severity: number; text: string; sysid: number; compid: number }

export interface AutopilotVersionInfo {
  capabilities: number
  flightSwVersion: number
  middlewareSwVersion: number
  osSwVersion: number
  boardVersion: number
  vendorId: number
  productId: number
  uid: number
  uid2: string // hex
  flightCustomVersion: string // git hash
  middlewareCustomVersion: string
  osCustomVersion: string
  versionString: string // e.g. 4.6.0-dev
  releaseType: string
}

export interface AdsbTraffic { icao: number; callsign: string; lat: number; lon: number; alt: number; heading: number; speed: number; vspeed: number; emitter: number; t: number; squawk: number }

export interface VehicleState {
  id: number // = sysid
  sysid: number
  compid: number
  linkId: string
  connected: boolean
  lastHeartbeat: number
  autopilot: number
  mavType: number
  firmware: FirmwareFamily
  vclass: VehicleClass
  armed: boolean
  baseMode: number
  customMode: number
  mode: string
  systemStatus: number
  mavlinkVersion: number
  flightStart: number | null
  flightTime: number // s total for this session
  att: { roll: number; pitch: number; yaw: number; rollspeed: number; pitchspeed: number; yawspeed: number; t: number }
  pos: { lat: number; lon: number; alt: number; relAlt: number; vx: number; vy: number; vz: number; hdg: number; valid: boolean; t: number }
  vfr: { airspeed: number; groundspeed: number; heading: number; throttle: number; alt: number; climb: number }
  gps: GpsState
  gps2: GpsState | null
  rtk: { baseline: number; accuracy: number; iar: number; health: number; rate: number; nsats: number } | null
  battery: BatteryState[]
  sys: { load: number; present: number; enabled: number; health: number; dropRate: number; errorsComm: number }
  power: { vcc: number; vservo: number; flags: number }
  rc: { channels: number[]; rssi: number; count: number; t: number }
  servo: number[]
  ekf: { flags: number; velVar: number; posHVar: number; posVVar: number; compassVar: number; terrainVar: number; airspeedVar: number; t: number }
  vibe: { x: number; y: number; z: number; clip: [number, number, number] }
  wind: { dir: number; speed: number; vz: number }
  nav: { navRoll: number; navPitch: number; navBearing: number; targetBearing: number; wpDist: number; altError: number; aspdError: number; xtrackError: number }
  mission: { current: number; total: number; reached: number; state: number }
  home: { lat: number; lon: number; alt: number } | null
  terrain: { height: number; currentHeight: number; pending: number; loaded: number } | null
  rangefinder: { distance: number; voltage: number } | null
  flow: { quality: number; flowX: number; flowY: number; distance: number } | null
  /** acc in mG, gyro in mrad/s, mag in mgauss (SCALED_IMU units; HIGHRES_IMU is converted), temp in °C */
  imu: { temp: number; xacc: number; yacc: number; zacc: number; xgyro: number; ygyro: number; zgyro: number; xmag: number; ymag: number; zmag: number }
  baro: { press: number; temp: number; diffPress: number }
  hw: { freemem: number; vcc: number; i2cerr: number; loopRate: number; cpuLoad: number }
  esc: { rpm: number; temp: number; voltage: number; current: number }[]
  gimbal: { roll: number; pitch: number; yaw: number } | null
  camera: { recording: boolean; imageCount: number; interval: number; recordingTime: number } | null
  link: { rssi: number; remrssi: number; noise: number; remnoise: number; rxerrors: number; fixed: number; txbuf: number } | null
  prearm: { ok: boolean; messages: string[] }
  statustext: StatusText[]
  version: AutopilotVersionInfo | null
  odometer: number // m
  maxAlt: number
  maxSpeed: number
  maxDist: number
  trail: [number, number, number][] // lon, lat, alt
  adsb: Record<number, AdsbTraffic>
  magCal: { compass: number; pct: number; status: number; attempt: number; direction: { x: number; y: number; z: number } }[]
  accelCalPos: number // ACCELCAL_VEHICLE_POS requested by vehicle, 0 = none
}

export const emptyGps = (): GpsState => ({ fix: 0, sats: 0, hdop: 99.99, vdop: 99.99, lat: NaN, lon: NaN, alt: NaN, vel: 0, cog: 0, hAcc: NaN, vAcc: NaN })

export function createVehicleState(sysid: number, compid: number, linkId: string): VehicleState {
  return {
    id: sysid, sysid, compid, linkId, connected: true, lastHeartbeat: 0,
    autopilot: 0, mavType: 0, firmware: 'unknown', vclass: 'generic',
    armed: false, baseMode: 0, customMode: 0, mode: '—', systemStatus: 0, mavlinkVersion: 0,
    flightStart: null, flightTime: 0,
    att: { roll: 0, pitch: 0, yaw: 0, rollspeed: 0, pitchspeed: 0, yawspeed: 0, t: 0 },
    pos: { lat: NaN, lon: NaN, alt: NaN, relAlt: NaN, vx: 0, vy: 0, vz: 0, hdg: 0, valid: false, t: 0 },
    vfr: { airspeed: 0, groundspeed: 0, heading: 0, throttle: 0, alt: 0, climb: 0 },
    gps: emptyGps(), gps2: null, rtk: null,
    battery: [],
    sys: { load: 0, present: 0, enabled: 0, health: 0, dropRate: 0, errorsComm: 0 },
    power: { vcc: NaN, vservo: NaN, flags: 0 },
    rc: { channels: [], rssi: 0, count: 0, t: 0 },
    servo: [],
    ekf: { flags: 0, velVar: 0, posHVar: 0, posVVar: 0, compassVar: 0, terrainVar: 0, airspeedVar: 0, t: 0 },
    vibe: { x: 0, y: 0, z: 0, clip: [0, 0, 0] },
    wind: { dir: 0, speed: 0, vz: 0 },
    nav: { navRoll: 0, navPitch: 0, navBearing: 0, targetBearing: 0, wpDist: 0, altError: 0, aspdError: 0, xtrackError: 0 },
    mission: { current: 0, total: 0, reached: -1, state: 0 },
    home: null, terrain: null, rangefinder: null, flow: null,
    imu: { temp: NaN, xacc: 0, yacc: 0, zacc: 0, xgyro: 0, ygyro: 0, zgyro: 0, xmag: 0, ymag: 0, zmag: 0 },
    baro: { press: NaN, temp: NaN, diffPress: NaN },
    hw: { freemem: NaN, vcc: NaN, i2cerr: 0, loopRate: NaN, cpuLoad: NaN },
    esc: [], gimbal: null, camera: null, link: null,
    prearm: { ok: false, messages: [] },
    statustext: [], version: null,
    odometer: 0, maxAlt: 0, maxSpeed: 0, maxDist: 0,
    trail: [], adsb: {}, magCal: [], accelCalPos: 0,
  }
}
