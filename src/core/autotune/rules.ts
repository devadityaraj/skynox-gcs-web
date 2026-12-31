// Auto PID rules engine: DroneProfile + the board's current parameters -> a Proposal (before/after/reason/risk) inside the
// hard limits of safety.ts, or a refusal. Deterministic and pure. Every rule names its source; "heuristic" marks our own
// conservative choice where no firmware document gives a number.
import { validateProfile, type DroneProfile, type Purpose, type Chemistry } from './profile'
import { capWindow, enforceLimits, paramNumber, takeSnapshot, limitOf, type Change, type Firmware, type ParamSnapshot, type TuneSnapshot } from './safety'
import { bfSliderPids, bfSliderFilters, BF_BASE_PIDS, BF_SLIDER_DEFAULTS, type BfPids, type BfSliders } from '../tuning/sliders'

export interface Proposal {
  ok: true
  firmware: Firmware
  changes: Change[]
  /** what was skipped or limited, and why */
  notes: string[]
  /** advice that is deliberately NOT a change (e.g. harmonic notch after a log, AutoTune) */
  advice: string[]
  /** Betaflight: the PIDs and filter cutoffs the proposed sliders give, for the before/after table */
  derived?: { pids?: BfPids; filters?: Record<string, number> }
  /** before values of every changed parameter, for undo (see diffToRestore) */
  snapshot: TuneSnapshot
}
export interface Refusal { ok: false; reasons: string[] }

type Want = Omit<Change, 'before'>
const r2 = (v: number) => Math.round(v * 100) / 100
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const GUIDE = 'ArduPilot wiki: Setting the Aircraft Up for Tuning (ardupilot.org/copter/docs/setting-up-for-tuning.html)'
const SOFT: Purpose[] = ['cinematic', 'survey', 'heavy-lift', 'beginner']

/** Per-cell battery levels (V) and the plausible resting range used to check the cell count against the live pack.
 *  arm/low/crit are compared with LOADED voltage, so they sit low on purpose (owner decision): heuristic. LiPo
 *  full/empty 4.2/3.3 are the ArduPilot tuning guide's MOT_BAT values; LiHV/Li-ion full/empty are heuristic. */
export const CELL: Record<Chemistry, { name: string; full: number; arm: number; low: number; crit: number; empty: number; rest: [number, number] }> = {
  lipo: { name: 'LiPo', full: 4.2, arm: 3.7, low: 3.5, crit: 3.3, empty: 3.3, rest: [3.2, 4.25] },
  lihv: { name: 'LiHV', full: 4.35, arm: 3.75, low: 3.5, crit: 3.3, empty: 3.3, rest: [3.2, 4.4] },
  liion: { name: 'Li-ion', full: 4.2, arm: 3.6, low: 3.3, crit: 3.1, empty: 3.0, rest: [2.9, 4.25] },
}

/** Every cell count 1..14 for which `voltage` is a plausible resting voltage of the chemistry. From 4S up, neighbouring
 *  counts overlap (21.0 V LiPo = 5S at 4.20 or 6S at 3.50 V/cell), so a voltage alone rarely proves the count. */
export function cellCandidates(voltage: number, chemistry: Chemistry): number[] {
  const r = CELL[chemistry]?.rest
  if (!r || !Number.isFinite(voltage) || voltage <= 0) return []
  return Array.from({ length: 14 }, (_, i) => i + 1).filter((n) => voltage / n >= r[0] && voltage / n <= r[1])
}

/** Cell-based settings need a confirmed cell count; null = confirmed, else the note to show. The profile's count is
 *  accepted only if the pack voltage allows it AND the user confirmed it (confirmedCells) or the autopilot itself
 *  reported it (cellCount). A single candidate is NOT enough: a 4S pack at 3.15 V/cell reads like a full 3S. Counts
 *  that are not whole numbers 1..14 are ignored. */
function cellCheck(p: DroneProfile, battery?: TuneOptions['battery']): string | null {
  const c = CELL[p.chemistry ?? 'lipo']
  if (!battery || typeof battery.voltage !== 'number' || !Number.isFinite(battery.voltage) || battery.voltage <= 0) return 'No battery reading: cell-based settings were not changed.'
  const valid = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 1 && x <= 14
  const reported = valid(battery.cellCount) ? battery.cellCount : undefined, confirmed = valid(battery.confirmedCells) ? battery.confirmedCells : undefined
  const v = battery.voltage.toFixed(1), cands = cellCandidates(battery.voltage, p.chemistry ?? 'lipo')
  if (!cands.includes(p.cells)) return `Your pack reads ${v} V, which doesn't match ${p.cells}S ${c.name}; check the cell count.`
  if (reported !== undefined && reported !== p.cells) return `The autopilot reports a ${reported}S pack but the profile says ${p.cells}S; check the cell count.`
  if (confirmed === p.cells || reported === p.cells) return null
  const opts = cands.map((n) => `${n}S at ${(battery.voltage / n).toFixed(2)} V/cell`)
  return `Your pack reads ${v} V: that is ${opts.length > 1 ? `${opts.slice(0, -1).join(', ')} or ` : ''}${opts[opts.length - 1]}. Confirm the cell count to set battery levels.`
}

