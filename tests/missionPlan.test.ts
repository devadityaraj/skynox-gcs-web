import { describe, it, expect } from 'vitest'
import { CMD, makeItem, hasPosition, isNav, planToMission, missionToPlan, fenceToMission, missionToFence, rallyToMission, missionToRally, flightPath, missionStats, type Plan, type PlanItem } from '../src/core/missionPlan'
import { distance } from '../src/core/util/geo'
import { toIntItem, fromIntItem } from '../src/core/vehicle/mission'

const bare = <T extends { id?: string }>(xs: T[]) => xs.map(({ id: _id, ...r }) => r)
const HOME = { lat: 47.3977419, lon: 8.5455938, alt: 488.1 }
const plan = (over: Partial<Plan> = {}): Plan => ({ home: HOME, items: [], fence: [], fenceReturn: null, rally: [], ...over })
const items = (): PlanItem[] => [
  makeItem(CMD.TAKEOFF, 0, 0, 20),
  makeItem(CMD.WAYPOINT, 47.398, 8.546, 30), // relative
  { ...makeItem(CMD.WAYPOINT, 47.3985, -179.9999999, 520, 0), param1: 2.5 }, // AMSL, extreme longitude
  makeItem(CMD.SPLINE_WAYPOINT, -47.399, 8.547, 25, 10), // terrain
  { ...makeItem(CMD.DO_CHANGE_SPEED), param1: 1, param2: 7.5, param3: -1 },
  { ...makeItem(CMD.DO_JUMP), param1: 2, param2: 3 },
  makeItem(CMD.RTL),
]

describe('makeItem / command classes', () => {
  it('positions get the requested frame, other commands the mission frame', () => {
    const w = makeItem(CMD.WAYPOINT, 1.5, 2.5, 30)
    expect(w).toMatchObject({ command: 16, frame: 3, param1: 0, param2: 0, param3: 0, param4: 0, x: 1.5, y: 2.5, z: 30, autocontinue: 1 })
    expect(makeItem(CMD.WAYPOINT, 1, 2, 3, 0).frame).toBe(0)
    expect(makeItem(CMD.LOITER_TIME, 1, 2, 3, 10).frame).toBe(10)
    expect(makeItem(CMD.DO_CHANGE_SPEED, 1, 2, 3)).toMatchObject({ frame: 2, x: 0, y: 0 })
    expect(makeItem(CMD.RTL)).toMatchObject({ command: 20, frame: 2, x: 0, y: 0, z: 0 })
    expect(new Set(Array.from({ length: 50 }, () => makeItem(16).id)).size).toBe(50)
  })
  it('hasPosition / isNav', () => {
    for (const c of [16, 17, 18, 19, 21, 22, 31, 82, 84, 85, 94, 195, 201]) expect(hasPosition(c)).toBe(true)
    for (const c of [20, 93, 112, 177, 178, 179, 189, 197, 206]) expect(hasPosition(c)).toBe(false)
    expect([isNav(16), isNav(20), isNav(93), isNav(177), isNav(201)]).toEqual([true, true, false, false, false])
  })
})

describe('mission <-> vehicle items', () => {
  it('ArduPilot: home at seq 0 in the global frame, round trip', () => {
    const p = plan({ items: items() })
    const m = planToMission(p, true)
    expect(m).toHaveLength(p.items.length + 1)
    expect(m[0]).toEqual({ command: 16, frame: 0, param1: 0, param2: 0, param3: 0, param4: 0, x: HOME.lat, y: HOME.lon, z: HOME.alt, autocontinue: 1, current: 0 })
    expect(m.every((i) => i.current === 0 && !('id' in i))).toBe(true)
    const back = missionToPlan(m, true)
    expect(back.home).toEqual(HOME)
    expect(back.items.map(({ id: _id, current: _c, ...r }) => r)).toEqual(bare(p.items))
    expect(back.items.map((i) => i.frame)).toEqual([3, 3, 0, 10, 2, 2, 2])
  })
  it('ArduPilot without a home sends a zero placeholder', () => {
    expect(planToMission(plan({ home: null }), true)).toEqual([expect.objectContaining({ command: 16, x: 0, y: 0, z: 0 })])
    expect(missionToPlan([], true)).toEqual({ home: null, items: [] })
  })
  it('PX4: no home item, round trip', () => {
    const p = plan({ items: items() })
    const m = planToMission(p, false)
    expect(m).toHaveLength(p.items.length)
    const back = missionToPlan(m, false)
    expect(back.home).toBeNull()
    expect(back.items.map(({ id: _id, current: _c, ...r }) => r)).toEqual(bare(p.items))
  })
  it('int x/y scaling: 1e7 for global frames, raw for the mission frame', () => {
    const t = { sysid: 1, compid: 1 }
    planToMission(plan({ items: items() }), true).forEach((it, seq) => {
      const w = toIntItem(it, seq, 0, t)
      expect(Number.isInteger(w.x) && Math.abs(w.x) <= 2 ** 31 - 1 && Math.abs(w.y) <= 2 ** 31 - 1).toBe(true)
      const r = fromIntItem(w)
      expect(Math.abs(r.x - it.x)).toBeLessThan(it.frame === 2 ? 1e-12 : 1e-7)
      expect(Math.abs(r.y - it.y)).toBeLessThan(it.frame === 2 ? 1e-12 : 1e-7)
      expect(r.z).toBe(it.z)
    })
    expect(toIntItem(makeItem(CMD.WAYPOINT, 47.3985, -179.9999999, 1), 0, 0, t).y).toBe(-1799999999)
  })
})

