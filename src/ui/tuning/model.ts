// Pure UI logic for the PID Tuning page (Control Center Tuning tab and the Betaflight FPV panel): which PID columns a
// firmware has and their parameter / CLI names, Betaflight D naming detection, field metadata, dirty tracking, slider
// previews and the NumberField input rules. All maths comes from src/core/tuning; nothing here re-implements it.
import { BF_BASE_PIDS, bfSliderPids, scaleTable, type Axis, type BfPids, type BfSliders, type PidRow, type Scale } from '../../core/tuning/sliders'
import { clampStep, findField, type FieldMeta } from '../../core/tuning/fields'
import type { ParamMeta } from '../services/paramMeta'

export type Col = 'p' | 'i' | 'd' | 'dMax' | 'ff' | 'k'
export const AXES: Axis[] = ['roll', 'pitch', 'yaw']
export const AXIS_LABEL: Record<Axis, string> = { roll: 'Roll', pitch: 'Pitch', yaw: 'Yaw' }
export const COL_LABEL: Record<Col, string> = { p: 'P', i: 'I', d: 'D', dMax: 'D Max', ff: 'Feedforward', k: 'K' }

/** A PID table: its columns in order and the parameter / CLI name of each cell (undefined = no such cell). */
export interface TableSpec { id: string; title: string; cols: Col[]; name: (a: Axis, c: Col) => string | undefined }

// ---------- MAVLink tables ----------
const AP_AX: Record<Axis, string> = { roll: 'RLL', pitch: 'PIT', yaw: 'YAW' }
const AP_COL: Partial<Record<Col, string>> = { p: 'P', i: 'I', d: 'D', ff: 'FF' }
const apRate = (id: string, title: string, pre: string): TableSpec => ({ id, title, cols: ['p', 'i', 'd', 'ff'], name: (a, c) => (AP_COL[c] ? `${pre}${AP_AX[a]}_${AP_COL[c]}` : undefined) })
/** ArduPilot Copter / Heli: ATC_RAT_RLL|PIT|YAW_P|I|D|FF. */
export const AP_COPTER = apRate('copter', 'Rate controller', 'ATC_RAT_')
/** ArduPilot QuadPlane VTOL: Q_A_RAT_* (same layout as Copter). */
export const AP_QUADPLANE = apRate('quadplane', 'VTOL rate controller (Q_A_RAT)', 'Q_A_RAT_')
/** ArduPilot Plane: RLL_RATE_*, PTCH_RATE_*, and YAW_RATE_* (4.5+, when the yaw rate controller exists). */
export const AP_PLANE: TableSpec = { id: 'plane', title: 'Fixed-wing rate controller', cols: ['p', 'i', 'd', 'ff'], name: (a, c) => (AP_COL[c] ? `${{ roll: 'RLL', pitch: 'PTCH', yaw: 'YAW' }[a]}_RATE_${AP_COL[c]}` : undefined) }
/** PX4 multicopter: MC_ROLLRATE_P|I|D|FF|K (and PITCH / YAW). */
export const PX4_MC: TableSpec = { id: 'px4', title: 'Rate controller', cols: ['p', 'i', 'd', 'ff', 'k'], name: (a, c) => (c === 'dMax' ? undefined : `MC_${a.toUpperCase()}RATE_${c === 'ff' ? 'FF' : c.toUpperCase()}`) }

/** The rate tables a MAVLink vehicle shows (rover/boat have none: their steering controller stays in the sections).
 *  PX4: the MC_* rate table only for multicopters and VTOLs (MC_* params do nothing on a fixed-wing or rover). */
export function mavTables(firmware: 'ardupilot' | 'px4', vclass: string): TableSpec[] {
  if (firmware === 'px4') return vclass === 'copter' || vclass === 'vtol' ? [PX4_MC] : []
  if (vclass === 'vtol') return [AP_QUADPLANE, AP_PLANE]
  if (vclass === 'plane') return [AP_PLANE]
  if (vclass === 'rover' || vclass === 'boat') return []
  return [AP_COPTER]
}

