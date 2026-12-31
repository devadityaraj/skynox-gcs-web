import { describe, it, expect } from 'vitest'
import { bfRate, bfMaxRate, inputExpo, apAcroRate, px4AcroRate, sampleCurve, BF_RATES_TYPES, BF_RATE_LIMITS } from '../src/core/tuning/rates'
import { pt1, pt2, pt3, biquadLpf, notch, notchQ, bfLpf, bfNotch, responseAt, sweep, bfGyroChain, bfDtermChain, apGyroChain, apHarmonicNotch, apRateFilters } from '../src/core/tuning/filters'
import { bfSliderPids, bfSliderFilters, scaleTable, BF_BASE_PIDS } from '../src/core/tuning/sliders'
import { clampStep, findField, bfRateFieldMax, BF_FIELDS, AP_FIELDS } from '../src/core/tuning/fields'

const db = (c: Parameters<typeof responseAt>[0], hz: number, fs: number) => responseAt(c, hz, fs).db

describe('Betaflight rates (raw CLI units)', () => {
  it('BETAFLIGHT: rc 1.00 / super 0.70 / expo 0 -> 200 / (1 - 0.7) = 666.67 deg/s', () => {
    expect(bfMaxRate('BETAFLIGHT', { rcRate: 100, rate: 70, expo: 0 })).toBeCloseTo(666.667, 2)
    expect(bfRate('BETAFLIGHT', { rcRate: 100, rate: 70, expo: 0 }, -1)).toBeCloseTo(-666.667, 2)
    expect(bfRate('BETAFLIGHT', { rcRate: 100, rate: 70, expo: 0 }, 0)).toBe(0)
  })
  it('BETAFLIGHT: rc_rate > 2 boost, x*|x|^3 expo, super-rate clamp and rate_limit', () => {
    expect(bfMaxRate('BETAFLIGHT', { rcRate: 250, rate: 0, expo: 0 })).toBeCloseTo(1954, 6) // 200 * (2.5 + 14.54 * 0.5)
    expect(bfRate('BETAFLIGHT', { rcRate: 100, rate: 0, expo: 50 }, 0.5)).toBeCloseTo(56.25, 6) // 200 * (0.5*0.125*0.5 + 0.25)
    expect(bfMaxRate('BETAFLIGHT', { rcRate: 100, rate: 100, expo: 0 })).toBe(1998) // 1/0.01 factor, then limit
    expect(BF_RATE_LIMITS.BETAFLIGHT.rate).toBe(100)
    expect(BF_RATE_LIMITS.KISS.rate).toBe(99)
    expect(bfMaxRate('BETAFLIGHT', { rcRate: 100, rate: 70, expo: 0, rateLimit: 500 })).toBe(500)
  })
  it('ACTUAL: centre 70 / max 670 -> 670 at full stick, 70 deg/s slope at centre', () => {
    const r = { rcRate: 7, rate: 67, expo: 0 }
    expect(bfMaxRate('ACTUAL', r)).toBeCloseTo(670, 6)
    expect(bfRate('ACTUAL', r, 0.5)).toBeCloseTo(185, 6) // 35 + 600 * 0.5 * 0.5
    expect(bfRate('ACTUAL', r, 1e-6) / 1e-6).toBeCloseTo(70, 2)
  })
  it('KISS, QUICK and RACEFLIGHT full-stick rates', () => {
    expect(bfMaxRate('KISS', { rcRate: 100, rate: 70, expo: 0 })).toBeCloseTo(666.667, 2) // 2000 / 0.3 * 0.1
    expect(bfMaxRate('QUICK', { rcRate: 100, rate: 67, expo: 0 })).toBeCloseTo(670, 6) // max = rate*10
    expect(bfMaxRate('QUICK', { rcRate: 100, rate: 67, expo: 30, quickRcExpo: true })).toBeCloseTo(670, 6)
    expect(bfMaxRate('RACEFLIGHT', { rcRate: 37, rate: 80, expo: 0 })).toBeCloseTo(666, 6) // 370 * 1.8
  })
  it('KISS, QUICK and RACEFLIGHT at mid stick (hand-derived from rc.c)', () => {
    expect(bfRate('KISS', { rcRate: 100, rate: 70, expo: 30 }, 0.5)).toBeCloseTo(119.2308, 3) // 2000 * 0.3875 * 0.1 / 0.65
    expect(bfRate('QUICK', { rcRate: 100, rate: 67, expo: 30 }, 0.5)).toBeCloseTo(137.330, 3) // 100 / (1 - 0.3875 * 2.35/3.35)
    expect(bfRate('QUICK', { rcRate: 100, rate: 67, expo: 30, quickRcExpo: true }, 0.5)).toBeCloseTo(119.368, 3) // 77.5 / (1 - 0.5 * 2.35/3.35)
    expect(bfRate('RACEFLIGHT', { rcRate: 37, rate: 80, expo: 50 }, 0.5)).toBeCloseTo(161.875, 6) // 370 * 0.3125 * 1.4
  })
  it('every type is odd-symmetric and monotonic', () => {
    for (const t of BF_RATES_TYPES) {
      const r = { rcRate: t === 'ACTUAL' || t === 'RACEFLIGHT' ? 20 : 100, rate: t === 'RACEFLIGHT' ? 50 : 60, expo: 20 }
      const ys = sampleCurve((x) => bfRate(t, r, x), 41).map((p) => p.y)
      ys.slice(1).forEach((y, i) => expect(y).toBeGreaterThanOrEqual(ys[i]))
      expect(bfRate(t, r, -0.3)).toBeCloseTo(-bfRate(t, r, 0.3), 9)
    }
  })
})

