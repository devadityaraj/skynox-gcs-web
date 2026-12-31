// Mission import/export: .waypoints (QGC WPL 110), .plan (QGroundControl JSON), KML/KMZ, GPX, CSV, GeoJSON.
import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate'
import { parseXml, type XmlNode } from '../mavlink/dialect'
import { CMD, flightPath, newId, hasPosition, type Plan, type PlanItem, type FenceZone } from '../missionPlan'
import { isGlobalFrame, type MissionItem } from '../vehicle/mission'

const num = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(8).replace(/0+$/, '').replace(/\.$/, ''))
const okLL = (q: { lat: number; lon: number }) => Number.isFinite(q.lat) && Number.isFinite(q.lon) && Math.abs(q.lat) <= 90 && Math.abs(q.lon) <= 180
/** JSON formats write a NaN param ("unchanged", e.g. PX4 yaw = keep heading) as null: read it back as NaN, not 0. */
const param = (v: any) => (v === null ? NaN : v ?? 0)
/** Imports throw a readable error instead of loading NaN commands/positions (params may be NaN: "unchanged"). */
function checked<T extends MissionItem>(items: T[], what: string): T[] {
  const i = items.findIndex((it) => ![it.command, it.frame, it.x, it.y, it.z].every(Number.isFinite))
  if (i >= 0) throw new Error(`${what}: item ${i + 1} has an invalid command, frame or position`)
  const j = items.findIndex((it) => hasPosition(it.command) && isGlobalFrame(it.frame) && !okLL({ lat: it.x, lon: it.y }))
  if (j >= 0) throw new Error(`${what}: item ${j + 1} has latitude ${items[j].x} / longitude ${items[j].y} out of range (±90 / ±180)`)
  return items
}
/** Drops the repeated closing vertex of a ring, if there is one. */
function openRing<T extends { lat: number; lon: number }>(pts: T[]): T[] {
  const a = pts[0], b = pts[pts.length - 1]
  if (pts.length > 1 && a.lat === b.lat && a.lon === b.lon) pts.pop()
  return pts
}

export function toWaypoints(p: Plan): string {
  const lines = ['QGC WPL 110']
  const h = p.home ?? { lat: 0, lon: 0, alt: 0 }
  lines.push(['0', '1', '0', '16', '0', '0', '0', '0', num(h.lat), num(h.lon), num(h.alt), '1'].join('\t'))
  p.items.forEach((it, i) => lines.push([i + 1, 0, it.frame, it.command, num(it.param1), num(it.param2), num(it.param3), num(it.param4), num(it.x), num(it.y), num(it.z), it.autocontinue].join('\t')))
  return lines.join('\n') + '\n'
}

export function fromWaypoints(text: string): Pick<Plan, 'home' | 'items'> {
  const rows = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  if (!/^QGC WPL/.test(rows[0] ?? '')) throw new Error('Not a QGC WPL waypoint file')
  let home: Plan['home'] = null
  const items: PlanItem[] = []
  for (const [i, r] of rows.slice(1).entries()) {
    const c = r.split(/\t|\s+/).map(Number)
    // params 1-4 may legitimately be NaN ("nan"); everything else must be a number
    if (c.length < 12 || ![0, 1, 2, 3, 8, 9, 10, 11].every((k) => Number.isFinite(c[k]))) throw new Error(`Invalid waypoint file: row ${i + 2} "${r.slice(0, 60)}"`)
    const [seq, current, frame, command, p1, p2, p3, p4, x, y, z, auto] = c
    if (hasPosition(command) && isGlobalFrame(frame) && !okLL({ lat: x, lon: y })) throw new Error(`Invalid waypoint file: row ${i + 2} has latitude ${x} / longitude ${y} out of range (±90 / ±180)`)
    if (seq === 0 && current === 1) { home = { lat: x, lon: y, alt: z }; continue }
    if (seq === 0 && !home) { home = { lat: x, lon: y, alt: z }; continue }
    items.push({ id: newId(), command, frame, param1: p1, param2: p2, param3: p3, param4: p4, x, y, z, autocontinue: auto })
  }
  return { home, items }
}

