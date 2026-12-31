import { describe, it, expect } from 'vitest'
import { distance, bearing, destination, toENU, fromENU, polygonArea, pointInPolygon, pathLength, toDMS, toUTM, toMGRS, formatCoord, wrap180, wrap360, R_EARTH, type LatLon } from '../src/core/util/geo'
import { conv, fmt, unitOf, toDisplay, fromDisplay, fmtDuration, fmtBytes, type UnitSystem, type Quantity } from '../src/core/units'

const rel = (a: number, b: number) => Math.abs(a - b) / Math.abs(b)
// Ed Williams' Aviation Formulary worked example: LAX (33°57'N 118°24'W) -> JFK (40°38'N 73°47'W).
const LAX = { lat: 33.95, lon: -118.4 }, JFK = { lat: 40 + 38 / 60, lon: -(73 + 47 / 60) }
const sq = (o: LatLon, s: number) => [fromENU(o, 0, 0), fromENU(o, s, 0), fromENU(o, s, s), fromENU(o, 0, s)]

describe('great-circle distance / bearing / destination', () => {
  it('matches the Aviation Formulary LAX-JFK example', () => {
    expect(distance(LAX, JFK) / R_EARTH).toBeCloseTo(0.623585, 5) // angular distance, rad
    expect(bearing(LAX, JFK) * Math.PI / 180).toBeCloseTo(1.150035, 4) // initial course, rad
    const p = destination(LAX, 66, ((100 / 60) * Math.PI / 180) * R_EARTH) // 100 NM on the 66° radial -> 34°37'N 116°33'W
    expect(Math.abs(p.lat - (34 + 37 / 60))).toBeLessThan(1 / 60)
    expect(Math.abs(p.lon + (116 + 33 / 60))).toBeLessThan(1 / 60)
  })
  it('city pairs within 0.5% of published distances', () => {
    expect(rel(distance({ lat: 51.5074, lon: -0.1278 }, { lat: 48.8566, lon: 2.3522 }), 344e3)).toBeLessThan(0.005) // London-Paris
    expect(rel(distance({ lat: 40.7128, lon: -74.006 }, { lat: 51.5074, lon: -0.1278 }), 5570e3)).toBeLessThan(0.005) // New York-London
    expect(rel(distance({ lat: -33.8688, lon: 151.2093 }, { lat: -37.8136, lon: 144.9631 }), 713e3)).toBeLessThan(0.005) // Sydney-Melbourne
  })
  it('one degree on the equator and along a meridian', () => {
    const deg = R_EARTH * Math.PI / 180
    expect(distance({ lat: 0, lon: 0 }, { lat: 0, lon: 1 })).toBeCloseTo(deg, 3)
    expect(distance({ lat: 10, lon: 20 }, { lat: 11, lon: 20 })).toBeCloseTo(deg, 3)
    expect(distance({ lat: 0, lon: 179.5 }, { lat: 0, lon: -179.5 })).toBeCloseTo(deg, 3) // short way over the antimeridian
    expect(distance(LAX, LAX)).toBe(0)
  })
  it('bearings are in [0, 360)', () => {
    const o = { lat: 10, lon: 10 }
    expect(bearing(o, { lat: 11, lon: 10 })).toBeCloseTo(0, 9)
    expect(bearing(o, { lat: 10, lon: 10.001 })).toBeCloseTo(90, 3)
    expect(bearing(o, { lat: 9, lon: 10 })).toBeCloseTo(180, 9)
    expect(bearing(o, { lat: 10, lon: 9.999 })).toBeCloseTo(270, 3)
    expect(bearing({ lat: 0, lon: 179.9 }, { lat: 0, lon: -179.9 })).toBeCloseTo(90, 6)
  })
  it('destination inverts distance/bearing and wraps longitude', () => {
    for (const brg of [0, 45, 135, 225, 315]) {
      const p = destination(JFK, brg, 12345)
      expect(distance(JFK, p)).toBeCloseTo(12345, 4)
      expect(bearing(JFK, p)).toBeCloseTo(brg, 2)
    }
    const w = destination({ lat: 0, lon: 179.999 }, 90, 1000)
    expect(w.lon).toBeGreaterThan(-180); expect(w.lon).toBeLessThan(-179.99)
    expect(destination(LAX, 123, 0)).toEqual({ lat: expect.closeTo(LAX.lat, 12), lon: expect.closeTo(LAX.lon, 12) })
  })
  it('pathLength sums the legs', () => {
    expect(pathLength([])).toBe(0)
    expect(pathLength([LAX])).toBe(0)
    expect(pathLength([LAX, JFK, LAX])).toBeCloseTo(2 * distance(LAX, JFK), 6)
  })
})

