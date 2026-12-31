// FC Diagnostics: one pass over everything the GCS knows about the flight controller —
// parameters (Parameter Doctor), pre-arm messages, SYS_STATUS sensor health, power, EKF, vibration,
// CPU load and telemetry — producing issues with a concrete fix where one is safe to apply.
// Fixes are executed by the UI through the Command Bus, never directly.
import type { Vehicle } from '../vehicle/Vehicle'
import { runParamDoctor } from './paramDoctor'

export type DiagSeverity = 'critical' | 'warning' | 'info'
export type DiagFix =
  | { kind: 'params'; values: Record<string, number>; label: string; reboot?: boolean }
  | { kind: 'command'; id: string; args?: Record<string, unknown>; label: string }
  | { kind: 'open'; panel?: string; cc?: string; label: string }
export interface DiagIssue {
  id: string
  severity: DiagSeverity
  area: string
  title: string
  detail: string
  fix?: DiagFix
  /** true when the fix can run without the operator doing something physical */
  auto: boolean
}

// MAV_SYS_STATUS_SENSOR bits (common.xml)
const SENSORS: [number, string][] = [
  [0x1, '3D gyro'], [0x2, '3D accelerometer'], [0x4, '3D magnetometer'], [0x8, 'Barometer'], [0x10, 'Airspeed'],
  [0x20, 'GPS'], [0x40, 'Optical flow'], [0x10000, 'Rangefinder'], [0x200000, 'AHRS'], [0x2000000, 'Battery'],
  [0x8000, 'Motor outputs'], [0x10000000, 'Pre-arm check'], [0x1000000, 'Logging'], [0x80000, 'Terrain'], [0x100000, 'Reverse motor'],
]

