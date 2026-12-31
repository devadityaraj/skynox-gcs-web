import { describe, it, expect } from 'vitest'
import { zipSync, strToU8, unzipSync, strFromU8 } from 'fflate'
import { toWaypoints, fromWaypoints, toPlanJson, fromPlanJson, toKml, fromKml, toKmz, fromKmz, toGpx, fromGpx, toCsv, fromCsv, toGeoJson, fromGeoJson, exportPlan, importPlan, type MissionFormat } from '../src/core/formats/mission'
import { CMD, makeItem, planToMission, type Plan, type PlanItem } from '../src/core/missionPlan'
import { toIntItem } from '../src/core/vehicle/mission'
import { MavEncoder, MavParser, type MavPacket } from '../src/core/mavlink'

const bare = <T extends { id?: string }>(xs: T[] | undefined) => (xs ?? []).map(({ id: _id, ...r }) => r)
const u8 = (s: string) => new TextEncoder().encode(s)
const HOME = { lat: 47.3977419, lon: 8.5455938, alt: 488.1 }
const plan = (): Plan => ({
  home: HOME,
  items: [
    makeItem(CMD.TAKEOFF, 0, 0, 20),
    makeItem(CMD.WAYPOINT, 47.398, 8.546, 30),
    { ...makeItem(CMD.WAYPOINT, 47.3985, 8.5465, 520, 0), param1: 2.5, autocontinue: 0 }, // AMSL, hold
    { ...makeItem(CMD.SPLINE_WAYPOINT, 47.399, 8.547, 25, 10), param4: 90 }, // terrain frame
    makeItem(CMD.DO_SET_ROI_LOCATION, 47.3982, 8.5462, 0),
    { ...makeItem(CMD.DO_CHANGE_SPEED), param1: 1, param2: 7.5, param3: -1 },
    makeItem(CMD.LOITER_TIME, -33.12345678, -70.87654321, 45),
    makeItem(CMD.RTL),
  ],
  fence: [
    { id: 'f1', kind: 'polygon', inclusion: true, points: [{ lat: 47.39, lon: 8.54 }, { lat: 47.39, lon: 8.55 }, { lat: 47.40, lon: 8.55 }, { lat: 47.40, lon: 8.54 }] },
    { id: 'f2', kind: 'polygon', inclusion: false, points: [{ lat: 47.395, lon: 8.545 }, { lat: 47.395, lon: 8.546 }, { lat: 47.396, lon: 8.5455 }] },
    { id: 'f3', kind: 'circle', inclusion: false, center: { lat: 47.397, lon: 8.548 }, radius: 25 },
    { id: 'f4', kind: 'circle', inclusion: true, center: { lat: 47.3977, lon: 8.5456 }, radius: 400 },
  ],
  fenceReturn: { lat: 47.3979, lon: 8.5459, alt: 25 },
  rally: [{ id: 'r1', lat: 47.3965, lon: 8.544, alt: 30 }, { id: 'r2', lat: 47.3995, lon: 8.548, alt: 40.5 }],
})
/** Positions the point-only formats (KML, GPX) can carry: positioned items, minus the 0,0 takeoff, as plain waypoints. */
const positions = (defaultAlt = 30) => [[47.398, 8.546, 30], [47.3985, 8.5465, 520], [47.399, 8.547, 25], [47.3982, 8.5462, defaultAlt], [-33.12345678, -70.87654321, 45]]
const xyz = (items: PlanItem[] | undefined) => (items ?? []).map((i) => [i.x, i.y, i.z])
const plainWaypoints = (items: PlanItem[] | undefined) => (items ?? []).every((i) => i.command === 16 && i.frame === 3 && i.autocontinue === 1 && !i.param1 && !i.param4)
const latLon = (pts: { lat: number; lon: number }[]) => pts.map(({ lat, lon }) => ({ lat, lon })) // KML polygon vertices also carry alt
const fencePolys =(p: Plan) => p.fence.flatMap((z) => (z.kind === 'polygon' ? [z.points] : []))