// ---------------- ArduPilot ----------------

function apBattery(p: DroneProfile, copter: boolean, notes: string[], advice: string[]): Want[] {
  const c = CELL[p.chemistry ?? 'lipo'], n = p.cells, why = `${n}S ${c.name}`
  const out: Want[] = [
    { name: 'BATT_ARM_VOLT', after: r2(c.arm * n), reason: `Refuse to arm below ${c.arm} V per cell (${why}); conservative choice.`, risk: 'low', source: 'heuristic', group: 'battery-thresholds' },
    { name: 'BATT_LOW_VOLT', after: r2(c.low * n), reason: `Low-battery warning at ${c.low} V per cell under load (${why}); conservative choice.`, risk: 'low', source: 'heuristic', group: 'battery-thresholds' },
    { name: 'BATT_CRT_VOLT', after: r2(c.crit * n), reason: `Critical battery at ${c.crit} V per cell under load (${why}); conservative choice.`, risk: 'low', source: 'heuristic', group: 'battery-thresholds' },
  ]
  advice.push('Set BATT_FS_VOLTSRC = 1 (sag-compensated voltage) so the battery thresholds are not tripped by voltage sag under load (not changed automatically: failsafe settings are yours).')
  if (!copter) return out
  if (c.full * n < 6) { notes.push(`MOT_BAT_VOLT_*: a ${n}S pack is below the 6 V minimum; thrust compensation left unchanged.`); return out }
  const lipo = (p.chemistry ?? 'lipo') === 'lipo'
  for (const [name, v, what] of [['MOT_BAT_VOLT_MAX', c.full, 'full'], ['MOT_BAT_VOLT_MIN', c.empty, 'empty']] as const) out.push(lipo
    ? { name, after: r2(v * n), reason: `Thrust compensation: ${what} pack ${v} V per cell (${GUIDE.split(' (')[0]}).`, risk: 'medium', source: 'documented', ref: GUIDE, group: 'motor-voltage' }
    : { name, after: r2(v * n), reason: `Thrust compensation: ${what} pack ${v} V per cell for ${c.name} (our choice).`, risk: 'medium', source: 'heuristic', group: 'motor-voltage' })
  return out
}

/** One combined conservative step per gain for the reported issues (factors multiply: oscillation x0.75, hot motors x0.8
 *  on D = x0.6), from the current value; heuristic. */
function issueSteps(p: DroneProfile, cur: (n: string) => number | undefined, rp: string[][]): Want[] {
  const k = new Map<string, number>(), why = new Map<string, string[]>()
  const mul = (names: string[], f: number, w: string) => names.forEach((n) => { k.set(n, (k.get(n) ?? 1) * f); why.set(n, [...(why.get(n) ?? []), w]) })
  if (p.issues?.includes('oscillation')) mul(rp.flat(), 0.75, 'oscillation (-25%)')
  if (p.issues?.includes('hot-motors')) mul(rp.map((a) => a[2]), 0.8, 'hot motors: D amplifies noise (-20%)')
  const out: Want[] = []
  for (const [n, f] of k) { const v = cur(n); if (v !== undefined && v > 0) out.push({ name: n, after: v * f, reason: `Reported ${why.get(n)!.join(' and ')}: one conservative step from the current gain (our choice).`, risk: 'medium', source: 'heuristic' }) }
  return out
}

/** ArduPilot Copter rules. Documented (ArduPilot wiki "Setting the Aircraft Up for Tuning"): MOT_THST_EXPO 0.55/0.65/0.75
 *  at exactly 5/10/20" props, INS_GYRO_FILTER 80/40/20 Hz for 5–20" (400/prop), INS_ACCEL_FILTER 10 Hz, ATC_RAT_*_FLTD/FLTT
 *  = gyro filter / 2, ATC_RAT_YAW_FLTE = 2; ATC_INPUT_TC from its parameter-doc values (0.2 Soft, 0.15 Medium, 0.1 Crisp).
 *  Heuristic: interpolated MOT_THST_EXPO, the gyro filter outside 5–20", ATC_ACCEL_* (only ever lowered), acro rates,
 *  issue steps. */
