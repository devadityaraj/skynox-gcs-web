// Pure RC calibration capture: stick mapping, min/max/centre capture, validation and the RCx_MIN / MAX / TRIM values
// to write (same names on ArduPilot and PX4). Shared by the Calibration tab and the Radio tab wizard
// (src/ui/cc/radio/rcLogic.ts re-exports it). No vehicle objects here (tests/rcCal.test.ts).

export type Axis = 'roll' | 'pitch' | 'throttle' | 'yaw'
export const AXES: Axis[] = ['roll', 'pitch', 'throttle', 'yaw']
export const AXIS_LABEL: Record<Axis, string> = { roll: 'Roll', pitch: 'Pitch', throttle: 'Throttle', yaw: 'Yaw' }
/** Every RC channel limit, in one place.
 *  - mavlink: RC_CHANNELS carries chan1..chan18_raw, the most any standard MAVLink message carries (RC_CHANNELS_RAW
 *    has 8 per port, RC_CHANNELS_OVERRIDE 18). Channels above 18 can never arrive over MAVLink, whatever the
 *    receiver (SBUS 16 + 2 digital, CRSF/ELRS 16) delivers to the autopilot.
 *  - ardupilot / px4: highest RCn_* parameter and RCMAP_* / RC_MAP_* value (ArduPilot RC1..16, PX4 RC1..18).
 *  - manual: highest channel number the user may add by hand (Radio tab). Above `mavlink` it can only be
 *    assigned, never show live data or be calibrated; another source (e.g. a direct CRSF link) would be needed. */
export const RC_LIMITS = { mavlink: 18, ardupilot: 16, px4: 18, manual: 32 } as const
export const MAX_CH = RC_LIMITS.ardupilot
export const PX4_MAX_CH = RC_LIMITS.px4
export const maxChannels = (px4: boolean) => (px4 ? PX4_MAX_CH : MAX_CH)

/** A PWM sample that came from a real receiver (0 / 65535 mean "no data"). */
export const validPwm = (p: number | undefined): p is number => typeof p === 'number' && Number.isFinite(p) && p > 800 && p < 2200

/** A channel number the user may add manually: an integer in 1..RC_LIMITS.manual. */
export const manualChannelOk = (n: number) => Number.isInteger(n) && n >= 1 && n <= RC_LIMITS.manual

/** Channel n (1-based) has a live PWM value on this link. False for channels the link does not deliver (above the
 *  receiver's channel count, or above RC_LIMITS.mavlink), so the UI can show "no data on this link". */
export const channelHasData = (s: { rc: { channels: readonly number[] } }, n: number) => Number.isInteger(n) && n >= 1 && n <= RC_LIMITS.mavlink && validPwm(s.rc.channels[n - 1])

/** Channel-mapping parameter names: ArduPilot RCMAP_*, PX4 RC_MAP_*. */
export const mapParam = (axis: Axis, px4: boolean) => (px4 ? 'RC_MAP_' : 'RCMAP_') + axis.toUpperCase()

/** 1-based channel of each stick axis (default 1/2/3/4; PX4 uses 0 for "unassigned"). Up to CH18 on PX4, CH16 on ArduPilot. */
export function rcMap(get: (name: string) => number | undefined, px4: boolean): Record<Axis, number> {
  const out = {} as Record<Axis, number>
  AXES.forEach((a, i) => { const c = get(mapParam(a, px4)); out[a] = c && c >= 1 && c <= maxChannels(px4) ? c : i + 1 })
  return out
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x))

export interface Capture { min: number[]; max: number[]; trim: (number | undefined)[] }
export const MIN_STICK_RANGE = 400 // µs each stick must travel before the calibration can be saved
export const AUX_MIN_RANGE = 200 // other channels are written only if they moved this much

/** Captures hold every channel that can arrive (RC_LIMITS.mavlink); channels with no data keep min Infinity, so
 *  range() is 0 and captureValues skips them (manual channels above 18 included). */
