// Pure plan geometry for the Mission / Geofence tabs: per-leg stats, fence vertex edits, zone moves, the fence upload guard. No DOM or store access (tests/ui-planGeometry.test.ts).
import { flightPath, type Plan, type FenceZone } from '../../core/missionPlan'
import { validateFence } from '../../core/fence'
import { bearing, distance, fromENU, toENU, type LatLon } from '../../core/util/geo'

export interface Leg { dist: number; bearing: number; climb: number; time: number }

/** Leg into each item on the flight path, keyed by item index: distance, bearing, climb and time (same speed/climb model as planStats). */
export function legStats(p: Plan, speed = 5): Map<number, Leg> {
  const path = flightPath(p), out = new Map<number, Leg>()
  for (let k = 1; k < path.length; k++) {
    const a = path[k - 1], b = path[k], dist = distance(a, b), climb = b.alt - a.alt
    if (b.idx >= 0) out.set(b.idx, { dist, bearing: dist > 0.5 ? bearing(a, b) : NaN, climb, time: dist / Math.max(0.5, speed) + Math.max(0, climb) / 2.5 })
  }
  return out
}

/** Midpoint of a polygon edge (planar about `a`; fine at fence scale). */
const mid = (a: LatLon, b: LatLon) => { const q = toENU(a, b); return fromENU(a, q.e / 2, q.n / 2) }

/** New vertex halfway along the edge that starts at `idx`. */
export const insertVertexAfter = (pts: LatLon[], idx: number): LatLon[] => [...pts.slice(0, idx + 1), mid(pts[idx], pts[(idx + 1) % pts.length]), ...pts.slice(idx + 1)]

/** Inserts `p` into the edge nearest to it. */
export function insertVertexAt(pts: LatLon[], p: LatLon): LatLon[] {
  let best = 0, bestD = Infinity
  pts.forEach((_, i) => {
    const a = toENU(p, pts[i]), b = toENU(p, pts[(i + 1) % pts.length])
    const dx = b.e - a.e, dy = b.n - a.n, L = dx * dx + dy * dy
    const t = L ? Math.max(0, Math.min(1, -(a.e * dx + a.n * dy) / L)) : 0
    const d = Math.hypot(a.e + t * dx, a.n + t * dy)
    if (d < bestD) { bestD = d; best = i }
  })
  return [...pts.slice(0, best + 1), p, ...pts.slice(best + 1)]
}

/** Removes vertex `idx`; null when the polygon would drop below 3 vertices. */
export const deleteVertex = (pts: LatLon[], idx: number): LatLon[] | null => (pts.length > 3 ? pts.filter((_, i) => i !== idx) : null)

/** Circle centre, or the polygon's vertex centroid. */
export function zoneCentre(z: FenceZone): LatLon {
  if (z.kind === 'circle') return z.center
  return { lat: z.points.reduce((a, q) => a + q.lat, 0) / z.points.length, lon: z.points.reduce((a, q) => a + q.lon, 0) / z.points.length }
}

/** validateFence error messages (warnings don't block an upload). */
export const fenceErrors = (p: Pick<Plan, 'fence' | 'fenceReturn'>, home: LatLon | null | undefined): string[] =>
  validateFence({ fence: p.fence, home, fenceReturn: p.fenceReturn }).filter((x) => x.severity === 'error').map((x) => x.message)

/** Why a fence upload is refused, or null when it may go: any error blocks it unless `force` (the caller has confirmed with the user). */
export const fenceUploadBlock = (errors: string[], force: boolean): string | null =>
  errors.length && !force ? `Geofence not uploaded: ${errors.length} error(s). ${errors.join(' ')} Fix them in the Geofence tab, or upload anyway with force (asks for confirmation).` : null

/** The zone moved so its centre is `to`; polygons keep their shape in metres (ENU offsets from the old centre). */
export function translateZone(z: FenceZone, to: LatLon): FenceZone {
  if (z.kind === 'circle') return { ...z, center: { lat: to.lat, lon: to.lon } }
  const c = zoneCentre(z)
  return { ...z, points: z.points.map((q) => { const o = toENU(c, q); return fromENU(to, o.e, o.n) }) }
}
