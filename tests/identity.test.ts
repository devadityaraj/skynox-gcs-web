import { describe, it, expect } from 'vitest'
import { buildIdentityReport, type BehaviorSample } from '../src/core/health/identity'
import { fakeVehicle } from './helpers/fakeVehicle'

const still: BehaviorSample = { gyroNoise: 2, accelMag: 1000, baroPress: 1013, imuTemp: 30, clockPpm: NaN, loadMax: 20, samples: 50 }
const behaviour = (b: BehaviorSample) => buildIdentityReport(fakeVehicle().v, { behavior: b }).authenticity.checks.find((c) => c.id === 8)!

describe('authenticity check 8: behavioural sanity', () => {
  it('says clock drift was not measured instead of printing NaN', () => {
    expect(behaviour(still)).toMatchObject({ status: 'pass', detail: 'Accel 1.000 g, gyro noise 2.0 mrad/s — all plausible (clock drift not measured).' })
  })
  it('prints a measured clock drift', () => {
    expect(behaviour({ ...still, clockPpm: 12.4 })).toMatchObject({ status: 'pass', detail: 'Accel 1.000 g, gyro noise 2.0 mrad/s, clock drift 12 ppm — all plausible.' })
    expect(behaviour({ ...still, clockPpm: -3000 })).toMatchObject({ status: 'warn', detail: 'Outliers: clock drift -3000 ppm.' })
  })
})
