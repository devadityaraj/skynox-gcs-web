// PID slider maths: Betaflight simplified tuning (exact port) and a simple firmware-neutral table scaler. Pure.

import type { BfParams } from './filters'

export type Axis = 'roll' | 'pitch' | 'yaw'
const AXES: Axis[] = ['roll', 'pitch', 'yaw']

/** One Betaflight axis. Betaflight 4.4/4.5 CLI names: p = p_<axis>, i = i_<axis>, d = d_min_<axis> (D at rest,
 *  "Derivative"), dMax = d_<axis> (peak D, "D Max"), f = f_<axis>. (2025.12+ renamed them d_<axis> / d_max_<axis>.) */
export interface BfAxisPid { p: number; i: number; d: number; dMax: number; f: number }
export type BfPids = Record<Axis, BfAxisPid>

/** Betaflight 4.4/4.5 firmware defaults (PID_*_DEFAULT and D_MIN_DEFAULT in flight/pid.h); the sliders scale these. */
export const BF_BASE_PIDS: BfPids = {
  roll: { p: 45, i: 80, d: 30, dMax: 40, f: 120 },
  pitch: { p: 47, i: 84, d: 34, dMax: 46, f: 125 },
  yaw: { p: 45, i: 80, d: 0, dMax: 0, f: 120 },
}

/** Slider settings in CLI units (100 = 1.00x). simplified_pids_mode: 0 OFF, 1 RP, 2 RPY. */
export const BF_SLIDER_DEFAULTS = {
  simplified_pids_mode: 2, simplified_master_multiplier: 100, simplified_pi_gain: 100, simplified_i_gain: 100,
  simplified_d_gain: 100, simplified_dmax_gain: 100, simplified_feedforward_gain: 100,
  simplified_pitch_d_gain: 100, simplified_pitch_pi_gain: 100,
}
export type BfSliders = typeof BF_SLIDER_DEFAULTS

const f = Math.fround
const mul = (...xs: number[]) => xs.reduce((acc, x) => f(acc * x))
const gain = (v: number, max: number) => Math.min(max, Math.max(0, Math.trunc(v))) // C constrain(int, ...) truncates

/** PIDs the Betaflight sliders produce, ported from Betaflight 4.4/4.5 src/main/config/simplified_tuning.c
 *  calculateNewPidValues (called by applySimplifiedTuningPids), float32 maths in firmware order. Axes the mode leaves
 *  alone (all when OFF, yaw when RP) keep their `current` values. */
export function bfSliderPids(sliders: Partial<BfSliders>, base: BfPids = BF_BASE_PIDS, current: BfPids = base): BfPids {
  const s = { ...BF_SLIDER_DEFAULTS, ...sliders }, pct = (v: number) => f(v / 100)
  const master = pct(s.simplified_master_multiplier), pi = pct(s.simplified_pi_gain), dG = pct(s.simplified_d_gain)
  const ff = pct(s.simplified_feedforward_gain), iG = pct(s.simplified_i_gain)
  const out = { roll: { ...current.roll }, pitch: { ...current.pitch }, yaw: { ...current.yaw } }
  AXES.forEach((ax, i) => {
    if (!s.simplified_pids_mode || i > s.simplified_pids_mode) return
    const b = base[ax], pitchD = ax === 'pitch' ? pct(s.simplified_pitch_d_gain) : 1, ppi = ax === 'pitch' ? pct(s.simplified_pitch_pi_gain) : 1
    const dminRatio = b.d > 0 ? f(1 + mul(f((b.dMax - b.d) / b.d), pct(s.simplified_dmax_gain))) : 1
    out[ax] = {
      p: gain(mul(b.p, master, pi, ppi), 250),
      i: gain(mul(b.i, master, pi, iG, ppi), 250),
      dMax: gain(mul(b.d, master, dG, pitchD, dminRatio), 250),
      d: gain(mul(b.d, master, dG, pitchD), 250),
      f: gain(mul(b.f, master, ppi, ff), 1000),
    }
  })
  return out
}

