import { describe, it, expect } from 'vitest'
import { bfSupport, mavDefaults, AP_COPTER, AP_PLANE, PX4_MC, mavTables, presentColumns, bfNaming, bfTable, bfPidsFrom, bfSliderPreview, bfSlidersOff, bfSaveCommands, apSliderPreview, fieldMeta, diffEdits, mergeEdits, fieldText, stepValue, wheelValue, commitText, commitField } from '../src/ui/tuning/model'
import { BF_BASE_PIDS, bfSliderPids } from '../src/core/tuning/sliders'

describe('PID columns per firmware', () => {
  it('maps ArduPilot Copter, Plane, QuadPlane and PX4 names', () => {
    expect([AP_COPTER.name('roll', 'p'), AP_COPTER.name('yaw', 'ff'), AP_COPTER.name('pitch', 'dMax')]).toEqual(['ATC_RAT_RLL_P', 'ATC_RAT_YAW_FF', undefined])
    expect([AP_PLANE.name('pitch', 'i'), AP_PLANE.name('yaw', 'd')]).toEqual(['PTCH_RATE_I', 'YAW_RATE_D'])
    expect([PX4_MC.name('roll', 'ff'), PX4_MC.name('yaw', 'k'), PX4_MC.name('pitch', 'd')]).toEqual(['MC_ROLLRATE_FF', 'MC_YAWRATE_K', 'MC_PITCHRATE_D'])
    expect(mavTables('ardupilot', 'vtol').map((t) => t.name('roll', 'p'))).toEqual(['Q_A_RAT_RLL_P', 'RLL_RATE_P'])
    expect(mavTables('ardupilot', 'rover')).toEqual([])
    expect(mavTables('px4', 'copter')[0].id).toBe('px4')
    expect(mavTables('px4', 'vtol')[0].id).toBe('px4')
    expect(mavTables('px4', 'plane')).toEqual([]) // MC_* rate params do nothing on a PX4 fixed-wing
  })
  it('shows only columns the vehicle has, and drops empty tables', () => {
    const has = (n: string) => /^ATC_RAT_(RLL|PIT|YAW)_(P|I|D)$/.test(n)
    const t = presentColumns(AP_COPTER, has)!
    expect(t.cols).toEqual(['p', 'i', 'd'])
    expect(t.name('roll', 'ff')).toBeUndefined()
    expect(presentColumns(AP_PLANE, has)).toBeNull()
  })
})

describe('Betaflight naming and sliders', () => {
  it('detects D naming from what the board reported', () => {
    expect(bfNaming(['p_roll', 'd_roll', 'd_min_roll'])).toBe('4.4')
    expect(bfNaming(['p_roll', 'd_roll', 'd_max_roll'])).toBe('2025')
    expect(bfNaming(['p_roll', 'd_roll'])).toBe('legacy')
    expect([bfTable('4.4').name('roll', 'd'), bfTable('4.4').name('roll', 'dMax')]).toEqual(['d_min_roll', 'd_roll'])
    expect([bfTable('2025').name('yaw', 'd'), bfTable('2025').name('yaw', 'dMax')]).toEqual(['d_yaw', 'd_max_yaw'])
    expect(bfTable('legacy').cols).not.toContain('dMax')
  })
  it('previews the table from the sliders with the core maths, in the board\'s names', () => {
    const t = bfTable('4.4')
    const cur = bfPidsFrom(t, () => undefined)
    expect(cur).toEqual(BF_BASE_PIDS)
    const prev = bfSliderPreview(t, { simplified_master_multiplier: 120 }, cur)
    const core = bfSliderPids({ simplified_master_multiplier: 120 })
    expect([prev.p_roll, prev.d_min_roll, prev.d_roll, prev.f_pitch]).toEqual([core.roll.p, core.roll.d, core.roll.dMax, core.pitch.f])
  })
  it('flags "sliders off" when the table no longer matches the sliders', () => {
    const t = bfTable('4.4')
    const table = bfSliderPreview(t, {}, BF_BASE_PIDS)
    expect(bfSlidersOff(t, { simplified_pids_mode: 2 }, table)).toBe(false)
    expect(bfSlidersOff(t, { simplified_pids_mode: 2 }, { ...table, p_roll: table.p_roll + 3 })).toBe(true)
    expect(bfSlidersOff(t, { simplified_pids_mode: 0 }, { ...table, p_roll: 1 })).toBe(false)
  })
  it('builds only set lines', () => {
    // never `simplified_tuning apply`: it would also re-apply the filter sliders over hand-set cutoffs
    expect(bfSaveCommands({ p_roll: 50, simplified_master_multiplier: 110 })).toEqual(['set p_roll = 50', 'set simplified_master_multiplier = 110'])
    expect(bfSaveCommands({ p_roll: 50 }).some((c) => !c.startsWith('set '))).toBe(false)
  })
})

