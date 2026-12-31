// Geodesy helpers (spherical earth for short ranges, WGS84 for UTM/MGRS).
export const R_EARTH = 6371008.8
const d2r = Math.PI / 180
const r2d = 180 / Math.PI

export interface LatLon { lat: number; lon: number }

export function distance(a: LatLon, b: LatLon): number {
  const dLat = (b.lat - a.lat) * d2r
  const dLon = (b.lon - a.lon) * d2r
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * d2r) * Math.cos(b.lat * d2r) * Math.sin(dLon / 2) ** 2
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(s)))
}

export function bearing(a: LatLon, b: LatLon): number {
  const y = Math.sin((b.lon - a.lon) * d2r) * Math.cos(b.lat * d2r)
  const x = Math.cos(a.lat * d2r) * Math.sin(b.lat * d2r) - Math.sin(a.lat * d2r) * Math.cos(b.lat * d2r) * Math.cos((b.lon - a.lon) * d2r)
  return (Math.atan2(y, x) * r2d + 360) % 360
}

export function destination(a: LatLon, bearingDeg: number, dist: number): LatLon {
  const δ = dist / R_EARTH
  const θ = bearingDeg * d2r
  const φ1 = a.lat * d2r
  const λ1 = a.lon * d2r
  const φ2 = Math.asin(Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ))
  const λ2 = λ1 + Math.atan2(Math.sin(θ) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2))
  return { lat: φ2 * r2d, lon: ((λ2 * r2d + 540) % 360) - 180 }
}

// Brings a longitude (or longitude difference) just past ±180 back into range; exact for in-range values.
const wrapLon = (d: number) => (d > 180 ? d - 360 : d < -180 ? d + 360 : d)

/** Local tangent-plane (east, north) metres relative to origin (short way across the antimeridian). */
export function toENU(origin: LatLon, p: LatLon): { e: number; n: number } {
  return {
    e: wrapLon(p.lon - origin.lon) * d2r * R_EARTH * Math.cos(origin.lat * d2r),
    n: (p.lat - origin.lat) * d2r * R_EARTH,
  }
}
export function fromENU(origin: LatLon, e: number, n: number): LatLon {
  return {
    lat: origin.lat + (n / R_EARTH) * r2d,
    lon: wrapLon(origin.lon + (e / (R_EARTH * Math.cos(origin.lat * d2r))) * r2d),
  }
}

export function polygonArea(poly: LatLon[]): number {
  if (poly.length < 3) return 0
  const o = poly[0]
  let a = 0
  for (let i = 0; i < poly.length; i++) {
    const p = toENU(o, poly[i]), q = toENU(o, poly[(i + 1) % poly.length])
    a += p.e * q.n - q.e * p.n
  }
  return Math.abs(a / 2)
}