describe('QGC WPL 110 (.waypoints / .txt / .mission)', () => {
  it('writes home at seq 0 and one tab-separated row per item', () => {
    const lines = toWaypoints(plan()).split('\n')
    expect(lines[0]).toBe('QGC WPL 110')
    expect(lines[1]).toBe('0\t1\t0\t16\t0\t0\t0\t0\t47.3977419\t8.5455938\t488.1\t1')
    expect(lines[3]).toBe('2\t0\t3\t16\t0\t0\t0\t0\t47.398\t8.546\t30\t1')
    expect(lines[4]).toBe('3\t0\t0\t16\t2.5\t0\t0\t0\t47.3985\t8.5465\t520\t0')
    expect(lines).toHaveLength(plan().items.length + 3) // header, home, items, trailing newline
  })
  it('round trips everything it carries', () => {
    const r = fromWaypoints(toWaypoints(plan()))
    expect(r.home).toEqual(HOME)
    expect(bare(r.items)).toEqual(bare(plan().items))
  })
  it('imports a hand-written Mission Planner file (CRLF, space separated row, nan param)', () => {
    const f = 'QGC WPL 110\r\n0\t1\t0\t16\t0\t0\t0\t0\t-35.363262\t149.165237\t584.090000\t1\r\n' +
      '1\t0\t3\t22\t0.000000\t0.000000\t0.000000\t0.000000\t0.000000\t0.000000\t20.000000\t1\r\n' +
      '2\t0\t3\t16\t0.000000\t0.000000\t0.000000\tnan\t-35.361354\t149.163956\t30.000000\t1\r\n' +
      '3 0 10 16 5 0 0 0 -35.360000 149.162000 40 1\r\n' +
      '4\t0\t3\t178\t1.000000\t8.000000\t-1.000000\t0.000000\t0.000000\t0.000000\t0.000000\t1\r\n' +
      '5\t0\t3\t20\t0\t0\t0\t0\t0\t0\t0\t1\r\n\r\n'
    const r = fromWaypoints(f)
    expect(r.home).toEqual({ lat: -35.363262, lon: 149.165237, alt: 584.09 })
    expect(r.items.map((i) => [i.command, i.frame, i.param1, i.param2, i.param3, i.x, i.y, i.z])).toEqual([
      [22, 3, 0, 0, 0, 0, 0, 20], [16, 3, 0, 0, 0, -35.361354, 149.163956, 30], [16, 10, 5, 0, 0, -35.36, 149.162, 40], [178, 3, 1, 8, -1, 0, 0, 0], [20, 3, 0, 0, 0, 0, 0, 0],
    ])
    expect(r.items[1].param4).toBeNaN() // "nan" yaw = keep heading, passed through as NaN
    for (const ext of ['m.waypoints', 'm.txt', 'M.MISSION']) expect(bare(importPlan(ext, u8(f)).items)).toEqual(bare(r.items))
  })
  it('a file without a home row keeps every item', () => {
    expect(fromWaypoints('QGC WPL 110\n1\t0\t3\t16\t0\t0\t0\t0\t1\t2\t3\t1\n')).toMatchObject({ home: null, items: [{ x: 1, y: 2, z: 3 }] })
  })
  it('malformed input fails with a clear error, never NaN or dropped rows', () => {
    expect(() => fromWaypoints('')).toThrow(/Not a QGC WPL/)
    expect(() => fromWaypoints('hello\n1 2 3')).toThrow(/Not a QGC WPL/)
    expect(() => fromWaypoints('QGC WPL 110\n1\t0\t3\t16\t0\t0\t0\t0\tabc\t8\t30\t1')).toThrow(/row 2/)
    expect(() => fromWaypoints('QGC WPL 110\n1\t0\t3\t16\t0\t0\t0\t0\t47\t8\t30\t1\n2\t0\t3\t16\t0\t0\t0')).toThrow(/row 3/)
    expect(() => fromWaypoints('QGC WPL 110\n0\t1\t0\t16\t0\t0\t0\t0\t47\t8\t400\t1\n1\t0\t3\t16\t0\t0\t0\t0\t47\t398\t30\t1')).toThrow(/row 3 has latitude 47 \/ longitude 398 out of range/)
    expect(() => fromWaypoints('QGC WPL 110\n0\t1\t0\t16\t0\t0\t0\t0\t-90.5\t8\t400\t1')).toThrow(/row 2/) // home too
    expect(fromWaypoints('QGC WPL 110\n1\t0\t3\t183\t9\t1500\t0\t0\t400\t400\t0\t1').items).toHaveLength(1) // no position: x/y are params
  })
})