function apCopter(p: DroneProfile, params: ParamSnapshot, baseline?: ParamSnapshot): { want: Want[]; advice: string[] } {
  const want: Want[] = [], advice: string[] = [], prop = p.propIn
  const cur = (n: string) => paramNumber(params[n], n, 'ardupilot')
  const expo = r2(clamp(0.55 + 0.1 * Math.log2(prop / 5), 0.2, 0.8)) // log-interpolated between the guide's points
  want.push([5, 10, 20].includes(prop)
    ? { name: 'MOT_THST_EXPO', after: expo, reason: `Thrust curve for ${prop}" props: ${expo} (tuning guide: 0.55 at 5", 0.65 at 10", 0.75 at 20").`, risk: 'medium', source: 'documented', ref: GUIDE }
    : { name: 'MOT_THST_EXPO', after: expo, reason: `Thrust curve for ${prop}" props: ${expo}, interpolated by prop size (our estimate).`, risk: 'medium', source: 'heuristic' })
  const raw = 400 / prop, gyro = Math.round(clamp(raw, 20, 120)), gdoc = [5, 10, 20].includes(prop)
  want.push(gdoc
    ? { name: 'INS_GYRO_FILTER', after: gyro, reason: `Gyro filter ${gyro} Hz for ${prop}" props (tuning guide: 80 Hz at 5", 40 Hz at 10", 20 Hz at 20").`, risk: 'medium', source: 'documented', ref: GUIDE, group: 'gyro-filters' }
    : { name: 'INS_GYRO_FILTER', after: gyro, reason: `Gyro filter ${gyro} Hz for ${prop}" props, interpolated by prop size${gyro !== Math.round(raw) ? ' and held within 20–120 Hz' : ''} (our estimate).`, risk: 'medium', source: 'heuristic', group: 'gyro-filters' })
  want.push({ name: 'INS_ACCEL_FILTER', after: 10, reason: 'Accelerometer filter 10 Hz (tuning guide).', risk: 'low', source: 'documented', ref: GUIDE })
  // the PID filters follow the gyro filter as it will be after the per-step and baseline caps, so they never exceed half of it
  const win = capWindow('ardupilot', 'INS_GYRO_FILTER', cur('INS_GYRO_FILTER'), paramNumber(baseline?.INS_GYRO_FILTER, 'INS_GYRO_FILTER', 'ardupilot'))
  const half = (win ? Math.round(clamp(gyro, win.lo, win.hi)) : win === null ? cur('INS_GYRO_FILTER') ?? gyro : gyro) / 2
  for (const n of ['ATC_RAT_RLL_FLTD', 'ATC_RAT_RLL_FLTT', 'ATC_RAT_PIT_FLTD', 'ATC_RAT_PIT_FLTT', 'ATC_RAT_YAW_FLTT']) want.push({ name: n, after: half, reason: `Half the gyro filter: ${half} Hz (tuning guide).`, risk: 'medium', source: 'documented', ref: GUIDE, group: 'gyro-filters' })
  want.push({ name: 'ATC_RAT_YAW_FLTE', after: 2, reason: 'Yaw error filter 2 Hz (tuning guide).', risk: 'medium', source: 'documented', ref: GUIDE })
  // acceleration limits: an estimate by prop size (coefficients unverified), only ever LOWERED so AutoTune results are kept
  const rp = Math.round(clamp(-2.613267 * prop ** 3 + 343.39216 * prop ** 2 - 15083.7121 * prop + 235771, 10000, 110000) / 100) * 100
  const y = Math.round(clamp(36000 - 900 * prop, 8000, 27000) / 100) * 100
  for (const [n, v, axis] of [['ATC_ACCEL_R_MAX', rp, 'Roll'], ['ATC_ACCEL_P_MAX', rp, 'Pitch'], ['ATC_ACCEL_Y_MAX', y, 'Yaw']] as const) {
    const c = cur(n)
    if (c !== undefined && v < c) want.push({ name: n, after: v, reason: `${axis} acceleration limit lowered to ${v} for ${prop}" props (our estimate; never raised).`, risk: 'low', source: 'heuristic' })
  }
  const tc = SOFT.includes(p.purpose) ? 0.2 : p.purpose === 'racing' ? 0.1 : 0.15
  want.push({ name: 'ATC_INPUT_TC', after: tc, reason: `Stick feel for ${p.purpose}: ${tc === 0.2 ? 'Soft' : tc === 0.1 ? 'Crisp' : 'Medium'} ${tc} (our choice by purpose).`, risk: 'low', source: 'heuristic' })
  const acro = { racing: [720, 0.2, 360], freestyle: [540, 0.3, 270], 'long-range': [360, 0.3, 202.5] }[p.purpose as string] ?? [180, 0.4, 120]
  want.push({ name: 'ACRO_RP_RATE', after: acro[0], reason: `Acro roll/pitch rate for ${p.purpose} (our choice).`, risk: 'low', source: 'heuristic' })
  want.push({ name: 'ACRO_RP_EXPO', after: acro[1], reason: `Acro expo for ${p.purpose} (our choice).`, risk: 'low', source: 'heuristic' })
  want.push({ name: 'ACRO_Y_RATE', after: acro[2], reason: `Acro yaw rate for ${p.purpose} (our choice).`, risk: 'low', source: 'heuristic' })
  want.push(...issueSteps(p, cur, ['RLL', 'PIT'].map((a) => ['P', 'I', 'D'].map((t) => `ATC_RAT_${a}_${t}`))))
  if (p.issues?.includes('sluggish')) advice.push('Sluggish response: run AutoTune (one axis at a time) rather than raising gains by hand.')
  if (p.issues?.includes('prop-wash')) advice.push('Prop wash: run AutoTune, then check the harmonic notch from a hover log.')
  if (p.issues?.includes('vibrations')) advice.push('Vibrations: check the VIBE log (should stay under 30 m/s²) and the motor/frame mounting before tuning.')
  if (!cur('INS_HNTCH_ENABLE')) advice.push('Harmonic notch: after a hover flight with batch logging, check the FFT for motor noise and then set up INS_HNTCH_* (never enabled automatically).')
  if (p.weightG && p.payloadG && p.payloadG / p.weightG > 0.25) advice.push('Heavy payload: run AutoTune with the payload fitted.')
  advice.push('Rate PIDs are left to AutoTune: no published rule maps size or weight to ATC_RAT gains, so Auto PID does not guess them.')
  return { want, advice }
}