/** Keep only the columns (and drop a table entirely) for which the vehicle has at least one parameter. */
export function presentColumns(t: TableSpec, has: (name: string) => boolean): TableSpec | null {
  const cols = t.cols.filter((c) => AXES.some((a) => { const n = t.name(a, c); return !!n && has(n) }))
  return cols.length ? { ...t, cols, name: (a, c) => { const n = t.name(a, c); return n && has(n) ? n : undefined } } : null
}

// ---------- Betaflight ----------
/** Betaflight D naming as reported by the board: 4.4/4.5 d_min_<axis> (base D) + d_<axis> (D Max); 2025.12+ d_<axis>
 *  (base D) + d_max_<axis> (D Max); older boards only d_<axis>. Detected from the names `get` returned, never assumed. */
export type BfNaming = '4.4' | '2025' | 'legacy'
export function bfNaming(names: Iterable<string>): BfNaming {
  const s = new Set(names)
  return s.has('d_max_roll') ? '2025' : s.has('d_min_roll') ? '4.4' : 'legacy'
}
export function bfTable(naming: BfNaming): TableSpec {
  const cols: Col[] = naming === 'legacy' ? ['p', 'i', 'd', 'ff'] : ['p', 'i', 'd', 'dMax', 'ff']
  return {
    id: 'betaflight', title: 'PID settings', cols, name: (a, c) => {
      if (c === 'p') return `p_${a}`
      if (c === 'i') return `i_${a}`
      if (c === 'ff') return `f_${a}`
      if (c === 'd') return naming === '4.4' ? `d_min_${a}` : `d_${a}`
      if (c === 'dMax') return naming === '4.4' ? `d_${a}` : naming === '2025' ? `d_max_${a}` : undefined
      return undefined
    },
  }
}
/** Every PID-table name for the naming (the CLI `get` list uses all three so detection can see what exists). */
export const BF_PID_NAMES = AXES.flatMap((a) => [`p_${a}`, `i_${a}`, `d_${a}`, `d_min_${a}`, `d_max_${a}`, `f_${a}`])
export const BF_SLIDER_NAMES: (keyof BfSliders)[] = ['simplified_pids_mode', 'simplified_master_multiplier', 'simplified_pi_gain', 'simplified_i_gain', 'simplified_d_gain', 'simplified_dmax_gain', 'simplified_feedforward_gain', 'simplified_pitch_d_gain', 'simplified_pitch_pi_gain']
/** Rate-profile fields (copied by "Copy rate profile"; edited on the Rateprofile tab in V5b). */
export const BF_RATE_NAMES = ['rates_type', 'quickrates_rc_expo', ...AXES.flatMap((a) => [`${a}_rc_rate`, `${a}_srate`, `${a}_expo`, `${a}_rate_limit`])]

const BF_COL_KEY: Partial<Record<Col, keyof BfPids['roll']>> = { p: 'p', i: 'i', d: 'd', dMax: 'dMax', ff: 'f' }
/** The board's values as a BfPids table (missing cells read as the firmware default, so the slider maths has inputs). */
export function bfPidsFrom(t: TableSpec, get: (n: string) => number | undefined): BfPids {
  const out = { roll: { ...BF_BASE_PIDS.roll }, pitch: { ...BF_BASE_PIDS.pitch }, yaw: { ...BF_BASE_PIDS.yaw } }
  for (const a of AXES) for (const c of t.cols) { const k = BF_COL_KEY[c], n = t.name(a, c), v = n ? get(n) : undefined; if (k && v !== undefined) out[a][k] = v }
  return out
}
/** BfPids → { cli name: value } for the table's cells. */
export function bfValuesOf(t: TableSpec, p: BfPids): Record<string, number> {
  const out: Record<string, number> = {}
  for (const a of AXES) for (const c of t.cols) { const k = BF_COL_KEY[c], n = t.name(a, c); if (k && n) out[n] = p[a][k] }
  return out
}
/** The PID values the Betaflight sliders give (core bfSliderPids from the firmware base, keeping axes the mode leaves alone). */
export const bfSliderPreview = (t: TableSpec, sliders: Partial<BfSliders>, current: BfPids) => bfValuesOf(t, bfSliderPids(sliders, BF_BASE_PIDS, current))
/** Configurator's "sliders off": the table no longer equals what the sliders produce (someone edited PIDs by hand). */
export function bfSlidersOff(t: TableSpec, sliders: Partial<BfSliders>, table: Record<string, number | undefined>): boolean {
  if (!Number(sliders.simplified_pids_mode ?? 0)) return false
  const cur = bfPidsFrom(t, (n) => table[n])
  const want = bfSliderPreview(t, sliders, cur)
  return Object.entries(want).some(([n, v]) => table[n] !== undefined && table[n] !== v)
}

