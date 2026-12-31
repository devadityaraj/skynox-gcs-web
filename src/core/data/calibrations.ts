// Calibration catalogue per vehicle class. The Calibration tab and Auto Calibrate read this file,
// so new vehicle types only need data here.
import type { VehicleClass } from '../vehicle/types'

export type CalKind =
  | 'gyro' | 'accel' | 'level' | 'compass' | 'compass-large' | 'compassmot' | 'baro' | 'airspeed'
  | 'radio' | 'esc' | 'motor-test' | 'battery' | 'servo' | 'rangefinder' | 'flow' | 'gimbal'
  | 'vibration' | 'depth' | 'thruster' | 'leak' | 'wheel-encoder' | 'steering' | 'tracker-servo'
  | 'surface-check' | 'transition'

export interface CalDef {
  kind: CalKind
  title: string
  desc: string
  /** requires the user to physically move or confirm something */
  interactive: boolean
  /** shows a props-off / battery safety gate before running */
  safetyGate?: string
  /** included in Auto Calibrate */
  auto: boolean
  /** parameter that must be non-zero for this calibration to apply (e.g. airspeed sensor fitted) */
  requiresParam?: string
  /** requires reboot afterwards */
  reboot?: boolean
}

const C: Record<CalKind, CalDef> = {
  gyro: { kind: 'gyro', title: 'Gyroscope', desc: 'Keep the vehicle completely still for a few seconds.', interactive: false, auto: true },
  accel: { kind: 'accel', title: 'Accelerometer (6-position)', desc: 'Place the vehicle level, on each side, nose down, nose up and on its back when asked.', interactive: true, auto: true, reboot: true },
  level: { kind: 'level', title: 'Level horizon', desc: 'Place the vehicle in its level flying attitude and keep it still.', interactive: true, auto: true },
  compass: { kind: 'compass', title: 'Compass (onboard)', desc: 'Rotate the vehicle around all axes until every compass reaches 100%.', interactive: true, auto: true, reboot: true },
  'compass-large': { kind: 'compass-large', title: 'Compass (large vehicle)', desc: 'Point the vehicle to a known heading and enter it. Uses the world magnetic model, no rotation needed.', interactive: true, auto: false },
  compassmot: { kind: 'compassmot', title: 'Compass/motor interference (CompassMot)', desc: 'With props ON and the vehicle tied down, raise throttle slowly to 50–75% then lower it.', interactive: true, auto: false, safetyGate: 'PROPELLERS ARE INSTALLED for this test. Secure the vehicle firmly to the ground, keep everyone clear.' },
  baro: { kind: 'baro', title: 'Barometer ground pressure', desc: 'Resets the ground pressure reference. Keep the vehicle still.', interactive: false, auto: true },
  airspeed: { kind: 'airspeed', title: 'Airspeed sensor zero', desc: 'Cover the pitot tube from wind, then calibrate the zero offset.', interactive: false, auto: true, requiresParam: 'ARSPD_TYPE' },
  radio: { kind: 'radio', title: 'Radio (RC) calibration', desc: 'Move every stick and switch to its full extents, then centre the sticks.', interactive: true, auto: true },
  esc: { kind: 'esc', title: 'ESC calibration', desc: 'Calibrates ESC throttle range (PWM/OneShot only; DShot needs none).', interactive: true, auto: false, safetyGate: 'REMOVE ALL PROPELLERS. Disconnect the battery and USB before the power-cycle step.' },
  'motor-test': { kind: 'motor-test', title: 'Motor test & order', desc: 'Spin each motor briefly to verify order and direction.', interactive: true, auto: true, safetyGate: 'REMOVE ALL PROPELLERS before testing motors.' },
  battery: { kind: 'battery', title: 'Battery monitor', desc: 'Enter the voltage/current measured with a meter to correct the voltage divider and amps-per-volt.', interactive: true, auto: false },
  servo: { kind: 'servo', title: 'Servo trims & throws', desc: 'Set servo min/trim/max and reversal for each control surface or swashplate servo.', interactive: true, auto: false },
  rangefinder: { kind: 'rangefinder', title: 'Rangefinder / lidar', desc: 'Verify live distance against a known measurement and set offsets.', interactive: true, auto: false, requiresParam: 'RNGFND1_TYPE' },
  flow: { kind: 'flow', title: 'Optical flow', desc: 'Rotate the vehicle in roll/pitch while comparing flow and gyro rates; adjusts scalers.', interactive: true, auto: false, requiresParam: 'FLOW_TYPE' },
  gimbal: { kind: 'gimbal', title: 'Gimbal', desc: 'Centre the gimbal and verify angle limits.', interactive: true, auto: false, requiresParam: 'MNT1_TYPE' },
  vibration: { kind: 'vibration', title: 'Vibration check', desc: 'Samples vibration levels and clipping for 10 seconds (hover or motors running for best results).', interactive: false, auto: false },
  depth: { kind: 'depth', title: 'Depth sensor', desc: 'Zero the external pressure (depth) sensor at the water surface.', interactive: false, auto: true },
  thruster: { kind: 'thruster', title: 'Thruster test & mapping', desc: 'Spin each thruster to confirm mapping and direction.', interactive: true, auto: true, safetyGate: 'Keep hands and objects clear of thrusters.' },
  leak: { kind: 'leak', title: 'Leak detector test', desc: 'Touch the leak probe with a wet finger and confirm the GCS reports a leak.', interactive: true, auto: false },
  'wheel-encoder': { kind: 'wheel-encoder', title: 'Wheel encoder', desc: 'Drive a measured distance and compute counts-per-revolution.', interactive: true, auto: false, requiresParam: 'WENC_TYPE' },
  steering: { kind: 'steering', title: 'Steering & throttle', desc: 'Learn cruise throttle and speed, verify steering direction and turn radius.', interactive: true, auto: false },
  'tracker-servo': { kind: 'tracker-servo', title: 'Tracker servos', desc: 'Set yaw/pitch servo range and trim, then run a tracking test.', interactive: true, auto: true },
  'surface-check': { kind: 'surface-check', title: 'Control surface check', desc: 'Move sticks and confirm each surface deflects the correct way (and in FBWA, that it corrects tilt).', interactive: true, auto: true },
  transition: { kind: 'transition', title: 'VTOL transition setup', desc: 'Checks Q_ASSIST_SPEED, Q_TRANSITION_MS and airspeed settings.', interactive: false, auto: true },
}

