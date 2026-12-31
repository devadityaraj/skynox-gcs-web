import { describe, it, expect } from 'vitest'
import { BF_RATES_TYPES, BF_RATE_LIMITS, bfRate, apAcroRate, px4AcroRate, sampleCurve } from '../src/core/tuning/rates'
import { apGyroChain, bfGyroChain, biquadLpf, notch, sweep } from '../src/core/tuning/filters'
import { bfClampForType, bfTypeChange, bfRateMeta, bfRatesType, rateSpec, presentRates, rateCurves } from '../src/ui/tuning/rateModel'
import { bfLoopRates, apLoopRates, px4LoopRates, bfFilterView, apFilterView, px4FilterView, responseData } from '../src/ui/tuning/filterModel'
import { commitText, fieldMeta, fieldText, paramRange } from '../src/ui/tuning/model'

describe('Betaflight rate units', () => {
  it('round-trips every CLI value through the Configurator display without drift', () => {
    for (const type of BF_RATES_TYPES) for (const name of ['roll_rc_rate', 'pitch_srate', 'yaw_expo']) {
      const m = bfRateMeta(type, name)
      for (let v = m.min; v <= m.max; v++) expect(commitText(fieldText(v, m), m)).toEqual({ value: v })
    }
    expect(fieldText(7, bfRateMeta('ACTUAL', 'roll_rc_rate'))).toBe('70') // 70 deg/s centre rate
    expect(fieldText(67, bfRateMeta('BETAFLIGHT', 'roll_srate'))).toBe('0.67')
  })
  it('caps each field by the active rates_type', () => {
    expect(bfRateMeta('BETAFLIGHT', 'roll_srate').max).toBe(BF_RATE_LIMITS.BETAFLIGHT.rate)
    expect(bfRateMeta('ACTUAL', 'roll_srate').max).toBe(200)
    expect(bfRateMeta('KISS', 'yaw_srate').max).toBe(99)
    expect(commitText('900', bfRateMeta('ACTUAL', 'roll_srate'))).toEqual({ value: 90 }) // 900 deg/s display -> 90 CLI
    expect(bfRateMeta('ACTUAL', 'roll_rate_limit').max).toBe(1998)
    expect([bfRatesType(3), bfRatesType(undefined), bfRatesType(9)]).toEqual(['ACTUAL', 'BETAFLIGHT', 'BETAFLIGHT'])
  })
  it('a rates_type change clamps only the cells over the new max and keeps the rest', () => {
    const v: Record<string, number> = { roll_rc_rate: 220, roll_srate: 180, roll_expo: 40, pitch_rc_rate: 100, pitch_srate: 70, pitch_expo: 0, yaw_rc_rate: 255, yaw_srate: 99, yaw_expo: 0, roll_rate_limit: 1998 }
    // ACTUAL: rc_rate ≤ 200, srate ≤ 200
    expect(bfClampForType('ACTUAL', (n) => v[n])).toEqual({ roll_rc_rate: 200, yaw_rc_rate: 200 })
    // BETAFLIGHT: srate ≤ 100
    expect(bfClampForType('BETAFLIGHT', (n) => v[n])).toEqual({ roll_srate: 100 })
    expect(bfClampForType('QUICK', (n) => v[n])).toEqual({})
  })
  it('switching rates_type away and back restores the cells it clamped (but never a manual edit)', () => {
    const v: Record<string, number> = { roll_rc_rate: 220, roll_srate: 70, roll_expo: 0 }
    const get = (n: string) => v[n]
    const a = bfTypeChange('ACTUAL', get, {}) // 220 > 200
    expect(a).toEqual({ values: { roll_rc_rate: 200 }, clamps: { roll_rc_rate: { from: 220, to: 200 } } })
    Object.assign(v, a.values)
    const b = bfTypeChange('BETAFLIGHT', get, a.clamps) // back: 220 fits BETAFLIGHT (≤ 255)
    expect(b).toEqual({ values: { roll_rc_rate: 220 }, clamps: {} })
    v.roll_rc_rate = 150 // edited by hand after the clamp: kept
    expect(bfTypeChange('BETAFLIGHT', get, a.clamps)).toEqual({ values: {}, clamps: {} })
  })
})