// ---------------- PX4 ----------------

/** PX4 multicopter rules. BAT1_N_CELLS is the confirmed cell count (PX4 battery docs); V_CHARGED/V_EMPTY per chemistry
 *  (our choice); IMU filters use the same 1/prop law as the ArduPilot guide (PX4's 40 Hz default ≈ 10" props), at most
 *  x1.5 per step (heuristic); MPC limits only ever made gentler for soft purposes; acro maxima by purpose (heuristic). */
function px4Battery(p: DroneProfile): Want[] {
  const c = CELL[p.chemistry ?? 'lipo'] // all per cell, so each stands alone (no group): a kept V_EMPTY stays valid
  return [
    { name: 'BAT1_N_CELLS', after: p.cells, reason: `Battery is ${p.cells}S, confirmed by the pack voltage.`, risk: 'low', source: 'documented', ref: 'PX4 docs: Battery Estimation Tuning' },
    { name: 'BAT1_V_CHARGED', after: c.full, reason: `Full cell ${c.full} V for ${c.name} (our choice).`, risk: 'low', source: 'heuristic' },
    { name: 'BAT1_V_EMPTY', after: c.low, reason: `Empty cell ${c.low} V under load for ${c.name}; conservative choice.`, risk: 'low', source: 'heuristic' },
  ]
}
function px4Copter(p: DroneProfile, params: ParamSnapshot, baseline?: ParamSnapshot): { want: Want[]; advice: string[] } {
  const want: Want[] = [], advice: string[] = [], prop = p.propIn
  const cur = (n: string) => paramNumber(params[n], n, 'px4')
  const gyro = Math.round(clamp(400 / prop, 30, 120))
  want.push({ name: 'IMU_GYRO_CUTOFF', after: gyro, reason: `Gyro filter ${gyro} Hz for ${prop}" props, scaled by prop size (our estimate).`, risk: 'medium', source: 'heuristic', group: 'gyro-filters' })
  const win = capWindow('px4', 'IMU_GYRO_CUTOFF', cur('IMU_GYRO_CUTOFF'), paramNumber(baseline?.IMU_GYRO_CUTOFF, 'IMU_GYRO_CUTOFF', 'px4'))
  const eff = win ? clamp(gyro, win.lo, win.hi) : win === null ? cur('IMU_GYRO_CUTOFF') ?? gyro : gyro // as it will be after the caps
  want.push({ name: 'IMU_DGYRO_CUTOFF', after: Math.round(clamp(eff * 0.75, 20, 100)), reason: 'D-term filter at 3/4 of the gyro filter, the ratio of the PX4 defaults 30/40 (our choice).', risk: 'medium', source: 'heuristic', group: 'gyro-filters' })
  if (SOFT.includes(p.purpose)) for (const [n, v, what] of [['MPC_TILTMAX_AIR', 30, 'maximum tilt'], ['MPC_ACC_HOR', 2, 'horizontal acceleration'], ['MPC_XY_VEL_MAX', 8, 'top speed']] as const) {
    const c = cur(n)
    if (c !== undefined && v < c) want.push({ name: n, after: v, reason: `Gentler ${what} for ${p.purpose} (our choice; never made less gentle).`, risk: 'low', source: 'heuristic' })
  }
  const acro = p.purpose === 'racing' ? [720, 720, 540] : p.purpose === 'freestyle' ? [540, 540, 360] : SOFT.includes(p.purpose) ? [180, 180, 120] : undefined
  if (acro) ['R', 'P', 'Y'].forEach((a, i) => want.push({ name: `MC_ACRO_${a}_MAX`, after: acro[i], reason: `Acro rate for ${p.purpose} (our choice).`, risk: 'low', source: 'heuristic' }))
  want.push(...issueSteps(p, cur, ['ROLL', 'PITCH'].map((a) => ['P', 'I', 'D'].map((t) => `MC_${a}RATE_${t}`))))
  if (p.issues?.includes('sluggish')) advice.push('Sluggish response: use PX4 autotune (MC_AT_EN) rather than raising gains by hand.')
  advice.push('Rate PIDs are left to PX4 autotune: no published rule maps size or weight to MC_*RATE gains.')
  return { want, advice }
}