describe('local ENU plane', () => {
  const o = { lat: 47.4, lon: 8.5 }
  it('round trips and matches distance at short range', () => {
    const p = { lat: 47.4071, lon: 8.5123 }
    const q = toENU(o, p), r = fromENU(o, q.e, q.n)
    expect(r.lat).toBeCloseTo(p.lat, 12); expect(r.lon).toBeCloseTo(p.lon, 12)
    expect(rel(Math.hypot(q.e, q.n), distance(o, p))).toBeLessThan(1e-3)
    expect(toENU(o, fromENU(o, 1000, 0)).e).toBeCloseTo(1000, 6)
    expect(toENU(o, o)).toEqual({ e: 0, n: 0 })
  })
  it('takes the short way across the antimeridian', () => {
    const a = { lat: 0, lon: 179.999 }, b = { lat: 0, lon: -179.999 }
    expect(toENU(a, b).e).toBeCloseTo(distance(a, b), 3) // ~222 m east, not -40 000 km
    expect(toENU(b, a).e).toBeCloseTo(-distance(a, b), 3)
    const p = fromENU(a, 500, 0)
    expect(p.lon).toBeGreaterThanOrEqual(-180); expect(p.lon).toBeLessThanOrEqual(180)
    expect(distance(a, p)).toBeCloseTo(500, 3)
    expect(polygonArea(sq({ lat: -17, lon: 179.995 }, 1000))).toBeCloseTo(1e6, -1)
  })
})

describe('polygonArea / pointInPolygon', () => {
  const o = { lat: -35.36, lon: 149.16 }
  it('areas of known shapes, orientation independent', () => {
    expect(polygonArea(sq(o, 1000))).toBeCloseTo(1e6, -1)
    expect(rel(polygonArea([...sq(o, 1000)].reverse()), 1e6)).toBeLessThan(1e-3) // flat-plane approximation about another vertex
    expect(polygonArea([fromENU(o, 0, 0), fromENU(o, 300, 0), fromENU(o, 0, 400)])).toBeCloseTo(60000, -1)
    expect(polygonArea([o, fromENU(o, 1, 1)])).toBe(0)
    expect(polygonArea([])).toBe(0)
  })
  it('inside / outside, concave notch, horizontal edges, degenerate', () => {
    const at = (e: number, n: number) => fromENU(o, e, n)
    const L = [at(0, 0), at(200, 0), at(200, 50), at(50, 50), at(50, 200), at(0, 200)]
    expect(pointInPolygon(at(25, 100), L)).toBe(true)
    expect(pointInPolygon(at(150, 25), L)).toBe(true)
    expect(pointInPolygon(at(150, 150), L)).toBe(false) // in the notch
    expect(pointInPolygon(at(-1, 25), L)).toBe(false)
    expect(pointInPolygon(at(300, 50), L)).toBe(false) // on the line of a horizontal edge, outside
    expect(pointInPolygon(at(100, 50 - 1e-3), L)).toBe(true)
    expect(pointInPolygon(at(100, 50 + 1e-3), L)).toBe(false)
    expect(pointInPolygon(o, [])).toBe(false)
    expect(pointInPolygon(o, [o, at(10, 10)])).toBe(false)
  })
})

describe('coordinate formats', () => {
  it('DMS, including rounding carry', () => {
    expect(toDMS(47.5, true)).toBe('47°30\'00.00"N')
    expect(toDMS(-122.25, false)).toBe('122°15\'00.00"W')
    expect(toDMS(-33.8688, true)).toBe('33°52\'07.68"S')
    expect(toDMS(10.999999999, true)).toBe('11°00\'00.00"N') // not 10°59'60.00"
    expect(toDMS(0.99999999, false)).toBe('1°00\'00.00"E')
  })
  it('UTM on the central meridian equals the scaled meridian arc', () => {
    const arc45 = 0.9996 * 4984944.378 // WGS84 meridian arc to 45°
    expect(toUTM(0, 3)).toEqual({ zone: 31, band: 'N', easting: expect.closeTo(500000, 3), northing: expect.closeTo(0, 3) })
    const n = toUTM(45, 9)
    expect([n.zone, n.band]).toEqual([32, 'T']); expect(n.easting).toBeCloseTo(500000, 3); expect(n.northing).toBeCloseTo(arc45, 0)
    const s = toUTM(-45, 9)
    expect(s.band).toBe('G'); expect(s.northing).toBeCloseTo(10000000 - arc45, 0)
  })
  it('UTM / MGRS of a known point and the zone exceptions', () => {
    const u = toUTM(48.85837, 2.294481) // Eiffel Tower; reference from Snyder's USGS series: 448250.58 E, 5411951.59 N
    expect([u.zone, u.band]).toEqual([31, 'U'])
    expect(Math.abs(u.easting - 448250.58)).toBeLessThan(0.05); expect(Math.abs(u.northing - 5411951.59)).toBeLessThan(0.05)
    expect(toMGRS(48.85837, 2.294481)).toBe('31U DQ 48250 11951')
    expect(toMGRS(48.85837, 2.294481, 3)).toBe('31U DQ 482 119')
    expect(toUTM(60, 5).zone).toBe(32) // Norway
    expect(toUTM(78, 10).zone).toBe(33) // Svalbard
    expect(toUTM(78, 25).zone).toBe(35)
    expect(toUTM(10, -180).zone).toBe(1)
    const e = toUTM(10, 180) // zone 60, not 61
    expect(e.zone).toBe(60); expect(e.easting).toBeGreaterThan(500000)
    expect(toUTM(-80, 0).band).toBe('C'); expect(toUTM(83, 0).band).toBe('X')
  })
  it('formatCoord', () => {
    expect(formatCoord(47.5, 8.25)).toBe('47.5000000, 8.2500000')
    expect(formatCoord(47.5, 8.25, 'dms')).toBe('47°30\'00.00"N 8°15\'00.00"E')
    expect(formatCoord(48.85837, 2.294481, 'utm')).toBe('31U 448251E 5411952N')
    expect(formatCoord(48.85837, 2.294481, 'mgrs')).toMatch(/^31U DQ /)
    expect(formatCoord(NaN, 1)).toBe('—')
    expect(formatCoord(1, Infinity, 'utm')).toBe('—')
  })
  it('wrap helpers', () => {
    expect([wrap360(-90), wrap360(360), wrap360(725)]).toEqual([270, 0, 5])
    expect([wrap180(190), wrap180(-190), wrap180(180), wrap180(540)]).toEqual([-170, 170, 180, 180])
  })
})