// ---- QGroundControl .plan (JSON) ----
export function toPlanJson(p: Plan, firmwareType = 3, vehicleType = 2): string {
  const items = p.items.map((it, i) => ({
    type: 'SimpleItem', doJumpId: i + 1, command: it.command, frame: it.frame, autoContinue: !!it.autocontinue,
    params: [it.param1, it.param2, it.param3, it.param4, it.x, it.y, it.z], AMSLAltAboveTerrain: null, Altitude: it.z, AltitudeMode: it.frame === 0 ? 2 : it.frame === 10 ? 3 : 1,
  }))
  const polygons = p.fence.filter((z) => z.kind === 'polygon').map((z: any) => ({ inclusion: z.inclusion, polygon: z.points.map((q: any) => [q.lat, q.lon]), version: 1 }))
  const circles = p.fence.filter((z) => z.kind === 'circle').map((z: any) => ({ inclusion: z.inclusion, circle: { center: [z.center.lat, z.center.lon], radius: z.radius }, version: 1 }))
  return JSON.stringify({
    fileType: 'Plan', version: 1, groundStation: 'Skynox GCS',
    mission: { version: 2, firmwareType, vehicleType, cruiseSpeed: 15, hoverSpeed: 5, items, plannedHomePosition: p.home ? [p.home.lat, p.home.lon, p.home.alt] : [0, 0, 0] },
    geoFence: { version: 2, polygons, circles, breachReturn: p.fenceReturn ? [p.fenceReturn.lat, p.fenceReturn.lon, p.fenceReturn.alt] : undefined },
    rallyPoints: { version: 2, points: p.rally.map((r) => [r.lat, r.lon, r.alt]) },
  }, null, 2)
}

export function fromPlanJson(text: string): Partial<Plan> {
  const j = JSON.parse(text)
  if (!j || typeof j !== 'object' || !(j.mission || j.geoFence || j.rallyPoints)) throw new Error('Not a QGroundControl .plan file')
  const m = j.mission ?? {}
  const items: PlanItem[] = []
  const add = (it: any) => {
    if (it.type === 'SimpleItem') {
      const p = it.params ?? []
      items.push({ id: newId(), command: it.command, frame: it.frame, param1: param(p[0]), param2: param(p[1]), param3: param(p[2]), param4: param(p[3]), x: p[4] ?? 0, y: p[5] ?? 0, z: p[6] ?? 0, autocontinue: it.autoContinue === false ? 0 : 1 })
    } else if (it.TransectStyleComplexItem?.Items) it.TransectStyleComplexItem.Items.forEach(add)
    else if (it.Items) it.Items.forEach(add)
  }
  for (const it of m.items ?? []) add(it)
  const h = m.plannedHomePosition
  const fence: FenceZone[] = []
  for (const pg of j.geoFence?.polygons ?? []) fence.push({ id: newId(), kind: 'polygon', inclusion: pg.inclusion !== false, points: (pg.polygon ?? []).map((q: number[]) => ({ lat: q?.[0], lon: q?.[1] })) })
  for (const c of j.geoFence?.circles ?? []) fence.push({ id: newId(), kind: 'circle', inclusion: c.inclusion !== false, center: { lat: c.circle?.center?.[0], lon: c.circle?.center?.[1] }, radius: c.circle?.radius })
  if (fence.some((z) => (z.kind === 'polygon' ? z.points.length < 3 || !z.points.every(okLL) : !okLL(z.center) || !Number.isFinite(z.radius)))) throw new Error('.plan geofence has an invalid polygon or circle')
  const br = j.geoFence?.breachReturn
  const rally = (j.rallyPoints?.points ?? []).map((r: number[]) => ({ id: newId(), lat: r?.[0], lon: r?.[1], alt: r?.[2] ?? 30 }))
  if (!rally.every(okLL)) throw new Error('.plan has an invalid rally point')
  const home = h && (h[0] || h[1]) ? { lat: h[0], lon: h[1], alt: h[2] ?? 0 } : null
  const fenceReturn = br && br[0] != null && br[1] != null ? { lat: br[0], lon: br[1], alt: br[2] ?? 0 } : null // [null, null, null] = none set
  if ((home && !okLL(home)) || (fenceReturn && !okLL(fenceReturn))) throw new Error('.plan has an invalid planned home or geofence breach return position')
  return { home, items: checked(items, '.plan mission'), fence, fenceReturn, rally }
}