describe('MAVLink sliders, metadata and dirty tracking', () => {
  const base = { ATC_RAT_RLL_P: 0.135, ATC_RAT_RLL_I: 0.135, ATC_RAT_RLL_D: 0.0036, ATC_RAT_RLL_FF: 0, ATC_RAT_PIT_P: 0.135, ATC_RAT_PIT_I: 0.135, ATC_RAT_PIT_D: 0.0036, ATC_RAT_PIT_FF: 0, ATC_RAT_YAW_P: 0.18, ATC_RAT_YAW_I: 0.018, ATC_RAT_YAW_D: 0, ATC_RAT_YAW_FF: 0 }
  it('scales the baseline with the core and rounds to each field step', () => {
    const p = apSliderPreview(AP_COPTER, base, { master: 1.2, pitchRollRatio: 1.1 }, (n) => fieldMeta(n))
    expect(p.ATC_RAT_RLL_P).toBe(0.162)
    expect(p.ATC_RAT_PIT_P).toBe(0.178) // 0.135 * 1.2 * 1.1 = 0.1782
    expect(p.ATC_RAT_RLL_D).toBe(0.0043) // D step 0.0001
    expect(apSliderPreview(AP_COPTER, base, {}, (n) => fieldMeta(n))).toMatchObject(base)
  })
  it('finds metadata in the core fields, via ATC_RAT_* for QuadPlane, else from param metadata', () => {
    expect(fieldMeta('ATC_RAT_RLL_P')).toMatchObject({ min: 0.01, max: 0.5, step: 0.001 })
    expect(fieldMeta('Q_A_RAT_RLL_P')).toMatchObject({ name: 'Q_A_RAT_RLL_P', max: 0.5 })
    expect(fieldMeta('MC_ROLLRATE_P', { min: 0.01, max: 0.5, step: 0.01, tip: 'x' })).toMatchObject({ min: 0.01, max: 0.5, step: 0.01, tip: 'x' })
    expect(fieldMeta('XYZ_GAIN').step).toBe(0.0001)
  })
  it('keeps only edits that differ from the current values', () => {
    const cur = (n: string) => ({ a: 1, b: 2 } as Record<string, number>)[n]
    expect(diffEdits({ a: 1, b: 3 }, cur)).toEqual({ b: 3 })
    expect(mergeEdits({ b: 3 }, { a: 5, b: 2 }, cur)).toEqual({ a: 5 })
  })
})

