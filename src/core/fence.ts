// Geofence geometry checks run before upload. Pure: no DOM / Node APIs.
import type { FenceZone } from './missionPlan'
import { distance, pointInPolygon, polygonArea, segmentsIntersect, toENU, type LatLon } from './util/geo'

export interface FenceIssue { zoneId?: string; severity: 'error' | 'warning'; code: string; message: string }

const validLL = (p: LatLon) => Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180
const same = (a: LatLon, b: LatLon) => distance(a, b) < 0.01
const contains = (z: FenceZone, p: LatLon) => (z.kind === 'circle' ? distance(z.center, p) <= z.radius : pointInPolygon(p, z.points))

// ponytail: planar projection about the first vertex; polygons crossing the antimeridian are not handled.
function selfIntersects(pts: LatLon[]): boolean {
  const q = pts.map((p) => toENU(pts[0], p)), n = q.length
  for (let i = 0; i < n; i++)
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue
      if (segmentsIntersect(q[i], q[(i + 1) % n], q[j], q[(j + 1) % n])) return true
    }
  return false
}

export function validateFence(input: { fence: FenceZone[]; home?: LatLon | null; fenceReturn?: LatLon | null }): FenceIssue[] {
  const out: FenceIssue[] = []
  const add = (severity: FenceIssue['severity'], code: string, message: string, zoneId?: string) => out.push({ zoneId, severity, code, message })
  const usable: FenceZone[] = []
  input.fence.forEach((z, i) => {
    const name = `Zone ${i + 1} (${z.inclusion ? 'keep-in' : 'no-fly'} ${z.kind})`
    if (z.kind === 'circle') {
      if (!validLL(z.center)) return add('error', 'bad-coordinate', `${name}: centre has an invalid latitude/longitude.`, z.id)
      if (!Number.isFinite(z.radius) || z.radius <= 0) return add('error', 'bad-radius', `${name}: radius must be a positive number.`, z.id)
      if (z.radius < 5) add('warning', 'small-zone', `${name}: radius is under 5 m, which is very small.`, z.id)
      return usable.push(z)
    }
    const pts = z.points
    if (!pts.every(validLL)) return add('error', 'bad-coordinate', `${name}: a corner has an invalid latitude/longitude.`, z.id)
    const distinct = pts.filter((p, k) => pts.findIndex((q) => same(p, q)) === k).length
    if (distinct < 3) return add('error', 'too-few-vertices', `${name}: needs at least 3 distinct corners.`, z.id)
    if (pts.some((p, k) => same(p, pts[(k + 1) % pts.length]))) return add('error', 'duplicate-vertex', `${name}: has two consecutive corners at the same spot (or the last corner repeats the first).`, z.id)
    if (selfIntersects(pts)) return add('error', 'self-intersection', `${name}: edges cross each other. Redraw it so the outline does not cross itself.`, z.id)
    if (polygonArea(pts) < 1e-6) return add('error', 'zero-area', `${name}: all corners lie on one line, so it has no area.`, z.id)
    if (polygonArea(pts) < 100) add('warning', 'small-zone', `${name}: area is under 100 m², which is very small.`, z.id)
    usable.push(z)
  })
  const incl = usable.filter((z) => z.inclusion), excl = usable.filter((z) => !z.inclusion)
  const hasIncl = input.fence.some((z) => z.inclusion)
  const checkPoint = (p: LatLon | null | undefined, what: string, key: string, outsideSeverity: FenceIssue['severity']) => {
    if (!p) return
    if (!validLL(p)) return add('error', 'bad-coordinate', `The ${what} has an invalid latitude/longitude.`)
    excl.filter((z) => contains(z, p)).forEach((z) => add('error', `${key}-in-exclusion`, `The ${what} is inside no-fly zone ${input.fence.indexOf(z) + 1}.`, z.id))
    if (incl.length && !incl.some((z) => contains(z, p))) add(outsideSeverity, `${key}-outside-inclusion`, `The ${what} is outside every keep-in zone.`)
  }
  checkPoint(input.home, 'home position', 'home', 'warning')
  checkPoint(input.fenceReturn, 'fence return point', 'return', 'error')
  if (hasIncl && !input.fenceReturn) add('warning', 'no-return-point', 'No fence return point is set. Set one inside a keep-in zone.')
  return out
}
