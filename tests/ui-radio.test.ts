import { describe, it, expect } from 'vitest'
import { overrideStep, barChannels, pickerCount, parseChannel, normExtra, removeExtra, noDataReason, splitCalValues } from '../src/ui/cc/radio/rcLogic'
import { axisPos, chanCal, normPwm, norm01, switch2, switch3, stickLayout, rcMap, mapParam, revParam, revValue, rcLive, newCapture, addSample, setCentre, validateCapture, captureValues } from '../src/ui/cc/radio/rcLogic'

const params = (o: Record<string, number>) => (n: string) => o[n]

describe('RC normalisation', () => {
  const c = { min: 1100, trim: 1500, max: 1900, rev: false }
  it('maps min / trim / max to -1 / 0 / 1, each side scaled separately, clamped', () => {
    expect(normPwm(1100, c)).toBe(-1); expect(normPwm(1500, c)).toBe(0); expect(normPwm(1900, c)).toBe(1)
    expect(normPwm(1700, { ...c, trim: 1300 })).toBeCloseTo(400 / 600)
    expect(normPwm(2100, c)).toBe(1)
  })
  it('applies reversal and never returns NaN without data', () => {
    expect(normPwm(1900, { ...c, rev: true })).toBe(-1)
    for (const p of [0, 65535, NaN, undefined]) expect(normPwm(p as any, c)).toBe(0)
    expect(normPwm(1500, { min: 1500, trim: 1500, max: 1500, rev: false })).toBe(0)
  })
  it('draws pitch up for stick forward per firmware, and throttle high up', () => {
    // stick forward: LOW PWM on ArduPilot, HIGH PWM on PX4 (QGC calibration, not reversed); y -1 = up on screen
    expect(axisPos('pitch', 1100, c, false)).toBe(-1)
    expect(axisPos('pitch', 1100, c, true)).toBe(1)
    expect(axisPos('pitch', 1900, c, true)).toBe(-1)
    expect(axisPos('throttle', 1900, c, false)).toBe(-1)
    expect(axisPos('throttle', 1900, c, true)).toBe(-1)
    expect(axisPos('roll', 1900, c, true)).toBe(1)
  })
  it('throttle is 0…1 from min to max', () => {
    expect(norm01(1100, c)).toBe(0); expect(norm01(1500, c)).toBe(0.5); expect(norm01(1900, { ...c, rev: true })).toBe(0); expect(norm01(0, c)).toBe(0)
  })
  it('reads calibration with defaults and per-firmware reversal', () => {
    expect(chanCal(params({}), 3, false)).toEqual({ min: 1000, trim: 1500, max: 2000, rev: false, dz: 0 })
    expect(chanCal(params({ RC2_MIN: 1000, RC2_MAX: 2000, RC2_TRIM: 1520, RC2_REVERSED: 1, RC2_DZ: 30 }), 2, false)).toEqual({ min: 1000, trim: 1520, max: 2000, rev: true, dz: 30 })
    expect(chanCal(params({ RC2_REV: -1 }), 2, true).rev).toBe(true)
    expect(chanCal(params({ RC1_MIN: 1900, RC1_MAX: 1100 }), 1, false)).toMatchObject({ min: 1000, max: 2000 })
    expect([revParam(4, false), revParam(4, true), revValue(true, false), revValue(true, true), revValue(false, true)]).toEqual(['RC4_REVERSED', 'RC4_REV', 1, -1, 1])
  })
  it('maps channels from RCMAP_* / RC_MAP_* with 1-4 defaults', () => {
    expect(rcMap(params({ RCMAP_ROLL: 2, RCMAP_PITCH: 1 }), false)).toEqual({ roll: 2, pitch: 1, throttle: 3, yaw: 4 })
    expect(rcMap(params({ RC_MAP_THROTTLE: 1, RC_MAP_ROLL: 0 }), true)).toEqual({ roll: 1, pitch: 2, throttle: 1, yaw: 4 })
    expect(mapParam('yaw', true)).toBe('RC_MAP_YAW')
  })
})

