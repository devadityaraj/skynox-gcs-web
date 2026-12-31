import { describe, it, expect } from 'vitest'
import { CAMERAS, cameraFootprint, altitudeForGsd, polygonSurvey, corridorSurvey, structureScan, type SurveyOptions, type SurveyResult } from '../src/core/survey'
import { distance, fromENU, toENU, type LatLon } from '../src/core/util/geo'

const P4P = CAMERAS[0] // 13.2 x 8.8 mm sensor, 5472 x 3648 px, 8.8 mm lens
const O = { lat: 47.4, lon: 8.5 }
const opts = (o: Partial<SurveyOptions> = {}): SurveyOptions => ({ camera: P4P, altitude: 100, frontOverlap: 75, sideOverlap: 65, angle: 0, speed: 8, turnaround: 0, crosshatch: false, landscape: true, ...o })
const enu = (pts: [number, number][], o: LatLon = O) => pts.map(([e, n]) => fromENU(o, e, n))
const local = (r: SurveyResult, o: LatLon) => r.waypoints.map((w) => toENU(o, w))
/** start -> stop legs (the photo lines). */
const legs = (r: SurveyResult) => r.waypoints.flatMap((w, i) => (w.trigger === 'start' ? [[w, r.waypoints[i + 1]] as const] : []))
const sane = (r: SurveyResult) => {
  for (const w of r.waypoints) expect(Number.isFinite(w.lat) && Number.isFinite(w.lon) && Number.isFinite(w.alt) && w.lon >= -180 && w.lon <= 180).toBe(true)
  for (const k of ['triggerDistance', 'lineSpacing', 'gsd', 'photos', 'distance', 'time', 'area', 'lines'] as const) expect(Number.isFinite(r[k])).toBe(true)
  for (const [a, b] of legs(r)) expect(distance(a, b)).toBeGreaterThan(0.01)
}

describe('camera maths', () => {
  it('footprint and GSD of a Phantom 4 Pro at 100 m', () => {
    const f = cameraFootprint(P4P, 100)
    expect(f.w).toBeCloseTo(150, 9); expect(f.h).toBeCloseTo(100, 9); expect(f.gsd).toBeCloseTo(2.7412, 4)
    const p = cameraFootprint(P4P, 100, false)
    expect(p.w).toBeCloseTo(100, 9); expect(p.h).toBeCloseTo(150, 9); expect(p.gsd).toBeCloseTo(2.7412, 4) // square pixels
  })
  it('altitudeForGsd inverts the GSD formula for every camera', () => {
    expect(altitudeForGsd(P4P, 2)).toBeCloseTo(72.96, 2)
    for (const c of CAMERAS) for (const land of [true, false]) expect(cameraFootprint(c, altitudeForGsd(c, 1.5, land), land).gsd).toBeCloseTo(1.5, 9)
  })
})

