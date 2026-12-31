import { describe, it, expect } from 'vitest'
import { legStats, insertVertexAfter, insertVertexAt, deleteVertex, zoneCentre, translateZone, fenceErrors, fenceUploadBlock } from '../src/ui/mission/planGeometry'
import { CMD, makeItem, type Plan, type FenceZone } from '../src/core/missionPlan'
import { destination, distance } from '../src/core/util/geo'

const H = { lat: 47.397, lon: 8.545, alt: 0 }
const plan = (p: Partial<Plan>): Plan => ({ home: null, items: [], fence: [], fenceReturn: null, rally: [], ...p })
const square = (c = H, s = 100) => [destination(c, 0, 0), destination(c, 90, s), destination(destination(c, 90, s), 0, s), destination(c, 0, s)].map(({ lat, lon }) => ({ lat, lon }))

describe('legStats', () => {
  it('gives each path item the leg from the previous path point; non-path items have none', () => {
    const a = destination(H, 90, 200), b = destination(a, 0, 300)
    const items = [makeItem(CMD.TAKEOFF, 0, 0, 20), makeItem(CMD.WAYPOINT, a.lat, a.lon, 30), makeItem(CMD.DO_CHANGE_SPEED), makeItem(CMD.WAYPOINT, b.lat, b.lon, 30), makeItem(CMD.RTL)]
    const legs = legStats(plan({ home: H, items }), 10)
    expect(legs.get(0)).toMatchObject({ dist: 0, climb: 20 }) // takeoff: straight up from home
    expect(legs.get(0)!.time).toBeCloseTo(8, 5)
    expect(legs.get(1)!.dist).toBeCloseTo(200, 0)
    expect(legs.get(1)!.bearing).toBeCloseTo(90, 0)
    expect(legs.get(1)!.time).toBeCloseTo(20 + 10 / 2.5, 1)
    expect(legs.has(2)).toBe(false)
    expect(legs.get(3)!.bearing).toBeCloseTo(0, 0)
    expect(legs.get(4)!.dist).toBeCloseTo(distance(b, H), 0) // RTL leg back home
    expect(legs.get(4)!.climb).toBe(-30)
  })
  it('is empty without a path', () => { expect(legStats(plan({})).size).toBe(0) })
})

describe('fence vertex edits', () => {
  const sq = square()
  it('inserts the midpoint after a vertex, wrapping on the closing edge', () => {
    const r = insertVertexAfter(sq, 3)
    expect(r).toHaveLength(5)
    expect(r[4].lat).toBeCloseTo((sq[3].lat + sq[0].lat) / 2, 9)
    expect(distance(r[4], sq[0])).toBeCloseTo(50, 0)
    expect(insertVertexAfter(sq, 0)[1].lon).toBeCloseTo((sq[0].lon + sq[1].lon) / 2, 9)
  })
  it('inserts a clicked point into the nearest edge', () => {
    const p = destination(destination(H, 90, 100), 0, 40) // on the east edge (1 → 2)
    const r = insertVertexAt(sq, p)
    expect(r.indexOf(p)).toBe(2)
    const w = destination(H, 0, 70) // on the closing west edge (3 → 0): appended
    expect(insertVertexAt(sq, w).indexOf(w)).toBe(4)
  })
  it('deletes a vertex but never below 3', () => {
    const five = insertVertexAfter(sq, 0)
    expect(deleteVertex(five, 1)).toEqual(sq)
    expect(deleteVertex(sq, 0)).toHaveLength(3)
    expect(deleteVertex(sq.slice(0, 3), 0)).toBeNull()
  })
})

describe('translateZone', () => {
  const to = destination(H, 45, 1000)
  it('moves a circle centre and keeps the radius', () => {
    const z: FenceZone = { id: 'c', kind: 'circle', inclusion: true, center: H, radius: 80 }
    const m = translateZone(z, to)
    expect(m).toMatchObject({ id: 'c', radius: 80, inclusion: true, center: { lat: to.lat, lon: to.lon } })
  })
  it('moves a polygon centroid to the target and keeps its shape in metres', () => {
    const z: FenceZone = { id: 'p', kind: 'polygon', inclusion: false, points: square() }
    const m = translateZone(z, to)
    if (m.kind !== 'polygon') throw new Error('kind changed')
    expect(distance(zoneCentre(m), to)).toBeLessThan(0.5)
    m.points.forEach((q, i) => expect(distance(q, m.points[(i + 1) % 4])).toBeCloseTo(distance(z.points[i], z.points[(i + 1) % 4]), 0))
    expect(m.inclusion).toBe(false)
  })
})

describe('fence upload guard (M6.6)', () => {
  const keepIn: FenceZone = { id: 'k', kind: 'polygon', inclusion: true, points: square(H, 200) }
  const inside = destination(destination(H, 0, 100), 90, 100)
  it('lets a valid fence go; warnings (no return point) never block', () => {
    expect(fenceErrors(plan({ fence: [keepIn], fenceReturn: { ...inside, alt: 30 } }), H)).toEqual([])
    expect(fenceUploadBlock(fenceErrors(plan({ fence: [keepIn] }), H), false)).toBeNull()
  })
  it('refuses on errors with every message listed, unless forced', () => {
    const bad: FenceZone = { id: 'b', kind: 'polygon', inclusion: true, points: square().slice(0, 2) }
    const errs = fenceErrors(plan({ fence: [keepIn, bad], fenceReturn: { ...destination(H, 180, 500), alt: 30 } }), H)
    expect(errs).toHaveLength(2) // zone 2 too few corners + return point outside every keep-in zone
    const why = fenceUploadBlock(errs, false)!
    expect(why).toMatch(/^Geofence not uploaded: 2 error\(s\)\./)
    errs.forEach((e) => expect(why).toContain(e))
    expect(fenceUploadBlock(errs, true)).toBeNull()
  })
})