describe('QGroundControl .plan', () => {
  it('writes the QGC structure', () => {
    const j = JSON.parse(toPlanJson(plan()))
    expect([j.fileType, j.version, j.mission.version, j.geoFence.version, j.rallyPoints.version]).toEqual(['Plan', 1, 2, 2, 2])
    expect(j.mission.plannedHomePosition).toEqual([HOME.lat, HOME.lon, HOME.alt])
    expect(j.mission.items[2]).toMatchObject({ type: 'SimpleItem', doJumpId: 3, command: 16, frame: 0, autoContinue: false, params: [2.5, 0, 0, 0, 47.3985, 8.5465, 520], Altitude: 520, AltitudeMode: 2 })
    expect(j.mission.items[1]).toMatchObject({ AltitudeMode: 1, autoContinue: true })
    expect(j.geoFence.polygons[1]).toEqual({ inclusion: false, polygon: [[47.395, 8.545], [47.395, 8.546], [47.396, 8.5455]], version: 1 })
    expect(j.geoFence.circles[0]).toEqual({ inclusion: false, circle: { center: [47.397, 8.548], radius: 25 }, version: 1 })
    expect(j.geoFence.breachReturn).toEqual([47.3979, 8.5459, 25])
    expect(j.rallyPoints.points).toEqual([[47.3965, 8.544, 30], [47.3995, 8.548, 40.5]])
    expect('breachReturn' in JSON.parse(toPlanJson({ ...plan(), fenceReturn: null })).geoFence).toBe(false)
  })
  it('round trips mission, home, fence, breach return and rally', () => {
    const r = fromPlanJson(toPlanJson(plan()))
    expect(r.home).toEqual(HOME)
    expect(bare(r.items)).toEqual(bare(plan().items))
    expect(bare(r.fence)).toEqual(bare(plan().fence))
    expect(r.fenceReturn).toEqual(plan().fenceReturn)
    expect(bare(r.rally)).toEqual(bare(plan().rally))
    expect(fromPlanJson(toPlanJson({ ...plan(), home: null })).home).toBeNull()
  })
  it('imports a QGroundControl-written plan, flattening complex items', () => {
    const qgc = {
      fileType: 'Plan', groundStation: 'QGroundControl', version: 1,
      geoFence: { version: 2, breachReturn: [47.398, 8.546, 20],
        circles: [{ circle: { center: [47.39, 8.54], radius: 50 }, inclusion: false, version: 1 }],
        polygons: [{ inclusion: true, polygon: [[47.397, 8.545], [47.399, 8.545], [47.399, 8.548], [47.397, 8.548]], version: 1 }] },
      mission: { version: 2, firmwareType: 12, vehicleType: 2, cruiseSpeed: 15, hoverSpeed: 5, globalPlanAltitudeMode: 1, plannedHomePosition: [47.3977, 8.5456, 488],
        items: [
          { AMSLAltAboveTerrain: null, Altitude: 50, AltitudeMode: 1, autoContinue: true, command: 22, doJumpId: 1, frame: 3, params: [0, 0, 0, null, 47.3977, 8.5456, 50], type: 'SimpleItem' },
          { AMSLAltAboveTerrain: null, Altitude: 50, AltitudeMode: 1, autoContinue: false, command: 16, doJumpId: 2, frame: 3, params: [0, 0, 0, null, 47.398, 8.546, 50], type: 'SimpleItem' },
          { type: 'ComplexItem', complexItemType: 'survey', version: 5, polygon: [[47.397, 8.545], [47.399, 8.545], [47.399, 8.548]],
            TransectStyleComplexItem: { version: 2, Items: [
              { autoContinue: true, command: 206, doJumpId: 3, frame: 2, params: [25, 0, 1, 0, 0, 0, 0], type: 'SimpleItem' },
              { AMSLAltAboveTerrain: 60, Altitude: 60, AltitudeMode: 1, autoContinue: true, command: 16, doJumpId: 4, frame: 3, params: [0, 0, 0, null, 47.3985, 8.5465, 60], type: 'SimpleItem' },
            ] } },
          { autoContinue: true, command: 20, doJumpId: 5, frame: 2, params: [0, 0, 0, 0, 0, 0, 0], type: 'SimpleItem' },
        ] },
      rallyPoints: { version: 2, points: [[47.3965, 8.544, 30], [47.3966, 8.5441]] },
    }
    const r = importPlan('qgc.plan', u8(JSON.stringify(qgc)))
    expect(r.home).toEqual({ lat: 47.3977, lon: 8.5456, alt: 488 })
    expect(r.items!.map((i) => [i.command, i.frame, i.param1, i.param3, i.param4, i.x, i.y, i.z, i.autocontinue])).toEqual([
      [22, 3, 0, 0, NaN, 47.3977, 8.5456, 50, 1], [16, 3, 0, 0, NaN, 47.398, 8.546, 50, 0], [206, 2, 25, 1, 0, 0, 0, 0, 1], [16, 3, 0, 0, NaN, 47.3985, 8.5465, 60, 1], [20, 2, 0, 0, 0, 0, 0, 0, 1],
    ]) // null yaw is NaN ("keep heading" on PX4), never 0 (= face north)
    expect(bare(r.fence)).toEqual([
      { kind: 'polygon', inclusion: true, points: [{ lat: 47.397, lon: 8.545 }, { lat: 47.399, lon: 8.545 }, { lat: 47.399, lon: 8.548 }, { lat: 47.397, lon: 8.548 }] },
      { kind: 'circle', inclusion: false, center: { lat: 47.39, lon: 8.54 }, radius: 50 },
    ])
    expect(r.fenceReturn).toEqual({ lat: 47.398, lon: 8.546, alt: 20 })
    expect(bare(r.rally)).toEqual([{ lat: 47.3965, lon: 8.544, alt: 30 }, { lat: 47.3966, lon: 8.5441, alt: 30 }])
  })
  it('malformed input fails with a clear error', () => {
    expect(() => fromPlanJson('not json')).toThrow(SyntaxError)
    for (const t of ['{}', 'null', '[]', '42', '{"fileType":"Plan"}']) expect(() => fromPlanJson(t)).toThrow(/Not a QGroundControl/)
    expect(() => fromPlanJson('{"mission":{"items":[{"type":"SimpleItem","frame":3,"params":[0,0,0,0,1,2,3]}]}}')).toThrow(/item 1/)
    expect(() => fromPlanJson('{"mission":{"items":[{"type":"SimpleItem","command":16,"frame":3,"params":[0,0,0,0,"x",2,3]}]}}')).toThrow(/item 1/)
    expect(() => fromPlanJson('{"geoFence":{"polygons":[{"polygon":[[1,2],[3,"a"],[5,6]]}]}}')).toThrow(/geofence/)
    expect(() => fromPlanJson('{"geoFence":{"circles":[{"inclusion":true}]}}')).toThrow(/geofence/)
    expect(() => fromPlanJson('{"rallyPoints":{"points":[[1]]}}')).toThrow(/rally/)
    for (const pg of ['{"inclusion":true}', '{"polygon":[]}', '{"polygon":[[1,2],[3,4]]}']) expect(() => fromPlanJson(`{"geoFence":{"polygons":[${pg}]}}`)).toThrow('.plan geofence has an invalid polygon or circle')
  })
  it('rejects latitudes beyond ±90 and longitudes beyond ±180', () => {
    const item = (lat: number, lon: number, command = 16) => `{"mission":{"items":[{"type":"SimpleItem","command":16,"frame":3,"params":[0,0,0,0,47,8,30]},{"type":"SimpleItem","command":${command},"frame":3,"params":[0,0,0,0,${lat},${lon},30]}]}}`
    expect(() => fromPlanJson(item(91, 8))).toThrow(/item 2 has latitude 91 \/ longitude 8 out of range/)
    expect(() => fromPlanJson(item(47, -180.5))).toThrow(/item 2/)
    expect(fromPlanJson(item(47, 398, CMD.DO_CHANGE_SPEED)).items).toHaveLength(2) // x/y of a command without a position are params
    expect(() => fromPlanJson('{"geoFence":{"polygons":[{"polygon":[[47,8],[47,398],[48,8]]}]}}')).toThrow(/geofence/)
    expect(() => fromPlanJson('{"geoFence":{"circles":[{"circle":{"center":[95,8],"radius":50}}]}}')).toThrow(/geofence/)
    expect(() => fromPlanJson('{"rallyPoints":{"points":[[47,190,30]]}}')).toThrow(/rally/)
    expect(() => fromPlanJson('{"mission":{"items":[],"plannedHomePosition":[147,8,0]}}')).toThrow(/home/)
    expect(() => fromPlanJson('{"geoFence":{"breachReturn":[47,-181,0]}}')).toThrow(/breach return/)
    expect(fromPlanJson('{"geoFence":{"breachReturn":[null,null,null]}}').fenceReturn).toBeNull() // none set
    expect(() => fromPlanJson('{"geoFence":{"breachReturn":[47,"x",0]}}')).toThrow(/breach return/)
  })
  it('a NaN param survives export, import and the MAVLink upload (QGC writes it as null)', () => {
    const p = { ...plan(), items: [{ ...makeItem(CMD.WAYPOINT, 47.398, 8.546, 30), param4: NaN }, { ...makeItem(CMD.WAYPOINT, 47.399, 8.547, 30), param4: 0 }] }
    expect(JSON.parse(toPlanJson(p)).mission.items[0].params[3]).toBeNull() // golden export unchanged
    const r = fromPlanJson(toPlanJson(p))
    expect(r.items!.map((i) => i.param4)).toEqual([NaN, 0])
    const enc = new MavEncoder(255, 190), got: MavPacket[] = []
    const parser = new MavParser((x) => got.push(x))
    planToMission({ ...p, items: r.items! }, false).forEach((it, seq) => parser.push(enc.encode('MISSION_ITEM_INT', toIntItem(it, seq, 0, { sysid: 1, compid: 1 }))))
    expect(got.map((g) => [g.name, g.msg.seq, g.msg.param4])).toEqual([['MISSION_ITEM_INT', 0, NaN], ['MISSION_ITEM_INT', 1, 0]])
  })
})