describe('polygon grid survey', () => {
  const rect = enu([[0, 0], [1000, 0], [1000, 600], [0, 600]])
  it('spacing, trigger distance, line count and stats of a 1000 x 600 m block', () => {
    const r = polygonSurvey(rect, opts())
    expect(r.lineSpacing).toBeCloseTo(52.5, 9) // 150 m footprint, 65 % side overlap
    expect(r.triggerDistance).toBeCloseTo(25, 9) // 100 m footprint, 75 % front overlap
    expect(r.gsd).toBeCloseTo(2.7412, 4)
    expect(r.lines).toBe(11)
    expect(r.waypoints).toHaveLength(22)
    expect(r.waypoints.every((w) => w.alt === 100)).toBe(true)
    expect(r.distance).toBeCloseTo(11 * 1000 + 10 * 52.5, -1)
    expect(Math.abs(r.photos - (11000 / 25 + 11))).toBeLessThanOrEqual(1)
    expect(r.time).toBeCloseTo(r.distance / 8 + 11 * 4, 6)
    expect(r.area).toBeCloseTo(600000, -2)
    sane(r)
  })
  it('lines cover the polygon, alternate direction, and respect the turnaround', () => {
    const q = local(polygonSurvey(rect, opts({ turnaround: 10 })), O)
    const ys = q.filter((_, i) => i % 2 === 0).map((p) => p.n)
    expect(ys[0]).toBeCloseTo(26.25, 6) // half a spacing in from the edge
    expect(600 - ys[ys.length - 1]).toBeLessThanOrEqual(52.5)
    for (let i = 0; i < q.length; i += 2) {
      expect(q[i + 1].n).toBeCloseTo(q[i].n, 6) // straight east-west leg
      const [a, b] = (i / 2) % 2 ? [1010, -10] : [-10, 1010]
      expect(q[i].e).toBeCloseTo(a, 3); expect(q[i + 1].e).toBeCloseTo(b, 3)
    }
  })
  it('line angle 90 flies north-south; crosshatch adds both passes', () => {
    const r = polygonSurvey(rect, opts({ angle: 90 }))
    expect(r.lines).toBe(19)
    const q = local(r, O)
    for (let i = 0; i < q.length; i += 2) { expect(q[i + 1].e).toBeCloseTo(q[i].e, 6); expect(Math.abs(q[i + 1].n - q[i].n)).toBeCloseTo(600, 3) }
    expect(polygonSurvey(rect, opts({ crosshatch: true })).lines).toBe(11 + 19)
  })
  it('concave polygon: each line visits its segments in flight direction (no back-tracking)', () => {
    const U = enu([[0, 0], [300, 0], [300, 300], [200, 300], [200, 100], [100, 100], [100, 300], [0, 300]])
    const r = polygonSurvey(U, opts())
    sane(r)
    const q = local(r, O)
    const rows = new Map<number, number[]>()
    for (const p of q) rows.set(Math.round(p.n), [...(rows.get(Math.round(p.n)) ?? []), p.e])
    expect([...rows.values()].filter((e) => e.length === 4)).toHaveLength(4) // lines above the notch have two segments
    for (const e of rows.values()) {
      const d = e.slice(1).map((x, i) => Math.sign(x - e[i]))
      expect(d.every((s) => s === d[0])).toBe(true)
    }
    for (const w of r.waypoints) expect(toENU(O, w).e > 100 + 1e-6 && toENU(O, w).e < 200 - 1e-6 && toENU(O, w).n > 100).toBe(false) // never inside the notch
  })
  it('a line grazing a vertex does not create a zero-length leg', () => {
    // deep spike tip is the origin (minN = 0, lines at 26.25 + k * 52.5); the shallow spike tip sits just under the 78.75 m line
    const W = enu([[0, 0], [50, 100], [100, 100], [150, 78.75 - 1e-6], [200, 100], [300, 100], [300, 300], [-200, 300], [-200, 100], [-50, 100]])
    sane(polygonSurvey(W, opts()))
  })
  it('polygon next to the antimeridian keeps every waypoint in range', () => {
    const o = { lat: -17, lon: 179.9995 } // east edge 50 m from 180°, 100 m turnaround runs past it
    const r = polygonSurvey(enu([[-1500, 0], [0, 0], [0, 1000], [-1500, 1000]], o), opts({ turnaround: 100 }))
    sane(r)
    expect(r.waypoints.some((w) => w.lon < 0)).toBe(true)
    for (let i = 1; i < r.waypoints.length; i++) expect(distance(r.waypoints[i - 1], r.waypoints[i])).toBeLessThan(1800)
    const across = polygonSurvey(enu([[-500, 0], [500, 0], [500, 600], [-500, 600]], { lat: -17, lon: 180 }), opts()) // straddles it
    sane(across)
    expect(across.lines).toBe(11); expect(across.area).toBeCloseTo(600000, -3)
  })
  it('rejects settings that give no line spacing instead of looping forever', () => {
    expect(() => polygonSurvey(rect, opts({ altitude: 0 }))).toThrow(/spacing/)
    expect(() => polygonSurvey(rect, opts({ sideOverlap: 100 }))).toThrow(/spacing/)
    expect(() => polygonSurvey(rect, opts({ altitude: NaN }))).toThrow(/spacing/)
  })
  it('rejects a zero trigger distance (DO_SET_CAM_TRIGG_DIST 0 = no photos) and a zero speed', () => {
    expect(() => polygonSurvey(rect, opts({ frontOverlap: 100 }))).toThrow(/Trigger distance/)
    expect(() => polygonSurvey(rect, opts({ frontOverlap: 99.995 }))).toThrow(/Trigger distance/) // 0.005 m rounds to 0.00
    expect(polygonSurvey(rect, opts({ frontOverlap: 99.9 })).triggerDistance).toBeCloseTo(0.1, 9)
    expect(() => polygonSurvey(rect, opts({ speed: 0 }))).toThrow(/Speed/)
  })
})

