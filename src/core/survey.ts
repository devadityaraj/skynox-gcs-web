// Survey / mapping pattern generators: polygon grid (lawnmower, optional crosshatch), corridor scan,
// structure scan; camera footprint + GSD maths and flight estimates.
import { destination, fromENU, toENU, distance, polygonArea, type LatLon } from './util/geo'

export interface Camera { name: string; sensorW: number; sensorH: number; imageW: number; imageH: number; focal: number; landscape?: boolean }

export const CAMERAS: Camera[] = [
  { name: 'DJI Phantom 4 Pro / P4RTK', sensorW: 13.2, sensorH: 8.8, imageW: 5472, imageH: 3648, focal: 8.8 },
  { name: 'DJI Mavic 3E', sensorW: 17.3, sensorH: 13.0, imageW: 5280, imageH: 3956, focal: 12.29 },
  { name: 'Sony a6000 (16mm)', sensorW: 23.5, sensorH: 15.6, imageW: 6000, imageH: 4000, focal: 16 },
  { name: 'Sony RX100 III', sensorW: 13.2, sensorH: 8.8, imageW: 5472, imageH: 3648, focal: 8.8 },
  { name: 'Sony a7R IV (35mm)', sensorW: 35.7, sensorH: 23.8, imageW: 9504, imageH: 6336, focal: 35 },
  { name: 'GoPro Hero 9 (linear)', sensorW: 6.17, sensorH: 4.55, imageW: 5184, imageH: 3888, focal: 3.0 },
  { name: 'MicaSense RedEdge-P', sensorW: 7.12, sensorH: 5.33, imageW: 1456, imageH: 1088, focal: 5.5 },
  { name: 'Parrot Sequoia+ (RGB)', sensorW: 6.17, sensorH: 4.55, imageW: 4608, imageH: 3456, focal: 4.88 },
  { name: 'Canon S100', sensorW: 7.44, sensorH: 5.58, imageW: 4000, imageH: 3000, focal: 5.2 },
  { name: 'Siyi ZR10 / A8 mini', sensorW: 6.17, sensorH: 4.55, imageW: 2560, imageH: 1440, focal: 4.2 },
]

export interface SurveyOptions {
  camera: Camera
  altitude: number // m AGL
  frontOverlap: number // %
  sideOverlap: number // %
  angle: number // deg, line direction
  speed: number // m/s
  turnaround: number // m extra beyond polygon
  crosshatch: boolean
  landscape: boolean
  terrainFollow?: boolean
}

export interface SurveyResult {
  waypoints: { lat: number; lon: number; alt: number; trigger?: 'start' | 'stop' }[]
  triggerDistance: number
  lineSpacing: number
  gsd: number // cm/px
  footprint: { w: number; h: number }
  photos: number
  distance: number
  time: number // s
  area: number // m²
  lines: number
}

export function cameraFootprint(c: Camera, alt: number, landscape = true) {
  const across = landscape ? c.sensorW : c.sensorH
  const along = landscape ? c.sensorH : c.sensorW
  const imgAcross = landscape ? c.imageW : c.imageH
  return { w: (across * alt) / c.focal, h: (along * alt) / c.focal, gsd: ((across * alt) / (c.focal * imgAcross)) * 100 }
}

/** Altitude needed for a target GSD (cm/px). */
export function altitudeForGsd(c: Camera, gsdCm: number, landscape = true) {
  const across = landscape ? c.sensorW : c.sensorH
  const imgAcross = landscape ? c.imageW : c.imageH
  return (gsdCm / 100) * c.focal * imgAcross / across
}

/** Zero/NaN spacing (altitude 0, 100 % overlap, standoff 0) would make the line loops below run forever. */
function spacingOf(v: number) {
  if (!(v > 0)) throw new Error('Line spacing must be positive: check altitude, standoff and overlap')
  return v
}
/** 100 % front overlap gives trigger distance 0, which DO_SET_CAM_TRIGG_DIST reads as "stop triggering" (no photos), and the
 *  planner writes it to 2 decimals, so anything under 1 cm is 0 too; speed 0 gives an endless flight. */
