// Auto PID hard safety layer: per-firmware allow-lists and limits, applied AFTER the rules (never by the AI), the
// forbidden-parameter guard, canApply, and the undo snapshot. Pure.
import { findField, clampStep } from '../tuning/fields'

export type Firmware = 'ardupilot' | 'px4' | 'betaflight'
export type Risk = 'low' | 'medium' | 'high'
export type ParamValue = number | string
export type ParamSnapshot = Record<string, ParamValue | undefined>

/** Where a value comes from: a firmware document, our own conservative choice, or computed from other proposed values. */
export type Source = 'documented' | 'heuristic' | 'derived'
/** One proposed change. `after` is numeric (Betaflight enums as their table index, e.g. rates_type 3 = ACTUAL).
 *  `ref` names the document for 'documented'. Changes sharing a `group` must be applied all together or not at all. */
export interface Change { name: string; before: ParamValue | undefined; after: number; reason: string; risk: Risk; source: Source; ref?: string; group?: string; capped?: boolean }

type Kind = 'gain' | 'filter' | 'battery' | 'other'
/** min/max in stored units (what Auto PID may propose); `rel` = allowed [low, high] multiple of the current value per
 *  application AND of the baseline value (before the first Auto PID change), for gains/filters; `step` rounds the
 *  proposed value; `fw` = the range an undo may write back (defaults to the generous envelope [min(min, 0), 2 x max]:
 *  documented ArduPilot ranges are advisory and boards legitimately hold values beyond them, e.g. MOT_BAT_VOLT_MAX 58.8 on
 *  14S; restoreRisk flags anything outside the propose range for a typed confirmation instead);
 *  `off` = the value the parameter's own documentation defines as "disabled", which an undo may restore without a warning. */
export interface Limit { min: number; max: number; step: number; kind: Kind; risk: Risk; rel?: readonly [number, number]; fw?: readonly [number, number]; off?: number }

const GAIN_REL = [0.5, 1.5] as const, FILTER_REL = [0.5, 2] as const
const L = (min: number, max: number, step: number, kind: Kind, risk: Risk, rel?: readonly [number, number]): Limit => ({ min, max, step, kind, risk, rel })
/** Limit with min/max/step from the tuning field metadata (src/core/tuning/fields.ts). */
const F = (name: string, kind: Kind, risk: Risk, rel?: readonly [number, number]): Limit => {
  const m = findField(name)
  if (!m) throw new Error(`no field metadata for ${name}`)
  return L(m.min, m.max, m.step, kind, risk, rel)
}

const AP: Record<string, Limit> = {}
for (const a of ['RLL', 'PIT', 'YAW']) {
  for (const t of ['P', 'I', 'D', 'FF']) AP[`ATC_RAT_${a}_${t}`] = F(`ATC_RAT_${a}_${t}`, 'gain', 'medium', GAIN_REL)
  for (const t of ['FLTT', 'FLTD', 'FLTE']) AP[`ATC_RAT_${a}_${t}`] = F(`ATC_RAT_${a}_${t}`, 'filter', 'medium', FILTER_REL)
  AP[`ATC_ANG_${a}_P`] = L(3, 12, 0.1, 'gain', 'medium', GAIN_REL) // ArduPilot param docs: Range 3.000 12.000
}
Object.assign(AP, {
  ATC_ACCEL_R_MAX: L(0, 180000, 100, 'other', 'low'), ATC_ACCEL_P_MAX: L(0, 180000, 100, 'other', 'low'), ATC_ACCEL_Y_MAX: L(0, 72000, 100, 'other', 'low'), // param docs
  ATC_INPUT_TC: L(0, 1, 0.01, 'other', 'low'),
  MOT_THST_EXPO: { ...L(-0.5, 1, 0.01, 'other', 'medium'), fw: [-1, 2] }, // docs Range -1..1
  // 0 = "no filtering (not recommended!)" per the parameter docs for both filters: never proposed, flagged on undo
  INS_GYRO_FILTER: { ...F('INS_GYRO_FILTER', 'filter', 'medium', FILTER_REL), min: 20 }, INS_ACCEL_FILTER: { ...L(1, 256, 1, 'filter', 'low'), fw: [0, 256] },
  ACRO_RP_RATE: F('ACRO_RP_RATE', 'other', 'low'), ACRO_RP_EXPO: F('ACRO_RP_EXPO', 'other', 'low'), ACRO_Y_RATE: F('ACRO_Y_RATE', 'other', 'low'), ACRO_Y_EXPO: { ...F('ACRO_Y_EXPO', 'other', 'low'), fw: [-1, 1.9] }, // docs Range -1..0.95
  // ArduPilot parameter docs (apm.pdef.json): BATT_ARM_VOLT "Set to 0 to allow arming at any voltage", BATT_LOW_VOLT and
  // BATT_CRT_VOLT "Set to 0 to disable" (no documented range); MOT_BAT_VOLT_MAX "0 = Disabled", Range 6–53;
  // MOT_BAT_VOLT_MIN "0 = Disabled", Range 6–42
  // Proposals never use the off value (propose minimum 1 V / 6 V); it only comes back through an undo of the pilot's own value.
  BATT_ARM_VOLT: { ...L(1, 70, 0.01, 'battery', 'low'), fw: [0, 70], off: 0 }, BATT_LOW_VOLT: { ...L(1, 70, 0.01, 'battery', 'low'), fw: [0, 70], off: 0 }, BATT_CRT_VOLT: { ...L(1, 70, 0.01, 'battery', 'low'), fw: [0, 70], off: 0 },
  MOT_BAT_VOLT_MAX: { ...L(6, 53, 0.01, 'other', 'medium'), fw: [0, 70], off: 0 }, MOT_BAT_VOLT_MIN: { ...L(6, 42, 0.01, 'other', 'medium'), fw: [0, 70], off: 0 }, // doc Range advisory: 13S/14S recommend > 53
})

