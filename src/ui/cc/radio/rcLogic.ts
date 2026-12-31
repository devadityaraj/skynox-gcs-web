// Pure RC logic for the Radio tab: per-channel calibration from parameters, PWM normalisation, switch positions,
// Mode 1/2 stick layout. Channel mapping and the calibration capture/validation live in core (vehicle/rcCal.ts) and are
// re-exported here. No React or vehicle objects (tests/ui-radio.test.ts).
export * from '../../../core/vehicle/rcCal'
import { type Axis, RC_LIMITS, manualChannelOk, maxChannels, validPwm } from '../../../core/vehicle/rcCal'

/** A PWM's position on the 900–2100 µs channel bar, in percent (clamped to the bar). */
export const barPct = (x: number) => Math.max(0, Math.min(100, ((x - 900) / 1200) * 100))
/** What a channel row writes to the DOM for a PWM sample: the live bar from trim to the value, the readout and the
 *  meter's aria value; null for an invalid sample (nothing is painted, the last good one stays). */
export function paintValues(pwm: number | undefined, trim: number): { left: string; width: string; text: string; ariaNow: string } | null {
  if (!validPwm(pwm)) return null
  return { left: `${barPct(Math.min(pwm, trim))}%`, width: `${Math.abs(barPct(pwm) - barPct(trim))}%`, text: String(pwm), ariaNow: String(pwm) }
}

// ---- channels beyond 16: the user adds channel numbers (settings radio.extraChannels) to assign them to controls ----

/** Saved added channels → valid (1…32), unique, ascending. */
export const normExtra = (x: unknown): number[] =>
  Array.isArray(x) ? [...new Set(x.filter((n): n is number => typeof n === 'number' && manualChannelOk(n)))].sort((a, b) => a - b) : []
/** Channel bars: the adapter's channels (CH1–CH16 ArduPilot, CH1–CH18 PX4) plus the added ones beyond. */
export const barChannels = (px4: boolean, extra: number[]) => [...Array.from({ length: maxChannels(px4) }, (_, i) => i + 1), ...extra.filter((n) => n > maxChannels(px4))]
/** The transmitter's channel pickers offer CH1…N: N = the adapter's limit, or the highest added channel (max 32). */
export const pickerCount = (px4: boolean, extra: number[]) => Math.min(RC_LIMITS.manual, Math.max(maxChannels(px4), ...extra))
/** The "Add channel…" field: a channel number to add, or why it cannot be. */
export function parseChannel(text: string, px4: boolean, extra: number[]): { ch: number } | { error: string } {
  const n = Number(text.trim())
  // digits only: no "0x18" or "2e1"
  if (!/^\s*\d+\s*$/.test(text) || !manualChannelOk(n)) return { error: `Enter a channel number from 1 to ${RC_LIMITS.manual}.` }
  if (n <= maxChannels(px4) || extra.includes(n)) return { error: `CH${n} is already in the list.` }
  return { ch: n }
}
/** Remove an added channel; a control assigned to a channel the pickers no longer offer is unassigned (0). */
export function removeExtra(extra: number[], controls: Record<string, number>, ch: number, px4: boolean) {
  const next = extra.filter((n) => n !== ch), max = pickerCount(px4, next)
  return { extra: next, controls: Object.fromEntries(Object.entries(controls).map(([id, c]) => [id, c > max ? 0 : c])) }
}
/** Why a channel shows no data (tooltip / aria). Over MAVLink only CH1–CH18 can carry live data (RC_CHANNELS). */
export const noDataReason = (ch: number) => ch > RC_LIMITS.mavlink
  ? `CH${ch}: no data on this link. MAVLink carries at most ${RC_LIMITS.mavlink} channels, so CH${ch} can be assigned to a control but never shows live data.`
  : `CH${ch}: no data on this link. The receiver or the autopilot does not send this channel (MAVLink carries at most ${RC_LIMITS.mavlink} channels).`
/** Calibration values (captureValues) split into those this autopilot has parameters for and the channels it has none for. */
export function splitCalValues(values: Record<string, number>, has: (name: string) => boolean) {
  const write: Record<string, number> = {}, skipped = new Set<number>()
  for (const [k, x] of Object.entries(values)) { if (has(k)) write[k] = x; else skipped.add(Number(/^RC(\d+)_/.exec(k)?.[1])) }
  return { write, skipped: [...skipped].sort((a, b) => a - b) }
}

/** Parameter lookup: returns undefined when the vehicle doesn't have the parameter. */
export type Get = (name: string) => number | undefined

export interface ChanCal { min: number; trim: number; max: number; rev: boolean; dz: number }
/** Reversal parameter: ArduPilot RCx_REVERSED (0/1), PX4 RCx_REV (1 / -1). */
export const revParam = (ch: number, px4: boolean) => (px4 ? `RC${ch}_REV` : `RC${ch}_REVERSED`)
export const revValue = (reversed: boolean, px4: boolean) => (px4 ? (reversed ? -1 : 1) : reversed ? 1 : 0)