function triggerOf(v: number, speed: number) {
  if (!(v >= 0.01)) throw new Error('Trigger distance must be at least 1 cm: check altitude, standoff and front overlap')
  if (!(speed > 0)) throw new Error('Speed must be positive')
  return v
}

function clipLine(poly: { e: number; n: number }[], y: number): number[] {
  // intersections of horizontal line n=y with polygon edges (in rotated frame), sorted
  const xs: number[] = []
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length]
    if ((a.n <= y && b.n > y) || (b.n <= y && a.n > y)) xs.push(a.e + ((y - a.n) / (b.n - a.n)) * (b.e - a.e))
  }
  return xs.sort((p, q) => p - q)
}

function gridPass(polygon: LatLon[], o: SurveyOptions, angle: number, spacing: number) {
  const origin = polygon[0]
  const rad = (angle * Math.PI) / 180
  const rot = (p: { e: number; n: number }) => ({ e: p.e * Math.cos(rad) + p.n * Math.sin(rad), n: -p.e * Math.sin(rad) + p.n * Math.cos(rad) })
  const unrot = (p: { e: number; n: number }) => ({ e: p.e * Math.cos(rad) - p.n * Math.sin(rad), n: p.e * Math.sin(rad) + p.n * Math.cos(rad) })
  const local = polygon.map((p) => rot(toENU(origin, p)))
  const minN = Math.min(...local.map((p) => p.n)), maxN = Math.max(...local.map((p) => p.n))
  const pts: { e: number; n: number; trigger?: 'start' | 'stop' }[] = []
  let flip = false
  let lines = 0
  for (let y = minN + spacing / 2; y <= maxN; y += spacing) {
    const xs = clipLine(local, y)
    const segs: [number, number][] = []
    for (let k = 0; k + 1 < xs.length; k += 2) if (xs[k + 1] - xs[k] > 0.01) segs.push([xs[k] - o.turnaround, xs[k + 1] + o.turnaround]) // skip grazed vertices
    if (flip) segs.reverse() // right-to-left lines visit their segments right to left too
    for (const [a, b] of segs) {
      pts.push({ e: flip ? b : a, n: y, trigger: 'start' }, { e: flip ? a : b, n: y, trigger: 'stop' })
      lines++
    }
    flip = !flip
  }
  return { pts: pts.map((p) => ({ ...fromENU(origin, unrot(p).e, unrot(p).n), trigger: p.trigger })), lines }
}

export function polygonSurvey(polygon: LatLon[], o: SurveyOptions): SurveyResult {
  const fp = cameraFootprint(o.camera, o.altitude, o.landscape)
  const lineSpacing = spacingOf(fp.w * (1 - o.sideOverlap / 100))
  const triggerDistance = triggerOf(fp.h * (1 - o.frontOverlap / 100), o.speed)
  let { pts, lines } = gridPass(polygon, o, o.angle, lineSpacing)
  if (o.crosshatch) {
    const second = gridPass(polygon, o, o.angle + 90, lineSpacing)
    pts = [...pts, ...second.pts]
    lines += second.lines
  }
  const waypoints = pts.map((p) => ({ lat: p.lat, lon: p.lon, alt: o.altitude, trigger: p.trigger }))
  let dist = 0, photoDist = 0
  for (let i = 1; i < waypoints.length; i++) {
    const d = distance(waypoints[i - 1], waypoints[i])
    dist += d
    if (waypoints[i - 1].trigger === 'start') photoDist += d
  }
  return {
    waypoints, triggerDistance, lineSpacing, gsd: fp.gsd, footprint: { w: fp.w, h: fp.h },
    photos: Math.ceil(photoDist / Math.max(triggerDistance, 0.1)) + lines, distance: dist, time: dist / Math.max(o.speed, 0.1) + lines * 4,
    area: polygonArea(polygon), lines,
  }
}