const PX4: Record<string, Limit> = {}
for (const a of ['ROLL', 'PITCH', 'YAW']) {
  PX4[`MC_${a}RATE_P`] = L(0.01, a === 'YAW' ? 0.6 : 0.5, 0.005, 'gain', 'medium', GAIN_REL) // mc_rate_control_params.c ranges
  PX4[`MC_${a}RATE_I`] = L(0, 1.5, 0.005, 'gain', 'medium', GAIN_REL)
  PX4[`MC_${a}RATE_D`] = { ...L(0, 0.01, 0.0001, 'gain', 'medium', GAIN_REL), fw: [0, 1] } // unverified range
  PX4[`MC_${a}RATE_FF`] = L(0, 0.5, 0.01, 'gain', 'medium', GAIN_REL)
  PX4[`MC_${a}_P`] = L(0, a === 'YAW' ? 5 : 12, 0.1, 'gain', 'medium', GAIN_REL)
}
Object.assign(PX4, {
  MC_ACRO_R_MAX: L(0, 1800, 5, 'other', 'low'), MC_ACRO_P_MAX: L(0, 1800, 5, 'other', 'low'), MC_ACRO_Y_MAX: L(0, 1800, 5, 'other', 'low'),
  MPC_TILTMAX_AIR: L(20, 89, 1, 'other', 'low'), MPC_ACC_HOR: L(2, 15, 0.1, 'other', 'low'), MPC_XY_VEL_MAX: L(0, 20, 0.5, 'other', 'low'),
  IMU_GYRO_CUTOFF: L(20, 1000, 1, 'filter', 'medium', [0.5, 1.5]), IMU_DGYRO_CUTOFF: L(10, 1000, 1, 'filter', 'medium', FILTER_REL),
  BAT1_N_CELLS: { ...L(1, 14, 1, 'other', 'low'), fw: [0, 50] }, BAT1_V_CHARGED: { ...L(3.6, 4.4, 0.01, 'other', 'low'), fw: [0, 5] }, BAT1_V_EMPTY: { ...L(3.0, 3.8, 0.01, 'battery', 'low'), fw: [0, 5] },
})

const BF: Record<string, Limit> = {}
for (const k of ['master_multiplier', 'pi_gain', 'i_gain', 'd_gain', 'dmax_gain', 'feedforward_gain']) BF[`simplified_${k}`] = F(`simplified_${k}`, 'gain', 'medium', GAIN_REL)
for (const k of ['gyro_filter_multiplier', 'dterm_filter_multiplier']) BF[`simplified_${k}`] = F(`simplified_${k}`, 'filter', 'medium', FILTER_REL)
for (const a of ['roll', 'pitch', 'yaw']) {
  for (const k of ['p', 'i', 'd', 'd_min', 'd_max']) BF[`${k}_${a}`] = F(`${k}_${a}`, 'gain', 'medium', GAIN_REL)
  BF[`f_${a}`] = F(`f_${a}`, 'gain', 'medium', GAIN_REL)
  for (const k of ['rc_rate', 'srate', 'expo']) BF[`${a}_${k}`] = F(`${a}_${k}`, 'other', 'medium')
}
for (const f of ['gyro_lpf1_static_hz', 'gyro_lpf1_dyn_min_hz', 'gyro_lpf1_dyn_max_hz', 'gyro_lpf2_static_hz', 'dterm_lpf1_static_hz', 'dterm_lpf1_dyn_min_hz', 'dterm_lpf1_dyn_max_hz', 'dterm_lpf2_static_hz']) BF[f] = F(f, 'filter', 'medium', FILTER_REL)
Object.assign(BF, {
  rates_type: F('rates_type', 'other', 'medium'),
  dshot_idle_value: { ...L(450, 1000, 10, 'other', 'medium'), fw: [0, 2000] }, // BF range 0..2000 (0.01 %); never proposed below 4.5 %
  motor_output_limit: { ...L(50, 100, 1, 'other', 'low'), fw: [1, 100] },
  vbat_min_cell_voltage: { ...L(300, 400, 1, 'battery', 'low'), fw: [0, 500] }, vbat_warning_cell_voltage: { ...L(320, 420, 1, 'battery', 'low'), fw: [0, 500] }, vbat_max_cell_voltage: { ...L(400, 450, 1, 'other', 'low'), fw: [0, 500] }, // fw ranges unverified
})