// ---------------- Betaflight ----------------

type Sliders = Omit<BfSliders, 'simplified_pids_mode' | 'simplified_pitch_d_gain' | 'simplified_pitch_pi_gain'>
/** Slider targets (CLI units, 100 = 1.00) by purpose, prop size and issues. Heuristics in the spirit of the Betaflight
 *  4.3+ tuning notes (defaults suit 5" freestyle); unverified numbers, bounded by the 0.5–1.5× per-step cap. */
function bfSliderTargets(p: DroneProfile): Sliders {
  const base: Record<Purpose, [number, number, number, number, number, number]> = { // master, pi, i, d, dmax, ff
    racing: [100, 100, 100, 100, 100, 120], freestyle: [100, 100, 100, 100, 100, 100], cinematic: [100, 100, 100, 110, 110, 80],
    'long-range': [90, 100, 100, 100, 100, 90], beginner: [90, 100, 100, 100, 100, 80], survey: [90, 100, 100, 100, 100, 80], 'heavy-lift': [90, 100, 100, 100, 100, 80],
  }
  let [master, pi, i, d, dmax, ff] = base[p.purpose]
  if (p.propIn >= 7) master -= 10 // bigger props: slower, softer authority
  if (p.propIn <= 3) d += 10 // ducted/cinewhoop: more prop wash
  const has = (x: string) => p.issues?.includes(x as never)
  if (has('oscillation')) { master -= 10; d -= 10 }
  if (has('prop-wash')) { dmax += 20; d += 10 }
  if (has('hot-motors')) d -= 15
  if (has('sluggish')) { master += 10; ff += 10 }
  return { simplified_master_multiplier: master, simplified_pi_gain: pi, simplified_i_gain: i, simplified_d_gain: d, simplified_dmax_gain: dmax, simplified_feedforward_gain: ff }
}
/** ACTUAL rates by purpose (centre deg/s, max deg/s, expo 0..1): heuristic. Stored as rc_rate = centre/10, srate = max/10, expo x100. */
const BF_RATES: Record<Purpose, [number, number, number]> = {
  racing: [200, 700, 0], freestyle: [150, 700, 0.45], cinematic: [80, 400, 0.3], 'long-range': [120, 500, 0.4], beginner: [70, 400, 0.2], survey: [70, 300, 0.3], 'heavy-lift': [70, 300, 0.3],
}

