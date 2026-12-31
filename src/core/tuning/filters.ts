// Discrete filter frequency responses (the exact z-domain filters the firmware runs, evaluated on the unit circle). Pure.

/** One normalised (a0 = 1) section: H(z) = (b0 + b1 z^-1 + b2 z^-2) / (1 + a1 z^-1 + a2 z^-2). */
export interface Biquad { b0: number; b1: number; b2: number; a1: number; a2: number }
/** A cascade of sections; its response is the product of the stages. [] = no filtering. */
export type Chain = Biquad[]

const nyq = (fs: number) => fs / 2
const ok = (hz: number, fs: number) => hz > 0 && hz < nyq(fs)

/** PT1 gain as Betaflight pt1FilterGain and ArduPilot calc_lowpass_alpha_dt: k = dt/(RC+dt), RC = 1/(2*pi*f). */
export const pt1Gain = (hz: number, fs: number) => { const w = 2 * Math.PI * hz / fs; return w / (w + 1) }

/** PT1: y += k*(x - y)  =>  H(z) = k / (1 - (1-k) z^-1). Cutoff <= 0 = pass-through. */
export const pt1 = (hz: number, fs: number): Chain => {
  if (!(hz > 0)) return []
  const k = pt1Gain(hz, fs)
  return [{ b0: k, b1: 0, b2: 0, a1: k - 1, a2: 0 }]
}
/** PT2/PT3: 2/3 equal PT1 stages with Betaflight's cutoff correction (1.553773974 / 1.961459177) so `hz` is the -3 dB point. */
export const pt2 = (hz: number, fs: number): Chain => [...pt1(hz * 1.553773974, fs), ...pt1(hz * 1.553773974, fs)]
export const pt3 = (hz: number, fs: number): Chain => [0, 1, 2].flatMap(() => pt1(hz * 1.961459177, fs))

/** RBJ biquad low-pass (bilinear transform, pre-warped), as Betaflight biquadFilterUpdate FILTER_LPF. With the default
 *  Q = 1/sqrt(2) it equals ArduPilot's LowPassFilter2p (DigitalBiquadFilter). Out-of-range cutoff = pass-through. */
export function biquadLpf(hz: number, fs: number, q = Math.SQRT1_2): Chain {
  if (!ok(hz, fs)) return []
  const w = 2 * Math.PI * hz / fs, cs = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al
  return [{ b0: (1 - cs) / 2 / a0, b1: (1 - cs) / a0, b2: (1 - cs) / 2 / a0, a1: -2 * cs / a0, a2: (1 - al) / a0 }]
}

/** Betaflight filterGetNotchQ: Q = center*cutoff / (center^2 - cutoff^2), cutoff = lower -3 dB edge. */
export const notchQ = (center: number, cutoff: number) => center * cutoff / (center * center - cutoff * cutoff)

/** RBJ notch at `hz` with quality q. depth = linear gain left at the centre: 0 = Betaflight (infinite), ArduPilot uses
 *  A^2 = 10^(-INS_HNTCH_ATT/20) (NotchFilter::init_with_A_and_Q). Out-of-range centre or q <= 0 = pass-through. */
export function notch(hz: number, q: number, fs: number, depth = 0): Chain {
  if (!ok(hz, fs) || !(q > 0)) return []
  const w = 2 * Math.PI * hz / fs, cs = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al
  return [{ b0: (1 + al * depth) / a0, b1: -2 * cs / a0, b2: (1 - al * depth) / a0, a1: -2 * cs / a0, a2: (1 - al) / a0 }]
}

/** Gain (dB, floored at -150) and phase (deg, wrapped per stage) of a chain at `hz` for sample rate `fs`. */
export function responseAt(chain: Chain, hz: number, fs: number): { db: number; phase: number } {
  const w = 2 * Math.PI * hz / fs, c = Math.cos(w), s = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w)
  let mag2 = 1, ph = 0
  for (const q of chain) {
    const nr = q.b0 + q.b1 * c + q.b2 * c2, ni = -(q.b1 * s + q.b2 * s2)
    const dr = 1 + q.a1 * c + q.a2 * c2, di = -(q.a1 * s + q.a2 * s2)
    mag2 *= (nr * nr + ni * ni) / (dr * dr + di * di)
    ph += Math.atan2(ni, nr) - Math.atan2(di, dr)
  }
  return { db: Math.max(-150, 10 * Math.log10(mag2)), phase: ph * 180 / Math.PI }
}