describe('ArduPilot / PX4 acro', () => {
  it('input_expo and ACRO rates', () => {
    expect(inputExpo(0.5, 0.3)).toBeCloseTo(0.35 / 0.85, 12) // (1-e)x / (1 - e|x|)
    expect(apAcroRate(1, 360, 0.3)).toBeCloseTo(360, 9)
    expect(apAcroRate(-0.5, 360, 0.3)).toBeCloseTo(-360 * 0.35 / 0.85, 9)
    expect(apAcroRate(0.5, 202.5, 0.97)).toBeCloseTo(101.25, 9) // expo >= 0.95 is linear
  })
  it('PX4 superexpo', () => {
    expect(px4AcroRate(1, 720, 0.69, 0.7)).toBeCloseTo(720, 9)
    expect(px4AcroRate(0.5, 720, 0.69, 0.7)).toBeCloseTo(720 * (0.155 + 0.08625) * 0.3 / 0.65, 9)
    expect(px4AcroRate(0.5, 720, 0, 0)).toBeCloseTo(360, 9)
  })
  it('sampleCurve spans the range evenly', () => {
    expect(sampleCurve((x) => x * 2, 5)).toEqual([{ x: -1, y: -2 }, { x: -0.5, y: -1 }, { x: 0, y: 0 }, { x: 0.5, y: 1 }, { x: 1, y: 2 }])
  })
})

describe('filter responses', () => {
  const fs = 8000
  it('PT1, PT2, PT3 and biquad are about -3 dB at their cutoff and 0 dB at DC', () => {
    // discrete k = w/(w+1) is not exactly the analog pole, so PT-n land a little under -3 dB
    for (const c of [pt1(100, fs), pt2(100, fs), pt3(100, fs)]) {
      expect(db(c, 100, fs)).toBeGreaterThan(-3.5)
      expect(db(c, 100, fs)).toBeLessThan(-2.9)
      expect(db(c, 0, fs)).toBeCloseTo(0, 9)
    }
    expect(db(biquadLpf(100, fs), 100, fs)).toBeCloseTo(-3.0103, 3) // pre-warped bilinear: exact
    expect(pt2(100, fs)).toHaveLength(2)
    expect(pt3(100, fs)).toHaveLength(3)
  })
  it('PT1 phase is about -45 deg at cutoff, biquad -90 deg', () => {
    expect(Math.abs(responseAt(pt1(100, fs), 100, fs).phase + 45)).toBeLessThan(2)
    expect(responseAt(biquadLpf(100, fs), 100, fs).phase).toBeCloseTo(-90, 6)
  })
  it('notch: Betaflight Q, deep at centre, flat far away; ArduPilot depth from ATT', () => {
    expect(notchQ(200, 160)).toBeCloseTo(200 * 160 / (40000 - 25600), 12)
    const n = bfNotch(200, 160, fs)
    expect(db(n, 200, fs)).toBeLessThan(-30)
    expect(Math.abs(db(n, 20, fs))).toBeLessThan(0.1)
    expect(db(notch(200, 2, fs, 10 ** (-40 / 20)), 200, fs)).toBeCloseTo(-40, 6)
    expect(bfNotch(200, 200, fs)).toEqual([]) // cutoff >= centre -> off
    expect(bfNotch(5000, 300, fs)).toEqual([]) // above Nyquist
  })
  it('a cascade multiplies (adds in dB)', () => {
    const a = pt1(80, fs), b = biquadLpf(150, fs)
    expect(db([...a, ...b], 120, fs)).toBeCloseTo(db(a, 120, fs) + db(b, 120, fs), 9)
  })
  it('sweep unwraps phase', () => {
    const s = sweep(pt3(300, 2000), 2000, 200)
    expect(s[0]).toMatchObject({ hz: 0, db: 0 })
    expect(s[199].hz).toBe(1000)
    s.slice(1).forEach((p, i) => expect(Math.abs(p.phase - s[i].phase)).toBeLessThan(180))
  })
  it('bfLpf accepts type names or table indexes; 0 Hz or above Nyquist is off', () => {
    expect(bfLpf(1, 100, fs)).toEqual(biquadLpf(100, fs))
    expect(bfLpf('PT3', 100, fs)).toEqual(pt3(100, fs))
    expect(bfLpf('PT1', 0, fs)).toEqual([])
    expect(bfLpf('PT1', 4500, fs)).toEqual([])
    expect(bfLpf('PT1', 4000, fs)).toHaveLength(1) // firmware enables at hz <= Nyquist
  })
})