describe('enum parameters from vehicle metadata', () => {
  const pm = (Values?: Record<string, string>, extra: object = {}) => ({ name: 'X', group: 'X', Values, ...extra })
  it('integer keys exactly 0..n-1 become options, so the field is a Select', () => {
    const r = paramRange(pm({ 0: 'Disabled', 1: 'Enabled' }, { DisplayName: 'FFT enable' }))
    expect(r?.options).toEqual(['Disabled', 'Enabled'])
    expect(fieldMeta('FFT_ENABLE', r)).toMatchObject({ options: ['Disabled', 'Enabled'], min: 0, max: 1, step: 1, label: 'FFT enable' })
    expect(paramRange(pm({ 3: '8kHz', 0: '1kHz', 2: '4kHz', 1: '2kHz' }))?.options).toEqual(['1kHz', '2kHz', '4kHz', '8kHz']) // INS_GYRO_RATE: no 4
  })
  it('other integer keys bound the field to smallest..largest key, step 1', () => {
    const r = paramRange(pm({ '-1': 'Auto', 0: 'Off', 5: 'Five' }, { Range: { low: 0, high: 100 } }))
    expect(r).toMatchObject({ min: -1, max: 5, step: 1 }); expect(r?.options).toBeUndefined()
    expect(fieldMeta('Y', r)).toMatchObject({ min: -1, max: 5, step: 1 })
  })
  it('a bitmask is a whole number from 0 to all bits set (INS_FAST_SAMPLE)', () => {
    const r = paramRange({ name: 'INS_FAST_SAMPLE', group: 'INS', Bitmask: { 0: 'FirstIMU', 1: 'SecondIMU', 2: 'ThirdIMU' } })
    expect(r).toMatchObject({ min: 0, max: 7, step: 1 }); expect(r?.options).toBeUndefined()
  })
  it('no Values: the range and increment as before', () => {
    expect(paramRange(pm(undefined, { Range: { low: '0', high: '50' }, Increment: '0.5' }))).toMatchObject({ min: 0, max: 50, step: 0.5 })
    expect(paramRange(undefined)).toBeUndefined()
  })
})

describe('rate curves come from the core', () => {
  it('Betaflight rows and curves', () => {
    const v: Record<string, number> = { roll_rc_rate: 7, roll_srate: 67, roll_expo: 0, roll_rate_limit: 1998, pitch_rc_rate: 7, pitch_srate: 67, pitch_expo: 0, yaw_rc_rate: 7, yaw_srate: 50, yaw_expo: 0 }
    const c = rateCurves(rateSpec('betaflight', 'ACTUAL').rows, (n) => v[n])
    expect(c.map((x) => [x.id, x.max])).toEqual([['roll', 670], ['pitch', 670], ['yaw', 500]])
    expect(c[0].points).toEqual(sampleCurve((x) => bfRate('ACTUAL', { rcRate: 7, rate: 67, expo: 0, rateLimit: 1998, quickRcExpo: false }, x)))
  })
  it('ArduPilot and PX4 curves, and only the parameters that exist', () => {
    const ap: Record<string, number> = { ACRO_RP_RATE: 360, ACRO_RP_EXPO: 0.3, ACRO_Y_RATE: 202.5, ACRO_Y_EXPO: 0 }
    const spec = presentRates(rateSpec('ardupilot'), (n) => n in ap)
    expect(spec.cols.map((c) => c.id)).toEqual(['rate', 'expo']) // no ACRO_RP_P on 4.2+
    const c = rateCurves(spec.rows, (n) => ap[n])
    expect(c[0].at(0.5)).toBe(apAcroRate(0.5, 360, 0.3))
    expect(c.map((x) => x.max)).toEqual([360, 203])
    const px: Record<string, number> = { MC_ACRO_R_MAX: 720, MC_ACRO_P_MAX: 720, MC_ACRO_Y_MAX: 540, MC_ACRO_EXPO: 0.69, MC_ACRO_EXPO_Y: 0.69, MC_ACRO_SUPEXPO: 0.7, MC_ACRO_SUPEXPOY: 0.7 }
    const p = rateCurves(rateSpec('px4').rows, (n) => px[n])
    expect(p[2].at(0.4)).toBe(px4AcroRate(0.4, 540, 0.69, 0.7))
    expect(rateCurves(rateSpec('ardupilot').rows, () => undefined)).toEqual([]) // no ACRO_*_RATE: no curve
  })
})