/** n points from 0 Hz to maxHz (default Nyquist) with phase unwrapped along the sweep, for plotting. */
export function sweep(chain: Chain, fs: number, n = 256, maxHz = nyq(fs)): { hz: number; db: number; phase: number }[] {
  const out: { hz: number; db: number; phase: number }[] = []
  let prev = 0, off = 0
  for (let i = 0; i < n; i++) {
    const hz = maxHz * i / Math.max(1, n - 1), r = responseAt(chain, hz, fs)
    if (i) off -= 360 * Math.round((r.phase + off - prev) / 360)
    prev = r.phase + off
    out.push({ hz, db: r.db, phase: prev })
  }
  return out
}

// ---- Betaflight 4.4/4.5 chains (src/main/sensors/gyro_init.c, flight/pid_init.c) ----

/** gyro_lpf*_type / dterm_lpf*_type values in firmware table order. */
export const BF_LPF_TYPES = ['PT1', 'BIQUAD', 'PT2', 'PT3'] as const
export type BfLpfType = (typeof BF_LPF_TYPES)[number]
/** CLI/MSP settings by CLI name; lpf types may be the name ('PT1') or the table index. */
export type BfParams = Record<string, number | string | undefined>

/** One Betaflight low-pass of the given type; enabled for 0 < hz <= Nyquist as the firmware init does (a biquad at
 *  exactly Nyquist is a no-op there, so biquadLpf drops it). */
export function bfLpf(type: BfLpfType | number | string | undefined, hz: number, fs: number): Chain {
  if (!(hz > 0 && hz <= nyq(fs))) return []
  const t = typeof type === 'number' ? BF_LPF_TYPES[type] : type
  return t === 'BIQUAD' ? biquadLpf(hz, fs) : t === 'PT2' ? pt2(hz, fs) : t === 'PT3' ? pt3(hz, fs) : pt1(hz, fs)
}

/** Betaflight static notch; off when hz or cutoff is 0 or cutoff >= hz (validateAndFixGyroConfig). Above Nyquist the
 *  firmware moves it to Nyquist, where sin(w) = 0 makes it a no-op, so it is dropped here. */
export const bfNotch = (hz: number, cutoff: number, fs: number): Chain =>
  cutoff > 0 && cutoff < hz ? notch(hz, notchQ(hz, cutoff), fs) : []

/** A Betaflight chain: `min`/`max` are the stages with the dynamic LPF at its min/max cutoff (equal when static).
 *  The dynamic notches move with noise, so they are returned as a band to shade, not as stages. */
export interface BfChain { min: Chain; max: Chain; dynLpf?: [number, number]; dynNotch?: { count: number; q: number; minHz: number; maxHz: number } }

const num = (p: BfParams, k: string) => Number(p[k] ?? 0) || 0

function bfChain(p: BfParams, pre: 'gyro' | 'dterm', fs: number, rest: Chain): BfChain {
  const dmin = num(p, `${pre}_lpf1_dyn_min_hz`), dmax = Math.max(dmin, num(p, `${pre}_lpf1_dyn_max_hz`)), st = num(p, `${pre}_lpf1_static_hz`)
  const lpf1 = (hz: number) => bfLpf(p[`${pre}_lpf1_type`], hz, fs)
  const fixed = [...bfLpf(p[`${pre}_lpf2_type`], num(p, `${pre}_lpf2_static_hz`), fs), ...rest]
  return dmin > 0
    ? { min: [...lpf1(dmin), ...fixed], max: [...lpf1(dmax), ...fixed], dynLpf: [dmin, dmax] }
    : { min: [...lpf1(st), ...fixed], max: [...lpf1(st), ...fixed] }
}

/** Gyro chain at the gyro loop rate gyroHz: gyro_lpf1 (static or dyn min/max), gyro_lpf2, gyro_notch1/2,
 *  plus the dyn_notch_* band (dyn_notch_q is CLI units, Q*100). */