// ---- KML / KMZ ----
export function toKml(p: Plan, name = 'Skynox mission'): string {
  const path = flightPath(p)
  const coords = path.map((q) => `${q.lon},${q.lat},${q.alt}`).join(' ')
  const pts = p.items.filter((i) => hasPosition(i.command)).map((it, i) => `<Placemark><name>${i + 1}</name><Point><altitudeMode>relativeToGround</altitudeMode><coordinates>${it.y},${it.x},${it.z}</coordinates></Point></Placemark>`).join('')
  const fence = p.fence.map((z) => z.kind === 'polygon' ? `<Placemark><name>${z.inclusion ? 'Inclusion' : 'Exclusion'} fence</name><Polygon><outerBoundaryIs><LinearRing><coordinates>${[...z.points, z.points[0]].map((q) => `${q.lon},${q.lat},0`).join(' ')}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>` : '').join('')
  return `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${name}</name><Style id="path"><LineStyle><color>ff00d2ff</color><width>3</width></LineStyle></Style>` +
    `<Placemark><name>Flight path</name><styleUrl>#path</styleUrl><LineString><altitudeMode>relativeToGround</altitudeMode><coordinates>${coords}</coordinates></LineString></Placemark>${pts}${fence}</Document></kml>`
}
export const toKmz = (p: Plan) => zipSync({ 'doc.kml': strToU8(toKml(p)) })

function findAll(n: XmlNode, tag: string, out: XmlNode[] = []): XmlNode[] {
  for (const c of n.children) { if (c.tag.replace(/^.*:/, '') === tag) out.push(c); findAll(c, tag, out) }
  return out
}
const parseCoords = (s: string) => s.trim().split(/\s+/).map((t) => t.split(',').map(Number)).filter((c) => c.length >= 2 && c.every(Number.isFinite)).map(([lon, lat, alt]) => ({ lat, lon, alt: alt ?? 0 }))
const textOf = (n: XmlNode): string => n.text + n.children.map(textOf).join('')

/** KML: points/linestrings become waypoints, polygons become fence zones (or survey areas). */
export function fromKml(text: string, defaultAlt = 30): { items: PlanItem[]; polygons: { name: string; points: { lat: number; lon: number }[] }[] } {
  const root = parseXml(text)
  const items: PlanItem[] = []
  const polygons: { name: string; points: { lat: number; lon: number }[] }[] = []
  const field = (n: XmlNode, tag: string) => { const f = findAll(n, tag)[0]; return f ? textOf(f).trim() : '' }
  for (const pm of findAll(root, 'Placemark')) {
    const name = field(pm, 'name')
    if (name === 'Flight path' && field(pm, 'styleUrl') === '#path') continue // our own export: the point placemarks are the items
    for (const poly of findAll(pm, 'Polygon')) {
      const c = findAll(poly, 'coordinates')[0]
      if (c) polygons.push({ name, points: openRing(parseCoords(textOf(c))) })
    }
    if (findAll(pm, 'Polygon').length) continue
    // 0,0 is the "current position" placeholder (e.g. takeoff) that point-only exports write; never a waypoint
    for (const c of findAll(pm, 'coordinates')) for (const q of parseCoords(textOf(c))) if (q.lat || q.lon) items.push({ id: newId(), command: CMD.WAYPOINT, frame: 3, param1: 0, param2: 0, param3: 0, param4: 0, x: q.lat, y: q.lon, z: q.alt || defaultAlt, autocontinue: 1 })
  }
  if (!items.length && !polygons.length) throw new Error('No placemarks with coordinates found in the KML')
  const bad = polygons.find((p) => !p.points.every(okLL))
  if (bad) throw new Error(`KML polygon "${bad.name}" has a latitude/longitude out of range (±90 / ±180)`)
  return { items: checked(items, 'KML'), polygons }
}
export function fromKmz(data: Uint8Array, defaultAlt = 30) {
  const files = unzipSync(data)
  const kml = Object.entries(files).find(([k]) => k.toLowerCase().endsWith('.kml'))
  if (!kml) throw new Error('KMZ contains no KML')
  return fromKml(strFromU8(kml[1]), defaultAlt)
}

