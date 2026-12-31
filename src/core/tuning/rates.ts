// Stick-to-rate curves (stick x in [-1,1] -> deg/s) for Betaflight, ArduPilot Copter ACRO and PX4 MC acro. Pure.
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** Betaflight rates_type values, in firmware table order (index = MSP/CLI enum value). */
export const BF_RATES_TYPES = ['BETAFLIGHT', 'RACEFLIGHT', 'KISS', 'ACTUAL', 'QUICK'] as const
export type BfRatesType = (typeof BF_RATES_TYPES)[number]

/** One axis of a Betaflight rate profile in raw CLI/MSP units (what `get` prints, NOT what Configurator shows):
 *  rcRate = <axis>_rc_rate, rate = <axis>_srate, expo = <axis>_expo, rateLimit = <axis>_rate_limit (default 1998),
 *  quickRcExpo = quickrates_rc_expo (QUICK only). Use BF_RATE_DISPLAY to convert to Configurator units. */
export interface BfRates { rcRate: number; rate: number; expo: number; rateLimit?: number; quickRcExpo?: boolean }

/** Configurator display value = CLI value * factor, per rates type (e.g. BETAFLIGHT rc_rate 100 -> 1.00, ACTUAL rc_rate 7 -> 70 deg/s). */
export const BF_RATE_DISPLAY: Record<BfRatesType, { rcRate: number; rate: number; expo: number }> = {
  BETAFLIGHT: { rcRate: 0.01, rate: 0.01, expo: 0.01 },
  RACEFLIGHT: { rcRate: 10, rate: 1, expo: 1 },
  KISS: { rcRate: 0.01, rate: 0.01, expo: 0.01 },
  ACTUAL: { rcRate: 10, rate: 10, expo: 0.01 },
  QUICK: { rcRate: 0.01, rate: 10, expo: 0.01 },
}

/** Per-type CLI maxima for rc_rate / srate / expo (Betaflight fc/controlrate_profile.c ratesSettingLimits); rc_rate min is 1. */
export const BF_RATE_LIMITS: Record<BfRatesType, { rcRate: number; rate: number; expo: number }> = {
  BETAFLIGHT: { rcRate: 255, rate: 100, expo: 100 },
  RACEFLIGHT: { rcRate: 200, rate: 255, expo: 100 },
  KISS: { rcRate: 255, rate: 99, expo: 100 },
  ACTUAL: { rcRate: 200, rate: 200, expo: 100 },
  QUICK: { rcRate: 255, rate: 200, expo: 100 },
}

/** Betaflight setpoint rate (deg/s) for stick x, ported from Betaflight 4.4/4.5 src/main/fc/rc.c
 *  apply{Betaflight,RaceFlight,Kiss,Actual,Quick}Rates + the rate_limit clamp in calculateSetpointRate. */
export function bfRate(type: BfRatesType, r: BfRates, x: number): number {
  x = clamp(x, -1, 1)
  const ax = Math.abs(x), e = r.expo / 100
  const superF = (s: number) => 1 / clamp(1 - s, 0.01, 1)
  let v: number
  switch (type) {
    case 'BETAFLIGHT': {
      const c = r.expo ? x * ax ** 3 * e + x * (1 - e) : x // x*|x|^3 blend
      let rc = r.rcRate / 100
      if (rc > 2) rc += 14.54 * (rc - 2) // RC_RATE_INCREMENTAL
      v = 200 * rc * c * (r.rate ? superF(ax * r.rate / 100) : 1)
      break
    }
    case 'ACTUAL': {
      const ex = ax * (x ** 5 * e + x * (1 - e)), center = r.rcRate * 10
      v = x * center + Math.max(0, r.rate * 10 - center) * ex
      break
    }
    case 'KISS':
      v = 2000 * superF(ax * r.rate / 100) * (x ** 3 * e + x * (1 - e)) * (r.rcRate / 1000)
      break
    case 'QUICK': {
      const rc = r.rcRate * 2, max = Math.max(r.rate * 10, rc), sf = (max / rc - 1) / (max / rc)
      v = r.quickRcExpo
        ? (x ** 3 * e + x * (1 - e)) * rc * superF(ax * sf)
        : x * rc * superF((ax ** 3 * e + ax * (1 - e)) * sf)
      break
    }
    case 'RACEFLIGHT': {
      const c = (1 + 0.01 * r.expo * (x * x - 1)) * x
      v = 10 * r.rcRate * c * (1 + ax * r.rate * 0.01)
      break
    }
  }
  const lim = Math.min(r.rateLimit ?? 1998, 1998)
  return clamp(v, -lim, lim)
}

/** Full-stick rate (deg/s) of a Betaflight rate profile. */
export const bfMaxRate = (type: BfRatesType, r: BfRates) => bfRate(type, r, 1)

/** ArduPilot AP_Math input_expo(): (1-e)*x / (1 - e*|x|), linear when e >= 0.95. Used by Copter 4.2+ ModeAcro::
 *  get_pilot_desired_angle_rates as rate = ACRO_*_RATE * input_expo(stick, ACRO_*_EXPO). Not the old x^3 blend. */
export function inputExpo(x: number, expo: number): number {
  x = clamp(x, -1, 1)
  return expo < 0.95 ? (1 - expo) * x / (1 - expo * Math.abs(x)) : x
}

/** ArduPilot Copter ACRO body rate (deg/s): rate = ACRO_RP_RATE or ACRO_Y_RATE, expo = ACRO_RP_EXPO or ACRO_Y_EXPO.
 *  Full stick always gives `rate`. */
export const apAcroRate = (x: number, rate: number, expo: number) => rate * inputExpo(x, expo)

/** PX4 math::superexpo (lib/mathlib/math/Functions.hpp): expo(x,e) * (1-g) / (1 - |x|*g), e in [0,1], g in [0,0.99],
 *  where expo(x,e) = (1-e)*x + e*x^3. */
export function px4Superexpo(x: number, e: number, g: number): number {
  x = clamp(x, -1, 1)
  const ec = clamp(e, 0, 1), gc = clamp(g, 0, 0.99)
  return ((1 - ec) * x + ec * x ** 3) * (1 - gc) / (1 - Math.abs(x) * gc)
}

/** PX4 MC acro rate (deg/s): max = MC_ACRO_R_MAX/P_MAX/Y_MAX, expo = MC_ACRO_EXPO(_Y), superExpo = MC_ACRO_SUPEXPO(Y).
 *  Full stick always gives `max`. */
export const px4AcroRate = (x: number, max: number, expo: number, superExpo: number) => max * px4Superexpo(x, expo, superExpo)

/** n evenly spaced points of a curve from `from` to `to` (stick range by default), for plotting. */
export function sampleCurve(fn: (x: number) => number, n = 101, from = -1, to = 1): { x: number; y: number }[] {
  const m = Math.max(2, n)
  return Array.from({ length: m }, (_, i) => {
    const x = from + (to - from) * i / (m - 1)
    return { x, y: fn(x) }
  })
}