describe('firmware filter chains', () => {
  const bfDefaults = {
    gyro_lpf1_type: 'PT1', gyro_lpf1_static_hz: 250, gyro_lpf1_dyn_min_hz: 250, gyro_lpf1_dyn_max_hz: 500, gyro_lpf2_type: 'PT1', gyro_lpf2_static_hz: 500,
    gyro_notch1_hz: 0, gyro_notch1_cutoff: 0, gyro_notch2_hz: 0, gyro_notch2_cutoff: 0, dyn_notch_count: 3, dyn_notch_q: 300, dyn_notch_min_hz: 100, dyn_notch_max_hz: 600,
    dterm_lpf1_type: 'PT1', dterm_lpf1_static_hz: 75, dterm_lpf1_dyn_min_hz: 0, dterm_lpf1_dyn_max_hz: 150, dterm_lpf2_type: 'PT1', dterm_lpf2_static_hz: 150, dterm_notch_hz: 0, dterm_notch_cutoff: 0,
  }
  it('Betaflight gyro chain: dynamic lpf1 band, lpf2, dyn notch band', () => {
    const g = bfGyroChain(bfDefaults, 8000)
    expect(g.dynLpf).toEqual([250, 500])
    expect(g.dynNotch).toEqual({ count: 3, q: 3, minHz: 100, maxHz: 600 })
    expect(g.min).toHaveLength(2)
    expect(g.min).toEqual([...pt1(250, 8000), ...pt1(500, 8000)])
    expect(g.max).toEqual([...pt1(500, 8000), ...pt1(500, 8000)])
    const n = bfGyroChain({ ...bfDefaults, gyro_notch1_hz: 300, gyro_notch1_cutoff: 200, dyn_notch_count: 0 }, 8000)
    expect(n.min).toHaveLength(3)
    expect(n.dynNotch).toBeUndefined()
  })
  it('Betaflight D-term chain: static lpf1 when dyn min is 0, plus notch', () => {
    const d = bfDtermChain({ ...bfDefaults, dterm_notch_hz: 260, dterm_notch_cutoff: 160 }, 4000)
    expect(d.dynLpf).toBeUndefined()
    expect(d.min).toEqual(d.max)
    expect(d.min).toHaveLength(3)
  })
  it('ArduPilot gyro chain: Butterworth + harmonic notches with depth INS_HNTCH_ATT', () => {
    const p = { INS_GYRO_FILTER: 20, INS_HNTCH_ENABLE: 1, INS_HNTCH_FREQ: 80, INS_HNTCH_BW: 40, INS_HNTCH_ATT: 40, INS_HNTCH_HMNCS: 3 }
    const c = apGyroChain(p, 2000)
    expect(c).toHaveLength(3)
    expect(db(apHarmonicNotch(p, 'INS_HNTCH_', 2000), 80, 2000)).toBeLessThan(-40) // own depth plus the 2nd harmonic's skirt
    expect(db(apHarmonicNotch({ ...p, INS_HNTCH_HMNCS: 1 }, 'INS_HNTCH_', 2000), 80, 2000)).toBeCloseTo(-40, 6)
    expect(db(apHarmonicNotch({ ...p, INS_HNTCH_HMNCS: 2 }, 'INS_HNTCH_', 2000), 160, 2000)).toBeCloseTo(-40, 6)
    expect(db(apHarmonicNotch({ ...p, INS_HNTCH_HMNCS: 2 }, 'INS_HNTCH_', 2000), 80, 2000)).toBeGreaterThan(-3)
    expect(db(apHarmonicNotch({ ...p, INS_HNTCH_HMNCS: 1 }, 'INS_HNTCH_', 2000, 100), 100, 2000)).toBeCloseTo(-40, 6) // tracked centre
    expect(apHarmonicNotch({ INS_HNTCH_ENABLE: 1 }, 'INS_HNTCH_', 2000)).toEqual(apHarmonicNotch({ INS_HNTCH_ENABLE: 1, INS_HNTCH_FREQ: 80, INS_HNTCH_BW: 40, INS_HNTCH_ATT: 40, INS_HNTCH_HMNCS: 3 }, 'INS_HNTCH_', 2000)) // firmware defaults
    expect(apHarmonicNotch({ INS_HNTCH_FREQ: 80 }, 'INS_HNTCH_', 2000)).toEqual([]) // ENABLE missing = off
    expect(apGyroChain({ ...p, INS_HNTCH_ENABLE: 0 }, 2000)).toHaveLength(1)
  })
  it('ArduPilot AC_PID filters are PT1 and 0 Hz is off', () => {
    const f = apRateFilters({ ATC_RAT_RLL_FLTT: 20, ATC_RAT_RLL_FLTE: 0, ATC_RAT_RLL_FLTD: 20 }, 'RLL', 400)
    expect(f.target).toEqual(pt1(20, 400))
    expect(f.error).toEqual([])
    expect(f.dterm).toEqual(pt1(20, 400))
  })
})

