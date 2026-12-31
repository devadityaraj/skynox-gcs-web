// Semantic parameter keys -> candidate names across firmware versions.
// ArduPilot 4.7 renamed many parameters (and moved some from cm to m). `scale` converts the
// stored value to the canonical unit (value_canonical = stored * scale).
export interface ParamAlias { name: string; scale?: number }

export const PARAM_ALIASES: Record<string, ParamAlias[]> = {
  sysid: [{ name: 'MAV_SYSID' }, { name: 'SYSID_THISMAV' }],
  gcsSysid: [{ name: 'MAV_GCS_SYSID' }, { name: 'SYSID_MYGCS' }],
  wpSpeed: [{ name: 'WP_SPD' }, { name: 'WPNAV_SPEED', scale: 0.01 }], // m/s
  wpSpeedUp: [{ name: 'WP_SPD_UP' }, { name: 'WPNAV_SPEED_UP', scale: 0.01 }],
  wpSpeedDn: [{ name: 'WP_SPD_DN' }, { name: 'WPNAV_SPEED_DN', scale: 0.01 }],
  wpRadius: [{ name: 'WP_RADIUS_M' }, { name: 'WPNAV_RADIUS', scale: 0.01 }, { name: 'WP_RADIUS' }], // m
  rtlAlt: [{ name: 'RTL_ALT_M' }, { name: 'RTL_ALT', scale: 0.01 }, { name: 'RTL_ALTITUDE' }, { name: 'ALT_HOLD_RTL', scale: 0.01 }], // m
  rtlAltFinal: [{ name: 'RTL_ALT_FINAL_M' }, { name: 'RTL_ALT_FINAL', scale: 0.01 }],
  circleRadius: [{ name: 'CIRCLE_RADIUS_M' }, { name: 'CIRCLE_RADIUS', scale: 0.01 }], // m
  landSpeed: [{ name: 'LAND_SPD_MS' }, { name: 'LAND_SPEED', scale: 0.01 }],
  loiterRadius: [{ name: 'WP_LOITER_RAD' }],
  takeoffAlt: [{ name: 'TKOFF_ALT' }],
  fenceEnable: [{ name: 'FENCE_ENABLE' }, { name: 'GF_ACTION' }],
  fenceType: [{ name: 'FENCE_TYPE' }],
  fenceAction: [{ name: 'FENCE_ACTION' }, { name: 'GF_ACTION' }],
  fenceAltMax: [{ name: 'FENCE_ALT_MAX' }, { name: 'GF_MAX_VER_DIST' }],
  fenceAltMin: [{ name: 'FENCE_ALT_MIN' }],
  fenceRadius: [{ name: 'FENCE_RADIUS' }, { name: 'GF_MAX_HOR_DIST' }],
  fenceMargin: [{ name: 'FENCE_MARGIN' }],
  battMonitor: [{ name: 'BATT_MONITOR' }],
  battCapacity: [{ name: 'BATT_CAPACITY' }, { name: 'BAT1_CAPACITY' }],
  battVoltMult: [{ name: 'BATT_VOLT_MULT' }, { name: 'BAT1_V_DIV' }],
  battAmpPerVolt: [{ name: 'BATT_AMP_PERVLT' }, { name: 'BAT1_A_PER_V' }],
  battLowVolt: [{ name: 'BATT_LOW_VOLT' }, { name: 'BAT1_V_EMPTY' }],
  battCritVolt: [{ name: 'BATT_CRT_VOLT' }],
  battLowMah: [{ name: 'BATT_LOW_MAH' }],
  battCritMah: [{ name: 'BATT_CRT_MAH' }],
  battLowAct: [{ name: 'BATT_FS_LOW_ACT' }, { name: 'COM_LOW_BAT_ACT' }],
  battCritAct: [{ name: 'BATT_FS_CRT_ACT' }],
  rcFsAction: [{ name: 'FS_THR_ENABLE' }, { name: 'THR_FAILSAFE' }, { name: 'FS_ACTION' }, { name: 'NAV_RCL_ACT' }],
  rcFsValue: [{ name: 'FS_THR_VALUE' }, { name: 'THR_FS_VALUE' }],
  gcsFsAction: [{ name: 'FS_GCS_ENABLE' }, { name: 'FS_GCS_ENABL' }, { name: 'NAV_DLL_ACT' }],
  gcsFsTimeout: [{ name: 'FS_GCS_TIMEOUT' }, { name: 'COM_DL_LOSS_T' }],
  ekfFsAction: [{ name: 'FS_EKF_ACTION' }],
  ekfFsThresh: [{ name: 'FS_EKF_THRESH' }],
  vibeFs: [{ name: 'FS_VIBE_ENABLE' }],
  crashCheck: [{ name: 'FS_CRASH_CHECK' }],
  throttleChannel: [{ name: 'RCMAP_THROTTLE' }],
  motPwmType: [{ name: 'MOT_PWM_TYPE' }, { name: 'Q_M_PWM_TYPE' }],
  escCalibration: [{ name: 'ESC_CALIBRATION' }],
  frameClass: [{ name: 'FRAME_CLASS' }, { name: 'Q_FRAME_CLASS' }],
  frameType: [{ name: 'FRAME_TYPE' }, { name: 'Q_FRAME_TYPE' }],
  logBitmask: [{ name: 'LOG_BITMASK' }, { name: 'SDLOG_PROFILE' }],
  logDisarmed: [{ name: 'LOG_DISARMED' }],
  logBackend: [{ name: 'LOG_BACKEND_TYPE' }, { name: 'SDLOG_MODE' }],
  armingCheck: [{ name: 'ARMING_CHECK' }, { name: 'ARMING_SKIPCHK' }],
  flightModeChannel: [{ name: 'FLTMODE_CH' }, { name: 'MODE_CH' }],
}

export const FLIGHT_MODE_PARAMS = ['FLTMODE1', 'FLTMODE2', 'FLTMODE3', 'FLTMODE4', 'FLTMODE5', 'FLTMODE6']
export const FLIGHT_MODE_PARAMS_ROVER = ['MODE1', 'MODE2', 'MODE3', 'MODE4', 'MODE5', 'MODE6']
export const FLIGHT_MODE_PARAMS_PX4 = ['COM_FLTMODE1', 'COM_FLTMODE2', 'COM_FLTMODE3', 'COM_FLTMODE4', 'COM_FLTMODE5', 'COM_FLTMODE6']

/** Resolve a semantic key to the parameter name present on the vehicle. */
export function resolveAlias(key: string, has: (n: string) => boolean): ParamAlias | undefined {
  const list = PARAM_ALIASES[key]
  if (!list) return has(key) ? { name: key } : undefined
  return list.find((a) => has(a.name))
}