function bf(p: DroneProfile, params: ParamSnapshot, notes: string[]): Want[] {
  const want: Want[] = []
  const cur = (n: string) => paramNumber(params[n], n, 'betaflight')
  const has = (n: string) => params[n] !== undefined
  const naming = has('d_max_roll') ? '2025' : has('d_min_roll') ? '4.4' : 'legacy' // as reported by the board
  // PID sliders (their PIDs are added by bfFit). Betaflight 4.3-4.5 recompute the PIDs from the sliders only when the
  // Configurator sends MSP_SET_SIMPLIFIED_TUNING or the CLI runs "simplified_tuning apply", not at boot or save (to our
  // knowledge; unverified), so the resulting PIDs are proposed explicitly with the sliders.
  if (!Object.keys(BF_SLIDER_DEFAULTS).every(has)) notes.push('This Betaflight has no simplified-tuning sliders (older than 4.3): PIDs are left unchanged.')
  else if (!cur('simplified_pids_mode')) notes.push('The PID sliders are off (simplified_pids_mode = OFF, tuned by hand): PIDs are left unchanged.')
  else if (naming !== '4.4') notes.push('On Betaflight 2025.12 and later Auto PID leaves the PID sliders alone: its slider maths for that release is not verified.')
  else for (const [k, v] of Object.entries(bfSliderTargets(p))) want.push({ name: k, after: v, reason: `PID slider for ${p.purpose}${p.issues?.length ? ` with ${p.issues.join(', ')}` : ''} on ${p.propIn}" props (our choice).`, risk: 'medium', source: 'heuristic', group: 'bf-sliders' })
  // filter sliders (their cutoffs are added by bfFilters)
  const gOn = cur('simplified_gyro_filter') === 1, dOn = cur('simplified_dterm_filter') === 1
  if (naming === '2025' && (gOn || dOn)) notes.push('On Betaflight 2025.12 and later Auto PID leaves the filter sliders alone: its filter maths for that release is not verified.')
  else if (gOn || dOn) {
    let g = p.propIn >= 9 ? 70 : p.propIn >= 7 ? 80 : 100, dt = g
    if (p.issues?.includes('vibrations')) g -= 15
    if (p.issues?.includes('hot-motors')) dt -= 15
    if (gOn) want.push({ name: 'simplified_gyro_filter_multiplier', after: g, reason: `Gyro filter slider for ${p.propIn}" props${p.issues?.includes('vibrations') ? ' and vibrations' : ''} (lower = more filtering; our choice).`, risk: 'medium', source: 'heuristic', group: 'bf-filters' })
    if (dOn) want.push({ name: 'simplified_dterm_filter_multiplier', after: dt, reason: `D-term filter slider for ${p.propIn}" props${p.issues?.includes('hot-motors') ? ' and hot motors' : ''} (our choice).`, risk: 'medium', source: 'heuristic', group: 'bf-filters' })
  } else notes.push('The filter sliders are off: filter cutoffs are left unchanged.')
  // rates (ACTUAL), all or nothing, only when the board reports its rates type
  if (!has('rates_type')) notes.push('The board did not report rates_type: rates are left unchanged.')
  else {
    const [c, m, e] = BF_RATES[p.purpose]
    want.push({ name: 'rates_type', after: 3, reason: 'ACTUAL rates: centre sensitivity, max rate and expo in plain deg/s.', risk: 'medium', source: 'heuristic', group: 'bf-rates' })
    for (const a of ['roll', 'pitch', 'yaw']) {
      const max = a === 'yaw' ? m * 0.8 : m
      want.push({ name: `${a}_rc_rate`, after: Math.round(c / 10), reason: `Centre sensitivity ${c} deg/s for ${p.purpose} (our choice).`, risk: 'low', source: 'heuristic', group: 'bf-rates' })
      want.push({ name: `${a}_srate`, after: Math.round(max / 10), reason: `Max rate ${max} deg/s for ${p.purpose} (our choice).`, risk: 'low', source: 'heuristic', group: 'bf-rates' })
      want.push({ name: `${a}_expo`, after: Math.round(e * 100), reason: `Expo ${e.toFixed(2)} for ${p.purpose} (our choice).`, risk: 'low', source: 'heuristic', group: 'bf-rates' })
    }
  }
  // motors (our choices)
  if (p.propIn >= 7) want.push({ name: 'dshot_idle_value', after: 450, reason: `Big ${p.propIn}" props spin up easily: idle 4.5 % (our choice).`, risk: 'medium', source: 'heuristic' })
  else if (p.propIn <= 3) want.push({ name: 'dshot_idle_value', after: 600, reason: `Small ${p.propIn}" props need a higher idle (6 %) for prop-wash authority (our choice).`, risk: 'medium', source: 'heuristic' })
  if (p.cells >= 6 && p.propIn <= 3.5 && (cur('motor_output_limit') ?? 100) > 80) want.push({ name: 'motor_output_limit', after: 80, reason: `${p.cells}S on ${p.propIn}" props: limit motor output to 80 % to protect the motors (our choice).`, risk: 'low', source: 'heuristic' })
  // battery, per cell in 0.01 V (Betaflight detects the cell count itself). vbat_max stays 430 for Li-ion too: cells are
  // counted as floor(V / max) + 1, so 420 would over-count a full Li-ion pack.
  const chem = p.chemistry ?? 'lipo', v = { lipo: [330, 350, 430], lihv: [330, 350, 445], liion: [300, 320, 430] }[chem], name = CELL[chem].name
  want.push({ name: 'vbat_min_cell_voltage', after: v[0], reason: `Empty cell ${v[0] / 100} V for ${name} (our choice).`, risk: 'low', source: 'heuristic', group: 'bf-battery' })
  want.push({ name: 'vbat_warning_cell_voltage', after: v[1], reason: `Warning at ${v[1] / 100} V per cell for ${name} (our choice).`, risk: 'low', source: 'heuristic', group: 'bf-battery' })
  want.push({ name: 'vbat_max_cell_voltage', after: v[2], reason: `Full cell ${v[2] / 100} V for ${name}, used for cell-count detection (our choice).`, risk: 'low', source: 'heuristic' })
  return want
}

const AXES = ['roll', 'pitch', 'yaw'] as const
const PID_COLS = [['p', 'p_'], ['i', 'i_'], ['d', 'd_min_'], ['dMax', 'd_'], ['f', 'f_']] as const // 4.4/4.5 names
const SLIDERS = Object.keys(BF_SLIDER_DEFAULTS) as (keyof BfSliders)[]