// ---- GPX ----
export function toGpx(p: Plan): string {
  const wpts = p.items.filter((i) => hasPosition(i.command)).map((it, i) => `<wpt lat="${it.x}" lon="${it.y}"><ele>${it.z}</ele><name>WP${i + 1}</name></wpt>`).join('')
  const rte = flightPath(p).map((q) => `<rtept lat="${q.lat}" lon="${q.lon}"><ele>${q.alt}</ele></rtept>`).join('')
  return `<?xml version="1.0"?><gpx version="1.1" creator="Skynox GCS" xmlns="http://www.topografix.com/GPX/1/1">${wpts}<rte><name>Mission</name>${rte}</rte></gpx>`
}
export function fromGpx(text: string, defaultAlt = 30): PlanItem[] {
  const root = parseXml(text)
  // waypoints, else the route, else the track (our export writes the items as wpt and the flight path as rte)
  const pts = [findAll(root, 'wpt'), findAll(root, 'rtept'), findAll(root, 'trkpt')].find((a) => a.length) ?? []
  const items = checked(pts.map((n) => {
    const ele = findAll(n, 'ele')[0]
    return { id: newId(), command: CMD.WAYPOINT, frame: 3, param1: 0, param2: 0, param3: 0, param4: 0, x: Number(n.attrs.lat), y: Number(n.attrs.lon), z: ele ? Number(textOf(ele)) || defaultAlt : defaultAlt, autocontinue: 1 }
  }), 'GPX').filter((i) => i.x || i.y) // 0,0 placeholder, as in KML
  if (!items.length) throw new Error('No waypoints, route or track points found in the GPX')
  return items
}

// ---- CSV ----
export function toCsv(p: Plan): string {
  return 'seq,command,frame,param1,param2,param3,param4,lat,lon,alt,autocontinue\n' + p.items.map((it, i) => [i + 1, it.command, it.frame, it.param1, it.param2, it.param3, it.param4, it.x, it.y, it.z, it.autocontinue].join(',')).join('\n') + '\n'
}
export function fromCsv(text: string, defaultAlt = 30): PlanItem[] {
  const rows = text.split(/\r?\n/).map((r, i) => [r, i + 1] as const).filter(([r]) => r)
  const first = rows[0]?.[0] ?? ''
  const sep = first.includes('\t') ? '\t' : first.includes(';') ? ';' : ',' // from the header, so a decimal comma ("47,398;8,546") stays in its cell
  const head = first.toLowerCase().split(sep).map((h) => h.trim())
  const idx = (n: string[]) => head.findIndex((h) => n.includes(h))
  const iLat = idx(['lat', 'latitude', 'x']), iLon = idx(['lon', 'lng', 'longitude', 'y']), iAlt = idx(['alt', 'altitude', 'z']), iCmd = idx(['command', 'cmd'])
  if (iLat < 0 || iLon < 0) throw new Error('CSV needs lat and lon columns')
  const items: PlanItem[] = []
  for (const [r, n] of rows.slice(1)) {
    const c = r.split(sep)
    if (![iLat, iLon, iCmd].some((i) => /\d/.test(c[i] ?? ''))) continue // empty, header or label row ("Total;;")
    const cell = (i: number, empty = NaN) => { // an empty cell gets the default; a literal "nan" is NaN ("unchanged"); anything else must be a number
      const s = c[i]?.trim() ?? '', v = Number(s)
      if (s && Number.isNaN(v) && !/^nan$/i.test(s)) throw new Error(`CSV row ${n}: "${s}" is not a number${s.includes(',') ? ' (use a dot as the decimal separator)' : ''}`)
      return s ? v : empty
    }
    const command = cell(iCmd, CMD.WAYPOINT), frame = cell(idx(['frame']), 3), pos = hasPosition(command)
    let x = cell(iLat), y = cell(iLon)
    if (!pos || ((command === CMD.TAKEOFF || command === CMD.VTOL_TAKEOFF) && !Number.isFinite(x) && !Number.isFinite(y))) { x = Number.isFinite(x) ? x : 0; y = Number.isFinite(y) ? y : 0 } // params 5/6, or "take off here"
    else if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error(`CSV row ${n}: latitude/longitude missing`)
    else if (isGlobalFrame(frame) && !okLL({ lat: x, lon: y })) throw new Error(`CSV row ${n}: latitude ${x} / longitude ${y} out of range (±90 / ±180)`)
    items.push({ id: newId(), command, frame, param1: cell(idx(['param1']), 0), param2: cell(idx(['param2']), 0), param3: cell(idx(['param3']), 0), param4: cell(idx(['param4']), 0), x, y, z: cell(iAlt, pos ? defaultAlt : 0), autocontinue: /^\s*0\s*$/.test(c[idx(['autocontinue'])] ?? '') ? 0 : 1 })
  }
  if (!items.length) throw new Error('CSV has no rows with a valid lat and lon')
  return checked(items, 'CSV')
}