/** Every parameter Auto PID may ever propose, per firmware, with its hard limits. Nothing else can be proposed. */
export const LIMITS: Record<Firmware, Readonly<Record<string, Limit>>> = { ardupilot: AP, px4: PX4, betaflight: BF }
export const allowList = (fw: Firmware) => Object.keys(LIMITS[fw])
/** The limit of an allow-listed name (own keys only, so "constructor" / "__proto__" are never limits). */
export const limitOf = (fw: Firmware, name: string): Limit | undefined => (Object.hasOwn(LIMITS, fw) && Object.hasOwn(LIMITS[fw], name) ? LIMITS[fw][name] : undefined)

/** Never proposed, even if a rule or an allow-list edit asked for it: arming/failsafe, GPS/compass/EKF/AHRS, serial/CAN,
 *  outputs/motor mapping, RC input. Defence in depth on top of the allow-lists. */
const FORBIDDEN = /^(ARMING_|FS_|.*_FS_|BATT\d?_FS|FENCE_|GPS|GND_|COMPASS_|MAG_|EK[23F]|EKF|AHRS_|SERIAL|CAN_|SERVO|OUT\d|PWM_|MOT_PWM|MOT_SPIN_ARM|RC\d|RCMAP_|RC_MAP|RC_|COM_|NAV_DLL|NAV_RCL|CBRK_|SYS_|SENS_|CAL_|failsafe|serial|gps|mag_|acc_|rx_|map|feature|motor_pwm|dshot_bidir|beeper|osd|vtx|small_angle|arm_|rc_|deadband|mixer)/i
export const isForbidden = (name: string) => FORBIDDEN.test(name)

const RISKS: Risk[] = ['low', 'medium', 'high']
const close = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b))
/** A board value as a number (Betaflight enum text such as "ACTUAL" or "ON" as its table index). */
export const paramNumber = (v: ParamValue | undefined, name: string, fw: Firmware): number | undefined => {
  if (typeof v === 'number') return v
  if (v === undefined) return undefined
  const opts = fw === 'betaflight' ? findField(name)?.options : undefined
  const i = opts ? opts.indexOf(v.toUpperCase()) : -1
  return i >= 0 ? i : Number.isFinite(+v) ? +v : undefined
}

/** The window a gain/filter may move to in one application: rel × the current value, intersected with rel × the baseline
 *  (value before the first Auto PID change) so repeated applications cannot compound. `undefined` = no relative limit
 *  (or no positive current value); `null` = no room left within the baseline limit. */
export function capWindow(fw: Firmware, name: string, cur: number | undefined, base: number | undefined): { lo: number; hi: number; byBase: boolean } | null | undefined {
  const lim = limitOf(fw, name)
  if (!lim?.rel || cur === undefined || !(cur > 0)) return undefined
  let lo = cur * lim.rel[0], hi = cur * lim.rel[1], byBase = false
  if (base !== undefined && base > 0) {
    if (base * lim.rel[0] > lo) { lo = base * lim.rel[0]; byBase = true }
    if (base * lim.rel[1] < hi) { hi = base * lim.rel[1]; byBase = true }
  }
  return lo > hi * (1 + 1e-9) ? null : { lo, hi, byBase }
}

/** Apply the hard limits to rule output: allow-list + forbidden guard, one change per name, only parameters the board
 *  reported, min/max, the per-application and cumulative (vs `baseline`) relative cap (capped → risk high, reason says so),
 *  battery thresholds never lowered, steps, no-ops dropped, and groups all-or-nothing. */
