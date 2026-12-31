// Parameter Doctor: scans parameters for dangerous or inconsistent values and proposes fixes.
import type { Vehicle } from '../vehicle/Vehicle'

export interface DoctorIssue { id: string; severity: 'critical' | 'warning' | 'info'; title: string; detail: string; fix?: Record<string, number>; fixLabel?: string }

export function runParamDoctor(v: Vehicle): DoctorIssue[] {
  const p = v.params
  const has = (n: string) => p.has(n)
  const g = (n: string) => p.get(n)
  const out: DoctorIssue[] = []
  const add = (i: DoctorIssue) => out.push(i)
  if (!p.list.length) return out

  if (v.isArdupilot) {
    const vc = v.vclass
    // arming checks
    const ac = g('ARMING_CHECK')
    if (ac === 0) add({ id: 'arming-check', severity: 'critical', title: 'All arming checks are disabled', detail: 'ARMING_CHECK=0 lets the vehicle arm with failed sensors, no GPS or bad calibration.', fix: { ARMING_CHECK: 1 }, fixLabel: 'Enable all checks' })
    const skip = g('ARMING_SKIPCHK')
    if (skip !== undefined && skip !== 0) add({ id: 'arming-skip', severity: skip === -1 ? 'critical' : 'warning', title: 'Some arming checks are skipped', detail: `ARMING_SKIPCHK=${skip} disables selected pre-arm checks.`, fix: { ARMING_SKIPCHK: 0 }, fixLabel: 'Run all checks' })
    // battery
    const mon = g('BATT_MONITOR')
    if (mon === 0) add({ id: 'batt-monitor', severity: 'warning', title: 'No battery monitor configured', detail: 'BATT_MONITOR=0: voltage/current are not measured, so battery failsafe cannot work.' })
    else if (mon !== undefined) {
      const act = p.getAlias('battLowAct')
      const lowV = g('BATT_LOW_VOLT') ?? 0, lowMah = g('BATT_LOW_MAH') ?? 0, crtV = g('BATT_CRT_VOLT') ?? 0
      const rtl = vc === 'plane' || vc === 'vtol' ? 1 : vc === 'rover' || vc === 'boat' ? 1 : 2
      if (act === 0) add({ id: 'batt-fs', severity: 'critical', title: 'Battery failsafe is disabled', detail: 'BATT_FS_LOW_ACT=0: the vehicle will keep flying until the battery is empty.', fix: { BATT_FS_LOW_ACT: rtl, ...(lowV === 0 && lowMah === 0 ? { BATT_LOW_VOLT: estimateLowVolt(v) } : {}) }, fixLabel: 'Set to RTL' })
      if (act && lowV === 0 && lowMah === 0) add({ id: 'batt-threshold', severity: 'critical', title: 'Battery failsafe has no threshold', detail: 'A failsafe action is set but BATT_LOW_VOLT and BATT_LOW_MAH are both 0, so it never triggers.', fix: { BATT_LOW_VOLT: estimateLowVolt(v) }, fixLabel: 'Set low voltage threshold' })
      if (lowV > 0 && crtV > 0 && crtV >= lowV) add({ id: 'batt-order', severity: 'warning', title: 'Critical voltage is not below low voltage', detail: `BATT_CRT_VOLT (${crtV}) should be lower than BATT_LOW_VOLT (${lowV}).`, fix: { BATT_CRT_VOLT: +(lowV - 0.6).toFixed(2) } })
      if ((g('BATT_CAPACITY') ?? 1) === 0 && lowMah > 0) add({ id: 'batt-cap', severity: 'warning', title: 'Battery capacity not set', detail: 'BATT_CAPACITY=0 but a mAh failsafe threshold is set.' })
    }
    // RC failsafe
    const thrFs = g('FS_THR_ENABLE') ?? g('THR_FAILSAFE')
    if (thrFs === 0) add({ id: 'rc-fs', severity: 'critical', title: 'Radio (RC) failsafe is disabled', detail: 'If the RC link is lost the vehicle will continue its last command.', fix: has('FS_THR_ENABLE') ? { FS_THR_ENABLE: 1 } : { THR_FAILSAFE: 1 }, fixLabel: 'Enable RC failsafe' })
    const thrCh = p.getAlias('throttleChannel') ?? 3
    const thrMin = g(`RC${thrCh}_MIN`), fsVal = p.getAlias('rcFsValue')
    if (thrFs && thrMin !== undefined && fsVal !== undefined && fsVal >= thrMin - 10) add({ id: 'rc-fs-value', severity: 'critical', title: 'RC failsafe PWM is too close to throttle minimum', detail: `FS_THR_VALUE (${fsVal}) must be at least 10 below RC${thrCh}_MIN (${thrMin}), otherwise failsafe can trigger on low throttle.`, fix: { [p.resolve('rcFsValue')!]: Math.max(910, thrMin - 50) } })
    // RC calibration sanity
    let defaults = 0
    for (let i = 1; i <= 8; i++) {
      const mn = g(`RC${i}_MIN`), mx = g(`RC${i}_MAX`), tr = g(`RC${i}_TRIM`)
      if (mn === undefined || mx === undefined) continue
      if (mn >= mx) add({ id: `rc${i}-range`, severity: 'critical', title: `RC${i} min/max are inverted or equal`, detail: `RC${i}_MIN=${mn}, RC${i}_MAX=${mx}. Run radio calibration.` })
      else if (tr !== undefined && (tr < mn || tr > mx)) add({ id: `rc${i}-trim`, severity: 'warning', title: `RC${i} trim is outside its range`, detail: `RC${i}_TRIM=${tr} not within ${mn}–${mx}.`, fix: { [`RC${i}_TRIM`]: Math.round((mn + mx) / 2) } })
      if (mn === 1100 && mx === 1900) defaults++
    }
    if (defaults >= 4) add({ id: 'rc-uncal', severity: 'warning', title: 'Radio appears uncalibrated', detail: 'RC channels still have default 1100–1900 ranges. Run radio calibration.' })
    // GCS / EKF failsafe
    if ((p.getAlias('gcsFsAction') ?? 1) === 0) add({ id: 'gcs-fs', severity: 'info', title: 'GCS (telemetry) failsafe is disabled', detail: 'Enable it if you fly beyond RC range using telemetry (Guided/Auto).' })
    if (has('FS_EKF_ACTION') && g('FS_EKF_ACTION') === 0) add({ id: 'ekf-fs', severity: 'warning', title: 'EKF failsafe is disabled', detail: 'FS_EKF_ACTION=0: navigation failures will not trigger a landing.', fix: { FS_EKF_ACTION: 1 } })
    // compass / accel calibration
    if (has('COMPASS_USE') && g('COMPASS_USE') === 0 && (vc === 'copter' || vc === 'heli')) add({ id: 'compass-use', severity: 'warning', title: 'Primary compass is not used', detail: 'COMPASS_USE=0 on a multirotor degrades heading estimation.' })
    const ofs = [g('COMPASS_OFS_X'), g('COMPASS_OFS_Y'), g('COMPASS_OFS_Z')]
    if (ofs.every((x) => x === 0) && (g('COMPASS_ENABLE') ?? 1) !== 0 && (g('COMPASS_USE') ?? 1) !== 0) add({ id: 'compass-cal', severity: 'critical', title: 'Compass not calibrated', detail: 'Compass offsets are all zero. Run compass calibration.' })
    else if (ofs.some((x) => x !== undefined && Math.abs(x) > 600)) add({ id: 'compass-ofs', severity: 'warning', title: 'Large compass offsets', detail: `Offsets ${ofs.map((x) => x?.toFixed(0)).join('/')} exceed 600 mGauss — the compass may be near magnetic interference.` })
    const acc = [g('INS_ACCOFFS_X'), g('INS_ACCOFFS_Y'), g('INS_ACCOFFS_Z')]
    const sc = [g('INS_ACCSCAL_X'), g('INS_ACCSCAL_Y'), g('INS_ACCSCAL_Z')]
    if (acc.every((x) => x === 0) && sc.every((x) => x === 1)) add({ id: 'accel-cal', severity: 'critical', title: 'Accelerometer not calibrated', detail: 'Accelerometer offsets/scales are at defaults. Run the 6-position accelerometer calibration.' })
    // logging
    if (p.getAlias('logBitmask') === 0) add({ id: 'logging', severity: 'warning', title: 'Onboard logging is disabled', detail: 'LOG_BITMASK=0 — no flight logs will be recorded for analysis.', fix: { [p.resolve('logBitmask')!]: vc === 'plane' ? 65535 : 176126 } })
    // motors (copter)
    if (vc === 'copter' || vc === 'heli') {
      const fc = g('FRAME_CLASS')
      if (fc === 0) add({ id: 'frame', severity: 'critical', title: 'Frame class not set', detail: 'FRAME_CLASS=0 (undefined): motors will not spin. Choose your frame in Setup.' })
      const arm = g('MOT_SPIN_ARM'), mn = g('MOT_SPIN_MIN')
      if (arm !== undefined && mn !== undefined && arm >= mn) add({ id: 'spin', severity: 'critical', title: 'MOT_SPIN_ARM is not below MOT_SPIN_MIN', detail: `Spin when armed (${arm}) must be lower than the minimum flight spin (${mn}).`, fix: { MOT_SPIN_ARM: +(mn - 0.03).toFixed(2) } })
      const hov = g('MOT_THST_HOVER')
      if (hov !== undefined && (hov < 0.125 || hov > 0.6)) add({ id: 'hover', severity: 'info', title: 'Unusual hover throttle', detail: `MOT_THST_HOVER=${hov}. Vehicle may be over- or under-powered.` })
      const rp = g('ATC_RAT_RLL_P')
      if (rp !== undefined && rp > 0.5) add({ id: 'pid-high', severity: 'warning', title: 'Very high roll rate P gain', detail: `ATC_RAT_RLL_P=${rp} is unusually high and may cause oscillation.` })
    }
    const rtlAlt = p.getAlias('rtlAlt')
    if (rtlAlt !== undefined && (vc === 'copter' || vc === 'heli') && rtlAlt > 0 && rtlAlt < 10) add({ id: 'rtl-alt', severity: 'warning', title: 'RTL altitude is very low', detail: `RTL climbs to only ${rtlAlt.toFixed(1)} m — obstacles (trees, buildings) may be hit.` })
    if (rtlAlt !== undefined && rtlAlt > 120) add({ id: 'rtl-alt-high', severity: 'info', title: 'RTL altitude above 120 m', detail: 'Many countries limit drones to 120 m (400 ft) above ground. Check your local regulations.' })
    if ((p.getAlias('fenceEnable') ?? 1) === 0) add({ id: 'fence', severity: 'info', title: 'Geofence disabled', detail: 'A geofence prevents fly-aways beyond a safe radius/altitude.' })
    if (has('BRD_SAFETY_DEFLT') && g('BRD_SAFETY_DEFLT') === 0 && has('BRD_SAFETYENABLE')) add({ id: 'safety-sw', severity: 'info', title: 'Hardware safety switch disabled', detail: 'Make sure props are removed whenever working on the vehicle.' })
  } else if (v.isPx4) {
    if (g('COM_LOW_BAT_ACT') === 0) add({ id: 'px4-batt', severity: 'critical', title: 'Battery failsafe disabled (warning only)', detail: 'COM_LOW_BAT_ACT=0 only warns; set Return or Land.', fix: { COM_LOW_BAT_ACT: 3 } })
    if (g('NAV_RCL_ACT') === 0) add({ id: 'px4-rc', severity: 'critical', title: 'RC loss failsafe disabled', detail: 'NAV_RCL_ACT=0.', fix: { NAV_RCL_ACT: 2 } })
    if (g('NAV_DLL_ACT') === 0) add({ id: 'px4-dll', severity: 'info', title: 'Data-link loss failsafe disabled', detail: 'NAV_DLL_ACT=0.' })
    const breakers: [string, number, string][] = [['CBRK_SUPPLY_CHK', 894281, 'power supply check'], ['CBRK_IO_SAFETY', 22027, 'safety switch'], ['CBRK_USB_CHK', 197848, 'USB connection check'], ['CBRK_AIRSPD_CHK', 162128, 'airspeed check']]
    for (const [n, magic, what] of breakers) if (g(n) === magic) add({ id: n, severity: n === 'CBRK_IO_SAFETY' ? 'info' : 'warning', title: `Circuit breaker disables ${what}`, detail: `${n}=${magic}`, fix: { [n]: 0 } })
  }
  const order = { critical: 0, warning: 1, info: 2 }
  return out.sort((a, b) => order[a.severity] - order[b.severity])
}

function estimateLowVolt(v: Vehicle) {
  const b = v.state.battery[0]
  const cells = b && b.voltage > 0 ? Math.max(1, Math.round(b.voltage / 3.9)) : 4
  return +(cells * 3.5).toFixed(1)
}