describe('units', () => {
  const systems: UnitSystem[] = ['metric', 'imperial', 'nautical', 'aviation']
  const quantities: Quantity[] = ['distance', 'altitude', 'speed', 'vspeed', 'temperature', 'area', 'length', 'none']
  it('known conversions', () => {
    expect(toDisplay(100, 'altitude', 'imperial')).toBeCloseTo(328.084, 3)
    expect(toDisplay(10, 'speed', 'imperial')).toBeCloseTo(22.369, 3)
    expect(toDisplay(10, 'speed', 'nautical')).toBeCloseTo(19.438, 3)
    expect(toDisplay(1852, 'distance', 'aviation')).toBeCloseTo(1, 9)
    expect(toDisplay(1, 'vspeed', 'aviation')).toBeCloseTo(196.85, 2)
    expect(toDisplay(0, 'temperature', 'imperial')).toBeCloseTo(32, 9)
    expect(toDisplay(100, 'temperature', 'imperial')).toBeCloseTo(212, 9)
    expect(toDisplay(1, 'area', 'imperial')).toBeCloseTo(10.7639, 4)
    expect(toDisplay(20000, 'area', 'nautical')).toBeCloseTo(2, 9)
    expect([unitOf('speed', 'aviation'), unitOf('vspeed', 'nautical'), unitOf('length', 'aviation'), unitOf('length', 'nautical')]).toEqual(['kt', 'ft/min', 'ft', 'm'])
  })
  it('every conversion inverts', () => {
    for (const s of systems) for (const q of quantities) {
      expect(fromDisplay(toDisplay(123.456, q, s), q, s)).toBeCloseTo(123.456, 9)
      expect(conv(q, s).inv(conv(q, s).f(-7.5))).toBeCloseTo(-7.5, 9)
    }
  })
  it('fmt switches to km / mi and blanks bad values', () => {
    expect(fmt(999, 'distance', 'metric')).toBe('999.0 m')
    expect(fmt(1500, 'distance', 'metric')).toBe('1.50 km')
    expect(fmt(-1500, 'distance', 'metric')).toBe('-1.50 km')
    expect(fmt(1609.344, 'distance', 'imperial')).toBe('1.00 mi')
    expect(fmt(100, 'distance', 'imperial')).toBe('328.1 ft')
    expect(fmt(3704, 'distance', 'nautical')).toBe('2.0 nm')
    expect(fmt(5000, 'altitude', 'metric', 0)).toBe('5000 m') // altitude never switches to km
    expect(fmt(3, 'none', 'metric', 2)).toBe('3.00')
    for (const v of [undefined, null, NaN, Infinity]) expect(fmt(v as number, 'speed', 'metric')).toBe('—')
  })
  it('fmtDuration / fmtBytes', () => {
    expect([fmtDuration(0), fmtDuration(59.9), fmtDuration(61), fmtDuration(3661), fmtDuration(36000)]).toEqual(['00:00', '00:59', '01:01', '1:01:01', '10:00:00'])
    expect([fmtDuration(-1), fmtDuration(NaN), fmtDuration(Infinity)]).toEqual(['—', '—', '—'])
    expect([fmtBytes(512), fmtBytes(1536), fmtBytes(5 * 1048576), fmtBytes(2 ** 31)]).toEqual(['512 B', '1.5 KiB', '5.0 MiB', '2.00 GiB'])
  })
})