export function enforceLimits(fw: Firmware, wanted: Change[], params: ParamSnapshot, baseline?: ParamSnapshot): { changes: Change[]; notes: string[] } {
  const changes: Change[] = [], notes: string[] = [], seen = new Set<string>(), failed = new Map<string, string>()
  const skip = (c: Change, why: string) => { notes.push(why); if (c.group && !failed.has(c.group)) failed.set(c.group, why) }
  for (const c0 of wanted) {
    if (seen.has(c0.name)) { skip(c0, `${c0.name} was proposed twice; only the first is kept.`); continue }
    seen.add(c0.name)
    const lim = limitOf(fw, c0.name)
    if (!lim || isForbidden(c0.name)) { skip(c0, `${c0.name} is not on the Auto PID allow-list; skipped.`); continue }
    if (!(c0.name in params) || params[c0.name] === undefined) { skip(c0, `${c0.name} is not on this board; skipped.`); continue }
    if (!Number.isFinite(c0.after)) { skip(c0, `${c0.name}: no valid value could be calculated; skipped.`); continue }
    const cur = paramNumber(params[c0.name], c0.name, fw)
    let after = c0.after, reason = c0.reason, risk = c0.risk, capped = false
    if (lim.rel && cur === 0 && after !== 0 && lim.kind === 'gain') { skip(c0, `${c0.name} is 0 now; Auto PID does not switch on a disabled term.`); continue }
    const win = capWindow(fw, c0.name, cur, paramNumber(baseline?.[c0.name], c0.name, fw))
    if (win === null) { skip(c0, `${c0.name} is already at the Auto PID limit of ${lim.rel![0]}–${lim.rel![1]}× its original value. Further changes need AutoTune.`); continue }
    if (win && (after > win.hi || after < win.lo)) {
      after = Math.min(win.hi, Math.max(win.lo, after)); capped = true; risk = 'high'
      reason += win.byBase ? ` Capped at ${lim.rel![0]}–${lim.rel![1]}× its value before the first Auto PID change. Further changes need AutoTune.` : ` Capped to ${lim.rel![0]}–${lim.rel![1]}× the current value per step; apply again after a test flight to go further.`
      if (win.byBase) notes.push(`${c0.name}: Further changes need AutoTune.`)
    }
    if (after < lim.min || after > lim.max) { after = Math.min(lim.max, Math.max(lim.min, after)); reason += ` Limited to its safe range ${lim.min}–${lim.max}.` }
    after = clampStep(after, lim.min, lim.max, lim.step)
    if (win) { // step rounding must not push it back outside the window
      if (after > win.hi + 1e-12) after = clampStep(after - lim.step, lim.min, lim.max, lim.step)
      if (after < win.lo - 1e-12) after = clampStep(after + lim.step, lim.min, lim.max, lim.step)
      if (after > win.hi + 1e-12 || after < win.lo - 1e-12) { skip(c0, `${c0.name}: its safe range ${lim.min}–${lim.max} cannot be reached within one Auto PID step from ${cur}; skipped.`); continue }
    }
    // the caps may only shorten a move, never reverse it (a value already outside the baseline window would be pushed back)
    if (cur !== undefined && c0.after !== cur && !close(after, cur) && Math.sign(after - cur) !== Math.sign(c0.after - cur)) { skip(c0, `${c0.name} is already outside the Auto PID range around its original value; use AutoTune.`); continue }
    if (lim.kind === 'battery' && cur !== undefined && cur > 0 && after < cur) { skip(c0, `${c0.name}: will not lower a battery warning (${cur} → ${after}); change it yourself if your pack needs it.`); continue }
    if (cur !== undefined && close(cur, after)) continue
    changes.push({ ...c0, before: params[c0.name], after, reason, risk: RISKS[Math.max(RISKS.indexOf(risk), RISKS.indexOf(lim.risk))], ...(capped ? { capped } : {}) })
  }
  for (const [g, why] of failed) notes.push(`The ${g} changes go together, so none of them were proposed (${why.replace(/\.$/, '')}).`)
  return { changes: changes.filter((c) => !c.group || !failed.has(c.group)), notes }
}

/** A proposal may be applied only when disarmed and connected (the UI enforces this; this is the shared rule). */
export function canApply(state: { armed: boolean; connected?: boolean }): { ok: true } | { ok: false; reason: string } {
  if (state.connected === false) return { ok: false, reason: 'The vehicle is not connected.' }
  if (state.armed) return { ok: false, reason: 'Disarm the vehicle before changing its tuning.' }
  return { ok: true }
}

// ---------------- undo ----------------