describe('sliders', () => {
  it('Betaflight sliders at 1.00 return the base PIDs', () => {
    expect(bfSliderPids({})).toEqual(BF_BASE_PIDS)
    expect(bfSliderPids({ simplified_master_multiplier: 100, simplified_pi_gain: 100, simplified_d_gain: 100 })).toEqual(BF_BASE_PIDS)
  })
  it('Betaflight master 1.50 truncates like the firmware', () => {
    const r = bfSliderPids({ simplified_master_multiplier: 150 })
    expect(r.roll).toEqual({ p: 67, i: 120, d: 45, dMax: 60, f: 180 })
    expect(r.pitch).toEqual({ p: 70, i: 126, d: 51, dMax: 69, f: 187 })
    expect(r.yaw).toEqual({ p: 67, i: 120, d: 0, dMax: 0, f: 180 })
  })
  it('Betaflight per-slider effects, modes and clamps', () => {
    expect(bfSliderPids({ simplified_dmax_gain: 0 }).roll).toMatchObject({ d: 30, dMax: 30 })
    expect(bfSliderPids({ simplified_pitch_d_gain: 50 }).pitch).toEqual({ p: 47, i: 84, d: 17, dMax: 23, f: 125 }) // pitch D only
    expect(bfSliderPids({ simplified_pitch_pi_gain: 50 }).pitch).toEqual({ p: 23, i: 42, d: 34, dMax: 46, f: 62 })
    expect(bfSliderPids({ simplified_master_multiplier: 150, simplified_pids_mode: 1 }).yaw).toEqual(BF_BASE_PIDS.yaw)
    const cur = { ...BF_BASE_PIDS, roll: { p: 1, i: 2, d: 3, dMax: 4, f: 5 } }
    expect(bfSliderPids({ simplified_pids_mode: 0, simplified_master_multiplier: 150 }, BF_BASE_PIDS, cur)).toEqual(cur)
    const big = bfSliderPids({ simplified_master_multiplier: 200, simplified_pi_gain: 200, simplified_feedforward_gain: 200 }, { ...BF_BASE_PIDS, roll: { p: 100, i: 80, d: 30, dMax: 40, f: 300 } })
    expect(big.roll).toMatchObject({ p: 250, i: 250, f: 1000 })
  })
  it('Betaflight filter sliders (C int maths, 0 stays off, gated per block)', () => {
    const p = {
      simplified_gyro_filter: 'ON', simplified_gyro_filter_multiplier: 150, gyro_lpf1_static_hz: 250, gyro_lpf1_dyn_min_hz: 250, gyro_lpf1_dyn_max_hz: 500, gyro_lpf2_static_hz: 500,
      simplified_dterm_filter: 1, simplified_dterm_filter_multiplier: 150, dterm_lpf1_static_hz: 75, dterm_lpf1_dyn_min_hz: 0, dterm_lpf1_dyn_max_hz: 150, dterm_lpf2_static_hz: 0, rates_type: 'ACTUAL',
    }
    const r = bfSliderFilters(p)
    expect(r).toMatchObject({ gyro_lpf1_dyn_min_hz: 375, gyro_lpf1_dyn_max_hz: 750, gyro_lpf1_static_hz: 375, gyro_lpf2_static_hz: 750 })
    expect(r).toMatchObject({ dterm_lpf1_static_hz: 112, dterm_lpf1_dyn_min_hz: 0, dterm_lpf1_dyn_max_hz: 150, dterm_lpf2_static_hz: 0, rates_type: 'ACTUAL' }) // 75*1.5 truncates; dyn max untouched when dyn min is 0
    expect(bfSliderFilters({ ...p, simplified_gyro_filter: 'OFF' }).gyro_lpf2_static_hz).toBe(500)
    expect(p.gyro_lpf2_static_hz).toBe(500) // input not mutated
  })
  it('scaleTable multipliers', () => {
    const t = { roll: { p: 0.1, i: 0.1, d: 0.004, ff: 0 }, pitch: { p: 0.1, i: 0.1, d: 0.004, ff: 0.05 }, yaw: { p: 0.2, i: 0.02, d: 0, ff: 0 } }
    expect(scaleTable(t, {})).toEqual(t)
    const r = scaleTable(t, { master: 2, pdBalance: 2, pitchRollRatio: 1.5, ff: 2 })
    expect(r.roll.p).toBeCloseTo(0.1, 12)
    expect(r.roll.d).toBeCloseTo(0.016, 12)
    expect(r.pitch.p).toBeCloseTo(0.15, 12)
    expect(r.pitch.ff).toBeCloseTo(0.3, 12)
    expect(r.yaw.i).toBeCloseTo(0.04, 12)
    expect(scaleTable(t, { piGain: 1.2, dGain: 0.5 }).roll).toMatchObject({ p: 0.12, i: 0.12, d: 0.002 })
  })
})