describe('switches, sticks and RC presence', () => {
  it('2-position: <1500 / ≥1500; 3-position: <1300 / 1300-1700 / >1700', () => {
    expect([switch2(1499), switch2(1500), switch2(0)]).toEqual([0, 1, null])
    expect([switch3(1299), switch3(1300), switch3(1700), switch3(1701), switch3(65535)]).toEqual([0, 1, 1, 2, null])
  })
  it('Mode 2 puts throttle/yaw left and pitch/roll right; Mode 1 swaps pitch and throttle', () => {
    expect(stickLayout(2)).toEqual({ left: { x: 'yaw', y: 'throttle' }, right: { x: 'roll', y: 'pitch' } })
    expect(stickLayout(1)).toEqual({ left: { x: 'yaw', y: 'pitch' }, right: { x: 'roll', y: 'throttle' } })
  })
  it('RC is live only with channels, real PWM and a recent packet', () => {
    expect(rcLive({ channels: [1500], count: 8, t: 1000 }, 2000)).toBe(true)
    expect(rcLive({ channels: [0, 0], count: 8, t: 1000 }, 2000)).toBe(false)
    expect(rcLive({ channels: [1500], count: 0, t: 1000 }, 2000)).toBe(false)
    expect(rcLive({ channels: [1500], count: 8, t: 1000 }, 5000)).toBe(false)
  })
})

describe('calibration capture', () => {
  const map = { roll: 1, pitch: 2, throttle: 3, yaw: 4 }
  const run = (samples: number[][], centre: number[]) => samples.reduce(addSample, setCentre(newCapture(), centre))
  it('captures min/max/trim, throttle trim at its minimum, unmoved aux channels skipped', () => {
    const cap = run([[1100, 1100, 1050, 1080, 1000, 1500], [1900, 1950, 1950, 1920, 2000, 1520], [0, 65535, 1500, 1500, 1000, 1500]], [1505, 1495, 1060, 1500, 1000, 1500])
    expect(validateCapture(cap, map)).toEqual([])
    const v = captureValues(cap, map)
    expect(v).toMatchObject({ RC1_MIN: 1100, RC1_MAX: 1900, RC1_TRIM: 1505, RC2_TRIM: 1495, RC3_MIN: 1050, RC3_TRIM: 1050, RC4_TRIM: 1500, RC5_MIN: 1000, RC5_MAX: 2000 })
    expect(v).not.toHaveProperty('RC6_MIN') // moved only 20 µs
  })
  it('refuses a stick that moved less than 400 µs', () => {
    const cap = run([[1100, 1300, 1050, 1080], [1900, 1600, 1950, 1920]], [1500, 1500, 1050, 1500])
    const errs = validateCapture(cap, map)
    expect(errs).toHaveLength(1)
    expect(errs[0]).toMatch(/Pitch \(CH2\) moved only 300 µs/)
    expect(captureValues(cap, map)).not.toHaveProperty('RC2_MIN')
  })
})

describe('joystick RC override release', () => {
  const A = { id: 'A' }, B = { id: 'B' }
  it('keeps the holder while it is still overridden', () => {
    expect(overrideStep(A, { vehicle: A, overriding: true })).toEqual({ release: null, holder: A })
  })
  it('releases the vehicle that holds the override, not the active one, when the vehicle changes', () => {
    expect(overrideStep(A, { vehicle: B, overriding: true })).toEqual({ release: A, holder: null })
  })
  it('releases on a switch back to manual, on disable and on unmount', () => {
    expect(overrideStep(A, { vehicle: A, overriding: false })).toEqual({ release: A, holder: null })
    expect(overrideStep(A, { vehicle: null, overriding: false })).toEqual({ release: A, holder: null })
  })
  it('nothing to release when no override was sent', () => {
    expect(overrideStep(null, { vehicle: B, overriding: false })).toEqual({ release: null, holder: null })
    expect(overrideStep(null, { vehicle: B, overriding: true })).toEqual({ release: null, holder: null })
  })
})