export function bfGyroChain(p: BfParams, gyroHz: number): BfChain {
  const c = bfChain(p, 'gyro', gyroHz, [...bfNotch(num(p, 'gyro_notch1_hz'), num(p, 'gyro_notch1_cutoff'), gyroHz), ...bfNotch(num(p, 'gyro_notch2_hz'), num(p, 'gyro_notch2_cutoff'), gyroHz)])
  const count = num(p, 'dyn_notch_count')
  return count > 0 ? { ...c, dynNotch: { count, q: num(p, 'dyn_notch_q') / 100, minHz: num(p, 'dyn_notch_min_hz'), maxHz: num(p, 'dyn_notch_max_hz') } } : c
}

/** D-term chain at the PID loop rate pidHz: dterm_lpf1 (static or dyn), dterm_lpf2, dterm_notch. D also sees the gyro
 *  chain; concatenate the two (gyro stages are at gyroHz, so only when both run at the same rate). */
export const bfDtermChain = (p: BfParams, pidHz: number): BfChain =>
  bfChain(p, 'dterm', pidHz, bfNotch(num(p, 'dterm_notch_hz'), num(p, 'dterm_notch_cutoff'), pidHz))

// ---- ArduPilot Copter 4.5 chains (AP_InertialSensor, Filter/HarmonicNotchFilter, AC_PID) ----

/** ArduPilot parameters by name. */
export type ApParams = Record<string, number | undefined>
const a = (p: ApParams, k: string) => Number(p[k] ?? 0) || 0

/** One harmonic notch block (prefix 'INS_HNTCH_' or 'INS_HNTC2_') at the gyro sample rate, centred at centerHz
 *  (default <prefix>FREQ; pass the tracked frequency to plot throttle/RPM/FFT modes). Q comes once from FREQ and BW
 *  (NotchFilter::calculate_A_and_Q), so bandwidth scales with each harmonic; HMNCS bit i = harmonic i+1.
 *  Pass every <prefix>* value the board reports; a missing FREQ/BW/ATT/HMNCS falls back to the firmware default
 *  (HarmonicNotchFilter var_info: 80 Hz / 40 Hz / 40 dB / 3), a missing ENABLE means off. */
export function apHarmonicNotch(p: ApParams, prefix: string, fs: number, centerHz?: number): Chain {
  const d = (k: string, def: number) => p[prefix + k] ?? def
  const f = d('FREQ', 80), bw = d('BW', 40), c = centerHz ?? f
  if (a(p, prefix + 'ENABLE') !== 1 || !(f > bw / 2) || !(c > 0)) return []
  const oct = 2 ** (Math.log2(f / (f - bw / 2)) * 2), q = Math.sqrt(oct) / (oct - 1), depth = 10 ** (-d('ATT', 40) / 20)
  const h = d('HMNCS', 3)
  // ponytail: Double/Triple/Quintuple notch options and AP's exact Nyquist clamp are not modelled; harmonics >= 0.48*fs are dropped.
  return Array.from({ length: 16 }, (_, i) => i).filter((i) => h & (1 << i) && c * (i + 1) < 0.48 * fs).flatMap((i) => notch(c * (i + 1), q, fs, depth))
}

/** Gyro chain at the IMU sample rate gyroHz: INS_GYRO_FILTER (2-pole Butterworth, LowPassFilter2p) + both harmonic notches. */
export const apGyroChain = (p: ApParams, gyroHz: number): Chain =>
  [...biquadLpf(a(p, 'INS_GYRO_FILTER'), gyroHz), ...apHarmonicNotch(p, 'INS_HNTCH_', gyroHz), ...apHarmonicNotch(p, 'INS_HNTC2_', gyroHz)]

/** AC_PID filters of one rate axis at loop rate loopHz (SCHED_LOOP_RATE), all first-order (calc_lowpass_alpha_dt):
 *  target = FLTT on the target, error = FLTE on the error (feeds P and I), dterm = FLTE then FLTD on the derivative.
 *  0 Hz = filter off. Prepend apGyroChain for the full path from the gyro. */
export function apRateFilters(p: ApParams, axis: 'RLL' | 'PIT' | 'YAW', loopHz: number): { target: Chain; error: Chain; dterm: Chain } {
  const k = `ATC_RAT_${axis}_`, error = pt1(a(p, k + 'FLTE'), loopHz)
  return { target: pt1(a(p, k + 'FLTT'), loopHz), error, dterm: [...error, ...pt1(a(p, k + 'FLTD'), loopHz)] }
}
