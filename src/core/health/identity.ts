// FC Identity & Health Report (spec 12.1) and Authenticity Confidence (spec 12.2).
// The authenticity result is evidence-based confidence — never an absolute "genuine/fake" verdict.
import type { Vehicle } from '../vehicle/Vehicle'
import { registry } from '../mavlink'
import { decodeDevId, EXPECTED_SENSORS, CLONE_PATTERNS, type DevId } from './devid'
import { runParamDoctor, type DoctorIssue } from './paramDoctor'
import { lookupUsb } from '../data/usbIds'

export interface BoardRef { platform: string; boardId: number; manufacturer?: string; brand?: string; usbIds: string[]; bootloader: string[] }
export interface UsbInfo { vid?: string; pid?: string; manufacturer?: string; serial?: string; product?: string; path?: string }
export interface SeenUid { uid: string; serial?: string; board?: string; time: number }
export interface BehaviorSample { gyroNoise: number; accelMag: number; baroPress: number; imuTemp: number; clockPpm: number; loadMax: number; samples: number }

export interface IdentityContext { usb?: UsbInfo; boards?: BoardRef[]; seenUids?: SeenUid[]; latestVersion?: string; officialGit?: string; behavior?: BehaviorSample; banner?: string[]; bootloaderSeen?: string; vendorCheck?: { ok: boolean; detail: string } }

export type CheckStatus = 'pass' | 'warn' | 'fail' | 'unknown'
export interface AuthCheck { id: number; name: string; status: CheckStatus; detail: string; weight: number }
export interface HealthIssue { severity: 'critical' | 'warning' | 'info'; area: string; text: string; action: string }

export interface IdentityReport {
  time: number
  board: { name: string; manufacturer: string; boardId?: number; hwRev?: string; bootloader?: string; mcu?: string; usb?: UsbInfo; usbName?: string }
  ids: { uid: string; uid2: string; serial?: string; bannerUid?: string }
  firmware: { family: string; vehicle: string; mavType: string; version: string; git: string; build: string; releaseType: string; behind?: string; capabilities: string[] }
  sensors: { kind: string; instance: number; device: DevId | null; healthy?: boolean; calibrated?: boolean }[]
  sensorFlags: { name: string; present: boolean; enabled: boolean; healthy: boolean }[]
  resources: { cpuLoad: number; freeMem: number; loopRate?: number; logging?: boolean; sdOk?: boolean }
  power: { vcc: number; vservo: number; flags: string[]; battery?: string }
  peripherals: { serial: { port: number; protocol: string; baud?: number }[]; can: string[]; i2c: string[] }
  params: { count: number; modified: number; warnings: number }
  health: { score: number; sub: Record<'Sensors' | 'Power' | 'Link' | 'Configuration' | 'Firmware' | 'Storage', number>; issues: HealthIssue[] }
  authenticity: { confidence: 'High' | 'Medium' | 'Low' | 'Unknown'; score: number; summary: string; checks: AuthCheck[] }
  doctor: DoctorIssue[]
}

const SERIAL_PROTOCOLS: Record<number, string> = { [-1]: 'None', 1: 'MAVLink1', 2: 'MAVLink2', 3: 'FrSky D', 4: 'FrSky SPort', 5: 'GPS', 7: 'Alexmos gimbal', 8: 'SToRM32 gimbal', 9: 'Rangefinder', 10: 'FrSky SPort passthrough', 11: 'Lidar360', 13: 'Beacon', 14: 'Volz servo', 15: 'SBus servo', 16: 'ESC telemetry', 17: 'Devo telemetry', 18: 'Optical flow', 19: 'RobotisServo', 20: 'NMEA output', 21: 'WindVane', 22: 'SLCAN', 23: 'RC input', 24: 'MegaSquirt EFI', 25: 'LTM', 26: 'RunCam', 27: 'HottTelem', 28: 'Scripting', 29: 'Crossfire VTX', 30: 'Generator', 31: 'Winch', 32: 'MSP', 33: 'DJI FPV', 34: 'AirSpeed', 35: 'ADSB', 36: 'AHRS', 37: 'SmartAudio', 38: 'FETtecOneWire', 39: 'Torqeedo', 40: 'AIS', 41: 'CoDevESC', 42: 'DisplayPort', 43: 'MAVLink High Latency', 44: 'IRC Tramp', 45: 'DDS XRCE', 46: 'IMUDATA', 48: 'PPP', 49: 'i-BUS telemetry', 50: 'IOMCU' }