/** Corridor scan along a polyline with a total width. */
export function corridorSurvey(path: LatLon[], width: number, o: SurveyOptions): SurveyResult {
  const fp = cameraFootprint(o.camera, o.altitude, o.landscape)
  const lineSpacing = spacingOf(fp.w * (1 - o.sideOverlap / 100))
  const triggerDistance = triggerOf(fp.h * (1 - o.frontOverlap / 100), o.speed)
  const nLines = Math.max(1, Math.ceil(width / lineSpacing))
  const origin = path[0]
  const local = path.map((p) => toENU(origin, p))
  const offsetLine = (off: number) => local.map((p, i) => {
    const a = local[Math.max(0, i - 1)], b = local[Math.min(local.length - 1, i + 1)]
    const dx = b.e - a.e, dy = b.n - a.n, L = Math.hypot(dx, dy) || 1
    return { e: p.e - (dy / L) * off, n: p.n + (dx / L) * off }
  })
  const waypoints: SurveyResult['waypoints'] = []
  for (let k = 0; k < nLines; k++) {
    const off = -width / 2 + lineSpacing / 2 + k * lineSpacing
    let line = offsetLine(off)
    if (k % 2) line = line.reverse()
    line.forEach((p, i) => waypoints.push({ ...fromENU(origin, p.e, p.n), alt: o.altitude, trigger: i === 0 ? 'start' : i === line.length - 1 ? 'stop' : undefined }))
  }
  let dist = 0
  for (let i = 1; i < waypoints.length; i++) dist += distance(waypoints[i - 1], waypoints[i])
  let pathLen = 0
  for (let i = 1; i < path.length; i++) pathLen += distance(path[i - 1], path[i])
  return { waypoints, triggerDistance, lineSpacing, gsd: fp.gsd, footprint: { w: fp.w, h: fp.h }, photos: Math.ceil((pathLen * nLines) / Math.max(triggerDistance, 0.1)), distance: dist, time: dist / Math.max(o.speed, 0.1), area: pathLen * width, lines: nLines }
}

/** Structure scan: orbits around a footprint polygon at several altitudes, camera pointed at the structure. */
export function structureScan(footprint: LatLon[], o: SurveyOptions & { standoff: number; bottomAlt: number; topAlt: number }): SurveyResult & { roi: LatLon } {
  const fp = cameraFootprint(o.camera, o.standoff, !o.landscape)
  const layerSpacing = spacingOf(fp.h * (1 - o.sideOverlap / 100))
  const triggerDistance = triggerOf(fp.w * (1 - o.frontOverlap / 100), o.speed)
  const c = { lat: footprint.reduce((a, p) => a + p.lat, 0) / footprint.length, lon: footprint.reduce((a, p) => a + p.lon, 0) / footprint.length }
  const radius = Math.max(...footprint.map((p) => distance(c, p))) + o.standoff
  const layers = Math.max(1, Math.ceil((o.topAlt - o.bottomAlt) / layerSpacing) + 1)
  const perimeter = 2 * Math.PI * radius
  const nPts = Math.max(8, Math.ceil(perimeter / Math.max(triggerDistance * 2, 5)))
  const waypoints: SurveyResult['waypoints'] = []
  for (let l = 0; l < layers; l++) {
    const alt = Math.min(o.topAlt, o.bottomAlt + l * layerSpacing)
    for (let i = 0; i <= nPts; i++) {
      const p = destination(c, (360 * i) / nPts, radius)
      waypoints.push({ ...p, alt, trigger: i === 0 ? 'start' : i === nPts ? 'stop' : undefined })
    }
  }
  const dist = perimeter * layers + (o.topAlt - o.bottomAlt)
  return { waypoints, triggerDistance, lineSpacing: layerSpacing, gsd: fp.gsd, footprint: { w: fp.w, h: fp.h }, photos: Math.ceil((perimeter / Math.max(triggerDistance, 0.1)) * layers), distance: dist, time: dist / Math.max(o.speed, 0.1), area: polygonArea(footprint), lines: layers, roi: c }
}
