// Pure logic for the Filter sub-tab: the sample rate each firmware filters at, and the filter chain split into stages
// for the response graph. All filters and responses come from src/core/tuning/filters (this file only picks the
// parameters and composes stages). Tested in tests/ui-tuning-v5b.test.ts.
import { apGyroChain, apHarmonicNotch, apRateFilters, bfDtermChain, bfGyroChain, bfLpf, bfNotch, biquadLpf, notch, sweep, type ApParams, type BfParams, type Chain } from '../../core/tuning/filters'

export interface LoopRates { gyroHz: number; loopHz: number; source: string; estimated: boolean }
export interface Stage { id: string; label: string; chain: Chain }
export interface Band { label: string; from: number; to: number; kind: 'lpf' | 'notch' }
/** One graph: sample rate, the stages (each highlighted on its own), the whole chain, and shaded bands. `totalAlt` is
 *  the chain with the dynamic low-pass at its max cutoff (its min is `total`). */
export interface FilterView { id: string; label: string; fs: number; stages: Stage[]; total: Chain; totalAlt?: Chain; bands: Band[]; note?: string }

type Get = (n: string) => number | undefined
const n0 = (v: number | undefined) => (v !== undefined && Number.isFinite(v) ? v : 0)

// ---------- the editable fields, grouped (only reported ones are shown) ----------
export interface FieldGroup { title: string; names: string[] }
const lpfNames = (p: 'gyro' | 'dterm') => [`${p}_lpf1_type`, `${p}_lpf1_static_hz`, `${p}_lpf1_dyn_min_hz`, `${p}_lpf1_dyn_max_hz`, `${p}_lpf1_dyn_expo`, `${p}_lpf2_type`, `${p}_lpf2_static_hz`]
export const BF_FILTER_SLIDERS = ['simplified_gyro_filter', 'simplified_gyro_filter_multiplier', 'simplified_dterm_filter', 'simplified_dterm_filter_multiplier']
export const BF_FILTER_GROUPS: FieldGroup[] = [
  { title: 'Gyro low-pass', names: lpfNames('gyro') },
  { title: 'Gyro notch', names: ['gyro_notch1_hz', 'gyro_notch1_cutoff', 'gyro_notch2_hz', 'gyro_notch2_cutoff'] },
  { title: 'Dynamic notch', names: ['dyn_notch_count', 'dyn_notch_q', 'dyn_notch_min_hz', 'dyn_notch_max_hz'] },
  { title: 'D-term low-pass', names: lpfNames('dterm') },
  { title: 'D-term notch', names: ['dterm_notch_hz', 'dterm_notch_cutoff'] },
]
const hn = (p: string) => ['ENABLE', 'MODE', 'FREQ', 'BW', 'ATT', 'HMNCS', 'REF', 'OPTS', 'FM_RAT'].map((k) => p + k)
export const AP_FILTER_GROUPS: FieldGroup[] = [
  { title: 'Gyro', names: ['INS_GYRO_FILTER', 'INS_FAST_SAMPLE', 'INS_GYRO_RATE'] },
  { title: 'Harmonic notch 1', names: hn('INS_HNTCH_') },
  { title: 'Harmonic notch 2', names: hn('INS_HNTC2_') },
  { title: 'Rate PID filters', names: ['RLL', 'PIT', 'YAW'].flatMap((a) => ['FLTT', 'FLTE', 'FLTD'].map((k) => `ATC_RAT_${a}_${k}`)) },
  // were in the old "Filters (gyro, notch)" section: kept here so nothing is lost
  { title: 'Other', names: ['INS_ACCEL_FILTER', 'FFT_ENABLE'] },
]
export const PX4_FILTER_GROUPS: FieldGroup[] = [
  { title: 'Gyro', names: ['IMU_GYRO_CUTOFF', 'IMU_GYRO_NF0_FRQ', 'IMU_GYRO_NF0_BW', 'IMU_GYRO_RATEMAX'] },
  { title: 'D-term', names: ['IMU_DGYRO_CUTOFF', 'MC_DTERM_CUTOFF'] },
]

// ---------- sample rates ----------
/** Betaflight: PID loop = 1e6 / MSP_STATUS cycle time (µs), gyro = PID loop × pid_process_denom. Without a cycle
 *  time: an 8 kHz gyro (the common default) and the PID loop from the denominator. */