/** `set` lines for a Betaflight save of `edits` (cli name → value), all in the current profile. Sliders are saved as
 *  their simplified_* values plus the PIDs they produce (computed here with the core maths), never with
 *  `simplified_tuning apply`: that also re-applies the gyro / D-term filter sliders (on by default) and would reset
 *  hand-set filter cutoffs the user never confirmed. */
export const bfSaveCommands = (edits: Record<string, number>): string[] => Object.entries(edits).map(([k, v]) => `set ${k} = ${bfCliValue(k, v)}`)

/** Which Betaflight-family boards the PID page serves: Betaflight only (INAV / EmuFlight / Rotorflight use other
 *  settings); "Reset to defaults" only on 4.3–4.5, whose defaults BF_BASE_PIDS / BF_SLIDER_DEFAULTS are. */
export function bfSupport(info: { variant?: string; version?: string } | null | undefined): { ok: boolean; reason?: string; resetBlocked?: string } {
  if (!info || info.variant !== 'BTFL') return { ok: false, reason: `PID Tuning supports Betaflight; use the CLI tab for ${info?.variant ?? 'this firmware'}.` }
  const [maj, min] = (info.version ?? '').split('.').map(Number)
  const verified = maj === 4 && min >= 3 && min <= 5
  return { ok: true, resetBlocked: verified ? undefined : 'Defaults for this firmware version aren\'t verified yet' }
}
/** Value as the CLI expects it: enum settings (simplified_pids_mode, rates_type…) by name, numbers as numbers. */
export const bfCliValue = (name: string, v: number) => findField(name)?.options?.[v] ?? String(v)
/** A `get` value as a number: numeric text, or the index of an enum name in the field's options (undefined if neither). */
export function bfNumber(name: string, text: string): number | undefined {
  const n = Number(text)
  if (text.trim() && Number.isFinite(n)) return n
  const i = findField(name)?.options?.findIndex((o) => o.toUpperCase() === text.trim().toUpperCase()) ?? -1
  return i >= 0 ? i : undefined
}
/** A CLI reply that means the command failed. */
export const bfCliError = (out: string) => /invalid|error|unknown|not found/i.test(out)

/** Known firmware defaults of the MAVLink rate tables, for "Reset to defaults": ArduPilot Copter 4.5
 *  (AC_AttitudeControl_Multi.h) for multicopters only, and PX4 1.14 (mc_rate_control_params.c) for multicopters and
 *  VTOLs. Heli (TradHeli), Sub and QuadPlane (Q_A_RAT_* come from the quadplane defaults table) have different defaults
 *  and Plane's vary by release: none are listed, so their reset is blocked rather than writing wrong gains. */