describe('P6: channels beyond 16 (Radio → Channels)', () => {
  it('the bar and picker lists follow the adapter limit and the added channels, up to 32', () => {
    expect(barChannels(false, [])).toEqual(Array.from({ length: 16 }, (_, i) => i + 1))
    expect(barChannels(true, [])).toHaveLength(18)
    expect(barChannels(false, [17, 24])).toEqual([...Array.from({ length: 16 }, (_, i) => i + 1), 17, 24])
    expect(barChannels(true, [12, 24])).toEqual([...Array.from({ length: 18 }, (_, i) => i + 1), 24]) // already listed: not twice
    expect([pickerCount(false, []), pickerCount(true, []), pickerCount(false, [24]), pickerCount(false, [32]), pickerCount(true, [17])]).toEqual([16, 18, 24, 32, 18])
  })
  it('the Add field takes a channel number 1…32 not already listed', () => {
    expect(parseChannel('24', false, [])).toEqual({ ch: 24 })
    expect(parseChannel(' 17 ', false, [])).toEqual({ ch: 17 })
    expect(parseChannel('17', true, [])).toEqual({ error: 'CH17 is already in the list.' }) // PX4 lists CH1–CH18
    expect(parseChannel('24', false, [24])).toEqual({ error: 'CH24 is already in the list.' })
    for (const bad of ['', '0', '33', '2.5', 'ch5', '-1', '0x18', '2e1', '1 7']) expect(parseChannel(bad, false, [])).toEqual({ error: 'Enter a channel number from 1 to 32.' })
  })
  it('saved added channels are cleaned; removing one unassigns controls the pickers no longer offer', () => {
    expect(normExtra([24, 17, 24, 0, 40, 2.5, '20', 32])).toEqual([17, 24, 32])
    expect(normExtra(undefined)).toEqual([])
    const r = removeExtra([20, 24], { SA: 24, SB: 20, SC: 6 }, 24, false)
    expect(r).toEqual({ extra: [20], controls: { SA: 0, SB: 20, SC: 6 } })
    expect(removeExtra([24], { SA: 24 }, 24, false).controls).toEqual({ SA: 0 })
  })
  it('no-data reasons: beyond CH18 MAVLink cannot carry it; below, the link does not send it', () => {
    expect(noDataReason(24)).toBe('CH24: no data on this link. MAVLink carries at most 18 channels, so CH24 can be assigned to a control but never shows live data.')
    expect(noDataReason(17)).toMatch(/^CH17: no data on this link\. The receiver or the autopilot does not send this channel/)
  })
  it('calibration writes only channels the autopilot has parameters for and names the skipped ones', () => {
    const has = (n: string) => /^RC([1-9]|1[0-6])_/.test(n) // ArduPilot: RC1…RC16
    const r = splitCalValues({ RC5_MIN: 1000, RC5_MAX: 2000, RC5_TRIM: 1500, RC17_MIN: 1000, RC17_MAX: 2000, RC17_TRIM: 1500, RC18_MIN: 990 }, has)
    expect(r.write).toEqual({ RC5_MIN: 1000, RC5_MAX: 2000, RC5_TRIM: 1500 })
    expect(r.skipped).toEqual([17, 18])
  })
  it('older settings get radio.extraChannels = []; saved ones are cleaned', async () => {
    const { normalizeSettings } = await import('../src/ui/state/settings')
    expect(normalizeSettings({ radio: { stickMode: 1, controls: { SA: 14 } } }).radio).toEqual({ stickMode: 1, controls: { SA: 14, SB: 6, SC: 7, SD: 8, S1: 9, S2: 10, LS: 11, RS: 12 }, extraChannels: [] })
    expect(normalizeSettings({ radio: { extraChannels: [24, 99, 24, 17] } }).radio.extraChannels).toEqual([17, 24])
    // an orphaned assignment (no picker offers it: above CH18 and every added channel) is unassigned
    expect(normalizeSettings({ radio: { controls: { SA: 18, SB: 24, SC: 30, SD: -2 }, extraChannels: [24] } }).radio.controls).toMatchObject({ SA: 18, SB: 24, SC: 0, SD: 0 })
    expect(normalizeSettings({ radio: { controls: { SA: 20 } } }).radio.controls.SA).toBe(0)
  })
})
