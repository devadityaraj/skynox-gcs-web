// Pure plan → GeoJSON builders for the map overlays. No DOM or MapLibre here so they stay unit-testable (tests/map-geojson.test.ts).
import { flightPath, hasPosition, CMD, type Plan, type FenceZone, type RallyPoint } from '../../../core/missionPlan'
import type { SurveyResult } from '../../../core/survey'
import { destination, distance, type LatLon } from '../../../core/util/geo'

export type FC = GeoJSON.FeatureCollection
/** Colour lookup by design-token name; callers pass `token` from theme/themes. */
export type Tok = (name: string) => string

export const fc = (features: GeoJSON.Feature[] = []): FC => ({ type: 'FeatureCollection', features })
export const circlePoly = (c: LatLon, r: number, n = 64): number[][] => Array.from({ length: n + 1 }, (_, i) => { const p = destination(c, (360 * i) / n, r); return [p.lon, p.lat] })
const ll = (q: LatLon) => [q.lon, q.lat]
const point = (coordinates: number[], properties: GeoJSON.GeoJsonProperties = {}): GeoJSON.Feature => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates } })
const line = (coordinates: number[][]): GeoJSON.Feature => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates } })
const isRoi = (cmd: number) => cmd === CMD.DO_SET_ROI_LOCATION || cmd === CMD.DO_SET_ROI

/** Planned flight path (home, nav items, takeoff/RTL legs) as one line; empty below two points. */
export function missionLine(p: Plan): FC {
  const path = flightPath(p)
  return fc(path.length > 1 ? [line(path.map(ll))] : [])
}

/** Numbered waypoint symbols. `icon` encodes `wp|label|colour|selected` for the canvas icon factory (style.ts registerWpIcons). */
export function missionFeatures(p: Pick<Plan, 'items'>, selected: string[], tok: Tok): FC {
  const feats: GeoJSON.Feature[] = []
  p.items.forEach((it, i) => {
    if (!hasPosition(it.command) || (it.x === 0 && it.y === 0)) return
    const label = it.command === CMD.LAND ? 'L' : it.command === CMD.SPLINE_WAYPOINT ? `${i + 1}~` : isRoi(it.command) ? 'R' : String(i + 1)
    const c = it.command === CMD.LAND ? tok('crit') : isRoi(it.command) ? tok('warn') : tok('map-path')
    feats.push(point([it.y, it.x], { id: it.id, seq: i, icon: `wp|${label}|${c}|${selected.includes(it.id) ? 1 : 0}` }))
  })
  return fc(feats)
}

const zoneColor = (z: FenceZone, tok: Tok) => (z.inclusion ? tok('map-fence') : tok('map-fence-excl'))

/** Fence zones as polygons (circles approximated with 64 segments, closed). */
export const fenceFeatures = (fence: FenceZone[], tok: Tok): FC => fc(fence.map((z) => ({
  type: 'Feature', properties: { id: z.id, inclusion: z.inclusion, color: zoneColor(z, tok) },
  geometry: { type: 'Polygon', coordinates: [z.kind === 'polygon' ? [...z.points, z.points[0]].map(ll) : circlePoly(z.center, z.radius)] },
})))

/** Draggable fence handles: one per polygon vertex (`idx`), one at each circle centre (`idx: -1`). */
export const fenceVertexFeatures = (fence: FenceZone[], tok: Tok): FC => fc(fence.flatMap((z) => {
  const color = zoneColor(z, tok)
  return z.kind === 'polygon' ? z.points.map((q, idx) => point(ll(q), { id: z.id, idx, color })) : [point(ll(z.center), { id: z.id, idx: -1, color })]
}))

/** Fence return point: a filled square flag symbol in the fence colour (`wp|…|sq` icon, style.ts). */
export const fenceReturnFeature = (r: LatLon | null, tok: Tok): FC => fc(r ? [point(ll(r), { id: 'fence-return', icon: `wp|⚑|${tok('map-fence')}|1|sq` })] : [])

export const rallyFeatures = (rally: RallyPoint[]): FC => fc(rally.map((r) => point(ll(r), { id: r.id })))
export const surveyFeature = (sp: SurveyResult | null): FC => fc(sp ? [line(sp.waypoints.map(ll))] : [])

/** Measure tool: the clicked points plus the polyline through them. */
export function measureFeatures(pts: LatLon[]): FC {
  const feats = pts.map((q) => point(ll(q)))
  if (pts.length > 1) feats.push(line(pts.map(ll)))
  return fc(feats)
}

/** Draw tool: points plus a line (2 points, any count for `line`), polygon (3+), the 2-corner box for `draw-offline`, the circle for `circle` (centre + edge point). */
export function drawFeatures(pts: LatLon[], kind: string | null): FC {
  const feats = pts.map((q) => point(ll(q)))
  if (pts.length > 1) {
    const [a, b] = pts
    feats.push({ type: 'Feature', properties: {}, geometry: kind === 'circle' ? { type: 'Polygon', coordinates: [circlePoly(a, distance(a, b))] } : kind === 'draw-offline' && pts.length === 2 ? { type: 'Polygon', coordinates: [[[a.lon, a.lat], [b.lon, a.lat], [b.lon, b.lat], [a.lon, b.lat], [a.lon, a.lat]]] } : pts.length > 2 && kind !== 'line' ? { type: 'Polygon', coordinates: [[...pts, pts[0]].map(ll)] } : { type: 'LineString', coordinates: pts.map(ll) } })
  }
  return fc(feats)
}

/** Draw-tool click: append the vertex, except on the 2nd click of a double-click (`clickCount` = MouseEvent.detail), which only repeats the last one. */
export const addVertex = (pts: LatLon[], p: LatLon, clickCount: number): LatLon[] => (clickCount > 1 && pts.length ? pts : [...pts, p])

/** [[west, south], [east, north]] around mission items, fence zones (circle extents), fence return, rally, home and `extra` (drone, GCS…); null when empty. */
export function planBounds(p: Plan, extra: LatLon[] = []): [[number, number], [number, number]] | null {
  const pts: LatLon[] = [...extra, ...p.rally]
  if (p.home) pts.push(p.home)
  if (p.fenceReturn) pts.push(p.fenceReturn)
  for (const it of p.items) if (hasPosition(it.command) && !(it.x === 0 && it.y === 0)) pts.push({ lat: it.x, lon: it.y })
  for (const z of p.fence) pts.push(...(z.kind === 'polygon' ? z.points : [0, 90, 180, 270].map((b) => destination(z.center, b, z.radius))))
  if (!pts.length) return null
  const lats = pts.map((q) => q.lat), lons = pts.map((q) => q.lon)
  return [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]]
}
