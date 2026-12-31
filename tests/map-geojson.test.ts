import { describe, it, expect } from 'vitest'
import { fc, circlePoly, missionLine, missionFeatures, fenceFeatures, fenceVertexFeatures, rallyFeatures, surveyFeature, measureFeatures, drawFeatures, addVertex, planBounds } from '../src/ui/map/engine/geojson'
import { CMD, makeItem, type Plan, type FenceZone } from '../src/core/missionPlan'
import { distance } from '../src/core/util/geo'

const tok = (k: string) => `#${k}` // stands in for the CSS-variable lookup
const plan = (p: Partial<Plan>): Plan => ({ home: null, items: [], fence: [], fenceReturn: null, rally: [], ...p })
const coords = (f: GeoJSON.Feature) => (f.geometry as GeoJSON.Point | GeoJSON.LineString | GeoJSON.Polygon).coordinates
const H = { lat: 47.397, lon: 8.545, alt: 0 }

describe('missionFeatures', () => {
  const items = [
    makeItem(CMD.TAKEOFF, 0, 0, 20), // has a position command but sits at 0,0: skipped
    makeItem(CMD.WAYPOINT, 47.4, 8.55, 30),
    makeItem(CMD.DO_CHANGE_SPEED), // no position: skipped
    makeItem(CMD.SPLINE_WAYPOINT, 47.41, 8.56, 30),
    makeItem(CMD.DO_SET_ROI_LOCATION, 47.42, 8.57, 0),
    makeItem(CMD.LAND, 47.43, 8.58, 0),
  ]
  const f = missionFeatures({ items }, [items[3].id], tok).features
  it('labels by 1-based item index, with spline, ROI and land markers', () => {
    expect(f.map((x) => x.properties!.icon)).toEqual(['wp|2|#map-path|0', 'wp|4~|#map-path|1', 'wp|R|#warn|0', 'wp|L|#crit|0'])
    expect(f.map((x) => x.properties!.seq)).toEqual([1, 3, 4, 5])
    expect(f[0].properties!.id).toBe(items[1].id)
  })
  it('uses [lon, lat] coordinates', () => expect(coords(f[0])).toEqual([8.55, 47.4]))
})

describe('missionLine', () => {
  it('runs home → nav points → home on RTL', () => {
    const fcol = missionLine(plan({ home: H, items: [makeItem(CMD.WAYPOINT, 47.4, 8.55, 30), makeItem(CMD.RTL)] }))
    expect(fcol.features).toHaveLength(1)
    expect(coords(fcol.features[0])).toEqual([[H.lon, H.lat], [8.55, 47.4], [H.lon, H.lat]])
  })
  it('is empty below two points', () => expect(missionLine(plan({ items: [makeItem(CMD.WAYPOINT, 47.4, 8.55, 30)] }))).toEqual(fc()))
})

describe('fence features', () => {
  const sq: FenceZone = { id: 'p', kind: 'polygon', inclusion: true, points: [{ lat: 0, lon: 0 }, { lat: 0, lon: 1 }, { lat: 1, lon: 1 }, { lat: 1, lon: 0 }] }
  const ci: FenceZone = { id: 'c', kind: 'circle', inclusion: false, center: { lat: H.lat, lon: H.lon }, radius: 100 }
  it('closes polygons and colours by inclusion', () => {
    const [p, c] = fenceFeatures([sq, ci], tok).features
    expect(coords(p)).toEqual([[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]])
    expect(p.properties).toEqual({ id: 'p', inclusion: true, color: '#map-fence' })
    expect(c.properties).toEqual({ id: 'c', inclusion: false, color: '#map-fence-excl' })
  })
  it('approximates circles with a closed 64-segment ring at the radius', () => {
    const ring = (coords(fenceFeatures([ci], tok).features[0]) as number[][][])[0]
    expect(ring).toHaveLength(65)
    expect(ring[64][0]).toBeCloseTo(ring[0][0], 9)
    expect(ring[64][1]).toBeCloseTo(ring[0][1], 9)
    for (const [lon, lat] of ring) expect(distance(ci.center, { lat, lon })).toBeCloseTo(100, 3)
    expect(circlePoly(ci.center, 50, 8)).toHaveLength(9)
  })
  it('gives one handle per polygon vertex and one at a circle centre (idx -1)', () => {
    const v = fenceVertexFeatures([sq, ci], tok).features
    expect(v.map((x) => [x.properties!.id, x.properties!.idx])).toEqual([['p', 0], ['p', 1], ['p', 2], ['p', 3], ['c', -1]])
    expect(coords(v[2])).toEqual([1, 1])
    expect(coords(v[4])).toEqual([H.lon, H.lat])
    expect(v[4].properties!.color).toBe('#map-fence-excl')
  })
})