describe('fence and rally items', () => {
  const fence: Plan['fence'] = [
    { id: 'a', kind: 'polygon', inclusion: true, points: [{ lat: 1, lon: 1 }, { lat: 1, lon: 2 }, { lat: 2, lon: 2 }, { lat: 2, lon: 1 }] },
    { id: 'b', kind: 'polygon', inclusion: true, points: [{ lat: 5, lon: 5 }, { lat: 5, lon: 6 }, { lat: 6, lon: 6 }] }, // adjacent, same command
    { id: 'c', kind: 'polygon', inclusion: false, points: [{ lat: 1.2, lon: 1.2 }, { lat: 1.2, lon: 1.4 }, { lat: 1.4, lon: 1.3 }] },
    { id: 'd', kind: 'circle', inclusion: true, center: { lat: 1.5, lon: 1.5 }, radius: 500 },
    { id: 'e', kind: 'circle', inclusion: false, center: { lat: 1.6, lon: 1.6 }, radius: 25.5 },
  ]
  it('encodes return point, polygons (vertex count) and circles (radius)', () => {
    const m = fenceToMission(plan({ fence, fenceReturn: { lat: 1.1, lon: 1.1, alt: 40 } }))
    expect(m.map((i) => i.command)).toEqual([5000, 5001, 5001, 5001, 5001, 5001, 5001, 5001, 5002, 5002, 5002, 5003, 5004])
    expect(m.map((i) => i.param1)).toEqual([0, 4, 4, 4, 4, 3, 3, 3, 3, 3, 3, 500, 25.5])
    expect(m.every((i) => i.frame === 0 && i.autocontinue === 1)).toBe(true)
    expect(m[0]).toMatchObject({ x: 1.1, y: 1.1, z: 40 })
    expect(m[11]).toMatchObject({ x: 1.5, y: 1.5, z: 0 })
  })
  it('round trips', () => {
    const r = missionToFence(fenceToMission(plan({ fence, fenceReturn: { lat: 1.1, lon: 1.1, alt: 40 } })))
    expect(r.fenceReturn).toEqual({ lat: 1.1, lon: 1.1, alt: 40 })
    expect(bare(r.fence)).toEqual(bare(fence))
    expect(missionToFence(fenceToMission(plan()))).toEqual({ fence: [], fenceReturn: null })
    const warnings: string[] = []
    missionToFence(fenceToMission(plan({ fence })), warnings)
    expect(warnings).toEqual([])
  })
  it('a wrong vertex count from the vehicle never merges zones or pulls in the next one', () => {
    const m = fenceToMission(plan({ fence }))
    const zones = (items: typeof m) => { const w: string[] = []; const r = missionToFence(items, w); return { z: r.fence.map((z) => (z.kind === 'polygon' ? `${z.inclusion ? 'I' : 'E'}${z.points.length}` : 'C')), w } }
    // first polygon claims 7 (= both adjacent inclusion polygons): split where the declared count changes
    expect(zones(m.map((it, i) => (i < 4 ? { ...it, param1: 7 } : it)))).toEqual({ z: ['I4', 'I3', 'E3', 'C', 'C'], w: ['Fence polygon 1 (item 1): the vehicle declared 7 vertices but sent 4'] })
    // the second polygon claims 5: it stops at the exclusion polygon instead of eating two of its vertices
    expect(zones(m.map((it, i) => (i >= 4 && i < 7 ? { ...it, param1: 5 } : it))).z).toEqual(['I4', 'I3', 'E3', 'C', 'C'])
    // every inclusion vertex claims 3 (data cannot tell where the 4-vertex polygon ends): zones are capped at 3 and the leftover is flagged
    const r = zones(m.map((it, i) => (i < 7 ? { ...it, param1: 3 } : it)))
    expect(r.z).toEqual(['I3', 'I3', 'I1', 'E3', 'C', 'C'])
    expect(r.w).toEqual(['Fence polygon 3 (item 7): the vehicle declared 3 vertices but sent 1, a polygon needs at least 3'])
    // a count below 3 (or NaN) is ignored: the whole run of that command is one zone
    expect(zones(m.slice(7).map((it, i) => (i < 3 ? { ...it, param1: 0 } : it)))).toEqual({ z: ['E3', 'C', 'C'], w: ['Fence polygon 1 (item 1): the vehicle declared 0 vertices but sent 3'] })
    expect(zones(m.slice(0, 2).map((it) => ({ ...it, param1: 2 }))).w).toEqual(['Fence polygon 1 (item 1): the vehicle declared 2 vertices but sent 2, a polygon needs at least 3'])
  })
  it('rally points', () => {
    const rally = [{ id: 'r1', lat: 1, lon: 2, alt: 30 }, { id: 'r2', lat: -3, lon: 4, alt: 45.5 }]
    const m = rallyToMission(plan({ rally }))
    expect(m.map((i) => [i.command, i.frame, i.x, i.y, i.z])).toEqual([[5100, 3, 1, 2, 30], [5100, 3, -3, 4, 45.5]])
    expect(bare(missionToRally([...m, makeItem(CMD.WAYPOINT, 9, 9, 9)]))).toEqual(bare(rally))
  })
})