/** Map known pre-arm / status messages to a fix. Order matters: first match wins. */
function fromMessage(v: Vehicle, msg: string): Omit<DiagIssue, 'id'> | null {
  const p = v.params, g = (n: string) => p.get(n)
  const m = msg.replace(/^(PreArm|Arm|Preflight Fail):\s*/i, '')
  const t = (title: string, detail: string, severity: DiagSeverity, fix?: DiagFix, auto = !!fix && fix.kind !== 'open', area = 'Pre-arm') => ({ title, detail, severity, fix, auto, area })
  if (/compass.*not calibrated|mag.*not calibrated/i.test(m)) return t('Compass not calibrated', m, 'critical', { kind: 'open', cc: 'calibration', label: 'Calibrate compass' }, false, 'Calibration')
  if (/compass.*(inconsistent|variance)|mags? inconsistent/i.test(m)) return t('Compasses disagree', `${m}. Recalibrate away from metal and check the external compass orientation.`, 'warning', { kind: 'open', cc: 'calibration', label: 'Recalibrate' }, false, 'Calibration')
  if (/accels?.*not calibrated|3d accel|ins not calibrated/i.test(m)) return t('Accelerometer not calibrated', m, 'critical', { kind: 'open', cc: 'calibration', label: 'Calibrate accelerometer' }, false, 'Calibration')
  if (/gyros? (not healthy|still settling)|gyro cal/i.test(m)) return t('Gyros not settled', `${m}. Keep the vehicle still; a gyro calibration fixes most cases.`, 'warning', { kind: 'command', id: 'calibration.run', args: { kind: 'gyro' }, label: 'Calibrate gyros' }, true, 'Sensors')
  if (/baro|barometer/i.test(m) && !/calibrat/i.test(m)) return t('Barometer problem', `${m}. A baro calibration (keep still, cover from wind) usually clears it.`, 'warning', { kind: 'command', id: 'calibration.run', args: { kind: 'baro' }, label: 'Calibrate barometer' }, true, 'Sensors')
  if (/hardware safety switch/i.test(m)) {
    return t('Hardware safety switch not pressed', `${m}. If your vehicle has a safety switch, hold it until solid red. If no switch is fitted, disable it.`, 'warning', g('BRD_SAFETY_DEFLT') !== undefined ? { kind: 'params', values: { BRD_SAFETY_DEFLT: 0 }, label: 'Disable safety switch (no switch fitted)', reboot: true } : undefined, false, 'Safety')
  }
  if (/rc not (found|calibrated)|rc not detected|radio failsafe|no rc/i.test(m)) return t('No RC receiver signal', `${m}. Power the transmitter, check binding and the receiver protocol, then calibrate the radio.`, 'critical', { kind: 'open', cc: 'radio', label: 'Open Radio setup' }, false, 'Radio')
  if (/batt(ery)? ?\d* unhealthy/i.test(m)) {
    if (g('BATT_MONITOR') === 0) return t('Battery monitor not configured', m, 'warning', { kind: 'params', values: { BATT_MONITOR: 4 }, label: 'Enable analog voltage + current monitor', reboot: true }, true, 'Power')
    return t('Battery monitor not reporting', `${m}. On USB power alone this is normal — connect the flight battery through the power module.`, 'info', { kind: 'open', cc: 'power', label: 'Open Power setup' }, false, 'Power')
  }
  if (/logging failed|enospc|log directory|no space|sd card/i.test(m)) return t('SD card / logging failure', `${m}. The card is full, missing or unreadable. Erasing old logs frees space; replace or reformat (FAT32) the card if it persists.`, 'warning', { kind: 'command', id: 'logs.eraseAll', label: 'Erase logs on the SD card' }, true, 'Logging')
  if (/need 3d fix|gps.*(fix|lock)|bad gps|gps.*(not healthy|glitch)/i.test(m)) return t('No GPS 3D fix', `${m}. Move under open sky and wait for 8+ satellites. Indoors, arm in a non-GPS mode.`, 'warning', undefined, false, 'GPS')
  if (/fence/i.test(m)) return t('Geofence requirement not met', m, 'warning', { kind: 'open', cc: 'geofence', label: 'Open Geofence' }, false, 'Fence')
  if (/(mode|not armable)/i.test(m)) return t('Flight mode does not allow arming', m, 'info', { kind: 'command', id: 'vehicle.setMode', args: { mode: v.vclass === 'plane' ? 'MANUAL' : v.vclass === 'rover' || v.vclass === 'boat' ? 'MANUAL' : 'STABILIZE' }, label: 'Switch to an armable mode' }, true, 'Modes')
  if (/throttle.*(too high|not zero|below)/i.test(m)) return t('Throttle not at minimum', `${m}. Lower the throttle stick fully.`, 'warning', undefined, false, 'Radio')
  if (/board voltage|vcc|servo voltage/i.test(m)) return t('Board power out of range', `${m}. Check the power module and BEC; avoid powering servos from the flight controller.`, 'warning', undefined, false, 'Power')
  if (/check (firmware|board)|internal error|config error|hwdef/i.test(m)) return t('Firmware / board configuration error', `${m}. A reboot clears transient errors; if it returns, reflash the correct firmware for this board.`, 'critical', { kind: 'command', id: 'vehicle.reboot', label: 'Reboot flight controller' }, true, 'Firmware')
  if (/motors?.*(not|emergency)|servo.*function|frame/i.test(m)) return t('Motor outputs not configured', m, 'critical', { kind: 'open', cc: 'motors', label: 'Open Motors & ESC' }, false, 'Motors')
  if (/airspeed/i.test(m)) return t('Airspeed sensor problem', m, 'warning', { kind: 'command', id: 'calibration.run', args: { kind: 'airspeed' }, label: 'Calibrate airspeed (cover pitot)' }, false, 'Sensors')
  if (/ekf|ahrs|position estimate|waiting for/i.test(m)) return t('Navigation filter (EKF) not ready', `${m}. Keep the vehicle still and wait for sensors/GPS; reboot if it does not clear.`, 'warning', { kind: 'command', id: 'vehicle.reboot', label: 'Reboot flight controller' }, false, 'EKF')
  return null
}

