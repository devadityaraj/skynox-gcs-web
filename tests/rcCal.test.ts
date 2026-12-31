import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { newCapture, addSample, setCentre, validateCapture, captureValues, rcMap, requiredAxes, centredThrottle, maxChannels, RC_LIMITS, manualChannelOk, channelHasData } from '../src/core/vehicle/rcCal'
import type { FirmwareFamily, VehicleClass } from '../src/core/vehicle/types'
import { fakeVehicle } from './helpers/fakeVehicle'

const map = { roll: 1, pitch: 2, throttle: 3, yaw: 4 }

describe('calibration capture', () => {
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
  it('rover/boat need only steering + throttle, tracker CH1 + CH2, others all four sticks', () => {
    expect(requiredAxes('rover')).toEqual(['roll', 'throttle'])
    expect(requiredAxes('boat')).toEqual(['roll', 'throttle'])
    expect(requiredAxes('tracker')).toEqual(['roll', 'pitch'])
    expect(requiredAxes('copter')).toEqual(['roll', 'pitch', 'throttle', 'yaw'])
    const cap = run([[1100, 1500, 1100, 1500], [1900, 1500, 1900, 1500]], [1500, 1500, 1500, 1500])
    expect(validateCapture(cap, map, requiredAxes('rover'))).toEqual([])
    expect(validateCapture(cap, map)).toHaveLength(2) // default: all four sticks
  })
  it('throttle trim = minimum by default, the captured centre with throttleCentre', () => {
    const cap = run([[1100, 1100, 1100, 1100], [1900, 1900, 1900, 1900]], [1500, 1500, 1520, 1500])
    expect(captureValues(cap, map).RC3_TRIM).toBe(1100)
    expect(captureValues(cap, map, { throttleCentre: true }).RC3_TRIM).toBe(1520)
    expect([centredThrottle('rover', true), centredThrottle('boat', true), centredThrottle('copter', true), centredThrottle('rover', false)]).toEqual([true, true, false, false])
  })
  it('with throttleCentre, refuses a throttle centre within 10 % of its range from the maximum', () => {
    const sweep = [[1100, 1500, 1100, 1500], [1900, 1500, 1900, 1500]]
    const at = (thr: number) => validateCapture(run(sweep, [1500, 1500, thr, 1500]), map, ['roll', 'throttle'], { throttleCentre: true })
    expect(at(1819)).toEqual([])
    expect(at(1820)).toEqual(['Release the throttle/trigger to neutral and press Sticks centred again.'])
    expect(validateCapture(run(sweep, [1500, 1500, 1900, 1500]), map, ['roll', 'throttle'])).toEqual([]) // only with throttleCentre
  })
  it('maps sticks from RCMAP_* / RC_MAP_*, defaulting to 1-4', () => {
    expect(rcMap((n) => ({ RCMAP_THROTTLE: 2, RCMAP_PITCH: 3 } as Record<string, number>)[n], false)).toEqual({ roll: 1, pitch: 3, throttle: 2, yaw: 4 })
    expect(rcMap((n) => ({ RC_MAP_THROTTLE: 0 } as Record<string, number>)[n], true)).toEqual(map)
  })
  it('manual extra channels: numbers up to RC_LIMITS.manual, data only up to the MAVLink limit, capture skips the rest', () => {
    expect(RC_LIMITS).toEqual({ mavlink: 18, ardupilot: 16, px4: 18, manual: 32 })
    expect([1, 18, 19, 32].map(manualChannelOk)).toEqual([true, true, true, true])
    expect([0, 33, 2.5, NaN].map(manualChannelOk)).toEqual([false, false, false, false])
    const s = { rc: { channels: [1500, 1500, 0, 65535, 1200] } }
    expect([1, 3, 4, 5, 6, 20, 0].map((n) => channelHasData(s, n))).toEqual([true, false, false, true, false, false, false])
    const sweep20 = Array.from({ length: 24 }, (_, i) => (i < 4 ? 1100 : 1000)), top20 = Array.from({ length: 24 }, (_, i) => (i < 4 ? 1900 : 2000))
    const cap = run([sweep20, top20], Array(24).fill(1500)) // a source longer than MAVLink: only 18 are kept
    expect(cap.min).toHaveLength(18)
    const v = captureValues(cap, map, { channels: 20 }) // UI asked for an extra CH20
    expect(v).toHaveProperty('RC18_MIN', 1000)
    expect(Object.keys(v).filter((k) => /^RC(19|20)_/.test(k))).toEqual([])
  })
  it('allows CH17-18 on PX4 only, and writes them when mapped or when asked for', () => {
    const m = { RC_MAP_YAW: 18, RC_MAP_PITCH: 17, RCMAP_YAW: 17 } as Record<string, number>
    expect(rcMap((n) => m[n], true)).toEqual({ roll: 1, pitch: 17, throttle: 3, yaw: 18 })
    expect(rcMap((n) => m[n], false)).toEqual(map) // ArduPilot RCMAP_* stops at 16
    const lo = [1100, 1500, 1100, ...Array(13).fill(1500), 1000, 1100], hi = [1900, 1500, 1900, ...Array(13).fill(1500), 2000, 1900]
    const cap = run([lo, hi], [1500, 1500, 1100, ...Array(13).fill(1500), 1500, 1500])
    const px4Map = { roll: 1, pitch: 2, throttle: 3, yaw: 18 }
    expect(validateCapture(cap, px4Map, ['roll', 'throttle', 'yaw'])).toEqual([])
    expect(captureValues(cap, px4Map)).toMatchObject({ RC18_MIN: 1100, RC18_MAX: 1900, RC18_TRIM: 1500 }) // mapped stick always written
    expect(captureValues(cap, px4Map)).not.toHaveProperty('RC17_MIN') // aux CH17 only with channels: 18
    expect(captureValues(cap, px4Map, { channels: maxChannels(true) })).toMatchObject({ RC17_MIN: 1000, RC17_MAX: 2000 })
    expect(Object.keys(captureValues(cap, map, { channels: maxChannels(false) })).filter((k) => /^RC1[78]_/.test(k))).toEqual([])
  })
})