export function bfLoopRates(cycleTimeUs: number | undefined, denom: number | undefined): LoopRates {
  const d = denom && denom > 0 ? denom : 1
  // ponytail: one sample rate per view; Betaflight 4.3+ may run some gyro stages at the PID loop rate when denom > 1
  const caveat = d > 1 ? '; with pid_process_denom > 1 some gyro stages may run at the PID loop rate (not modelled per stage)' : ''
  if (cycleTimeUs && cycleTimeUs > 0) {
    // the measured cycle jitters (126 µs for an 8 kHz loop): snap gyro = PID × denom to the nearest Betaflight gyro rate
    const measured = (1e6 / cycleTimeUs) * d
    const near = BF_GYRO_RATES.reduce((a, b) => (Math.abs(b - measured) < Math.abs(a - measured) ? b : a))
    const gyro = Math.abs(near - measured) / near <= 0.05 ? near : Math.round(measured)
    return { gyroHz: gyro, loopHz: Math.round(gyro / d), source: `gyro ${gyro} Hz from the MSP status cycle time ${cycleTimeUs} µs × pid_process_denom ${d}, PID loop ${Math.round(gyro / d)} Hz${caveat}`, estimated: false }
  }
  return { gyroHz: 8000, loopHz: Math.round(8000 / d), source: `Assumed 8 kHz gyro (no cycle time from the board) ÷ pid_process_denom ${d}${caveat}`, estimated: true }
}
/** Betaflight gyro sample rates (GYRO_RATE_* in the firmware). */
const BF_GYRO_RATES = [1000, 1100, 3200, 6400, 6664, 8000, 9000, 32000]
/** ArduPilot: gyro filters run at INS_GYRO_RATE (0..3 = 1/2/4/8 kHz, fast sampling) or, without it, the main loop;
 *  the rate-PID filters run at SCHED_LOOP_RATE (default 400 Hz). */
export function apLoopRates(get: Get): LoopRates {
  const loop = get('SCHED_LOOP_RATE'), g = get('INS_GYRO_RATE')
  const loopHz = loop && loop > 0 ? loop : 400
  // INS_GYRO_RATE only applies with fast sampling on (INS_FAST_SAMPLE ≠ 0); otherwise the gyro runs at ~1 kHz
  const fast = get('INS_FAST_SAMPLE')
  if (!fast) return { gyroHz: 1000, loopHz, source: `About 1 kHz gyro (INS_FAST_SAMPLE ${fast === undefined ? 'not reported' : 'off'}), loop ${loopHz} Hz${loop ? ' (SCHED_LOOP_RATE)' : ' (default)'}`, estimated: true }
  if (g !== undefined && g >= 0 && g <= 3) return { gyroHz: 1000 * 2 ** g, loopHz, source: `Gyro ${1000 * 2 ** g} Hz (INS_GYRO_RATE ${g}), loop ${loopHz} Hz${loop ? ' (SCHED_LOOP_RATE)' : ' (default)'}`, estimated: !loop }
  return { gyroHz: loopHz, loopHz, source: `Loop ${loopHz} Hz${loop ? ' (SCHED_LOOP_RATE)' : ' (assumed default)'}; INS_GYRO_RATE not reported`, estimated: !loop }
}
/** PX4: gyro filters run at the sensor FIFO rate; IMU_GYRO_RATEMAX (the published rate) is the closest reported value. */
export function px4LoopRates(get: Get): LoopRates {
  const r = get('IMU_GYRO_RATEMAX')
  return r && r > 0 ? { gyroHz: r, loopHz: r, source: `${r} Hz (IMU_GYRO_RATEMAX; the filters run at the sensor rate, which can be higher)`, estimated: true } : { gyroHz: 1000, loopHz: 1000, source: 'Assumed 1 kHz (IMU_GYRO_RATEMAX not reported)', estimated: true }
}

// ---------- chains split into stages ----------
const lpfLabel = (type: unknown, hz: number) => `${typeof type === 'string' ? type : ['PT1', 'BIQUAD', 'PT2', 'PT3'][Number(type)] ?? 'PT1'} ${hz} Hz`

/** Betaflight gyro or D-term view. Values are CLI numbers (lpf types as option index). */
export function bfFilterView(p: BfParams, which: 'gyro' | 'dterm', rates: LoopRates): FilterView {
  const fs = which === 'gyro' ? rates.gyroHz : rates.loopHz
  const c = which === 'gyro' ? bfGyroChain(p, fs) : bfDtermChain(p, fs)
  const num = (k: string) => n0(Number(p[k]))
  const st: Stage[] = []
  const l1 = c.dynLpf ? c.dynLpf[0] : num(`${which}_lpf1_static_hz`)
  if (l1 > 0) st.push({ id: 'lpf1', label: `LPF1 ${lpfLabel(p[`${which}_lpf1_type`], l1)}${c.dynLpf ? ' (dynamic min)' : ''}`, chain: bfLpf(p[`${which}_lpf1_type`], l1, fs) })
  const l2 = num(`${which}_lpf2_static_hz`)
  if (l2 > 0) st.push({ id: 'lpf2', label: `LPF2 ${lpfLabel(p[`${which}_lpf2_type`], l2)}`, chain: bfLpf(p[`${which}_lpf2_type`], l2, fs) })
  const notches = which === 'gyro' ? [1, 2].map((k) => [`Notch ${k}`, `gyro_notch${k}_hz`, `gyro_notch${k}_cutoff`]) : [['Notch', 'dterm_notch_hz', 'dterm_notch_cutoff']]
  for (const [label, hz, cut] of notches) { const ch = bfNotch(num(hz), num(cut), fs); if (ch.length) st.push({ id: hz, label: `${label} ${num(hz)} Hz`, chain: ch }) }
  const bands: Band[] = []
  if (c.dynLpf) bands.push({ label: `Dynamic LPF1 ${c.dynLpf[0]}–${c.dynLpf[1]} Hz`, from: c.dynLpf[0], to: c.dynLpf[1], kind: 'lpf' })
  if (c.dynNotch) bands.push({ label: `Dynamic notch ×${c.dynNotch.count} ${c.dynNotch.minHz}–${c.dynNotch.maxHz} Hz`, from: c.dynNotch.minHz, to: c.dynNotch.maxHz, kind: 'notch' })
  return { id: which, label: which === 'gyro' ? 'Gyro' : 'D-term', fs, stages: st, total: c.min, totalAlt: c.dynLpf ? c.max : undefined, bands }
}