export function runDiagnostics(v: Vehicle): DiagIssue[] {
  const s = v.state
  const out: DiagIssue[] = []
  const seen = new Set<string>()
  const add = (i: DiagIssue) => { if (!seen.has(i.id)) { seen.add(i.id); out.push(i) } }

  // 1. link / data
  if (!s.connected) add({ id: 'link', severity: 'critical', area: 'Link', title: 'No heartbeat from the flight controller', detail: 'The link is lost; reconnect before running diagnostics.', auto: false })
  const now = Date.now()
  if (s.connected && (s.att.t === 0 || now - s.att.t > 3000)) add({ id: 'streams', severity: 'warning', area: 'Telemetry', title: 'Telemetry streams are missing', detail: 'Attitude data is not arriving. The data-stream rates may be zero (SRx_ parameters) or the link is saturated.', fix: { kind: 'command', id: 'telemetry.requestStreams', label: 'Re-request telemetry streams' }, auto: true })
  if (v.params.state !== 'ready') add({ id: 'params', severity: 'info', area: 'Parameters', title: 'Parameters not fully downloaded', detail: 'Parameter checks need the full list.', fix: { kind: 'command', id: 'params.refresh', label: 'Download parameters' }, auto: true })

  // 2. parameter doctor
  for (const d of runParamDoctor(v)) {
    add({ id: `param-${d.id}`, severity: d.severity, area: 'Parameters', title: d.title, detail: d.detail, auto: !!d.fix,
      fix: d.fix ? { kind: 'params', values: d.fix, label: d.fixLabel ?? `Set ${Object.entries(d.fix).map(([k, x]) => `${k}=${x}`).join(', ')}` }
        : /compass not calibrated|accelerometer not calibrated|radio appears uncalibrated/i.test(d.title) ? { kind: 'open', cc: d.title.includes('adio') ? 'radio' : 'calibration', label: 'Open calibration' }
          : /frame class/i.test(d.title) ? { kind: 'open', cc: 'setup', label: 'Open Setup wizard' }
          : /geofence/i.test(d.title) ? { kind: 'open', cc: 'geofence', label: 'Open Geofence' }
          : /gcs \(telemetry\) failsafe|ekf failsafe|radio \(rc\) failsafe/i.test(d.title) ? { kind: 'open', cc: 'failsafe', label: 'Open Failsafe' }
            : /battery monitor/i.test(d.title) ? { kind: 'params', values: { BATT_MONITOR: 4 }, label: 'Enable analog voltage + current monitor', reboot: true } : undefined })
  }
  // calibration-type param fixes need the operator
  for (const i of out) if (i.fix?.kind === 'open') i.auto = false

  // 3. pre-arm and recent warnings
  const msgs = [...s.prearm.messages, ...s.statustext.slice(-60).filter((m) => m.severity <= 4).map((m) => m.text)]
  for (const m of msgs) {
    const r = fromMessage(v, m)
    if (r) add({ id: `msg-${r.title}`, ...r })
  }

  // 4. SYS_STATUS sensor health
  if (s.sys.present) {
    for (const [bit, name] of SENSORS) {
      if (!(s.sys.present & bit) || !(s.sys.enabled & bit) || s.sys.health & bit) continue
      if (bit === 0x10000000 || bit === 0x2000000 || bit === 0x1000000) continue // covered by pre-arm messages above
      const fix: DiagFix | undefined = bit === 0x1 ? { kind: 'command', id: 'calibration.run', args: { kind: 'gyro' }, label: 'Calibrate gyros' }
        : bit === 0x8 ? { kind: 'command', id: 'calibration.run', args: { kind: 'baro' }, label: 'Calibrate barometer' }
          : bit === 0x2 || bit === 0x4 ? { kind: 'open', cc: 'calibration', label: 'Open calibration' }
            : bit === 0x200000 ? { kind: 'command', id: 'vehicle.reboot', label: 'Reboot flight controller' } : undefined
      add({ id: `sensor-${bit}`, severity: bit <= 0x4 || bit === 0x200000 ? 'critical' : 'warning', area: 'Sensors', title: `${name} unhealthy`, detail: `The flight controller reports the ${name.toLowerCase()} as present and enabled but not healthy.`, fix, auto: !!fix && fix.kind === 'command' && bit !== 0x200000 })
    }
  }

  // 5. power, CPU, EKF, vibration
  const vcc = Number.isFinite(s.power.vcc) && s.power.vcc > 0 ? s.power.vcc : s.hw.vcc
  if (vcc > 0 && (vcc < 4.6 || vcc > 5.5)) add({ id: 'vcc', severity: vcc < 4.3 ? 'critical' : 'warning', area: 'Power', title: `Board voltage ${vcc.toFixed(2)} V`, detail: 'The flight controller supply should be 4.8–5.3 V. Check the power module/BEC and USB cable.', auto: false })
  if (s.sys.load > 800) add({ id: 'cpu', severity: s.sys.load > 950 ? 'critical' : 'warning', area: 'Processor', title: `CPU load ${(s.sys.load / 10).toFixed(0)}%`, detail: 'The main loop is overloaded; disable unused features (e.g. high log rates, scripting) or lower SCHED_LOOP_RATE.', auto: false })
  const ekfWorst = Math.max(s.ekf.velVar, s.ekf.posHVar, s.ekf.posVVar, s.ekf.compassVar)
  if (s.ekf.t && ekfWorst > 0.8) add({ id: 'ekf', severity: 'critical', area: 'EKF', title: 'EKF variances are high', detail: `Worst variance ${ekfWorst.toFixed(2)} (should be below 0.5). Check vibration, compass interference and GPS quality.`, auto: false })
  const vib = Math.max(s.vibe.x, s.vibe.y, s.vibe.z)
  if (vib > 30) add({ id: 'vibe', severity: vib > 60 ? 'critical' : 'warning', area: 'Vibration', title: `Vibration ${vib.toFixed(0)} m/s²`, detail: 'Balance or replace propellers and soft-mount the flight controller (good is below 15 m/s²).', auto: false })
  if (s.vibe.clip.some((c) => c > 100)) add({ id: 'clip', severity: 'warning', area: 'Vibration', title: 'Accelerometer clipping detected', detail: `Clip counts ${s.vibe.clip.join(' / ')}. Strong vibration saturated the IMU.`, auto: false })
  if (s.hw.i2cerr > 50) add({ id: 'i2c', severity: 'warning', area: 'Hardware', title: `I²C errors: ${s.hw.i2cerr}`, detail: 'Check external compass/GPS cabling and connectors; long or unshielded I²C cables cause errors.', auto: false })
  if (s.sys.errorsComm > 100) add({ id: 'comm', severity: 'info', area: 'Hardware', title: `Communication errors: ${s.sys.errorsComm}`, detail: 'Internal bus or telemetry errors reported by SYS_STATUS.', auto: false })

  const rank: Record<DiagSeverity, number> = { critical: 0, warning: 1, info: 2 }
  return out.sort((a, b) => rank[a.severity] - rank[b.severity])
}