/** Calibration of channel `ch` from RCx_MIN / MAX / TRIM, reversal and RCx_DZ, with safe defaults. */
export function chanCal(get: Get, ch: number, px4: boolean): ChanCal {
  let min = get(`RC${ch}_MIN`) ?? 1000, max = get(`RC${ch}_MAX`) ?? 2000
  if (!(max > min)) { min = 1000; max = 2000 }
  const trim = Math.max(min, Math.min(max, get(`RC${ch}_TRIM`) ?? (min + max) / 2))
  const r = get(revParam(ch, px4))
  return { min, trim, max, rev: px4 ? r === -1 : r === 1, dz: get(`RC${ch}_DZ`) ?? 0 }
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x))

/** Centred stick → -1…1 around trim (each side scaled to its own half), reversal applied; 0 without valid data. */
export function normPwm(pwm: number | undefined, c: Pick<ChanCal, 'min' | 'trim' | 'max' | 'rev'>): number {
  if (!validPwm(pwm)) return 0
  const lo = c.trim - c.min, hi = c.max - c.trim
  const n = pwm >= c.trim ? (hi > 0 ? (pwm - c.trim) / hi : 0) : lo > 0 ? (pwm - c.trim) / lo : 0
  return clamp(c.rev ? -n : n, -1, 1)
}

/** Throttle-style (unipolar) channel → 0…1 from min to max, reversal applied; 0 without valid data. */
export function norm01(pwm: number | undefined, c: Pick<ChanCal, 'min' | 'max' | 'rev'>): number {
  if (!validPwm(pwm) || !(c.max > c.min)) return 0
  const n = clamp((pwm - c.min) / (c.max - c.min), 0, 1)
  return c.rev ? 1 - n : n
}

/** Stick offset on screen, -1…1 (x: left → right, y: up → down). Throttle: high PWM = up. Pitch: ArduPilot's pitch
 *  channel is inverted (stick forward / up = LOW PWM), PX4 is calibrated by QGC so that stick forward = HIGH PWM
 *  (after reversal). Roll and yaw: high PWM = right. */
export function axisPos(axis: Axis, pwm: number | undefined, cal: Pick<ChanCal, 'min' | 'trim' | 'max' | 'rev'>, px4: boolean): number {
  if (axis === 'throttle') return -(2 * norm01(pwm, cal) - 1)
  if (axis === 'pitch' && px4) return -normPwm(pwm, cal)
  return normPwm(pwm, cal)
}

/** 2-position switch: 0 below 1500 µs, 1 from 1500; null without data. */
export const switch2 = (pwm: number | undefined): 0 | 1 | null => (!validPwm(pwm) ? null : pwm < 1500 ? 0 : 1)
/** 3-position switch: 0 below 1300 µs, 1 for 1300–1700, 2 above 1700; null without data. */
export const switch3 = (pwm: number | undefined): 0 | 1 | 2 | null => (!validPwm(pwm) ? null : pwm < 1300 ? 0 : pwm > 1700 ? 2 : 1)

export type StickMode = 1 | 2
/** Which axis each gimbal shows. Mode 2: left = throttle (up/down) + yaw, right = pitch + roll. Mode 1: left = pitch + yaw, right = throttle + roll. */
export function stickLayout(mode: StickMode): { left: { x: Axis; y: Axis }; right: { x: Axis; y: Axis } } {
  return mode === 1 ? { left: { x: 'yaw', y: 'pitch' }, right: { x: 'roll', y: 'throttle' } } : { left: { x: 'yaw', y: 'throttle' }, right: { x: 'roll', y: 'pitch' } }
}

/** Graphic transmitter controls with their kind; the user assigns each a channel (settings.radio.controls). */
export type ControlKind = 'sw2' | 'sw3' | 'pot' | 'slider'
export const TX_CONTROLS: { id: string; kind: ControlKind; label: string }[] = [
  { id: 'SA', kind: 'sw2', label: 'SA (2-pos switch)' }, { id: 'SB', kind: 'sw3', label: 'SB (3-pos switch)' },
  { id: 'SC', kind: 'sw3', label: 'SC (3-pos switch)' }, { id: 'SD', kind: 'sw2', label: 'SD (2-pos switch)' },
  { id: 'S1', kind: 'pot', label: 'S1 (knob)' }, { id: 'S2', kind: 'pot', label: 'S2 (knob)' },
  { id: 'LS', kind: 'slider', label: 'LS (left slider)' }, { id: 'RS', kind: 'slider', label: 'RS (right slider)' },
]

/** Joystick RC override bookkeeping. `holder` is the vehicle the last override was actually sent to (null = none);
 *  `now` is the vehicle overrides would go to and whether override mode is on. Returns the vehicle that must get the
 *  release (zeroed RC_CHANNELS_OVERRIDE) — the holder, once overriding stops or the target changes — and the holder
 *  that remains. Unmount = { vehicle: null, overriding: false }. ArduPilot with RC_OVERRIDE_TIME = -1 keeps the last
 *  override forever, so the release must reach the vehicle that holds it, not whichever one is active now. */
export function overrideStep<V>(holder: V | null, now: { vehicle: V | null; overriding: boolean }): { release: V | null; holder: V | null } {
  if (!holder) return { release: null, holder: null }
  if (now.overriding && now.vehicle === holder) return { release: null, holder }
  return { release: holder, holder: null }
}

/** RC input is live: channels reported, at least one carrying a real PWM, and a packet in the last 3 s. */
export const rcLive = (rc: { channels: number[]; count: number; t: number }, now: number) => rc.count > 0 && rc.channels.some(validPwm) && now - rc.t < 3000