/** ArduPilot gyro view (INS_GYRO_FILTER + both harmonic notches) or one axis' rate-PID filters (ATC_RAT_*_FLTT/E/D). */
export function apFilterView(p: ApParams, which: 'gyro' | 'RLL' | 'PIT' | 'YAW', rates: LoopRates): FilterView {
  if (which === 'gyro') {
    const fs = rates.gyroHz, st: Stage[] = []
    const g = n0(p.INS_GYRO_FILTER)
    if (g > 0) st.push({ id: 'lpf', label: `Gyro low-pass ${g} Hz`, chain: biquadLpf(g, fs) })
    for (const [pre, label] of [['INS_HNTCH_', 'Harmonic notch 1'], ['INS_HNTC2_', 'Harmonic notch 2']]) {
      const ch = apHarmonicNotch(p, pre, fs)
      if (ch.length) st.push({ id: pre, label: `${label} ${p[pre + 'FREQ'] ?? 80} Hz`, chain: ch })
    }
    const tracked = ['INS_HNTCH_', 'INS_HNTC2_'].some((pre) => p[pre + 'ENABLE'] === 1 && (p[pre + 'MODE'] ?? 1) !== 0)
    return { id: 'gyro', label: 'Gyro', fs, stages: st, total: apGyroChain(p, fs), bands: [], note: tracked ? 'Tracking harmonic notches are drawn at their base frequency (INS_HNTCH_FREQ); in flight they follow throttle, RPM or FFT.' : undefined }
  }
  const fs = rates.loopHz, f = apRateFilters(p, which, fs), k = `ATC_RAT_${which}_`
  const st: Stage[] = [
    { id: 'fltt', label: `Target FLTT ${n0(p[k + 'FLTT'])} Hz`, chain: f.target },
    { id: 'flte', label: `Error FLTE ${n0(p[k + 'FLTE'])} Hz`, chain: f.error },
    { id: 'fltd', label: `D path FLTE + FLTD ${n0(p[k + 'FLTD'])} Hz`, chain: f.dterm },
  ].filter((s) => s.chain.length)
  return { id: which, label: `Rate PID ${which === 'RLL' ? 'roll' : which === 'PIT' ? 'pitch' : 'yaw'}`, fs, stages: st, total: f.dterm, bands: [], note: 'Total = the D path (FLTE then FLTD); P and I see only FLTE.' }
}

/** PX4 gyro view: IMU_GYRO_CUTOFF (2-pole Butterworth, LowPassFilter2p) + the IMU_GYRO_NF0 notch (Q = FRQ / BW);
 *  D-term view: IMU_DGYRO_CUTOFF and, on older firmware, MC_DTERM_CUTOFF (both 2-pole). Composed from core
 *  biquadLpf / notch (the core has no PX4 builder). */
export function px4FilterView(get: Get, which: 'gyro' | 'dterm', rates: LoopRates): FilterView {
  const fs = rates.gyroHz, st: Stage[] = []
  const lp = (id: string, name: string, label: string) => { const hz = n0(get(name)), ch = biquadLpf(hz, fs); if (ch.length) st.push({ id, label: `${label} ${hz} Hz`, chain: ch }) }
  if (which === 'gyro') {
    lp('lpf', 'IMU_GYRO_CUTOFF', 'Gyro low-pass')
    const f = n0(get('IMU_GYRO_NF0_FRQ')), bw = n0(get('IMU_GYRO_NF0_BW'))
    const ch = f > 0 && bw > 0 ? notch(f, f / bw, fs) : []
    if (ch.length) st.push({ id: 'nf0', label: `Notch ${f} Hz (bw ${bw})`, chain: ch })
  } else {
    lp('dgyro', 'IMU_DGYRO_CUTOFF', 'D-term low-pass')
    lp('dterm', 'MC_DTERM_CUTOFF', 'MC D-term low-pass')
  }
  return { id: which, label: which === 'gyro' ? 'Gyro' : 'D-term', fs, stages: st, total: st.flatMap((s) => s.chain), bands: [] }
}

/** Graph data from the core sweep: the whole chain (and its dynamic-max variant) plus each stage. */
export function responseData(v: FilterView, n = 240) {
  return { total: sweep(v.total, v.fs, n), totalAlt: v.totalAlt && sweep(v.totalAlt, v.fs, n), stages: v.stages.map((s) => ({ ...s, pts: sweep(s.chain, v.fs, n) })), nyquist: v.fs / 2 }
}