// Betaflight 4.5 sensors/gyro.h and flight/pid.h defaults and limits used by the filter sliders
const GYRO_LPF1_DYN_MIN_HZ_DEFAULT = 250, GYRO_LPF1_DYN_MAX_HZ_DEFAULT = 500, GYRO_LPF2_HZ_DEFAULT = 500
const DTERM_LPF1_DYN_MIN_HZ_DEFAULT = 75, DTERM_LPF1_DYN_MAX_HZ_DEFAULT = 150, DTERM_LPF2_HZ_DEFAULT = 150
const DYN_LPF_MAX_HZ = 1000, LPF_MAX_HZ = 1000

/** Filter cutoffs the Betaflight filter sliders produce, ported from Betaflight 4.4/4.5 simplified_tuning.c
 *  calculateNewGyroFilterValues / calculateNewDTermFilterValues (C int maths). Each block runs only when
 *  simplified_gyro_filter / simplified_dterm_filter is on; a cutoff that is 0 (off) stays 0, and dyn max is only
 *  rescaled when dyn min is non-zero, as in the firmware. Returns a copy; other keys are untouched. */
export function bfSliderFilters(p: BfParams): BfParams {
  const out = { ...p }, on = (k: string) => ['1', 'ON'].includes(String(p[k]))
  const scale = (def: number, m: number, max: number) => Math.min(max, Math.max(0, Math.trunc(def * m / 100)))
  const nz = (k: string) => Number(p[k] ?? 0) !== 0
  const run = (pre: 'gyro' | 'dterm', min: number, max: number, lpf2: number) => {
    const m = Number(p[`simplified_${pre}_filter_multiplier`] ?? 100)
    if (nz(`${pre}_lpf1_dyn_min_hz`)) { out[`${pre}_lpf1_dyn_min_hz`] = scale(min, m, DYN_LPF_MAX_HZ); out[`${pre}_lpf1_dyn_max_hz`] = scale(max, m, DYN_LPF_MAX_HZ) }
    if (nz(`${pre}_lpf1_static_hz`)) out[`${pre}_lpf1_static_hz`] = scale(min, m, LPF_MAX_HZ)
    if (nz(`${pre}_lpf2_static_hz`)) out[`${pre}_lpf2_static_hz`] = scale(lpf2, m, LPF_MAX_HZ)
  }
  if (on('simplified_gyro_filter')) run('gyro', GYRO_LPF1_DYN_MIN_HZ_DEFAULT, GYRO_LPF1_DYN_MAX_HZ_DEFAULT, GYRO_LPF2_HZ_DEFAULT)
  if (on('simplified_dterm_filter')) run('dterm', DTERM_LPF1_DYN_MIN_HZ_DEFAULT, DTERM_LPF1_DYN_MAX_HZ_DEFAULT, DTERM_LPF2_HZ_DEFAULT)
  return out
}

/** A generic rate-PID row (ArduPilot ATC_RAT_*_P/I/D/FF, PX4 MC_*RATE_P/I/D/FF). */
export interface PidRow { p: number; i: number; d: number; ff: number }
/** Multipliers, 1 = unchanged: master -> P,I,D,FF; pdBalance -> D * b and P / b (more damping vs more P);
 *  piGain -> P,I; dGain -> D; ff -> FF; pitchRollRatio -> every pitch term. Yaw gets all but pitchRollRatio. */
export interface Scale { master?: number; pdBalance?: number; piGain?: number; dGain?: number; ff?: number; pitchRollRatio?: number }

/** Firmware-neutral slider scaling of an ArduPilot/PX4 rate table. Returns new unrounded values; round with clampStep. */
export function scaleTable(t: Record<Axis, PidRow>, s: Scale): Record<Axis, PidRow> {
  const { master = 1, pdBalance = 1, piGain = 1, dGain = 1, ff = 1, pitchRollRatio = 1 } = s
  const row = (r: PidRow, k: number): PidRow => ({
    p: r.p * master * piGain / pdBalance * k, i: r.i * master * piGain * k, d: r.d * master * dGain * pdBalance * k, ff: r.ff * master * ff * k,
  })
  return { roll: row(t.roll, 1), pitch: row(t.pitch, pitchRollRatio), yaw: row(t.yaw, 1) }
}