export function versionCompare(a: string, b: string) {
  const pa = a.split(/[.-]/).map((x) => parseInt(x, 10) || 0), pb = b.split(/[.-]/).map((x) => parseInt(x, 10) || 0)
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0)
  return 0
}

export function buildIdentityReport(v: Vehicle, ctx: IdentityContext = {}): IdentityReport {
  const s = v.state
  const ver = s.version
  const p = v.params
  const boardId = ver?.boardVersion ? ver.boardVersion >>> 16 : undefined
  const fromBoardId = ctx.boards?.find((b) => b.boardId === boardId)
  const usbKey = ctx.usb?.vid ? `0x${ctx.usb.vid.toLowerCase()}/0x${(ctx.usb.pid ?? '').toLowerCase()}` : undefined
  const fromUsb = usbKey ? ctx.boards?.find((b) => b.usbIds.some((u) => u.toLowerCase() === usbKey)) : undefined
  const usbDb = lookupUsb(ctx.usb?.vid, ctx.usb?.pid)
  const banner = ctx.banner ?? s.statustext.slice(0, 40).map((m) => m.text)
  const bannerBoard = banner.map((l) => l.match(/^([A-Za-z0-9_-]+) ([0-9A-F]{8} [0-9A-F]{8} [0-9A-F]{8})$/)).find(Boolean)
  const mcu = banner.map((l) => l.match(/\b(STM32[A-Z0-9]+|AT32F[0-9A-Z]+|ESP32[A-Z0-9-]*)\b/i)?.[1]).find(Boolean)
  const boardName = fromBoardId?.platform ?? bannerBoard?.[1] ?? fromUsb?.platform ?? usbDb?.name ?? (s.firmware === 'ardupilot' && s.mavType ? 'ArduPilot board' : 'Unknown board')
  const manufacturer = fromBoardId?.manufacturer ?? fromUsb?.manufacturer ?? usbDb?.vendor ?? ctx.usb?.manufacturer ?? 'Unknown'
  const git = ver?.flightCustomVersion ?? ''
  const fwFamily = s.firmware === 'ardupilot' ? 'ArduPilot' : s.firmware === 'px4' ? 'PX4' : s.firmware
  const vehicleName = s.firmware === 'ardupilot' ? ({ copter: 'ArduCopter', heli: 'ArduCopter Heli', plane: 'ArduPlane', vtol: 'ArduPlane (QuadPlane)', rover: 'ArduRover', boat: 'ArduRover (boat)', sub: 'ArduSub', tracker: 'AntennaTracker', blimp: 'Blimp' } as Record<string, string>)[s.vclass] ?? 'ArduPilot' : fwFamily
  const official = ctx.officialGit ? !!git && ctx.officialGit.startsWith(git) : undefined
  const build = !git ? 'unknown' : official === true ? 'official' : official === false ? 'custom / unofficial build' : ver?.releaseType === 'official' ? 'official release type' : `${ver?.releaseType ?? 'dev'} build`
  const behind = ctx.latestVersion && ver ? (versionCompare(ctx.latestVersion, ver.versionString) > 0 ? `newer release available: ${ctx.latestVersion}` : 'up to date') : undefined

  // sensors from device-ID parameters
  const sensors: IdentityReport['sensors'] = []
  for (let i = 1; i <= 3; i++) {
    const sfx = i === 1 ? '' : String(i)
    const acc = p.get(`INS_ACC${sfx}_ID`) ?? (i === 1 ? p.get('INS_ACC_ID') : undefined)
    const gyr = p.get(`INS_GYR${sfx}_ID`) ?? (i === 1 ? p.get('INS_GYR_ID') : undefined)
    if (acc) sensors.push({ kind: 'Accelerometer', instance: i, device: decodeDevId(acc, 'imu'), calibrated: p.get(`INS_ACC${sfx}OFFS_X`) !== 0 || p.get(`INS_ACC${sfx}SCAL_X`) !== 1 })
    if (gyr) sensors.push({ kind: 'Gyroscope', instance: i, device: decodeDevId(gyr, 'imu') })
    const mag = p.get(i === 1 ? 'COMPASS_DEV_ID' : `COMPASS_DEV_ID${i}`)
    if (mag) sensors.push({ kind: 'Compass', instance: i, device: decodeDevId(mag, 'mag'), calibrated: p.get(i === 1 ? 'COMPASS_OFS_X' : `COMPASS_OFS${i}_X`) !== 0 })
    const baro = p.get(`BARO${i}_DEVID`)
    if (baro) sensors.push({ kind: 'Barometer', instance: i, device: decodeDevId(baro, 'baro') })
  }
  const bits = registry.enums.get('MAV_SYS_STATUS_SENSOR')?.entries ?? []
  const sensorFlags = bits.filter((b) => b.value > 0 && b.value < 0x80000000 && (s.sys.present & b.value)).map((b) => ({
    name: b.name.replace('MAV_SYS_STATUS_SENSOR_', '').replace('MAV_SYS_STATUS_', '').replace(/_/g, ' ').toLowerCase(),
    present: true, enabled: (s.sys.enabled & b.value) !== 0, healthy: (s.sys.health & b.value) !== 0,
  }))
  const gpsType = p.get('GPS1_TYPE') ?? p.get('GPS_TYPE')
  if (gpsType) sensors.push({ kind: 'GPS', instance: 1, device: null, healthy: s.gps.fix >= 2 })
  if (p.get('ARSPD_TYPE')) sensors.push({ kind: 'Airspeed', instance: 1, device: null, healthy: (s.sys.health & 16) !== 0 })
  if (p.get('RNGFND1_TYPE')) sensors.push({ kind: 'Rangefinder', instance: 1, device: null, healthy: !!s.rangefinder })
  if (p.get('FLOW_TYPE')) sensors.push({ kind: 'Optical flow', instance: 1, device: null, healthy: !!s.flow })

  const serial: IdentityReport['peripherals']['serial'] = []
  for (let i = 0; i <= 9; i++) {
    const pr = p.get(`SERIAL${i}_PROTOCOL`)
    if (pr === undefined) continue
    serial.push({ port: i, protocol: SERIAL_PROTOCOLS[pr] ?? `protocol ${pr}`, baud: p.get(`SERIAL${i}_BAUD`) })
  }
  const can: string[] = []
  for (let i = 1; i <= 2; i++) { const d = p.get(`CAN_P${i}_DRIVER`); if (d) can.push(`CAN${i}: driver ${d}, ${(p.get(`CAN_P${i}_BITRATE`) ?? 1000000) / 1000} kbit/s, protocol ${p.get(`CAN_D${d}_PROTOCOL`) ?? '?'}`) }
  for (const r of v.messages.keys()) if (r === 'UAVCAN_NODE_STATUS' || r === 'UAVCAN_NODE_INFO') can.push('DroneCAN node status reported over MAVLink')
  const i2c = sensors.filter((x) => x.device?.bus === 'I2C').map((x) => `${x.kind} ${x.device!.name} @ bus ${x.device!.busNum} addr 0x${x.device!.address.toString(16)}`)

  const doctor = runParamDoctor(v)
  let modified = 0
  for (const [k, val] of p.initial) if (p.get(k) !== val) modified++

  // ---------------- health score ----------------
  const issues: HealthIssue[] = []
  const bad = v.sensorsUnhealthy
  let sensorsScore = 100 - bad.length * 25
  for (const b of bad) issues.push({ severity: 'critical', area: 'Sensors', text: `${b.toLowerCase().replace(/_/g, ' ')} reported unhealthy`, action: 'Check wiring and calibration; review pre-arm messages.' })
  const uncal = sensors.filter((x) => x.calibrated === false)
  sensorsScore -= uncal.length * 15
  for (const u of uncal) issues.push({ severity: 'warning', area: 'Sensors', text: `${u.kind} ${u.instance} not calibrated`, action: `Run ${u.kind.toLowerCase()} calibration.` })
  const vib = Math.max(s.vibe.x, s.vibe.y, s.vibe.z)
  if (vib > 30) { sensorsScore -= vib > 60 ? 30 : 15; issues.push({ severity: vib > 60 ? 'critical' : 'warning', area: 'Sensors', text: `Vibration ${vib.toFixed(0)} m/s²`, action: 'Balance props and soft-mount the flight controller.' }) }
  let powerScore = 100
  const vcc = Number.isFinite(s.power.vcc) ? s.power.vcc : s.hw.vcc
  if (Number.isFinite(vcc) && (vcc < 4.7 || vcc > 5.4)) { powerScore -= 40; issues.push({ severity: 'warning', area: 'Power', text: `Board voltage ${vcc.toFixed(2)} V out of range`, action: 'Check the power module / BEC.' }) }
  const pflags = registry.bitmaskNames('MAV_POWER_STATUS', s.power.flags)
  if (pflags.includes('CHANGED')) { powerScore -= 20; issues.push({ severity: 'warning', area: 'Power', text: 'Power source changed since boot (possible brownout)', action: 'Check power connectors.' }) }
  if (pflags.includes('PERIPH_OVERCURRENT') || pflags.includes('PERIPH_HIPOWER_OVERCURRENT')) { powerScore -= 40; issues.push({ severity: 'critical', area: 'Power', text: 'Peripheral over-current', action: 'Disconnect peripherals and check for shorts.' }) }
  const b0 = s.battery[0]
  if (b0 && b0.remaining >= 0 && b0.remaining < 30) { powerScore -= 20; issues.push({ severity: 'warning', area: 'Power', text: `Battery at ${b0.remaining}%`, action: 'Charge or replace the battery before flight.' }) }
  const loss = v.conn.stats.lossPct
  let linkScore = Math.max(0, 100 - loss * 4)
  if (!s.connected) { linkScore = 0; issues.push({ severity: 'critical', area: 'Link', text: 'No heartbeat', action: 'Check telemetry link.' }) }
  else if (loss > 5) issues.push({ severity: loss > 20 ? 'critical' : 'warning', area: 'Link', text: `Packet loss ${loss.toFixed(1)}%`, action: 'Check antennas, range and radio settings.' })
  const crit = doctor.filter((d) => d.severity === 'critical').length, warn = doctor.filter((d) => d.severity === 'warning').length
  const configScore = Math.max(0, 100 - crit * 25 - warn * 8)
  for (const d of doctor.slice(0, 6)) issues.push({ severity: d.severity, area: 'Configuration', text: d.title, action: d.fixLabel ?? 'Review in Parameter Doctor.' })
  let fwScore = ver ? 100 : 50
  if (behind?.startsWith('newer')) { fwScore -= 15; issues.push({ severity: 'info', area: 'Firmware', text: behind, action: 'Update from the Firmware tab after backing up parameters.' }) }
  if (official === false) { fwScore -= 20; issues.push({ severity: 'info', area: 'Firmware', text: 'Firmware git hash does not match the official release', action: 'Use an official build unless you intentionally run custom firmware.' }) }
  if (ver?.releaseType && ver.releaseType !== 'official') fwScore -= 10
  const logBit = 16777216
  const logging = (s.sys.present & logBit) ? (s.sys.health & logBit) !== 0 : undefined
  let storageScore = logging === false ? 30 : 100
  if (logging === false) issues.push({ severity: 'warning', area: 'Storage', text: 'Logging subsystem unhealthy (SD card missing, full or slow)', action: 'Insert/reformat the SD card (FAT32).' })
  if (p.getAlias('logBitmask') === 0) storageScore -= 30
  const sub = { Sensors: clamp(sensorsScore), Power: clamp(powerScore), Link: clamp(linkScore), Configuration: clamp(configScore), Firmware: clamp(fwScore), Storage: clamp(storageScore) }
  const score = Math.round(sub.Sensors * 0.3 + sub.Power * 0.15 + sub.Link * 0.15 + sub.Configuration * 0.2 + sub.Firmware * 0.1 + sub.Storage * 0.1)

  const authenticity = authenticityChecks(v, ctx, { boardName, boardId, fromBoardId, fromUsb, sensors, mcu, git, official, bannerUid: bannerBoard?.[2] })

  return {
    time: Date.now(),
    board: { name: boardName, manufacturer, boardId, hwRev: ver?.boardVersion ? String(ver.boardVersion & 0xffff) : undefined, bootloader: ctx.bootloaderSeen ?? fromBoardId?.bootloader?.[0], mcu, usb: ctx.usb, usbName: usbDb?.name },
    ids: { uid: ver?.uid ? ver.uid.toString(16) : '', uid2: ver?.uid2 ?? '', serial: ctx.usb?.serial, bannerUid: bannerBoard?.[2] },
    firmware: { family: fwFamily, vehicle: vehicleName, mavType: registry.enumName('MAV_TYPE', s.mavType), version: ver?.versionString ?? 'unknown', git: git || 'unknown', build, releaseType: ver?.releaseType ?? 'unknown', behind, capabilities: registry.bitmaskNames('MAV_PROTOCOL_CAPABILITY', ver?.capabilities ?? 0) },
    sensors, sensorFlags,
    resources: { cpuLoad: s.sys.load, freeMem: s.hw.freemem, loopRate: p.get('SCHED_LOOP_RATE'), logging, sdOk: logging },
    power: { vcc, vservo: s.power.vservo, flags: pflags, battery: b0 ? `${b0.voltage.toFixed(2)} V${b0.remaining >= 0 ? `, ${b0.remaining}%` : ''}` : undefined },
    peripherals: { serial, can, i2c },
    params: { count: p.count, modified, warnings: doctor.length },
    health: { score, sub, issues },
    authenticity,
    doctor,
  }
}
const clamp = (x: number) => Math.max(0, Math.min(100, Math.round(x)))