describe('rally, survey, measure, draw', () => {
  it('rally points carry their id', () => {
    expect(rallyFeatures([{ id: 'r1', lat: 1, lon: 2, alt: 30 }]).features).toEqual([{ type: 'Feature', properties: { id: 'r1' }, geometry: { type: 'Point', coordinates: [2, 1] } }])
  })
  it('survey preview is one line, or nothing', () => {
    expect(surveyFeature(null)).toEqual(fc())
    const sp = { waypoints: [{ lat: 1, lon: 2, alt: 50 }, { lat: 3, lon: 4, alt: 50 }], triggerDistance: 0, lineSpacing: 0, gsd: 0, footprint: { w: 0, h: 0 }, photos: 0 } as any
    expect(coords(surveyFeature(sp).features[0])).toEqual([[2, 1], [4, 3]])
  })
  it('measure adds a line from two points', () => {
    expect(measureFeatures([{ lat: 0, lon: 0 }]).features).toHaveLength(1)
    expect(measureFeatures([{ lat: 0, lon: 0 }, { lat: 1, lon: 1 }]).features.map((f) => f.geometry.type)).toEqual(['Point', 'Point', 'LineString'])
  })
  it('draw: offline box from two corners, polygon from three points', () => {
    const two = [{ lat: 0, lon: 0 }, { lat: 1, lon: 2 }]
    expect(coords(drawFeatures(two, 'draw-offline').features[2])).toEqual([[[0, 0], [2, 0], [2, 1], [0, 1], [0, 0]]])
    expect(drawFeatures(two, 'draw-fence').features[2].geometry.type).toBe('LineString')
    expect(drawFeatures([...two, { lat: 2, lon: 0 }], 'draw-fence').features[3].geometry.type).toBe('Polygon')
  })
  it('draw: a line tool stays a line past two points; a circle tool draws the circle through the edge point', () => {
    expect(drawFeatures([...two3()], 'line').features[3].geometry.type).toBe('LineString')
    const ring = (coords(drawFeatures([{ lat: H.lat, lon: H.lon }, { lat: H.lat + 0.001, lon: H.lon }], 'circle').features[2]) as number[][][])[0]
    for (const [lon, lat] of ring) expect(distance(H, { lat, lon })).toBeCloseTo(distance(H, { lat: H.lat + 0.001, lon: H.lon }), 1)
  })
})

const two3 = () => [{ lat: 0, lon: 0 }, { lat: 1, lon: 2 }, { lat: 2, lon: 0 }]

describe('addVertex (M5.1: double-click finish must not add the last vertex twice)', () => {
  const a = { lat: 1, lon: 1 }, b = { lat: 2, lon: 2 }
  it('adds on a single click, ignores the 2nd click of a double-click', () => {
    const one = addVertex([], a, 1)
    expect(one).toEqual([a])
    const dbl1 = addVertex(one, b, 1), dbl2 = addVertex(dbl1, b, 2) // click, click(detail 2), then dblclick finishes
    expect(dbl2).toEqual([a, b])
  })
  it('still takes the first point when the tool starts with a double-click', () => expect(addVertex([], a, 2)).toEqual([a]))
})

describe('planBounds (fit all)', () => {
  it('is null for an empty plan without extras', () => expect(planBounds(plan({}))).toBeNull())
  it('spans items (not 0,0 placeholders), fence incl. circle radius, rally, home, fence return and extras', () => {
    const b = planBounds(plan({
      home: { lat: 10, lon: 10, alt: 0 }, items: [makeItem(CMD.TAKEOFF, 0, 0, 20), makeItem(CMD.WAYPOINT, 11, 12, 30)],
      fence: [{ id: 'c', kind: 'circle', inclusion: true, center: { lat: 10, lon: 10 }, radius: 111320 }], rally: [{ id: 'r', lat: 9.5, lon: 13, alt: 30 }], fenceReturn: { lat: 10, lon: 8, alt: 0 },
    }), [{ lat: 12.5, lon: 10 }])!
    expect(b[0][0]).toBe(8); expect(b[0][1]).toBeCloseTo(9, 2); expect(b[1][0]).toBe(13); expect(b[1][1]).toBe(12.5)
  })
})