// ---- GeoJSON ----
export function toGeoJson(p: Plan): string {
  const features: any[] = []
  features.push({ type: 'Feature', properties: { kind: 'path' }, geometry: { type: 'LineString', coordinates: flightPath(p).map((q) => [q.lon, q.lat, q.alt]) } })
  p.items.forEach((it, i) => { if (hasPosition(it.command)) features.push({ type: 'Feature', properties: { kind: 'waypoint', seq: i + 1, command: it.command, alt: it.z, params: [it.param1, it.param2, it.param3, it.param4] }, geometry: { type: 'Point', coordinates: [it.y, it.x, it.z] } }) })
  p.fence.forEach((z) => {
    if (z.kind === 'polygon') features.push({ type: 'Feature', properties: { kind: 'fence', inclusion: z.inclusion }, geometry: { type: 'Polygon', coordinates: [[...z.points, z.points[0]].map((q) => [q.lon, q.lat])] } })
    else features.push({ type: 'Feature', properties: { kind: 'fence-circle', inclusion: z.inclusion, radius: z.radius }, geometry: { type: 'Point', coordinates: [z.center.lon, z.center.lat] } })
  })
  p.rally.forEach((r) => features.push({ type: 'Feature', properties: { kind: 'rally', alt: r.alt }, geometry: { type: 'Point', coordinates: [r.lon, r.lat, r.alt] } }))
  if (p.home) features.push({ type: 'Feature', properties: { kind: 'home' }, geometry: { type: 'Point', coordinates: [p.home.lon, p.home.lat, p.home.alt] } })
  return JSON.stringify({ type: 'FeatureCollection', features }, null, 1)
}