function authenticityChecks(v: Vehicle, ctx: IdentityContext, d: { boardName: string; boardId?: number; fromBoardId?: BoardRef; fromUsb?: BoardRef; sensors: IdentityReport['sensors']; mcu?: string; git: string; official?: boolean; bannerUid?: string }): IdentityReport['authenticity'] {
  const checks: AuthCheck[] = []
  const usb = ctx.usb
  const usbStr = usb?.vid ? `${usb.vid}:${usb.pid}` : undefined
  const ver = v.state.version
  // 1 USB identity
  if (!usb?.vid) checks.push({ id: 1, name: 'USB identity match', status: 'unknown', detail: 'Not connected over USB (no VID/PID available).', weight: 1 })
  else {
    const known = lookupUsb(usb.vid, usb.pid)
    const fwVid = ver?.vendorId ? ver.vendorId.toString(16).padStart(4, '0') : undefined
    const mismatch = fwVid && fwVid !== '0000' && fwVid !== usb.vid.toLowerCase()
    if (mismatch) checks.push({ id: 1, name: 'USB identity match', status: 'fail', detail: `USB VID ${usb.vid} differs from the VID the firmware reports (${fwVid}).`, weight: 1.5 })
    else if (known) checks.push({ id: 1, name: 'USB identity match', status: 'pass', detail: `${usbStr} is a known ${known.vendor} identifier (${known.name}).`, weight: 1 })
    else checks.push({ id: 1, name: 'USB identity match', status: 'warn', detail: `${usbStr} is not in the bundled database of known boards.`, weight: 1 })
  }
  // 2 board id vs claimed model
  if (d.boardId === undefined || !ctx.boards?.length) checks.push({ id: 2, name: 'Board ID vs claimed model', status: 'unknown', detail: d.boardId === undefined ? 'Firmware did not report a board ID.' : 'Board catalogue unavailable offline.', weight: 1.5 })
  else if (!d.fromBoardId) checks.push({ id: 2, name: 'Board ID vs claimed model', status: 'warn', detail: `Board ID ${d.boardId} is not listed in the official ArduPilot board catalogue.`, weight: 1.5 })
  else if (usb?.vid && d.fromBoardId.usbIds.length && !d.fromBoardId.usbIds.some((u) => u.toLowerCase() === `0x${usb.vid!.toLowerCase()}/0x${usb.pid!.toLowerCase()}`) && usb.vid.toLowerCase() !== '1209')
    checks.push({ id: 2, name: 'Board ID vs claimed model', status: 'warn', detail: `Board ID ${d.boardId} (${d.fromBoardId.platform}) normally enumerates as ${d.fromBoardId.usbIds.join(', ')}, but this board shows ${usbStr}.`, weight: 1.5 })
  else checks.push({ id: 2, name: 'Board ID vs claimed model', status: 'pass', detail: `Board ID ${d.boardId} = ${d.fromBoardId.platform} (${d.fromBoardId.manufacturer ?? 'unknown vendor'}).`, weight: 1.5 })
  // 3 MCU
  const expect = EXPECTED_SENSORS[d.boardName] ?? EXPECTED_SENSORS[d.fromBoardId?.platform ?? '']
  if (!d.mcu) checks.push({ id: 3, name: 'MCU identification', status: 'unknown', detail: 'MCU type was not reported by the firmware banner. (Detected precisely during flashing via the bootloader.)', weight: 1 })
  else if (expect?.mcu && !d.mcu.toUpperCase().startsWith(expect.mcu.slice(0, 9))) checks.push({ id: 3, name: 'MCU identification', status: 'fail', detail: `Reported MCU ${d.mcu}, but ${d.boardName} normally uses ${expect.mcu}.`, weight: 2 })
  else checks.push({ id: 3, name: 'MCU identification', status: expect ? 'pass' : 'unknown', detail: `MCU ${d.mcu}${expect ? ' matches the expected family' : ''}.`, weight: 1 })
  // 4 sensor signature
  const imus = d.sensors.filter((x) => x.kind === 'Accelerometer' || x.kind === 'Gyroscope').map((x) => x.device?.name).filter(Boolean) as string[]
  if (!imus.length) checks.push({ id: 4, name: 'Sensor signature check', status: 'unknown', detail: 'No sensor device IDs available (parameters not loaded or firmware does not expose them).', weight: 2 })
  else if (!expect) checks.push({ id: 4, name: 'Sensor signature check', status: 'unknown', detail: `Sensors: ${[...new Set(imus)].join(', ')}. No reference signature for ${d.boardName}.`, weight: 2 })
  else {
    const unexpected = [...new Set(imus)].filter((n) => !expect.imu.some((e) => n.includes(e)) && !n.startsWith('devtype') && n !== 'SITL')
    const baros = d.sensors.filter((x) => x.kind === 'Barometer').map((x) => x.device?.name ?? '')
    const badBaro = baros.filter((n) => n && !expect.baro.some((e) => n.includes(e)) && !n.startsWith('devtype'))
    if (unexpected.length || badBaro.length) checks.push({ id: 4, name: 'Sensor signature check', status: 'fail', detail: `Low confidence: the reported ${[...unexpected, ...badBaro].join(', ')} ${unexpected.length + badBaro.length > 1 ? 'do' : 'does'} not match what ${d.boardName} normally uses (${[...expect.imu, ...expect.baro].join(', ')}).`, weight: 2 })
    else checks.push({ id: 4, name: 'Sensor signature check', status: 'pass', detail: `IMUs (${[...new Set(imus)].join(', ')}) match the expected set for ${d.boardName}.`, weight: 2 })
  }
  // 5 cloned UID
  const uid = ver?.uid2 && /[1-9a-f]/.test(ver.uid2) ? ver.uid2 : d.bannerUid ?? (ver?.uid ? String(ver.uid) : '')
  if (!uid) checks.push({ id: 5, name: 'Duplicate / cloned UID', status: 'unknown', detail: 'No MCU unique ID reported.', weight: 1.5 })
  else {
    const seen = (ctx.seenUids ?? []).filter((x) => x.uid === uid)
    const conflict = seen.find((x) => (x.serial && usb?.serial && x.serial !== usb.serial) || (x.board && x.board !== d.boardName))
    checks.push(conflict
      ? { id: 5, name: 'Duplicate / cloned UID', status: 'fail', detail: `This MCU UID was previously seen on a different unit (${conflict.board ?? ''} ${conflict.serial ?? ''}, ${new Date(conflict.time).toLocaleDateString()}). Cloned IDs are a counterfeit indicator.`, weight: 2 }
      : { id: 5, name: 'Duplicate / cloned UID', status: 'pass', detail: `UID ${uid.slice(0, 24)} is unique in local history (${seen.length} previous sessions).`, weight: 1.5 })
  }
  // 6 bootloader fingerprint
  if (!ctx.bootloaderSeen) checks.push({ id: 6, name: 'Bootloader fingerprint', status: 'unknown', detail: 'Bootloader not observed yet (seen automatically when flashing firmware).', weight: 1 })
  else {
    const ok = d.fromBoardId?.bootloader?.some((b) => ctx.bootloaderSeen!.includes(b))
    checks.push({ id: 6, name: 'Bootloader fingerprint', status: ok ? 'pass' : 'warn', detail: ok ? `Bootloader "${ctx.bootloaderSeen}" matches the official bootloader name.` : `Bootloader "${ctx.bootloaderSeen}" is not the official one for ${d.boardName} (${d.fromBoardId?.bootloader?.join(', ') ?? 'unknown'}).`, weight: 1 })
  }
  // 7 firmware signature / checksum
  if (d.official === undefined) checks.push({ id: 7, name: 'Firmware signature & checksum', status: 'unknown', detail: d.git ? `Git ${d.git}; official release list unavailable offline.` : 'No firmware git hash reported.', weight: 0.5 })
  else checks.push({ id: 7, name: 'Firmware signature & checksum', status: d.official ? 'pass' : 'warn', detail: d.official ? `Git ${d.git} matches the official ${ver?.versionString} release.` : `Git ${d.git} does not match the official release (custom build — not by itself evidence of a counterfeit board).`, weight: 0.5 })
  // 8 behavioural sanity
  const b = ctx.behavior
  if (!b || b.samples < 10) checks.push({ id: 8, name: 'Behavioral sanity tests', status: 'unknown', detail: 'Sensor behaviour not sampled (keep the vehicle still and connected while generating the report).', weight: 1.5 })
  else {
    const out: string[] = []
    if (b.accelMag > 0 && Math.abs(b.accelMag - 1000) > 80) out.push(`accelerometer reads ${(b.accelMag / 1000).toFixed(2)} g at rest`)
    if (b.gyroNoise > 25) out.push(`gyro noise ${b.gyroNoise.toFixed(1)} mrad/s`)
    if (Number.isFinite(b.baroPress) && (b.baroPress < 300 || b.baroPress > 1100)) out.push(`implausible baro ${b.baroPress.toFixed(0)} hPa`)
    if (Number.isFinite(b.imuTemp) && (b.imuTemp < -20 || b.imuTemp > 90)) out.push(`IMU temperature ${b.imuTemp.toFixed(0)} °C`)
    if (Math.abs(b.clockPpm) > 2000) out.push(`clock drift ${b.clockPpm.toFixed(0)} ppm`)
    if (b.loadMax > 95) out.push(`CPU load ${b.loadMax.toFixed(0)}%`)
    checks.push(out.length ? { id: 8, name: 'Behavioral sanity tests', status: out.length > 1 ? 'fail' : 'warn', detail: `Outliers: ${out.join('; ')}.`, weight: 1.5 } : { id: 8, name: 'Behavioral sanity tests', status: 'pass', detail: Number.isFinite(b.clockPpm) ? `Accel ${(b.accelMag / 1000).toFixed(3)} g, gyro noise ${b.gyroNoise.toFixed(1)} mrad/s, clock drift ${b.clockPpm.toFixed(0)} ppm — all plausible.` : `Accel ${(b.accelMag / 1000).toFixed(3)} g, gyro noise ${b.gyroNoise.toFixed(1)} mrad/s — all plausible (clock drift not measured).`, weight: 1.5 })
  }
  // 9 known clone patterns
  const hits = CLONE_PATTERNS.filter((c) => (!c.boardMatch || c.boardMatch.test(d.boardName)) && (!c.usb || c.usb === usbStr) && (c.flashKiB === undefined))
  checks.push(hits.length ? { id: 9, name: 'Known-clone patterns', status: 'fail', detail: hits.map((h) => h.description).join(' '), weight: 2 } : { id: 9, name: 'Known-clone patterns', status: 'pass', detail: `No match against ${CLONE_PATTERNS.length} known counterfeit signatures.`, weight: 1 })
  // 10 vendor verification
  checks.push(ctx.vendorCheck ? { id: 10, name: 'Vendor verification (online)', status: ctx.vendorCheck.ok ? 'pass' : 'fail', detail: ctx.vendorCheck.detail, weight: 3 } : { id: 10, name: 'Vendor verification (online)', status: 'unknown', detail: 'No vendor verification service configured.', weight: 0 })

  const known = checks.filter((c) => c.status !== 'unknown' && c.weight > 0)
  const total = known.reduce((a, c) => a + c.weight, 0)
  const got = known.reduce((a, c) => a + c.weight * (c.status === 'pass' ? 1 : c.status === 'warn' ? 0.5 : 0), 0)
  const score = total ? Math.round((100 * got) / total) : 0
  const hasFail = known.some((c) => c.status === 'fail')
  const confidence: IdentityReport['authenticity']['confidence'] = known.length < 3 ? 'Unknown' : hasFail && score < 60 ? 'Low' : score >= 85 && !hasFail ? 'High' : score >= 60 ? 'Medium' : 'Low'
  const firstFail = known.find((c) => c.status === 'fail')
  const summary = confidence === 'Unknown' ? 'Not enough evidence to estimate authenticity. Connect over USB with parameters loaded.'
    : confidence === 'High' ? `High confidence: all available evidence is consistent with a genuine ${d.boardName}.`
      : confidence === 'Medium' ? `Medium confidence: most checks pass${firstFail ? `, but ${firstFail.detail.charAt(0).toLowerCase()}${firstFail.detail.slice(1)}` : '; some evidence is missing or ambiguous.'}`
        : `Low confidence: ${firstFail ? firstFail.detail : 'several checks did not match.'} This is evidence, not proof — contact the vendor to verify.`
  return { confidence, score, summary, checks }
}