/** Sliders and the PIDs they produce, kept in agreement: when a PID would fall outside its per-step/baseline window (two
 *  sliders multiply, so D can move x2.25), the slider targets are moved back toward the current sliders until every PID
 *  fits. null = not even the current sliders reproduce the board's PIDs within limits (hand-edited PIDs). */
function bfFit(params: ParamSnapshot, baseline: ParamSnapshot | undefined, sliders: Change[]): { changes: Change[]; pids?: BfPids; reduced: boolean } | null {
  const cur = (n: string) => paramNumber(params[n], n, 'betaflight')
  const curS = Object.fromEntries(SLIDERS.map((k) => [k, cur(k) ?? BF_SLIDER_DEFAULTS[k]])) as BfSliders
  const tgt = { ...curS, ...Object.fromEntries(sliders.map((c) => [c.name, c.after])) } as BfSliders
  const curP = Object.fromEntries(AXES.map((a) => [a, Object.fromEntries(PID_COLS.map(([k, pre]) => [k, cur(pre + a) ?? 0]))])) as unknown as BfPids
  const fits = (s: BfSliders) => {
    const pids = bfSliderPids(s, BF_BASE_PIDS, curP)
    for (const a of AXES) for (const [k, pre] of PID_COLS) {
      const v = pids[a][k], c = curP[a][k], n = pre + a, lim = limitOf('betaflight', n)
      if (v === c) continue
      if (!lim || params[n] === undefined || c === 0 || v < lim.min || v > lim.max) return null
      const w = capWindow('betaflight', n, c, paramNumber(baseline?.[n], n, 'betaflight'))
      if (w === null || (w && (v < w.lo - 1e-9 || v > w.hi + 1e-9))) return null
    }
    return pids
  }
  const at = (t: number) => Object.fromEntries(SLIDERS.map((k) => [k, Math.round(curS[k] + t * (tgt[k] - curS[k]))])) as BfSliders
  let t = 1, pids = fits(tgt)
  if (!pids) {
    let lo = 0, hi = 1
    if (!fits(at(0))) return null
    for (let i = 0; i < 20; i++) { const mid = (lo + hi) / 2; if (fits(at(mid))) lo = mid; else hi = mid }
    t = lo; pids = fits(at(t))!
  }
  const s = t === 1 ? tgt : at(t)
  const changes: Change[] = []
  for (const c of sliders) if (s[c.name as keyof BfSliders] !== curS[c.name as keyof BfSliders]) changes.push({ ...c, after: s[c.name as keyof BfSliders], ...(t < 1 ? { reason: `${c.reason} Moved back toward the current setting so the resulting PIDs stay within limits.` } : {}) })
  if (!changes.length) return { changes, reduced: t < 1 }
  for (const a of AXES) for (const [k, pre] of PID_COLS) changes.push({ name: pre + a, before: params[pre + a], after: pids[a][k], reason: 'Result of the PID sliders (Betaflight simplified tuning).', risk: 'medium', source: 'derived', group: 'bf-sliders' })
  return { changes, pids, reduced: t < 1 }
}

const CUTOFFS = ['gyro_lpf1_static_hz', 'gyro_lpf1_dyn_min_hz', 'gyro_lpf1_dyn_max_hz', 'gyro_lpf2_static_hz', 'dterm_lpf1_static_hz', 'dterm_lpf1_dyn_min_hz', 'dterm_lpf1_dyn_max_hz', 'dterm_lpf2_static_hz']
/** Filter cutoffs that follow from the (limited) filter multipliers, as Betaflight's filter sliders compute them. */
function bfCutoffs(params: ParamSnapshot, mult: Change[]): { want: Change[]; filters: Record<string, number> } {
  const out = bfSliderFilters({ ...params, ...Object.fromEntries(mult.map((c) => [c.name, c.after])) }), filters: Record<string, number> = {}, want: Change[] = []
  for (const n of CUTOFFS) {
    const v = paramNumber(out[n], n, 'betaflight')
    if (v === undefined) continue
    filters[n] = v
    want.push({ name: n, before: params[n], after: v, reason: 'Result of the filter sliders (Betaflight simplified tuning).', risk: 'medium', source: 'derived', group: 'bf-filters' })
  }
  return { want, filters }
}

// ---------------- entry point ----------------