/** A 0–100 health score from the issue list (used by the UI ring). */
export function diagScore(issues: DiagIssue[]) {
  return Math.max(0, 100 - issues.reduce((a, i) => a + (i.severity === 'critical' ? 18 : i.severity === 'warning' ? 7 : 2), 0))
}

// ---- Betaflight-family (MSP) arming-disable flags → explanation and fix
export interface MspDiag { flag: string; title: string; detail: string; fix?: 'reboot' | 'calibrateAcc' | 'save' | 'exitCli' }
export const MSP_FLAG_HELP: Record<string, Omit<MspDiag, 'flag'>> = {
  NO_GYRO: { title: 'Gyro not detected', detail: 'The gyro did not initialise. Reboot; if it persists the gyro or its wiring is faulty.', fix: 'reboot' },
  FAILSAFE: { title: 'Failsafe active', detail: 'A failsafe is active — usually lost receiver signal.' },
  RX_FAILSAFE: { title: 'No receiver signal', detail: 'Check the receiver is bound, powered and the serial RX port/protocol are configured.' },
  BAD_RX_RECOVERY: { title: 'Receiver recovering', detail: 'Wait until the receiver signal has been stable for a moment.' },
  BOXFAILSAFE: { title: 'Failsafe switch on', detail: 'The FAILSAFE mode switch is active on your transmitter.' },
  RUNAWAY_TAKEOFF: { title: 'Runaway takeoff triggered', detail: 'Check motor order and direction and the board orientation, then re-arm.' },
  CRASH_DETECTED: { title: 'Crash detected', detail: 'Disarm, re-check props and motors, then re-arm.' },
  THROTTLE: { title: 'Throttle not low', detail: 'Lower the throttle stick fully.' },
  ANGLE: { title: 'Vehicle not level', detail: 'Place the craft level or raise small_angle; calibrate the accelerometer on a level surface.', fix: 'calibrateAcc' },
  BOOT_GRACE_TIME: { title: 'Boot grace time', detail: 'Wait a few seconds after power-up.' },
  NOPREARM: { title: 'Prearm switch not set', detail: 'Toggle your PREARM switch before arming.' },
  LOAD: { title: 'CPU overloaded', detail: 'Lower the PID loop rate or disable unused features.' },
  CALIBRATING: { title: 'Sensors calibrating', detail: 'Keep the craft still until calibration finishes.' },
  CLI: { title: 'CLI is open', detail: 'Exit the CLI to allow arming.', fix: 'exitCli' },
  CMS_MENU: { title: 'OSD menu open', detail: 'Exit the OSD/CMS menu.' },
  MSP: { title: 'Configurator connected', detail: 'Arming over USB with a configurator connected is blocked; disconnect or enable arming in the configurator.' },
  PARALYZE: { title: 'Paralyze mode', detail: 'PARALYZE was activated; power-cycle the craft.', fix: 'reboot' },
  GPS: { title: 'GPS rescue not ready', detail: 'Wait for enough GPS satellites (GPS Rescue requires a fix).' },
  RESC: { title: 'Rescue mode switch on', detail: 'Turn off the GPS Rescue switch.' },
  RPMFILTER: { title: 'RPM filter not ready', detail: 'Bidirectional DShot telemetry is missing; check ESC firmware (Bluejay/BLHeli_32/AM32) and dshot_bidir.' },
  REBOOT_REQUIRED: { title: 'Reboot required', detail: 'A setting change needs a reboot.', fix: 'reboot' },
  DSHOT_BITBANG: { title: 'DShot bitbang conflict', detail: 'Change dshot_bitbang or the motor timer resources.' },
  ACC_CALIBRATION: { title: 'Accelerometer not calibrated', detail: 'Calibrate the accelerometer on a level surface.', fix: 'calibrateAcc' },
  MOTOR_PROTOCOL: { title: 'Motor protocol not set', detail: 'Choose a motor protocol (e.g. DShot600) in the configuration.' },
  ARM_SWITCH: { title: 'Arm switch on at boot', detail: 'Turn the arm switch off, then on again.' },
}