describe('CalibrationManager radio()', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  /** Runs the radio calibration: Start, the stick samples (50 ms apart), then "Sticks centred" at `centre`. */
  interface Opts { vclass?: VehicleClass; failed?: { name: string; error: string }[]; params?: Record<string, number>; onSample?: (result: any) => void; armAtCentre?: boolean; armAtSample?: number; cancel?: boolean; cancelAtStart?: boolean; rateFails?: boolean }
  async function radio(firmware: FirmwareFamily, samples: number[][], centre: number[], o: Opts = {}) {
    const { v } = fakeVehicle()
    v.state.firmware = firmware
    v.state.vclass = o.vclass ?? 'copter'
    v.state.rc = { channels: centre, rssi: 0, count: 8, t: 0 }
    const params = o.params ?? {}
    vi.spyOn(v.params, 'has').mockImplementation((n) => n in params)
    vi.spyOn(v.params, 'get').mockImplementation((n) => params[n])
    const setMany = vi.spyOn(v.params, 'setMany').mockResolvedValue(o.failed ?? [])
    const rate = o.rateFails ? vi.spyOn(v, 'setMessageRate').mockRejectedValue(new Error('denied')) : vi.spyOn(v, 'setMessageRate').mockResolvedValue({ ok: true } as any)
    const res = v.cal.run('radio')
    const prompt = v.cal.state.prompt?.text
    v.cal.respond(o.cancelAtStart ? 'Cancel' : 'Start')
    await vi.advanceTimersByTimeAsync(0)
    for (const [i, s] of samples.entries()) {
      if (o.armAtSample === i) v.state.armed = true // e.g. rudder-arm while sweeping the sticks
      v.state.rc.channels = s; await vi.advanceTimersByTimeAsync(50); o.onSample?.(v.cal.state.result)
    }
    const centrePrompt = v.cal.state.prompt?.text, statusAfterSweep = v.cal.state.status
    const rateWhileSampling = rate.mock.calls.map((c) => c[1])
    v.state.rc.channels = centre
    if (o.armAtCentre) v.state.armed = true
    v.cal.respond(o.cancel ? 'Cancel' : 'Sticks centred')
    return { r: await res, setMany, prompt, centrePrompt, statusAfterSweep, rate: () => rate.mock.calls.map((c) => [c[0], c[1]]), rateWhileSampling }
  }
  const sweep = [[1100, 1100, 1050, 1080, 1000], [1900, 1950, 1950, 1920, 2000]]
  const centre = [1505, 1495, 1050, 1500, 1500]

  it('writes RCx_MIN/MAX/TRIM on PX4 and only then reports saved', async () => {
    const { r, setMany } = await radio('px4', sweep, centre)
    expect(setMany).toHaveBeenCalledTimes(1)
    expect(setMany.mock.calls[0][0]).toEqual({
      RC1_MIN: 1100, RC1_MAX: 1900, RC1_TRIM: 1505, RC2_MIN: 1100, RC2_MAX: 1950, RC2_TRIM: 1495,
      RC3_MIN: 1050, RC3_MAX: 1950, RC3_TRIM: 1050, RC4_MIN: 1080, RC4_MAX: 1920, RC4_TRIM: 1500,
      RC5_MIN: 1000, RC5_MAX: 2000, RC5_TRIM: 1500,
    })
    expect(r).toMatchObject({ ok: true, message: 'Radio calibration saved' })
  })
  it('refuses a stick with less than 400 µs travel and writes nothing', async () => {
    const { r, setMany } = await radio('ardupilot', [[1100, 1300, 1050, 1080], [1900, 1600, 1950, 1920]], [1500, 1500, 1050, 1500])
    expect(r.ok).toBe(false)
    expect(r.message).toMatch(/Pitch \(CH2\) moved only 300 µs/)
    expect(setMany).not.toHaveBeenCalled()
  })
  it('does not report saved when a write fails', async () => {
    const { r } = await radio('ardupilot', sweep, centre, { failed: [{ name: 'RC1_MIN', error: 'timeout' }] })
    expect(r).toMatchObject({ ok: false, message: 'Failed to write RC1_MIN' })
  })
  it('publishes min/max/live while sampling; an unmoved channel stays Infinity, which the tab skips (mn < 3000)', async () => {
    const seen: any[] = []
    await radio('ardupilot', sweep, centre, { onSample: (res) => seen.push(res) })
    const last = seen[seen.length - 1]
    expect(Object.keys(last).sort()).toEqual(['live', 'max', 'min'])
    expect(last.min[0]).toBe(1100)
    expect(last.max[0]).toBe(1900)
    expect(last.live).toEqual(sweep[1])
    expect(last.min[5]).toBe(Infinity)
    expect(last.min[5] < 3000).toBe(false)
  })
  it('rover: steering + throttle are enough, throttle trim = neutral, other sticks not written', async () => {
    const roverSweep = [[1100, 1500, 1100, 1500], [1900, 1500, 1900, 1500]], roverCentre = [1500, 1500, 1510, 1500]
    const { r, setMany, centrePrompt } = await radio('ardupilot', roverSweep, roverCentre, { vclass: 'rover' })
    expect(r.ok).toBe(true)
    expect(centrePrompt).toMatch(/throttle\/trigger at neutral/)
    expect(setMany.mock.calls[0][0]).toEqual({ RC1_MIN: 1100, RC1_MAX: 1900, RC1_TRIM: 1500, RC3_MIN: 1100, RC3_MAX: 1900, RC3_TRIM: 1510 })
    const copter = await radio('ardupilot', roverSweep, roverCentre)
    expect(copter.r.ok).toBe(false)
    expect(copter.r.message).toMatch(/Pitch \(CH2\)/)
    expect(copter.centrePrompt).toMatch(/throttle low/)
    expect(copter.setMany).not.toHaveBeenCalled()
    const px4 = await radio('px4', roverSweep, roverCentre, { vclass: 'rover' })
    expect(px4.r.ok).toBe(true)
    expect(px4.centrePrompt).toMatch(/throttle low/)
    expect(px4.setMany.mock.calls[0][0]).toMatchObject({ RC3_TRIM: 1100 })
  })
  it('ArduPilot rover refuses a held throttle/trigger at "Sticks centred"', async () => {
    const { r, setMany } = await radio('ardupilot', [[1100, 1500, 1100, 1500], [1900, 1500, 1900, 1500]], [1500, 1500, 1880, 1500], { vclass: 'rover' })
    expect(r).toMatchObject({ ok: false, message: 'Release the throttle/trigger to neutral and press Sticks centred again.' })
    expect(setMany).not.toHaveBeenCalled()
  })
  it('PX4 refuses unassigned RC_MAP_* before asking anything', async () => {
    const { r, setMany, prompt } = await radio('px4', sweep, centre, { params: { RC_MAP_ROLL: 1, RC_MAP_PITCH: 2, RC_MAP_THROTTLE: 3, RC_MAP_YAW: 0 } })
    expect(prompt).toBeUndefined()
    expect(r).toMatchObject({ ok: false, message: 'Assign RC_MAP_YAW first (Radio tab → Channel mapping). PX4 leaves them unassigned until the sticks are mapped.' })
    expect(setMany).not.toHaveBeenCalled()
  })
  it('PX4 calibrates a stick on CH18 and an aux on CH17; ArduPilot never writes RC17/RC18', async () => {
    const pad = (a: number[], v17: number, v18: number) => [...a, ...Array(12).fill(1500), v17, v18]
    const s18 = [pad([1100, 1100, 1050, 1500], 1000, 1100), pad([1900, 1950, 1950, 1500], 2000, 1900)], c18 = pad([1505, 1495, 1050, 1500], 1500, 1500)
    const px4 = await radio('px4', s18, c18, { params: { RC_MAP_ROLL: 1, RC_MAP_PITCH: 2, RC_MAP_THROTTLE: 3, RC_MAP_YAW: 18 } })
    expect(px4.r.ok).toBe(true)
    expect(px4.setMany.mock.calls[0][0]).toMatchObject({ RC18_MIN: 1100, RC18_MAX: 1900, RC18_TRIM: 1500, RC17_MIN: 1000, RC17_MAX: 2000 })
    const ap = await radio('ardupilot', [pad([1100, 1100, 1050, 1080], 1000, 1100), pad([1900, 1950, 1950, 1920], 2000, 1900)], pad([1505, 1495, 1050, 1500], 1500, 1500))
    expect(ap.r.ok).toBe(true)
    expect(Object.keys(ap.setMany.mock.calls[0][0]).filter((k) => /^RC1[78]_/.test(k))).toEqual([])
  })
  it('refuses to write when the vehicle got armed during the stick sweep', async () => {
    const { r, setMany } = await radio('ardupilot', sweep, centre, { armAtCentre: true })
    expect(r).toMatchObject({ ok: false, message: 'Vehicle armed during calibration — disarm and run it again; nothing was written' })
    expect(setMany).not.toHaveBeenCalled()
  })
  it('raises RC_CHANNELS to 10 Hz while sampling and restores the default on save, failure and cancel', async () => {
    const RC = 65
    const ok = await radio('ardupilot', sweep, centre)
    expect(ok.r.ok).toBe(true)
    expect(ok.rateWhileSampling).toEqual([10])
    expect(ok.rate()).toEqual([[RC, 10], [RC, 'default']])
    const bad = await radio('ardupilot', [[1100, 1300, 1050, 1080], [1900, 1600, 1950, 1920]], [1500, 1500, 1050, 1500])
    expect(bad.r.ok).toBe(false)
    expect(bad.rate()).toEqual([[RC, 10], [RC, 'default']])
    const cancelled = await radio('ardupilot', sweep, centre, { cancel: true })
    expect(cancelled.r.ok).toBe(false)
    expect(cancelled.setMany).not.toHaveBeenCalled()
    expect(cancelled.rate()).toEqual([[RC, 10], [RC, 'default']])
    const refused = await radio('ardupilot', sweep, centre, { rateFails: true }) // a vehicle that refuses the rate change
    expect(refused.r.ok).toBe(true)
    const early = await radio('ardupilot', sweep, centre, { cancelAtStart: true }) // Cancel at the Start prompt
    expect(early.r).toMatchObject({ ok: false, message: 'Cancelled' })
    expect(early.rate()).toEqual([])
  })
  it('stops at once when the vehicle arms mid-sweep, writes nothing and restores the rate', async () => {
    const { r, setMany, centrePrompt, statusAfterSweep, rate, prompt } = await radio('ardupilot', [...sweep, [1500, 1500, 1050, 1500, 1500]], centre, { armAtSample: 1 })
    expect(prompt).toMatch(/^Remove the propellers\. Turn on your transmitter/)
    expect(statusAfterSweep).toBe('failed') // before anyone pressed "Sticks centred"
    expect(centrePrompt).toBeUndefined()
    expect(r).toMatchObject({ ok: false, message: 'Vehicle armed during calibration — disarm and run it again; nothing was written' })
    expect(setMany).not.toHaveBeenCalled()
    expect(rate()).toEqual([[65, 10], [65, 'default']])
  })
  it('refuses firmware other than ArduPilot and PX4', async () => {
    const { r, setMany } = await radio('generic', sweep, centre)
    expect(r).toMatchObject({ ok: false, message: 'Radio calibration is supported on ArduPilot and PX4 only.' })
    expect(setMany).not.toHaveBeenCalled()
  })
})
