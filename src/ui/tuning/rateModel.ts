// Pure logic for the Rateprofile sub-tab: which rate fields each firmware has, Betaflight display ↔ CLI units and the
// per-rates_type input max, and the curves (all maths from src/core/tuning/rates). Tested in tests/ui-tuning-v5b.test.ts.
import { BF_RATES_TYPES, BF_RATE_DISPLAY, bfRate, apAcroRate, px4AcroRate, sampleCurve, type BfRatesType } from '../../core/tuning/rates'
import { bfRateFieldMax, findField, type FieldMeta } from '../../core/tuning/fields'
import type { Axis } from '../../core/tuning/sliders'

export type RateKind = 'betaflight' | 'ardupilot' | 'px4'
type Get = (n: string) => number | undefined

/** One row of the rate table: label, the axis whose colour it uses, its parameter per column, and its curve. */
export interface RateRow { id: string; label: string; axis: Axis; cells: Record<string, string>; curve: (get: Get) => ((x: number) => number) | null }
export interface RateCol { id: string; label: string; unit?: string }

/** The active Betaflight rates type (CLI enum index → name; unknown → BETAFLIGHT). */
export const bfRatesType = (v: number | undefined): BfRatesType => BF_RATES_TYPES[v ?? 0] ?? 'BETAFLIGHT'

const BF_KEY = { rc_rate: 'rcRate', srate: 'rate', expo: 'expo' } as const
/** Field metadata for a Betaflight rate field under `type`: shown in Configurator units (div = 1 / BF_RATE_DISPLAY
 *  factor, so NumberField's display ↔ stored conversion is exact for whole CLI numbers) and capped by bfRateFieldMax. */
export function bfRateMeta(type: BfRatesType, name: string): FieldMeta {
  const f = findField(name)!
  const k = /_(rc_rate|srate|expo)$/.exec(name)?.[1] as keyof typeof BF_KEY | undefined
  if (!k) return f
  const factor = BF_RATE_DISPLAY[type][BF_KEY[k]]
  const unit = factor === 10 ? 'deg/s' : undefined
  return { ...f, max: bfRateFieldMax(type, name), div: 1 / factor, unit }
}

const BF_AXES: Axis[] = ['roll', 'pitch', 'yaw']
const LABEL: Record<Axis, string> = { roll: 'Roll', pitch: 'Pitch', yaw: 'Yaw' }

/** The rc_rate / srate / expo cells above `type`'s max, clamped to it (Betaflight clamps them on boot, so staging the
 *  clamp makes the preview match what flies). The other values are kept as they are. */
export function bfClampForType(type: BfRatesType, get: Get): Record<string, number> {
  const out: Record<string, number> = {}
  for (const a of BF_AXES) for (const k of ['rc_rate', 'srate', 'expo']) {
    const n = `${a}_${k}`, v = get(n), max = bfRateFieldMax(type, n)
    if (v !== undefined && v > max) out[n] = max
  }
  return out
}

export type Clamps = Record<string, { from: number; to: number }>
/** Values to stage when rates_type changes: first undo earlier clamps that are still in place (the cell still holds
 *  the clamped value, so a manual edit since then is kept), then clamp for the new type. Returns the clamps made now,
 *  each with the value it replaced, so switching away and back never leaves a silent clamp. */
export function bfTypeChange(type: BfRatesType, get: Get, prev: Clamps): { values: Record<string, number>; clamps: Clamps } {
  const restore = Object.fromEntries(Object.entries(prev).filter(([n, c]) => get(n) === c.to).map(([n, c]) => [n, c.from]))
  const at = (n: string) => (n in restore ? restore[n] : get(n))
  const now = bfClampForType(type, at)
  return {
    values: { ...restore, ...now },
    clamps: Object.fromEntries(Object.entries(now).map(([n, to]) => [n, { from: at(n)!, to }])),
  }
}