export function fromGeoJson(text: string, defaultAlt = 30): { items: PlanItem[]; polygons: { name: string; points: { lat: number; lon: number }[]; inclusion?: boolean }[]; circles: { center: { lat: number; lon: number }; radius: number; inclusion: boolean }[] } {
  const j = JSON.parse(text)
  if (!j || typeof j.type !== 'string') throw new Error('Not a GeoJSON file')
  const feats = j.type === 'FeatureCollection' ? j.features ?? [] : j.type === 'Feature' ? [j] : [{ type: 'Feature', properties: {}, geometry: j }]
  const items: PlanItem[] = []
  const polygons: { name: string; points: { lat: number; lon: number }[]; inclusion?: boolean }[] = []
  const circles: { center: { lat: number; lon: number }; radius: number; inclusion: boolean }[] = []
  for (const f of feats) {
    const g = f?.geometry
    const props = f?.properties ?? {}
    if (!g || !Array.isArray(g.coordinates)) continue
    if (g.type === 'Point') {
      if (props.kind === 'fence-circle') circles.push({ center: { lat: g.coordinates[1], lon: g.coordinates[0] }, radius: props.radius, inclusion: props.inclusion !== false })
      else if (props.kind !== 'home' && props.kind !== 'rally') items.push({ id: newId(), command: props.command ?? CMD.WAYPOINT, frame: 3, param1: param(props.params?.[0]), param2: param(props.params?.[1]), param3: param(props.params?.[2]), param4: param(props.params?.[3]), x: g.coordinates[1], y: g.coordinates[0], z: g.coordinates[2] ?? props.alt ?? defaultAlt, autocontinue: 1 })
    } else if (g.type === 'LineString' && props.kind !== 'path') {
      for (const c of g.coordinates) items.push({ id: newId(), command: CMD.WAYPOINT, frame: 3, param1: 0, param2: 0, param3: 0, param4: 0, x: c?.[1], y: c?.[0], z: c?.[2] ?? defaultAlt, autocontinue: 1 })
    } else if (g.type === 'Polygon' || g.type === 'MultiPolygon') {
      const rings = g.type === 'Polygon' ? [g.coordinates[0]] : g.coordinates.map((pg: any) => pg[0])
      for (const ring of rings) if (Array.isArray(ring)) polygons.push({ name: props.name ?? props.kind ?? 'polygon', points: openRing(ring.map((c: number[]) => ({ lat: c?.[1], lon: c?.[0] }))), inclusion: props.inclusion })
    }
  }
  checked(items, 'GeoJSON')
  if (!polygons.every((p) => p.points.every(okLL)) || !circles.every((c) => okLL(c.center) && Number.isFinite(c.radius))) throw new Error('GeoJSON has an invalid polygon or fence circle')
  if (!items.length && !polygons.length && !circles.length) throw new Error('No mission features found in the GeoJSON')
  return { items, polygons, circles }
}

export type MissionFormat = 'waypoints' | 'plan' | 'kml' | 'kmz' | 'gpx' | 'csv' | 'geojson'
export const formatExt: Record<MissionFormat, string> = { waypoints: 'waypoints', plan: 'plan', kml: 'kml', kmz: 'kmz', gpx: 'gpx', csv: 'csv', geojson: 'geojson' }
export function exportPlan(p: Plan, f: MissionFormat): Uint8Array | string {
  switch (f) {
    case 'waypoints': return toWaypoints(p)
    case 'plan': return toPlanJson(p)
    case 'kml': return toKml(p)
    case 'kmz': return toKmz(p)
    case 'gpx': return toGpx(p)
    case 'csv': return toCsv(p)
    case 'geojson': return toGeoJson(p)
  }
}
export function importPlan(name: string, data: Uint8Array, defaultAlt = 30): Partial<Plan> & { polygons?: { name: string; points: { lat: number; lon: number }[]; inclusion?: boolean }[] } {
  const ext = name.toLowerCase().split('.').pop()
  const text = () => new TextDecoder().decode(data)
  switch (ext) {
    case 'waypoints': case 'txt': case 'mission': return fromWaypoints(text())
    case 'plan': return fromPlanJson(text())
    case 'kml': { const r = fromKml(text(), defaultAlt); return { items: r.items, polygons: r.polygons } }
    case 'kmz': { const r = fromKmz(data, defaultAlt); return { items: r.items, polygons: r.polygons } }
    case 'gpx': return { items: fromGpx(text(), defaultAlt) }
    case 'csv': return { items: fromCsv(text(), defaultAlt) }
    case 'geojson': case 'json': {
      const r = fromGeoJson(text(), defaultAlt)
      return { items: r.items, polygons: r.polygons, fence: r.circles.map((c) => ({ id: newId(), kind: 'circle' as const, ...c })) }
    }
    default: throw new Error(`Unsupported mission format .${ext}`)
  }
}
export type { MissionItem }