describe('corridor scan', () => {
  it('parallel offset lines along a straight path', () => {
    const path = enu([[0, 0], [500, 0], [1000, 0]])
    const r = corridorSurvey(path, 100, opts())
    sane(r)
    expect(r.lines).toBe(2) // ceil(100 / 52.5)
    expect(r.waypoints).toHaveLength(6)
    expect(local(r, O).map((p) => [Math.round(p.e), Math.round(p.n * 100) / 100])).toEqual([[0, -23.75], [500, -23.75], [1000, -23.75], [1000, 28.75], [500, 28.75], [0, 28.75]])
    expect(r.waypoints.map((w) => w.trigger)).toEqual(['start', undefined, 'stop', 'start', undefined, 'stop'])
    expect(r.area).toBeCloseTo(100000, -2)
    expect(r.photos).toBe(Math.ceil((1000 * 2) / 25))
  })
  it('bent path stays finite; zero spacing is rejected', () => {
    sane(corridorSurvey(enu([[0, 0], [300, 0], [300, 300], [300, 300], [0, 600]]), 60, opts()))
    expect(() => corridorSurvey(enu([[0, 0], [100, 0]]), 60, opts({ altitude: 0 }))).toThrow(/spacing/)
  })
  it('rejects a zero trigger distance (100 % front overlap = "stop triggering") and a zero speed instead of Infinity stats', () => {
    const path = enu([[0, 0], [100, 0]])
    expect(() => corridorSurvey(path, 60, opts({ frontOverlap: 100 }))).toThrow(/Trigger distance/)
    expect(() => corridorSurvey(path, 60, opts({ frontOverlap: NaN }))).toThrow(/Trigger distance/)
    for (const speed of [0, -1, NaN]) expect(() => corridorSurvey(path, 60, opts({ speed }))).toThrow(/Speed/)
    expect(() => corridorSurvey(path, 60, opts({ frontOverlap: 99.995 }))).toThrow(/Trigger distance/) // 0.005 m: written as 0.00 = stop triggering
    sane(corridorSurvey(path, 60, opts({ frontOverlap: 99.9, speed: 0.01 })))
  })
})

describe('structure scan', () => {
  const building = enu([[-10, -10], [10, -10], [10, 10], [-10, 10]])
  it('orbits at the standoff radius in layers from bottom to top', () => {
    const r = structureScan(building, { ...opts(), standoff: 20, bottomAlt: 10, topAlt: 40 })
    sane(r)
    expect(r.lineSpacing).toBeCloseTo(10.5, 9) // portrait footprint 30 m at 20 m, 65 % overlap
    expect(r.lines).toBe(4)
    expect([...new Set(r.waypoints.map((w) => Math.round(w.alt * 1e6) / 1e6))]).toEqual([10, 20.5, 31, 40])
    expect(distance(r.roi, O)).toBeLessThan(0.01)
    for (const w of r.waypoints) expect(distance(r.roi, w)).toBeCloseTo(Math.hypot(10, 10) + 20, 0)
    const layer = r.waypoints.filter((w) => w.alt === 10)
    expect(distance(layer[0], layer[layer.length - 1])).toBeLessThan(0.01) // closed orbit
    expect(layer[0].trigger).toBe('start'); expect(layer[layer.length - 1].trigger).toBe('stop')
  })
  it('zero standoff is rejected', () => {
    expect(() => structureScan(building, { ...opts(), standoff: 0, bottomAlt: 10, topAlt: 40 })).toThrow(/spacing/)
  })
  it('rejects a zero trigger distance and a zero speed instead of Infinity stats', () => {
    expect(() => structureScan(building, { ...opts({ frontOverlap: 100 }), standoff: 20, bottomAlt: 10, topAlt: 40 })).toThrow(/Trigger distance/)
    expect(() => structureScan(building, { ...opts({ speed: 0 }), standoff: 20, bottomAlt: 10, topAlt: 40 })).toThrow(/Speed/)
    sane(structureScan(building, { ...opts({ frontOverlap: 99.9, speed: 0.01 }), standoff: 20, bottomAlt: 10, topAlt: 40 }))
  })
})