/** Options for proposeTune.
 *  - battery: { voltage, confirmedCells?, cellCount? }. voltage = the live pack voltage read while disarmed;
 *    confirmedCells = the cell count the user confirmed when asked; cellCount = a count reported by the autopilot itself
 *    (e.g. BATTERY_STATUS with more than one valid per-cell voltage). ArduPilot/PX4 cell-based settings (BATT_*_VOLT,
 *    MOT_BAT_VOLT_*, BAT1_* incl. BAT1_N_CELLS) are proposed only when the voltage allows the profile's count (see
 *    cellCandidates) AND confirmedCells or cellCount equals it (whole numbers 1..14; anything else is ignored); otherwise a
 *    note asks for confirmation. Betaflight ignores it.
 *  - baseline: the board's values from the FIRST Auto PID snapshot for this vehicle (TuneSnapshot.values), so repeated
 *    applications stay within x0.5–1.5 (gains) / x0.5–2 (filters) of the original values in total.
 *  - takenAt: ISO time stored in the undo snapshot. */
export interface TuneOptions { battery?: { voltage: number; confirmedCells?: number; cellCount?: number }; baseline?: ParamSnapshot; takenAt?: string }

/** Propose a tune for `firmware` from the profile and the board's current values. `params` (ParamSnapshot) is every
 *  parameter the board reported: name -> number, or Betaflight CLI text for enums ("ACTUAL", "ON"). Refuses when the
 *  profile is insufficient/inconsistent or does not match the firmware. Planes, rovers and quadplanes get battery-voltage
 *  changes only. Every change carries source/ref and, when it must be applied together with others, a group. */
export function proposeTune(profile: Partial<DroneProfile>, firmware: Firmware, params: ParamSnapshot, opts: TuneOptions = {}): Proposal | Refusal {
  const chk = validateProfile(profile)
  if (!chk.ok) return { ok: false, reasons: chk.errors }
  const p = chk.profile!
  const notes: string[] = [...chk.warnings], advice: string[] = []
  if ((p.vehicle === 'fpv-betaflight') !== (firmware === 'betaflight')) return { ok: false, reasons: [p.vehicle === 'fpv-betaflight' ? `The profile is a Betaflight FPV quad but the board runs ${firmware === 'px4' ? 'PX4' : 'ArduPilot'}.` : `The board runs Betaflight but the profile says ${p.vehicle}.`] }
  const tag = (w: Want[]) => w.map((x) => ({ ...x, before: undefined }))
  let changes: Change[]
  let derived: Proposal['derived']
  if (firmware === 'betaflight') {
    const first = enforceLimits(firmware, tag(bf(p, params, notes)), params, opts.baseline)
    notes.push(...first.notes)
    changes = first.changes.filter((c) => c.group !== 'bf-sliders' && c.group !== 'bf-filters')
    derived = {}
    const sliders = first.changes.filter((c) => c.group === 'bf-sliders')
    if (sliders.length) {
      const fit = bfFit(params, opts.baseline, sliders)
      if (!fit) notes.push('The PIDs on the board differ from what the sliders give (hand-edited), so the PID sliders were left unchanged.')
      else {
        const e = enforceLimits(firmware, fit.changes, params, opts.baseline)
        if (e.changes.some((c) => c.capped && c.source === 'derived') || e.changes.length !== fit.changes.filter((c) => paramNumber(params[c.name], c.name, firmware) !== c.after).length) notes.push('The PID slider changes could not be kept in agreement with the PIDs, so none were proposed.')
        else { changes.push(...e.changes); if (fit.pids) derived.pids = fit.pids }
        if (fit.reduced) notes.push('The PID slider changes were reduced so every resulting PID stays within the Auto PID limits.')
      }
    }
    const mult = first.changes.filter((c) => c.group === 'bf-filters')
    if (mult.length) {
      const cut = bfCutoffs(params, mult), e = enforceLimits(firmware, cut.want, params, opts.baseline)
      if (e.changes.some((c) => c.capped) || e.notes.length) notes.push('The filter cutoffs the sliders would give fall outside the Auto PID limits (hand-set cutoffs?), so the filter sliders were left unchanged.')
      else { changes.push(...mult, ...e.changes); derived.filters = cut.filters }
    }
  } else {
    let want: Want[] = []
    const cells = cellCheck(p, opts.battery)
    if (p.vehicle === 'copter') {
      const r = firmware === 'ardupilot' ? apCopter(p, params, opts.baseline) : px4Copter(p, params, opts.baseline)
      want = r.want
      advice.push(...r.advice)
    } else notes.push(`Auto PID doesn't support PID tuning for a ${p.vehicle} yet; only battery voltages are proposed.`)
    if (cells) notes.push(cells)
    else want.push(...(firmware === 'ardupilot' ? apBattery(p, p.vehicle === 'copter', notes, advice) : px4Battery(p)))
    const e = enforceLimits(firmware, tag(want), params, opts.baseline)
    notes.push(...e.notes)
    changes = e.changes
  }
  return { ok: true, firmware, changes, notes, advice, ...(derived && Object.keys(derived).length ? { derived } : {}), snapshot: takeSnapshot(firmware, changes.map((c) => c.name), params, opts.takenAt) }
}