describe('write safety', () => {
  it('leaves cells the sliders don\'t change exactly as they were (no snapping, not dirty)', () => {
    const base = { ATC_RAT_RLL_P: 0.135, ATC_RAT_RLL_I: 0.135, ATC_RAT_RLL_D: 0.003456, ATC_RAT_RLL_FF: 0.05, ATC_RAT_PIT_P: 0.135, ATC_RAT_PIT_I: 0.135, ATC_RAT_PIT_D: 0.0036, ATC_RAT_PIT_FF: 0, ATC_RAT_YAW_P: 0.18, ATC_RAT_YAW_I: 0.018, ATC_RAT_YAW_D: 0, ATC_RAT_YAW_FF: 0 }
    const p = apSliderPreview(AP_COPTER, base, { ff: 1.2 }, (n) => fieldMeta(n))
    expect(p.ATC_RAT_RLL_D).toBe(0.003456) // D step 0.0001 would have snapped it to 0.0035
    expect(p.ATC_RAT_RLL_FF).toBe(0.06)
    expect(mergeEdits({}, p, (n) => (base as Record<string, number>)[n])).toEqual({ ATC_RAT_RLL_FF: 0.06 })
  })
  it('knows MAVLink defaults only for multicopters (not heli, sub, QuadPlane or Plane)', () => {
    expect(mavDefaults('ardupilot', 'copter').ATC_RAT_RLL_P).toBe(0.135)
    for (const vc of ['heli', 'sub', 'vtol', 'plane']) expect(mavDefaults('ardupilot', vc)).toEqual({})
    expect(Object.keys(mavDefaults('ardupilot', 'vtol')).some((n) => n.startsWith('Q_A_RAT_'))).toBe(false)
    expect(mavDefaults('px4', 'vtol').MC_ROLLRATE_P).toBe(0.15)
    expect(mavDefaults('px4', 'plane')).toEqual({})
  })
  it('serves Betaflight only, and resets to defaults only on 4.3–4.5', () => {
    expect(bfSupport({ variant: 'INAV', version: '7.1.0' })).toMatchObject({ ok: false, reason: expect.stringMatching(/use the CLI tab for INAV/) })
    expect(bfSupport(null).ok).toBe(false)
    expect(bfSupport({ variant: 'BTFL', version: '4.5.1' })).toEqual({ ok: true, resetBlocked: undefined })
    expect(bfSupport({ variant: 'BTFL', version: '4.3.0' }).resetBlocked).toBeUndefined()
    expect(bfSupport({ variant: 'BTFL', version: '2025.12.0' }).resetBlocked).toMatch(/aren't verified/)
    expect(bfSupport({ variant: 'BTFL', version: '4.2.11' }).resetBlocked).toMatch(/aren't verified/)
  })
})

describe('NumberField rules', () => {
  const m = { name: 'x', label: 'x', min: 0, max: 0.5, step: 0.001, tip: '' }
  const pct = { name: 's', label: 's', min: 0, max: 200, step: 1, div: 100, tip: '' }
  it('steps ±step (×10 with Shift), clamped', () => {
    expect(stepValue(0.135, m, 1)).toBe(0.136)
    expect(stepValue(0.135, m, -1, true)).toBe(0.125)
    expect(stepValue(0.4995, m, 1)).toBe(0.5)
  })
  it('wheel only changes the value while focused', () => {
    expect(wheelValue(0.135, m, -100, false)).toBeNull()
    expect(wheelValue(0.135, m, -100, true)).toBe(0.136)
    expect(wheelValue(0.135, m, 100, true)).toBe(0.134)
  })
  it('clamps typed values on commit and rejects non-numbers; display never snaps board values', () => {
    expect(commitText('0.9', m)).toEqual({ value: 0.5 })
    expect(commitText('0.1234', m)).toEqual({ value: 0.123 })
    expect(commitText('abc', m)).toHaveProperty('error')
    expect(commitText('1,25', pct)).toEqual({ value: 125 })
    expect(fieldText(0.12345, m)).toBe('0.12345')
    expect(fieldText(125, pct)).toBe('1.25')
  })
})

describe('NumberField commit', () => {
  it('an untouched value is never snapped or staged on blur; edited text still clamps to the step', () => {
    const ap = fieldMeta('ATC_RAT_RLL_P')
    expect(commitField(fieldText(0.1353, ap), 0.1353, ap)).toEqual({ unchanged: true })
    // the same number written differently is unchanged too
    expect(commitField('0.13530', 0.1353, ap)).toEqual({ unchanged: true })
    expect(commitField(' 0,1353 ', 0.1353, ap)).toEqual({ unchanged: true })
    const px = fieldMeta('MC_ROLLRATE_D', { min: 0, max: 0.1, step: 0.0005 })
    expect(commitField(fieldText(0.00362, px), 0.00362, px)).toEqual({ unchanged: true })
    // typed text is committed and clamped as before
    expect(commitField('0.00362', 0.004, px)).toEqual({ value: 0.0035 })
    expect(commitField('abc', 0.004, px)).toEqual({ error: 'Enter a number' })
  })
})