const seq = (...k: CalKind[]) => k.map((x) => C[x])

export const CALIBRATIONS: Record<VehicleClass, CalDef[]> = {
  copter: seq('gyro', 'accel', 'level', 'compass', 'radio', 'baro', 'esc', 'motor-test', 'compassmot', 'compass-large', 'battery', 'rangefinder', 'flow', 'gimbal', 'airspeed', 'vibration'),
  heli: seq('gyro', 'accel', 'level', 'compass', 'radio', 'baro', 'servo', 'motor-test', 'compass-large', 'battery', 'rangefinder', 'flow', 'gimbal', 'vibration'),
  fpv: seq('gyro', 'accel', 'radio', 'motor-test', 'battery'),
  plane: seq('gyro', 'accel', 'level', 'compass', 'radio', 'airspeed', 'baro', 'surface-check', 'servo', 'compass-large', 'battery', 'rangefinder', 'gimbal', 'vibration'),
  vtol: seq('gyro', 'accel', 'level', 'compass', 'radio', 'airspeed', 'baro', 'surface-check', 'motor-test', 'transition', 'servo', 'esc', 'compass-large', 'battery', 'vibration'),
  rover: seq('gyro', 'accel', 'compass', 'radio', 'baro', 'steering', 'wheel-encoder', 'motor-test', 'rangefinder', 'compass-large', 'battery'),
  boat: seq('gyro', 'accel', 'compass', 'radio', 'baro', 'steering', 'motor-test', 'rangefinder', 'compass-large', 'battery'),
  sub: seq('gyro', 'accel', 'compass', 'depth', 'thruster', 'leak', 'radio', 'battery', 'gimbal'),
  tracker: seq('gyro', 'accel', 'compass', 'tracker-servo', 'radio'),
  blimp: seq('gyro', 'accel', 'compass', 'radio', 'baro', 'motor-test', 'battery'),
  generic: seq('gyro', 'accel', 'level', 'compass', 'radio', 'baro'),
}

export const ACCEL_POSITIONS: Record<number, { label: string; hint: string; rot: [number, number, number] }> = {
  1: { label: 'Level', hint: 'Place the vehicle level on a flat surface.', rot: [0, 0, 0] },
  2: { label: 'Left side down', hint: 'Place the vehicle on its LEFT side.', rot: [0, 0, Math.PI / 2] },
  3: { label: 'Right side down', hint: 'Place the vehicle on its RIGHT side.', rot: [0, 0, -Math.PI / 2] },
  4: { label: 'Nose down', hint: 'Point the nose straight DOWN.', rot: [-Math.PI / 2, 0, 0] },
  5: { label: 'Nose up', hint: 'Point the nose straight UP.', rot: [Math.PI / 2, 0, 0] },
  6: { label: 'On its back', hint: 'Turn the vehicle UPSIDE DOWN.', rot: [Math.PI, 0, 0] },
}