describe('field helpers', () => {
  it('clampStep snaps, clamps and strips float noise', () => {
    expect(clampStep(0.1234, 0, 1, 0.005)).toBe(0.125)
    expect(clampStep(0.1 + 0.2, 0, 1, 0.1)).toBe(0.3)
    expect(clampStep(300, 0, 250, 1)).toBe(250)
    expect(clampStep(-5, 0, 10, 1)).toBe(0)
    expect(clampStep(202.3, 1, 360, 0.5)).toBe(202.5)
    expect(clampStep(0.0036, 0, 0.05, 0.0001)).toBe(0.0036)
    expect(clampStep(7.77, 0, 10)).toBe(7.77)
    expect(clampStep(NaN, 2, 10, 1)).toBe(2)
  })
  it('field tables are well-formed and findable', () => {
    for (const f of [...BF_FIELDS, ...AP_FIELDS]) {
      expect(f.min, f.name).toBeLessThan(f.max)
      expect(f.step, f.name).toBeGreaterThan(0)
      expect(f.tip.length, f.name).toBeGreaterThan(10)
      if (f.options) expect(f.options.length, f.name).toBe(f.max - f.min + 1)
    }
    const names = [...BF_FIELDS, ...AP_FIELDS].map((f) => f.name)
    expect(new Set(names).size).toBe(names.length)
    for (const n of ['p_roll', 'd_min_yaw', 'f_pitch', 'simplified_dmax_gain', 'rates_type', 'yaw_srate', 'gyro_lpf1_dyn_max_hz', 'dyn_notch_q', 'dterm_notch_cutoff', 'ATC_RAT_RLL_P', 'ATC_RAT_YAW_FLTE', 'ACRO_Y_EXPO', 'INS_GYRO_FILTER', 'INS_HNTCH_HMNCS', 'INS_HNTC2_FREQ'])
      expect(findField(n), n).toBeDefined()
    expect(findField('nope')).toBeUndefined()
    expect(findField('simplified_roll_pitch_ratio')).toBeUndefined() // not a 4.4/4.5 CLI name
    expect(findField('simplified_pitch_d_gain')?.step).toBe(1)
    expect(bfRateFieldMax('KISS', 'roll_srate')).toBe(99)
    expect(bfRateFieldMax('ACTUAL', 'yaw_rc_rate')).toBe(200)
    expect(bfRateFieldMax('QUICK', 'pitch_expo')).toBe(100)
    expect(bfRateFieldMax('KISS', 'quickrates_rc_expo')).toBe(1)
    expect(bfRateFieldMax('KISS', 'dyn_notch_count')).toBe(5)
  })
})