describe('flightPath', () => {
  const H = { lat: 10, lon: 20, alt: 100 }
  it('takeoff climbs over home, ROI and DO commands are skipped, RTL returns home', () => {
    const p = plan({ home: H, items: [
      makeItem(CMD.TAKEOFF, 0, 0, 20), makeItem(CMD.WAYPOINT, 10.001, 20, 30), makeItem(CMD.DO_SET_ROI_LOCATION, 10.002, 20.002, 0),
      makeItem(CMD.SPLINE_WAYPOINT, 10.002, 20, 35), makeItem(CMD.LOITER_TIME, 10.003, 20, 40), makeItem(CMD.DO_CHANGE_SPEED), makeItem(CMD.RTL),
    ] })
    expect(flightPath(p)).toEqual([
      { lat: 10, lon: 20, alt: 0, idx: -1 }, { lat: 10, lon: 20, alt: 20, idx: 0 }, { lat: 10.001, lon: 20, alt: 30, idx: 1 },
      { lat: 10.002, lon: 20, alt: 35, idx: 3 }, { lat: 10.003, lon: 20, alt: 40, idx: 4 }, { lat: 10, lon: 20, alt: 0, idx: 6 },
    ])
  })
  it('ends at a LAND point; skips 0,0 positions; no home means no takeoff/RTL legs', () => {
    const land = plan({ home: H, items: [makeItem(CMD.WAYPOINT, 10.001, 20, 30), makeItem(CMD.WAYPOINT, 0, 0, 30), makeItem(CMD.LAND, 10.002, 20, 0)] })
    expect(flightPath(land).map((q) => q.idx)).toEqual([-1, 0, 2])
    const noHome = plan({ home: null, items: [makeItem(CMD.TAKEOFF, 0, 0, 20), makeItem(CMD.WAYPOINT, 10.001, 20, 30), makeItem(CMD.RTL)] })
    expect(flightPath(noHome)).toEqual([{ lat: 10.001, lon: 20, alt: 30, idx: 1 }])
    expect(flightPath(plan({ home: null }))).toEqual([])
  })
})

describe('missionStats', () => {
  const H = { lat: 10, lon: 20, alt: 100 }, bat = { capacityMah: 5000, avgCurrentA: 15 }
  it('an empty plan, or one with no navigation items, does not fly: 0 time and distance', () => {
    const zero = { distance: 0, time: 0, maxDistHome: 0, maxAlt: 0, waypoints: 0 }
    expect(missionStats(plan({ home: H }), 5, bat)).toEqual({ ...zero, batteryPct: 0 })
    expect(missionStats(plan({ home: null }))).toEqual({ ...zero, batteryPct: undefined })
    expect(missionStats(plan({ home: H, items: [makeItem(CMD.DELAY), makeItem(CMD.DO_CHANGE_SPEED)] }))).toMatchObject({ distance: 0, time: 0 })
  })
  it('takeoff only: climb at 2.5 m/s plus the 20 s takeoff/landing allowance', () => {
    expect(missionStats(plan({ home: H, items: [makeItem(CMD.TAKEOFF, 0, 0, 20)] }))).toMatchObject({ distance: 0, time: 20 / 2.5 + 20, maxAlt: 20 })
  })
  it('a normal mission keeps the distance / climb / loiter / allowance model', () => {
    const wp = { lat: 10.001, lon: 20 }
    const s = missionStats(plan({ home: H, items: [makeItem(CMD.TAKEOFF, 0, 0, 20), makeItem(CMD.WAYPOINT, wp.lat, wp.lon, 30), { ...makeItem(CMD.DELAY), param1: 7 }] }), 4)
    const d = distance(H, wp)
    expect(s.distance).toBeCloseTo(d, 6)
    expect(s.time).toBeCloseTo(d / 4 + 30 / 2.5 + 7 + 20, 6)
    expect(s).toMatchObject({ waypoints: 2, maxAlt: 30 }) // items with a position: TAKEOFF + WAYPOINT, as before
    expect(s.maxDistHome).toBeCloseTo(d, 6)
  })
})