const ATC_COPTER = { RLL_P: 0.135, RLL_I: 0.135, RLL_D: 0.0036, RLL_FF: 0, PIT_P: 0.135, PIT_I: 0.135, PIT_D: 0.0036, PIT_FF: 0, YAW_P: 0.18, YAW_I: 0.018, YAW_D: 0, YAW_FF: 0 }
const PX4_MC_DEFAULTS: Record<string, number> = {
  ...Object.fromEntries(['ROLL', 'PITCH'].flatMap((a) => [[`MC_${a}RATE_P`, 0.15], [`MC_${a}RATE_I`, 0.2], [`MC_${a}RATE_D`, 0.003], [`MC_${a}RATE_FF`, 0], [`MC_${a}RATE_K`, 1]])),
  MC_YAWRATE_P: 0.2, MC_YAWRATE_I: 0.1, MC_YAWRATE_D: 0, MC_YAWRATE_FF: 0, MC_YAWRATE_K: 1,
}
export function mavDefaults(firmware: 'ardupilot' | 'px4', vclass: string): Record<string, number> {
  if (firmware === 'px4') return vclass === 'copter' || vclass === 'vtol' ? PX4_MC_DEFAULTS : {}
  return vclass === 'copter' ? Object.fromEntries(Object.entries(ATC_COPTER).map(([k, v]) => [`ATC_RAT_${k}`, v])) : {}
}
/** Defaults for the given names: { values } for the known ones, `unknown` lists the rest (left unchanged). */
export function knownDefaults(names: string[], defaults: Record<string, number>) {
  const values: Record<string, number> = {}, unknown: string[] = []
  for (const n of names) if (n in defaults) values[n] = defaults[n]; else unknown.push(n)
  return { values, unknown }
}

// ---------- MAVLink sliders (firmware-neutral, core scaleTable) ----------
export const AP_SLIDERS: { key: keyof Scale; label: string; tip: string }[] = [
  { key: 'master', label: 'Master', tip: 'Scales P, I, D and FF together.' },
  { key: 'pdBalance', label: 'PD balance', tip: 'Right: more D (damping) and less P. Left: more P, less D.' },
  { key: 'piGain', label: 'P & I gain', tip: 'Scales P and I: tracking and attitude hold.' },
  { key: 'dGain', label: 'D gain', tip: 'Scales D: damping of overshoot (more motor heat and noise).' },
  { key: 'ff', label: 'Feedforward', tip: 'Scales FF: response to stick movement.' },
  { key: 'pitchRollRatio', label: 'Pitch : roll', tip: 'Every pitch term relative to roll.' },
]
const AP_ROW: Partial<Record<Col, keyof PidRow>> = { p: 'p', i: 'i', d: 'd', ff: 'ff' }
/** A MAVLink table's slider preview: core scaleTable of the baseline (the table when a slider first moved), each
 *  changed cell rounded to its field step and range with clampStep. A cell the sliders leave unchanged keeps its exact
 *  baseline value (never snapped, so it is not marked dirty). Cells the table lacks are left out. */
export function apSliderPreview(t: TableSpec, baseline: Record<string, number | undefined>, s: Scale, meta: (n: string) => FieldMeta): Record<string, number> {
  const rows = {} as Record<Axis, PidRow>
  for (const a of AXES) rows[a] = { p: 0, i: 0, d: 0, ff: 0, ...Object.fromEntries(t.cols.flatMap((c) => { const k = AP_ROW[c], n = t.name(a, c); return k && n && baseline[n] !== undefined ? [[k, baseline[n]]] : [] })) }
  const scaled = scaleTable(rows, s)
  const out: Record<string, number> = {}
  for (const a of AXES) for (const c of t.cols) {
    const k = AP_ROW[c], n = t.name(a, c)
    if (k && n && baseline[n] !== undefined) { const m = meta(n); out[n] = scaled[a][k] === baseline[n] ? baseline[n]! : clampStep(scaled[a][k], m.min, m.max, m.step) }
  }
  return out
}

// ---------- fields, edits ----------
export interface ParamRange { min?: number; max?: number; step?: number; tip?: string; label?: string; unit?: string; options?: readonly string[] }
const num = (x: unknown) => { const n = Number(x); return x !== undefined && x !== '' && Number.isFinite(n) ? n : undefined }
/** ParamRange from a vehicle parameter's metadata. An enum (integer Values keys) is never a free number: keys exactly
 *  0..n-1 become options (a Select), any other integer keys bound the field to smallest…largest key in steps of 1. */