/** Columns and rows per firmware. Missing parameters drop out later (presentRates). */
export function rateSpec(kind: RateKind, type: BfRatesType = 'BETAFLIGHT'): { cols: RateCol[]; rows: RateRow[] } {
  if (kind === 'betaflight') {
    return {
      cols: [{ id: 'rc', label: 'RC rate' }, { id: 'super', label: 'Super rate' }, { id: 'expo', label: 'Expo' }, { id: 'limit', label: 'Rate limit', unit: 'deg/s' }],
      rows: BF_AXES.map((a) => ({
        id: a, label: LABEL[a], axis: a, cells: { rc: `${a}_rc_rate`, super: `${a}_srate`, expo: `${a}_expo`, limit: `${a}_rate_limit` },
        curve: (get) => {
          const rc = get(`${a}_rc_rate`), rate = get(`${a}_srate`), expo = get(`${a}_expo`)
          if (rc === undefined || rate === undefined || expo === undefined) return null
          const r = { rcRate: rc, rate, expo, rateLimit: get(`${a}_rate_limit`), quickRcExpo: get('quickrates_rc_expo') === 1 }
          return (x) => bfRate(type, r, x)
        },
      })),
    }
  }
  if (kind === 'ardupilot') {
    // Copter 4.2+: ACRO_*_RATE (deg/s) + ACRO_*_EXPO (input_expo). Older firmware's ACRO_RP_P / ACRO_YAW_P are shown but
    // have no curve here (the core models the 4.2+ formula only).
    const row = (id: string, label: string, axis: Axis, pre: 'RP' | 'Y', old: string): RateRow => ({
      id, label, axis, cells: { rate: `ACRO_${pre}_RATE`, expo: `ACRO_${pre}_EXPO`, p: old },
      curve: (get) => { const rate = get(`ACRO_${pre}_RATE`); return rate === undefined ? null : (x) => apAcroRate(x, rate, get(`ACRO_${pre}_EXPO`) ?? 0) },
    })
    return { cols: [{ id: 'rate', label: 'Max rate', unit: 'deg/s' }, { id: 'expo', label: 'Expo' }, { id: 'p', label: 'Acro P (old)' }], rows: [row('rp', 'Roll & pitch', 'roll', 'RP', 'ACRO_RP_P'), row('yaw', 'Yaw', 'yaw', 'Y', 'ACRO_YAW_P')] }
  }
  // PX4 MC acro: per-axis max, shared roll/pitch expo and super expo, yaw's own
  const px = (a: Axis, max: string, expo: string, sup: string): RateRow => ({
    id: a, label: LABEL[a], axis: a, cells: { max, expo, super: sup },
    curve: (get) => { const m = get(max); return m === undefined ? null : (x) => px4AcroRate(x, m, get(expo) ?? 0, get(sup) ?? 0) },
  })
  return {
    cols: [{ id: 'max', label: 'Max rate', unit: 'deg/s' }, { id: 'expo', label: 'Expo' }, { id: 'super', label: 'Super expo' }],
    rows: [px('roll', 'MC_ACRO_R_MAX', 'MC_ACRO_EXPO', 'MC_ACRO_SUPEXPO'), px('pitch', 'MC_ACRO_P_MAX', 'MC_ACRO_EXPO', 'MC_ACRO_SUPEXPO'), px('yaw', 'MC_ACRO_Y_MAX', 'MC_ACRO_EXPO_Y', 'MC_ACRO_SUPEXPOY')],
  }
}

/** Keep only the columns with at least one present parameter, and rows with at least one present cell. */
export function presentRates(spec: { cols: RateCol[]; rows: RateRow[] }, has: (n: string) => boolean) {
  const cols = spec.cols.filter((c) => spec.rows.some((r) => r.cells[c.id] && has(r.cells[c.id])))
  const rows = spec.rows.filter((r) => cols.some((c) => r.cells[c.id] && has(r.cells[c.id])))
  return { cols, rows }
}

/** Plot data per row from the core curves: 101 points over the stick range and the full-stick rate. */
export function rateCurves(rows: RateRow[], get: Get) {
  return rows.flatMap((r) => { const f = r.curve(get); return f ? [{ id: r.id, label: r.label, axis: r.axis, points: sampleCurve(f), max: Math.round(f(1)), at: f }] : [] })
}