describe('KML / KMZ', () => {
  it('writes a flight path, point placemarks and fence polygons', () => {
    const k = toKml(plan())
    expect(k).toMatch(/^<\?xml[^>]*\?><kml xmlns="http:\/\/www\.opengis\.net\/kml\/2\.2">/)
    expect(k.match(/<Placemark>/g)).toHaveLength(1 + 6 + 2) // path, positioned items, polygons (circles are not exported)
    expect(k).toContain('<coordinates>8.546,47.398,30</coordinates>')
  })
  it('round trip keeps positions as waypoints and fence polygons, without duplicating the flight path', () => {
    const r = fromKml(toKml(plan()))
    expect(xyz(r.items)).toEqual(positions())
    expect(plainWaypoints(r.items)).toBe(true)
    expect(r.polygons.map((p) => latLon(p.points))).toEqual(fencePolys(plan()))
    expect(r.polygons.map((p) => p.name)).toEqual(['Inclusion fence', 'Exclusion fence'])
    expect(xyz(fromKml(toKml(plan()), 60).items)).toEqual(positions(60))
  })
  it('KMZ round trip and importPlan routing', () => {
    const z = toKmz(plan())
    expect(Object.keys(unzipSync(z))).toEqual(['doc.kml'])
    expect(strFromU8(unzipSync(z)['doc.kml'])).toBe(toKml(plan()))
    expect(xyz(fromKmz(z).items)).toEqual(positions())
    const r = importPlan('a.kmz', z)
    expect(xyz(r.items)).toEqual(positions())
    expect(r.polygons).toHaveLength(2)
    expect(r.fence).toBeUndefined() // polygons are offered to the user, not loaded as fence
  })
  it('imports a hand-written Google Earth file', () => {
    const k = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2"><Document><name>Route</name>
 <Placemark><name>Path</name><LineString><tessellate>1</tessellate><coordinates>
   8.546,47.398,0 8.547,47.399,45
   8.548,47.400
 </coordinates></LineString></Placemark>
 <Placemark><name>POI &amp; tower</name><Point><coordinates>8.549,47.401,55</coordinates></Point></Placemark>
 <Placemark><name>Field</name><Polygon><outerBoundaryIs><LinearRing><coordinates>8.54,47.39,0 8.55,47.39,0 8.55,47.40,0 8.54,47.40,0 8.54,47.39,0</coordinates></LinearRing></outerBoundaryIs>
   <innerBoundaryIs><LinearRing><coordinates>8.545,47.395 8.546,47.395 8.546,47.396 8.545,47.395</coordinates></LinearRing></innerBoundaryIs></Polygon></Placemark>
 <Placemark><name>Open ring</name><Polygon><outerBoundaryIs><LinearRing><coordinates>8.54,47.39 8.55,47.39 8.55,47.40 8.54,47.40</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>
</Document></kml>`
    const r = fromKml(k)
    expect(xyz(r.items)).toEqual([[47.398, 8.546, 30], [47.399, 8.547, 45], [47.4, 8.548, 30], [47.401, 8.549, 55]])
    const sq = [{ lat: 47.39, lon: 8.54 }, { lat: 47.39, lon: 8.55 }, { lat: 47.4, lon: 8.55 }, { lat: 47.4, lon: 8.54 }]
    expect(r.polygons.map((p) => ({ name: p.name, points: latLon(p.points) }))).toEqual([{ name: 'Field', points: sq }, { name: 'Open ring', points: sq }]) // closing vertex dropped only when present
  })
  it('malformed input fails with a clear error', () => {
    expect(() => fromKml('hello')).toThrow(/KML/)
    expect(() => fromKml('<kml><Document><Placemark><Point><coordinates>a,b</coordinates></Point></Placemark></Document></kml>')).toThrow(/KML/)
    expect(() => fromKmz(zipSync({ 'readme.txt': strToU8('x') }))).toThrow(/KMZ contains no KML/)
    expect(() => fromKmz(u8('not a zip'))).toThrow()
    expect(() => fromKml('<kml><Placemark><Point><coordinates>8.5,95</coordinates></Point></Placemark></kml>')).toThrow(/KML: item 1 has latitude 95/)
    expect(() => fromKml('<kml><Placemark><name>Field</name><Polygon><outerBoundaryIs><LinearRing><coordinates>8,47 8.1,47 181,47.1</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></kml>')).toThrow(/KML polygon "Field"/)
  })
})

describe('GPX', () => {
  it('writes waypoints and the flight path as a route', () => {
    const g = toGpx(plan())
    expect(g.match(/<wpt /g)).toHaveLength(6)
    expect(g.match(/<rtept /g)).toHaveLength(7) // home, takeoff, 4 positions (not ROI), RTL home
    expect(g).toContain('<wpt lat="47.398" lon="8.546"><ele>30</ele><name>WP2</name></wpt>')
  })
  it('round trip keeps the waypoints once (the route is not appended)', () => {
    const r = importPlan('m.gpx', u8(toGpx(plan())))
    expect(xyz(r.items)).toEqual(positions())
    expect(plainWaypoints(r.items)).toBe(true)
  })
  it('imports a route-only or track-only file', () => {
    expect(xyz(fromGpx('<?xml version="1.0"?><gpx version="1.1" creator="x"><rte><name>R</name><rtept lat="47.1" lon="8.1"><ele>40</ele></rtept><rtept lat="47.2" lon="8.2"/></rte></gpx>'))).toEqual([[47.1, 8.1, 40], [47.2, 8.2, 30]])
    expect(xyz(fromGpx('<gpx><trk><trkseg><trkpt lat="-1.5" lon="2.5"><ele>12</ele><time>2024-01-01T00:00:00Z</time></trkpt><trkpt lat="-1.6" lon="2.6"></trkpt></trkseg></trk></gpx>', 50))).toEqual([[-1.5, 2.5, 12], [-1.6, 2.6, 50]])
  })
  it('malformed input fails with a clear error', () => {
    expect(() => fromGpx('hello')).toThrow(/GPX/)
    expect(() => fromGpx('<gpx><wpt lon="8"/></gpx>')).toThrow(/GPX/)
    expect(() => fromGpx('<gpx><wpt lat="x" lon="8"/></gpx>')).toThrow(/GPX/)
    expect(() => fromGpx('<gpx><wpt lat="47" lon="8"/><wpt lat="47" lon="-200"/></gpx>')).toThrow(/GPX: item 2 has latitude 47 \/ longitude -200 out of range/)
  })
})

describe('CSV', () => {
  it('writes one row per item', () => {
    const lines = toCsv(plan()).split('\n')
    expect(lines[0]).toBe('seq,command,frame,param1,param2,param3,param4,lat,lon,alt,autocontinue')
    expect(lines[3]).toBe('3,16,0,2.5,0,0,0,47.3985,8.5465,520,0')
  })
  it('round trips command, frame, params, position and autocontinue', () => {
    expect(bare(importPlan('m.csv', u8(toCsv(plan()))).items)).toEqual(bare(plan().items))
  })
  it('imports a hand-written spreadsheet export', () => {
    expect(xyz(fromCsv('Latitude;Longitude;Altitude\r\n47.1;8.1;40\r\n47.2;8.2;\r\n;;\r\nTotal;;\r\n'))).toEqual([[47.1, 8.1, 40], [47.2, 8.2, 30]])
    const r = fromCsv('name\tlng\tlat\nA\t8.3\t47.3\n', 55)
    expect(xyz(r)).toEqual([[47.3, 8.3, 55]])
    expect(plainWaypoints(r)).toBe(true)
  })
  it('malformed input fails with a clear error', () => {
    expect(() => fromCsv('')).toThrow(/lat and lon/)
    expect(() => fromCsv('a,b\n1,2')).toThrow(/lat and lon/)
    expect(() => fromCsv('lat,lon\n')).toThrow(/CSV/)
    expect(() => fromCsv('lat,lon\nx,y\n')).toThrow(/CSV/)
    expect(() => fromCsv('lat,lon,alt\n47.1,8.1,40\n\n47.2,8.x,40\n')).toThrow('CSV row 4: "8.x" is not a number')
    expect(() => fromCsv('lat;lon;alt\n47.1;8.1;40\n47.2;8.2;4O\n')).toThrow(/row 3: "4O"/) // altitude typo is not replaced by the default
    expect(() => fromCsv('lat,lon\n47.1,\n')).toThrow('CSV row 2: latitude/longitude missing')
    expect(() => fromCsv('command,lat,lon,alt\n22,,,20\n16,,,30\n')).toThrow('CSV row 3: latitude/longitude missing')
    expect(() => fromCsv('command,lat,lon\nwp,47,8\n')).toThrow('CSV row 2: "wp" is not a number')
  })
  it('commands without a position need no lat/lon, and their x/y (params 5/6) are not range-checked', () => {
    const r = fromCsv('command,lat,lon,alt\n22,,,20\n16,47.1,8.1,30\n20,,,\n183,400,-500,\n')
    expect(r.map((i) => [i.command, i.x, i.y, i.z])).toEqual([[22, 0, 0, 20], [16, 47.1, 8.1, 30], [20, 0, 0, 0], [183, 400, -500, 0]])
    expect(fromCsv('command,frame,lat,lon\n16,1,250,-300\n')[0]).toMatchObject({ x: 250, y: -300 }) // local frame: metres, not degrees
  })
  it('rejects a decimal-comma file instead of reading "47,398;8,546" as lon 398', () => {
    expect(() => fromCsv('lat;lon;alt\n47,398;8,546;30\n')).toThrow('CSV row 2: "47,398" is not a number (use a dot as the decimal separator)')
    expect(() => fromCsv('lat,lon,alt\n47,398,8,546\n')).toThrow('CSV row 2: latitude 47 / longitude 398 out of range (±90 / ±180)') // comma-separated: caught by the range check
    expect(() => fromCsv('lat,lon\n-91,8\n')).toThrow(/row 2/)
  })
  it('params: empty cell or no column is 0, a literal "nan" is NaN ("unchanged"), anything else must be a number', () => {
    const r = fromCsv('lat,lon,param1,param4\n47.1,8.1,,nan\n47.2,8.2,0,NaN\n')
    expect(r.map((i) => [i.param1, i.param2, i.param4])).toEqual([[0, 0, NaN], [0, 0, NaN]])
    expect(() => fromCsv('lat;lon;param1\n47.1;8.1;2,5\n')).toThrow('CSV row 2: "2,5" is not a number (use a dot as the decimal separator)')
    expect(() => fromCsv('lat,lon,param1\n47.1,8.1,abc\n')).toThrow('CSV row 2: "abc" is not a number')
    const p = { ...plan(), items: [{ ...makeItem(CMD.WAYPOINT, 47.398, 8.546, 30), param4: NaN }] }
    expect(fromCsv(toCsv(p))[0].param4).toBeNaN()
    expect(fromGeoJson(toGeoJson(p)).items[0].param4).toBeNaN() // GeoJSON writes it as null, like .plan
  })
})

describe('GeoJSON', () => {
  it('writes path, waypoints with command/params, fences, rally and home', () => {
    const j = JSON.parse(toGeoJson(plan()))
    expect(j.type).toBe('FeatureCollection')
    expect(j.features.map((f: any) => f.properties.kind)).toEqual(['path', ...Array(6).fill('waypoint'), 'fence', 'fence', 'fence-circle', 'fence-circle', 'rally', 'rally', 'home'])
    expect(j.features[3]).toEqual({ type: 'Feature', properties: { kind: 'waypoint', seq: 3, command: 16, alt: 520, params: [2.5, 0, 0, 0] }, geometry: { type: 'Point', coordinates: [8.5465, 47.3985, 520] } })
  })
  it('round trip keeps commands, params, positions, polygons and circles (frame, rally and home are not carried)', () => {
    const r = fromGeoJson(toGeoJson(plan()))
    expect(r.items.map((i) => [i.command, i.param1, i.param4, i.x, i.y, i.z])).toEqual([
      [22, 0, 0, 0, 0, 20], [16, 0, 0, 47.398, 8.546, 30], [16, 2.5, 0, 47.3985, 8.5465, 520], [82, 0, 90, 47.399, 8.547, 25], [195, 0, 0, 47.3982, 8.5462, 0], [19, 0, 0, -33.12345678, -70.87654321, 45],
    ])
    expect(r.items.every((i) => i.frame === 3)).toBe(true)
    expect(r.polygons.map((p) => [p.points, p.inclusion])).toEqual([[fencePolys(plan())[0], true], [fencePolys(plan())[1], false]])
    const p = importPlan('m.geojson', u8(toGeoJson(plan())))
    expect(bare(p.fence)).toEqual(bare(plan().fence.filter((z) => z.kind === 'circle')))
    expect(p.home).toBeUndefined(); expect(p.rally).toBeUndefined()
  })
  it('imports hand-written features, a bare geometry and MultiPolygons', () => {
    const fc = { type: 'FeatureCollection', features: [
      { type: 'Feature', properties: { name: 'route' }, geometry: { type: 'LineString', coordinates: [[8.1, 47.1, 40], [8.2, 47.2]] } },
      { type: 'Feature', properties: null, geometry: { type: 'Point', coordinates: [8.3, 47.3] } },
      { type: 'Feature', properties: { name: 'field' }, geometry: { type: 'Polygon', coordinates: [[[8, 47], [8.1, 47], [8.1, 47.1], [8, 47]]] } },
      { type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: [[[[9, 48], [9.1, 48], [9.1, 48.1], [9, 48.1]]]] } },
      { type: 'Feature', properties: {}, geometry: null },
    ] }
    const r = fromGeoJson(JSON.stringify(fc), 35)
    expect(xyz(r.items)).toEqual([[47.1, 8.1, 40], [47.2, 8.2, 35], [47.3, 8.3, 35]])
    expect(r.polygons.map((p) => [p.name, p.points.length])).toEqual([['field', 3], ['polygon', 4]]) // unclosed ring keeps its 4th vertex
    expect(xyz(importPlan('a.json', u8('{"type":"LineString","coordinates":[[8,47],[9,48]]}')).items)).toEqual([[47, 8, 30], [48, 9, 30]])
  })
  it('malformed input fails with a clear error', () => {
    expect(() => fromGeoJson('nope')).toThrow(SyntaxError)
    for (const t of ['null', '[]', '{}', '7']) expect(() => fromGeoJson(t)).toThrow(/Not a GeoJSON/)
    expect(() => fromGeoJson('{"type":"FeatureCollection"}')).toThrow(/GeoJSON/)
    expect(() => fromGeoJson('{"type":"Feature","geometry":null}')).toThrow(/GeoJSON/)
    expect(() => fromGeoJson('{"type":"Point","coordinates":[]}')).toThrow(/GeoJSON/)
    expect(() => fromGeoJson('{"type":"Feature","properties":{"kind":"fence-circle"},"geometry":{"type":"Point","coordinates":[8,47]}}')).toThrow(/GeoJSON/)
    expect(() => fromGeoJson('{"type":"LineString","coordinates":[[8,47],null]}')).toThrow('GeoJSON: item 2 has an invalid command, frame or position')
    expect(() => fromGeoJson('{"type":"LineString","coordinates":[[8,47],[8,91]]}')).toThrow(/GeoJSON: item 2 has latitude 91/)
    expect(() => fromGeoJson('{"type":"Polygon","coordinates":[[[8,47],[8.1,47],[188,47.1]]]}')).toThrow(/invalid polygon/)
  })
})

describe('exportPlan / importPlan', () => {
  it('every format exports and imports back', () => {
    for (const f of ['waypoints', 'plan', 'kml', 'kmz', 'gpx', 'csv', 'geojson'] as MissionFormat[]) {
      const out = exportPlan(plan(), f)
      expect(f === 'kmz' ? out instanceof Uint8Array : typeof out === 'string').toBe(true)
      const r = importPlan(`x.${f}`, typeof out === 'string' ? u8(out) : out)
      expect(r.items!.length).toBeGreaterThan(0)
      expect(r.items!.every((i) => [i.command, i.frame, i.x, i.y, i.z].every(Number.isFinite))).toBe(true)
    }
  })
  it('rejects unknown extensions', () => {
    expect(() => importPlan('x.xyz', u8(''))).toThrow(/Unsupported mission format \.xyz/)
    expect(() => importPlan('noext', u8(''))).toThrow(/Unsupported/)
  })
})