export function paramRange(pm?: ParamMeta): ParamRange | undefined {
  if (!pm) return undefined
  const r: ParamRange = { min: num(pm.Range?.low), max: num(pm.Range?.high), step: num(pm.Increment), tip: pm.Description, label: pm.DisplayName, unit: pm.Units }
  const keys = Object.keys(pm.Values ?? {}).map(Number).sort((a, b) => a - b)
  if (keys.length && keys.every(Number.isInteger)) {
    if (keys.every((k, i) => k === i)) r.options = keys.map((k) => pm.Values![String(k)])
    else Object.assign(r, { min: keys[0], max: keys[keys.length - 1], step: 1 })
  }
  // a bitmask (integer bit numbers) is a whole number from 0 to all bits set
  const bits = Object.keys(pm.Bitmask ?? {}).map(Number)
  if (!r.options && bits.length && bits.every((b) => Number.isInteger(b) && b >= 0)) Object.assign(r, { min: 0, max: 2 ** (Math.max(...bits) + 1) - 1, step: 1 })
  return r
}
/** Field metadata for a name: core BF_FIELDS / AP_FIELDS, Q_A_RAT_* via its ATC_RAT_* twin, else the vehicle's
 *  parameter metadata (range / increment / description), else a permissive default. */
export function fieldMeta(name: string, pm?: ParamRange): FieldMeta {
  const f = findField(name) ?? (name.startsWith('Q_A_RAT_') ? findField(name.replace('Q_A_RAT_', 'ATC_RAT_')) : undefined)
  if (f) return { ...f, name }
  if (pm?.options) return { name, label: pm.label ?? name, min: 0, max: pm.options.length - 1, step: 1, options: pm.options, unit: pm.unit, tip: pm.tip ?? '' }
  return { name, label: pm?.label ?? name, min: pm?.min ?? 0, max: pm?.max ?? 1e6, step: pm?.step ?? 0.0001, unit: pm?.unit, tip: pm?.tip ?? '' }
}

/** Staged edits that really differ from the vehicle / board values (dirty set). */
export function diffEdits(edits: Record<string, number>, current: (n: string) => number | undefined): Record<string, number> {
  return Object.fromEntries(Object.entries(edits).filter(([n, v]) => current(n) !== v))
}
/** Merge new values into the edits, dropping the ones equal to the current value. */
export function mergeEdits(edits: Record<string, number>, values: Record<string, number>, current: (n: string) => number | undefined): Record<string, number> {
  return diffEdits({ ...edits, ...values }, current)
}

// ---------- NumberField rules ----------
const shown = (v: number, m: FieldMeta) => (m.div ? v / m.div : v)
/** Text shown for a stored value (div applied, float noise stripped). Values from the board are never snapped. */
export const fieldText = (v: number | undefined, m: FieldMeta) => (v === undefined || !Number.isFinite(v) ? '' : String(+shown(v, m).toPrecision(10)))
/** ArrowUp/Down or wheel: one step (×10 with Shift) from the current value, clamped and snapped. */
export const stepValue = (v: number, m: FieldMeta, dir: 1 | -1, big = false) => clampStep(v + dir * m.step * (big ? 10 : 1), m.min, m.max, m.step)
/** Wheel: only while the input has focus (a stray scroll over the page never changes a gain). null = ignore. */
export const wheelValue = (v: number, m: FieldMeta, deltaY: number, focused: boolean, big = false): number | null => (!focused || !deltaY ? null : stepValue(v, m, deltaY < 0 ? 1 : -1, big))
/** NumberField commit on Enter / blur: text that still reads as the current value (untouched, typed back, or the same
 *  number written differently: "0.13530", "0,1353") commits nothing, so a blur never snaps a board value to the step
 *  (0.1353 stays 0.1353) or stages it. */
export function commitField(text: string, value: number | undefined, m: FieldMeta): { value: number } | { error: string } | { unchanged: true } {
  const t = text.trim().replace(',', '.'), n = Number(t)
  if (value !== undefined && t !== '' && Number.isFinite(n) && n === +shown(value, m).toPrecision(10)) return { unchanged: true }
  return commitText(text, m)
}

/** Typed text on commit: a number is scaled back by div and clamped with clampStep; anything else is an error. */
export function commitText(text: string, m: FieldMeta): { value: number } | { error: string } {
  const t = text.trim().replace(',', '.')
  const n = Number(t)
  if (!t || !Number.isFinite(n)) return { error: 'Enter a number' }
  return { value: clampStep(m.div ? n * m.div : n, m.min, m.max, m.step) }
}