describe('filter sample rates', () => {
  it('Betaflight from the MSP cycle time and pid_process_denom, else a stated default', () => {
    expect(bfLoopRates(125, 1)).toMatchObject({ gyroHz: 8000, loopHz: 8000, estimated: false })
    expect(bfLoopRates(250, 2)).toMatchObject({ gyroHz: 8000, loopHz: 4000 })
    expect(bfLoopRates(undefined, 2)).toMatchObject({ gyroHz: 8000, loopHz: 4000, estimated: true })
  })
  it('Betaflight snaps a jittery cycle time to the nearest gyro rate, and flags per-stage rates with denom > 1', () => {
    expect(bfLoopRates(126, 1)).toMatchObject({ gyroHz: 8000, loopHz: 8000 }) // 7937 Hz measured
    expect(bfLoopRates(316, 1)).toMatchObject({ gyroHz: 3200, loopHz: 3200 }) // BMI270
    expect(bfLoopRates(251, 2)).toMatchObject({ gyroHz: 8000, loopHz: 4000 })
    expect(bfLoopRates(700, 1)).toMatchObject({ gyroHz: 1429 }) // nothing within 5 %: the measured rate
    expect(bfLoopRates(251, 2).source).toMatch(/pid_process_denom > 1/)
    expect(bfLoopRates(125, 1).source).not.toMatch(/denom > 1/)
  })
  it('ArduPilot from INS_GYRO_RATE (only with INS_FAST_SAMPLE on) and SCHED_LOOP_RATE; PX4 from IMU_GYRO_RATEMAX', () => {
    const ap = (o: Record<string, number>) => apLoopRates((n) => o[n])
    expect(ap({ INS_FAST_SAMPLE: 1, INS_GYRO_RATE: 1, SCHED_LOOP_RATE: 400 })).toMatchObject({ gyroHz: 2000, loopHz: 400, estimated: false })
    expect(ap({ INS_FAST_SAMPLE: 0, INS_GYRO_RATE: 3, SCHED_LOOP_RATE: 400 })).toMatchObject({ gyroHz: 1000, loopHz: 400, estimated: true })
    expect(ap({ INS_GYRO_RATE: 3 })).toMatchObject({ gyroHz: 1000, estimated: true })
    expect(apLoopRates(() => undefined)).toMatchObject({ gyroHz: 1000, loopHz: 400, estimated: true })
    expect(px4LoopRates((n) => (n === 'IMU_GYRO_RATEMAX' ? 2000 : undefined))).toMatchObject({ gyroHz: 2000 })
    expect(px4LoopRates(() => undefined)).toMatchObject({ gyroHz: 1000, estimated: true })
  })
})

describe('filter views come from the core', () => {
  it('Betaflight gyro view: core chain, stages, dynamic LPF and dyn notch bands', () => {
    const p = { gyro_lpf1_type: 0, gyro_lpf1_static_hz: 250, gyro_lpf1_dyn_min_hz: 250, gyro_lpf1_dyn_max_hz: 500, gyro_lpf2_type: 0, gyro_lpf2_static_hz: 500, dyn_notch_count: 3, dyn_notch_q: 300, dyn_notch_min_hz: 100, dyn_notch_max_hz: 600 }
    const v = bfFilterView(p, 'gyro', bfLoopRates(125, 1))
    const core = bfGyroChain(p, 8000)
    expect(v.total).toEqual(core.min)
    expect(v.totalAlt).toEqual(core.max)
    expect(v.stages.map((s) => s.id)).toEqual(['lpf1', 'lpf2'])
    expect(v.bands).toEqual([{ label: 'Dynamic LPF1 250–500 Hz', from: 250, to: 500, kind: 'lpf' }, { label: 'Dynamic notch ×3 100–600 Hz', from: 100, to: 600, kind: 'notch' }])
    expect(responseData(v).total).toEqual(sweep(core.min, 8000, 240))
  })
  it('ArduPilot gyro view with a harmonic notch', () => {
    const p = { INS_GYRO_FILTER: 40, INS_HNTCH_ENABLE: 1, INS_HNTCH_MODE: 1, INS_HNTCH_FREQ: 80, INS_HNTCH_BW: 40, INS_HNTCH_ATT: 40, INS_HNTCH_HMNCS: 3 }
    const v = apFilterView(p, 'gyro', apLoopRates(() => undefined))
    expect(v.total).toEqual(apGyroChain(p, 1000)) // no INS_FAST_SAMPLE: ~1 kHz gyro
    expect(v.stages.map((s) => s.id)).toEqual(['lpf', 'INS_HNTCH_'])
    expect(v.note).toMatch(/base frequency/)
  })
  it('PX4 chain helper: Butterworth low-pass plus the NF0 notch with Q = FRQ / BW', () => {
    const get = (n: string) => ({ IMU_GYRO_CUTOFF: 40, IMU_GYRO_NF0_FRQ: 120, IMU_GYRO_NF0_BW: 20 } as Record<string, number>)[n]
    const v = px4FilterView(get, 'gyro', { gyroHz: 1000, loopHz: 1000, source: '', estimated: true })
    expect(v.total).toEqual([...biquadLpf(40, 1000), ...notch(120, 6, 1000)])
    expect(px4FilterView(() => undefined, 'gyro', { gyroHz: 1000, loopHz: 1000, source: '', estimated: true }).total).toEqual([])
  })
})