export function pointInPolygon(p: LatLon, poly: LatLon[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].lon, yi = poly[i].lat, xj = poly[j].lon, yj = poly[j].lat
    if (yi > p.lat !== yj > p.lat && p.lon < ((xj - xi) * (p.lat - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

export function pathLength(pts: LatLon[]): number {
  let d = 0
  for (let i = 1; i < pts.length; i++) d += distance(pts[i - 1], pts[i])
  return d
}

// ---------------- Coordinate formats ----------------
export function toDMS(v: number, isLat: boolean): string {
  const h = isLat ? (v >= 0 ? 'N' : 'S') : v >= 0 ? 'E' : 'W'
  const t = Math.round(Math.abs(v) * 360000) // hundredths of an arc-second, so 59.999" carries into the minute
  const d = Math.floor(t / 360000)
  const m = Math.floor(t / 6000) % 60
  const s = (t % 6000) / 100
  return `${d}°${String(m).padStart(2, '0')}'${s.toFixed(2).padStart(5, '0')}"${h}`
}

/** WGS84 -> UTM (Krüger series). */
export function toUTM(lat: number, lon: number): { zone: number; band: string; easting: number; northing: number } {
  const a = 6378137, f = 1 / 298.257223563
  let zone = Math.min(60, Math.floor((lon + 180) / 6) + 1) // lon 180 is in zone 60
  if (lat >= 56 && lat < 64 && lon >= 3 && lon < 12) zone = 32
  if (lat >= 72 && lat < 84) {
    if (lon >= 0 && lon < 9) zone = 31
    else if (lon >= 9 && lon < 21) zone = 33
    else if (lon >= 21 && lon < 33) zone = 35
    else if (lon >= 33 && lon < 42) zone = 37
  }
  const λ0 = ((zone - 1) * 6 - 180 + 3) * d2r
  const φ = lat * d2r, λ = lon * d2r - λ0
  const k0 = 0.9996
  const e = Math.sqrt(f * (2 - f))
  const n = f / (2 - f)
  const n2 = n * n, n3 = n2 * n, n4 = n3 * n
  const A = (a / (1 + n)) * (1 + n2 / 4 + n4 / 64)
  const α = [0, n / 2 - (2 / 3) * n2 + (5 / 16) * n3, (13 / 48) * n2 - (3 / 5) * n3, (61 / 240) * n3]
  const t = Math.sinh(Math.atanh(Math.sin(φ)) - e * Math.atanh(e * Math.sin(φ)))
  const ξp = Math.atan2(t, Math.cos(λ))
  const ηp = Math.atanh(Math.sin(λ) / Math.sqrt(1 + t * t))
  let ξ = ξp, η = ηp
  for (let j = 1; j <= 3; j++) {
    ξ += α[j] * Math.sin(2 * j * ξp) * Math.cosh(2 * j * ηp)
    η += α[j] * Math.cos(2 * j * ξp) * Math.sinh(2 * j * ηp)
  }
  const easting = 500000 + k0 * A * η
  let northing = k0 * A * ξ
  if (lat < 0) northing += 10000000
  const bands = 'CDEFGHJKLMNPQRSTUVWXX'
  const band = bands[Math.max(0, Math.min(20, Math.floor(lat / 8 + 10)))]
  return { zone, band, easting, northing }
}

export function toMGRS(lat: number, lon: number, digits = 5): string {
  const u = toUTM(lat, lon)
  const set = ((u.zone - 1) % 6) + 1
  const colLetters = ['ABCDEFGH', 'JKLMNPQR', 'STUVWXYZ'][(set - 1) % 3]
  const rowLetters = set % 2 === 0 ? 'FGHJKLMNPQRSTUVABCDE' : 'ABCDEFGHJKLMNPQRSTUV'
  const col = colLetters[Math.floor(u.easting / 100000) - 1]
  const row = rowLetters[Math.floor(u.northing / 100000) % 20]
  const div = 10 ** (5 - digits)
  const e = String(Math.floor((u.easting % 100000) / div)).padStart(digits, '0')
  const n = String(Math.floor((u.northing % 100000) / div)).padStart(digits, '0')
  return `${u.zone}${u.band} ${col}${row} ${e} ${n}`
}

export type CoordFormat = 'decimal' | 'dms' | 'utm' | 'mgrs'
export function formatCoord(lat: number, lon: number, fmt: CoordFormat = 'decimal'): string {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return '—'
  switch (fmt) {
    case 'dms': return `${toDMS(lat, true)} ${toDMS(lon, false)}`
    case 'utm': { const u = toUTM(lat, lon); return `${u.zone}${u.band} ${u.easting.toFixed(0)}E ${u.northing.toFixed(0)}N` }
    case 'mgrs': return toMGRS(lat, lon)
    default: return `${lat.toFixed(7)}, ${lon.toFixed(7)}`
  }
}

/** Magnetic declination is computed with a low-order dipole approximation when no WMM is available. */
export function approxDeclination(lat: number, lon: number): number {
  // Geomagnetic north pole (IGRF-13 2025 epoch approx): 80.8N, 72.8W
  const pole = { lat: 80.8, lon: -72.8 }
  const brgPole = bearing({ lat, lon }, pole)
  const brgGeo = bearing({ lat, lon }, { lat: 90, lon })
  let d = brgPole - brgGeo
  if (d > 180) d -= 360
  if (d < -180) d += 360
  return d
}

export const wrap360 = (d: number) => ((d % 360) + 360) % 360
export const wrap180 = (d: number) => { const x = wrap360(d); return x > 180 ? x - 360 : x }

/** True if planar segments ab and cd touch or cross (collinear overlap included). */
export function segmentsIntersect(a: { e: number; n: number }, b: { e: number; n: number }, c: { e: number; n: number }, d: { e: number; n: number }): boolean {
  const o = (p: typeof a, q: typeof a, r: typeof a) => Math.sign((q.e - p.e) * (r.n - p.n) - (q.n - p.n) * (r.e - p.e))
  const on = (p: typeof a, q: typeof a, r: typeof a) => Math.min(p.e, q.e) <= r.e && r.e <= Math.max(p.e, q.e) && Math.min(p.n, q.n) <= r.n && r.n <= Math.max(p.n, q.n)
  const o1 = o(a, b, c), o2 = o(a, b, d), o3 = o(c, d, a), o4 = o(c, d, b)
  if (o1 !== o2 && o3 !== o4) return true
  return (o1 === 0 && on(a, b, c)) || (o2 === 0 && on(a, b, d)) || (o3 === 0 && on(c, d, a)) || (o4 === 0 && on(c, d, b))
}
