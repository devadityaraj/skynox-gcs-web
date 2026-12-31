import { describe, it, expect } from 'vitest'
import { validateFence } from '../src/core/fence'
import { segmentsIntersect, fromENU, type LatLon } from '../src/core/util/geo'
import type { FenceZone } from '../src/core/missionPlan'

const O = { lat: 47.397, lon: 8.545 }
const at = (e: number, n: number, o: LatLon = O) => fromENU(o, e, n)
const poly = (pts: LatLon[], inclusion = true, id = 'p'): FenceZone => ({ id, kind: 'polygon', inclusion, points: pts })
const circle = (center: LatLon, radius: number, inclusion = true, id = 'c'): FenceZone => ({ id, kind: 'circle', inclusion, center, radius })
const square = (s: number, inclusion = true, id = 'sq', cx = 0, cy = 0) => poly([at(cx - s, cy - s), at(cx + s, cy - s), at(cx + s, cy + s), at(cx - s, cy + s)], inclusion, id)
const codes = (fence: FenceZone[], home?: LatLon | null, fenceReturn?: LatLon | null) => validateFence({ fence, home, fenceReturn }).map((i) => `${i.severity}:${i.code}`)
const ret = at(0, 0)

describe('segmentsIntersect', () => {
  const p = (e: number, n: number) => ({ e, n })
  it('detects crossing, touching and collinear overlap', () => {
    expect(segmentsIntersect(p(0, 0), p(2, 2), p(0, 2), p(2, 0))).toBe(true)
    expect(segmentsIntersect(p(0, 0), p(2, 0), p(1, 0), p(1, 5))).toBe(true)
    expect(segmentsIntersect(p(0, 0), p(2, 0), p(1, 0), p(3, 0))).toBe(true)
  })
  it('rejects disjoint and parallel segments', () => {
    expect(segmentsIntersect(p(0, 0), p(1, 1), p(2, 2), p(3, 0))).toBe(false)
    expect(segmentsIntersect(p(0, 0), p(2, 0), p(0, 1), p(2, 1))).toBe(false)
    expect(segmentsIntersect(p(0, 0), p(1, 0), p(2, 0), p(3, 0))).toBe(false)
  })
})

describe('validateFence', () => {
  it('accepts an empty fence and a clean setup', () => {
    expect(codes([])).toEqual([])
    expect(codes([square(200), circle(at(50, 50), 10, false)], at(-100, -100), ret)).toEqual([])
  })
  it('accepts a concave polygon', () => {
    const L = poly([at(0, 0), at(200, 0), at(200, 50), at(50, 50), at(50, 200), at(0, 200)])
    expect(codes([L], at(10, 10), at(20, 20))).toEqual([])
  })
  it('accepts a triangle near the antimeridian that does not cross it', () => {
    const o = { lat: -17, lon: 179.99 }
    const t = poly([at(-300, 0, o), at(100, 0, o), at(-100, 300, o)])
    expect(t.kind === 'polygon' && t.points.every((p) => p.lon > 179 && p.lon < 180)).toBe(true)
    expect(codes([t], at(-100, 50, o), at(-50, 50, o))).toEqual([])
  })
  it('flags polygons with fewer than 3 distinct vertices', () => {
    expect(codes([poly([at(0, 0), at(100, 0)])], null, ret)).toEqual(['error:too-few-vertices'])
    expect(codes([poly([at(0, 0), at(100, 0), at(100, 0), at(0, 0)])], null, ret)).toEqual(['error:too-few-vertices'])
  })
  it('flags consecutive duplicates, including last == first', () => {
    expect(codes([poly([at(0, 0), at(100, 0), at(100, 0), at(0, 100)])], null, ret)).toEqual(['error:duplicate-vertex'])
    expect(codes([poly([at(0, 0), at(100, 0), at(0, 100), at(0, 0)])], null, ret)).toEqual(['error:duplicate-vertex'])
  })
  it('flags a bow-tie polygon', () => {
    const bow = poly([at(0, 0), at(100, 100), at(100, 0), at(0, 100)], true, 'bow')
    expect(validateFence({ fence: [bow], fenceReturn: ret })).toEqual([expect.objectContaining({ zoneId: 'bow', severity: 'error', code: 'self-intersection' })])
  })
  it('flags a pinch where a vertex touches a non-adjacent edge', () => {
    expect(codes([poly([at(0, 0), at(100, 0), at(50, 100), at(50, 0), at(0, 100)])], null, ret)).toEqual(['error:self-intersection'])
  })
  it('accepts a rectangle with a collinear middle vertex', () => {
    expect(codes([poly([at(0, 0), at(50, 0), at(100, 0), at(100, 100), at(0, 100)])], at(10, 10), at(20, 20))).toEqual([])
  })
  it('flags a zero-area polygon', () => {
    expect(codes([poly([at(0, 0), at(50, 0), at(100, 0)])], null, ret)).toEqual(['error:zero-area'])
  })
  it('skips invalid zones in home/return checks', () => {
    const bow = poly([at(-100, -100), at(100, 100), at(100, -100), at(-100, 100)], false)
    expect(codes([bow], at(50, 0), at(500, 500))).toEqual(['error:self-intersection'])
  })
  it('flags bad circle radius', () => {
    for (const r of [0, -5, NaN, Infinity]) expect(codes([circle(O, r)], null, ret)).toEqual(['error:bad-radius'])
  })
  it('flags bad coordinates', () => {
    expect(codes([circle({ lat: 91, lon: 0 }, 50)], null, ret)).toEqual(['error:bad-coordinate'])
    expect(codes([poly([at(0, 0), at(100, 0), { lat: 10, lon: 181 }])], null, ret)).toEqual(['error:bad-coordinate'])
    expect(codes([poly([at(0, 0), at(100, 0), { lat: NaN, lon: 0 }])], null, ret)).toEqual(['error:bad-coordinate'])
    expect(codes([], { lat: NaN, lon: 0 }, { lat: 0, lon: -200 })).toEqual(['error:bad-coordinate', 'error:bad-coordinate'])
  })
  it('flags home and return point inside an exclusion zone', () => {
    const nf = circle(at(0, 0), 30, false, 'nf')
    expect(codes([nf], at(10, 0), at(-10, 0))).toEqual(['error:home-in-exclusion', 'error:return-in-exclusion'])
    expect(codes([square(30, false)], at(10, 0), at(100, 0))).toEqual(['error:home-in-exclusion'])
    expect(codes([nf], at(100, 0), at(-100, 0))).toEqual([])
  })
  it('checks return point and home against inclusion zones', () => {
    const z = [square(100), circle(at(500, 0), 50)]
    expect(codes(z, at(500, 10), at(0, 0))).toEqual([])
    expect(codes(z, at(300, 0), at(0, 0))).toEqual(['warning:home-outside-inclusion'])
    expect(codes(z, at(0, 0), at(300, 0))).toEqual(['error:return-outside-inclusion'])
    expect(codes(z, at(0, 0), null)).toEqual(['warning:no-return-point'])
    expect(codes([circle(at(0, 0), 30, false)], at(300, 0), null)).toEqual([])
  })
  it('warns about very small zones', () => {
    expect(codes([square(4)], null, ret)).toEqual(['warning:small-zone'])
    expect(codes([square(6)], null, ret)).toEqual([])
    expect(codes([circle(O, 4)], null, ret)).toEqual(['warning:small-zone'])
    expect(codes([circle(O, 5)], null, ret)).toEqual([])
  })
})