/** Versioned, JSON-serialisable record of the values a proposal changes, taken before applying. */
export interface TuneSnapshot { version: 1; firmware: Firmware; takenAt?: string; values: Record<string, ParamValue> }

/** Snapshot of the current values of `names` (missing names are left out). `takenAt` is passed in (ISO time) so this stays pure. */
export function takeSnapshot(fw: Firmware, names: readonly string[], params: ParamSnapshot, takenAt?: string): TuneSnapshot {
  const values: Record<string, ParamValue> = {}
  for (const n of names) { const v = params[n]; if (v !== undefined) values[n] = v }
  return { version: 1, firmware: fw, ...(takenAt ? { takenAt } : {}), values }
}

/** Why `name = v` may not be written back by an undo (null = fine): only allow-listed, non-forbidden names; numbers finite
 *  and inside the firmware's range; text only for a Betaflight enum field and only one of its option names. */
export function restoreProblem(fw: Firmware, name: string, v: unknown): string | null {
  const lim = limitOf(fw, name)
  if (!lim || isForbidden(name)) return `${name} is not an Auto PID parameter`
  if (typeof v === 'number') {
    const [lo, hi] = lim.fw ?? [Math.min(lim.min, 0), 2 * lim.max]
    return Number.isFinite(v) && v >= lo && v <= hi ? null : `${name} = ${v} is outside ${lo}–${hi}`
  }
  const opts = fw === 'betaflight' ? findField(name)?.options : undefined
  return typeof v === 'string' && opts?.includes(v.toUpperCase()) ? null : `${name} = ${String(v)} is not a valid value`
}

/** For the undo table: why a (valid) restore value deserves a warning, i.e. it lies outside the range Auto PID itself
 *  would propose (e.g. dshot_idle_value 0, INS_GYRO_FILTER 0 = no filtering); null = inside it, or the parameter's
 *  documented "disabled" value (`off`, e.g. MOT_BAT_VOLT_MIN 0), since restoring a disabled feature is what undo is for. */
export function restoreRisk(fw: Firmware, name: string, v: ParamValue): string | null {
  const lim = limitOf(fw, name)
  if (!lim || typeof v !== 'number' || v === lim.off) return null
  return v < lim.min || v > lim.max ? `${name} = ${v} is outside the range Auto PID proposes (${lim.min}–${lim.max})` : null
}

/** True only when `snap` holds exactly the before values of `proposal` (same firmware, same names, equal values), so the
 *  UI offers undo only for a snapshot stored together with its proposal. */
export function snapshotMatchesProposal(snap: TuneSnapshot, proposal: { firmware: Firmware; changes: Pick<Change, 'name' | 'before'>[] }): boolean {
  if (!snap || typeof snap.values !== 'object' || snap.values === null || Array.isArray(snap.values)) return false
  const keys = Object.keys(snap.values)
  if (snap.firmware !== proposal.firmware || keys.length !== proposal.changes.length) return false
  return proposal.changes.every((c) => {
    if (!Object.hasOwn(snap.values, c.name)) return false
    const v = snap.values[c.name], b = c.before
    return v === b || (typeof v === 'number' && typeof b === 'number' && close(v, b))
  })
}

/** The exact parameter set to write to restore `snap`: every valid snapshot value (see restoreProblem; invalid entries are
 *  dropped) that differs from `current` (all of them when `current` is not given). */
export function diffToRestore(snap: TuneSnapshot, current?: ParamSnapshot): Record<string, ParamValue> {
  const out: Record<string, ParamValue> = {}
  for (const [k, v] of Object.entries(snap.values)) {
    if (restoreProblem(snap.firmware, k, v)) continue
    const c = current?.[k]
    if (current && c !== undefined && (c === v || (typeof c === 'number' && typeof v === 'number' && close(c, v)) || String(c).toUpperCase() === String(v).toUpperCase())) continue
    out[k] = v
  }
  return out
}

/** Parse a stored snapshot (JSON); throws on anything that is not a version-1 snapshot or holds a value an undo may not
 *  write (see restoreProblem). */
export function parseSnapshot(json: string): TuneSnapshot {
  const s = JSON.parse(json) as TuneSnapshot
  if (!s || s.version !== 1 || !['ardupilot', 'px4', 'betaflight'].includes(s.firmware) || typeof s.values !== 'object' || s.values === null || Array.isArray(s.values)) throw new Error('Not an Auto PID snapshot (version 1)')
  for (const [k, v] of Object.entries(s.values)) {
    const why = restoreProblem(s.firmware, k, v)
    if (why) throw new Error(`Snapshot rejected: ${why}`)
  }
  return s
}