export const newCapture = (): Capture => ({ min: Array(RC_LIMITS.mavlink).fill(Infinity), max: Array(RC_LIMITS.mavlink).fill(-Infinity), trim: Array(RC_LIMITS.mavlink).fill(undefined) })
/** Widen min/max with one RC sample (invalid PWM ignored). Returns a new capture. */
export function addSample(c: Capture, channels: number[]): Capture {
  const min = [...c.min], max = [...c.max]
  channels.slice(0, RC_LIMITS.mavlink).forEach((p, i) => { if (validPwm(p)) { min[i] = Math.min(min[i], p); max[i] = Math.max(max[i], p) } })
  return { ...c, min, max }
}
/** Record the centre (trim) position of every channel from one sample. */
export const setCentre = (c: Capture, channels: number[]): Capture => ({ ...addSample(c, channels), trim: Array.from({ length: RC_LIMITS.mavlink }, (_, i) => (validPwm(channels[i]) ? channels[i] : undefined)) })
export const range = (c: Capture, ch: number) => (Number.isFinite(c.min[ch - 1]) && Number.isFinite(c.max[ch - 1]) ? c.max[ch - 1] - c.min[ch - 1] : 0)

/** ArduPilot Rover/boat (set_angle): throttle is ±100 around RC3_TRIM, so its trim is the neutral (centred) position.
 *  PX4 keeps throttle trim at the minimum and scales throttle 0..1, so this is false there. */
export const centredThrottle = (vclass: string, ardupilot: boolean) => ardupilot && (vclass === 'rover' || vclass === 'boat')

/** Sticks the vehicle class really uses: rover/boat steer + throttle, AntennaTracker CH1 yaw / CH2 pitch (roll/pitch
 *  map slots), everything else all four. */
export const requiredAxes = (vclass: string): Axis[] => (vclass === 'rover' || vclass === 'boat' ? ['roll', 'throttle'] : vclass === 'tracker' ? ['roll', 'pitch'] : AXES)

/** Problems that block saving: each required stick axis must have moved ≥ MIN_STICK_RANGE µs and, with
 *  `throttleCentre`, the throttle centre must not sit within 10 % of its range from the maximum. Empty = OK. */
export function validateCapture(c: Capture, map: Record<Axis, number>, required: Axis[] = AXES, opts: { throttleCentre?: boolean } = {}): string[] {
  const out = required.filter((a) => range(c, map[a]) < MIN_STICK_RANGE).map((a) => `${AXIS_LABEL[a]} (CH${map[a]}) moved only ${range(c, map[a])} µs — move it to both ends (needs at least ${MIN_STICK_RANGE} µs).`)
  const thr = map.throttle - 1, centre = c.trim[thr]
  if (opts.throttleCentre && centre !== undefined && range(c, map.throttle) > 0 && centre >= c.max[thr] - 0.1 * range(c, map.throttle)) out.push('Release the throttle/trigger to neutral and press Sticks centred again.')
  return out
}

/** RCx_MIN / MAX / TRIM to write: the four sticks (if they moved ≥ MIN_STICK_RANGE µs) plus any other channel that moved
 *  ≥ AUX_MIN_RANGE µs. Throttle trim = its minimum (throttle stick low) unless `throttleCentre` (rover/boat, see
 *  centredThrottle); other trims = the captured centre clamped into [min, max]. Aux channels are written up to
 *  `channels` (default MAX_CH; pass maxChannels(px4) for CH17-18 on PX4); mapped sticks always are (rcMap only allows
 *  >16 on PX4). */
export function captureValues(c: Capture, map: Record<Axis, number>, opts: { throttleCentre?: boolean; channels?: number } = {}): Record<string, number> {
  const sticks = new Set(AXES.map((a) => map[a]))
  const out: Record<string, number> = {}
  const aux = opts.channels ?? MAX_CH
  for (let ch = 1; ch <= Math.max(aux, ...sticks); ch++) {
    const r = range(c, ch)
    if (!(sticks.has(ch) ? r >= MIN_STICK_RANGE : ch <= aux && r >= AUX_MIN_RANGE)) continue
    const mn = c.min[ch - 1], mx = c.max[ch - 1], centre = c.trim[ch - 1] ?? (mn + mx) / 2
    out[`RC${ch}_MIN`] = mn
    out[`RC${ch}_MAX`] = mx
    out[`RC${ch}_TRIM`] = ch === map.throttle && !opts.throttleCentre ? mn : Math.round(clamp(centre, mn, mx))
  }
  return out
}
