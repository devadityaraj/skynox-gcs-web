// Flight log format detection & exporters: CSV, KML, GPX, MATLAB v5 (.mat).
import { isDataflash, type LogData, type LogSeries } from './dataflash'

export function detectLog(name: string, data: Uint8Array): 'dataflash' | 'tlog' | 'unknown' {
  if (isDataflash(data) || /\.bin$/i.test(name)) return 'dataflash'
  if (/\.tlog$/i.test(name)) return 'tlog'
  if (data.length >= 16 && (data[8] === 0xfd || data[8] === 0xfe)) return 'tlog'
  return 'unknown'
}

export function seriesCsv(s: LogSeries): string {
  const numCols = Object.keys(s.num)
  const strCols = Object.keys(s.str)
  const header = ['time_s', ...numCols, ...strCols].join(',')
  const lines = [header]
  for (let i = 0; i < s.length; i++) {
    const row: string[] = [String(s.time[i] ?? 0)]
    for (const c of numCols) row.push(String(s.num[c]?.[i] ?? ''))
    for (const c of strCols) {
      const val = String(s.str[c]?.[i] ?? '').replace(/"/g, '""')
      row.push(val.includes(',') ? `"${val}"` : val)
    }
    lines.push(row.join(','))
  }
  return lines.join('\n') + '\n'
}

function gpsPoints(log: LogData): { lat: number; lon: number; alt: number; time: number }[] {
  const gps = log.types.get('GPS')
  if (!gps?.num.Lat || !gps.num.Lng) return []
  const out: { lat: number; lon: number; alt: number; time: number }[] = []
  const lats = gps.num.Lat, lngs = gps.num.Lng, alts = gps.num.Alt, st = gps.num.Status
  for (let i = 0; i < gps.length; i++) {
    if (st && st[i] < 2) continue
    const lat = lats[i], lon = lngs[i]
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) continue
    out.push({ lat, lon, alt: alts?.[i] ?? 0, time: gps.time[i] ?? 0 })
  }
  return out
}

export function logKml(log: LogData, name = 'Skynox Flight'): string {
  const pts = gpsPoints(log)
  const coords = pts.map((p) => `${p.lon.toFixed(7)},${p.lat.toFixed(7)},${p.alt.toFixed(2)}`).join(' ')
  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${name}</name>
    <Placemark>
      <name>Flight Path</name>
      <LineString>
        <altitudeMode>absolute</altitudeMode>
        <coordinates>${coords}</coordinates>
      </LineString>
    </Placemark>
  </Document>
</kml>
`
}

export function logGpx(log: LogData, name = 'Skynox Flight'): string {
  const pts = gpsPoints(log)
  const baseMs = log.startUtc || Date.now()
  const trkpts = pts
    .map((p) => `<trkpt lat="${p.lat.toFixed(7)}" lon="${p.lon.toFixed(7)}"><ele>${p.alt.toFixed(2)}</ele><time>${new Date(baseMs + p.time * 1000).toISOString()}</time></trkpt>`)
    .join('\n      ')
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Skynox GCS" xmlns="http://www.topografix.com/GPX/1/1">
  <trk>
    <name>${name}</name>
    <trkseg>
      ${trkpts}
    </trkseg>
  </trk>
</gpx>
`
}

const pad8 = (n: number) => (n % 8 === 0 ? 0 : 8 - (n % 8))

function matWriteTag(out: number[], type: number, bytes: number) {
  const dv = new DataView(new ArrayBuffer(8))
  dv.setUint32(0, type, true)
  dv.setUint32(4, bytes, true)
  out.push(...new Uint8Array(dv.buffer))
}

function matWriteMatrixDouble(name: string, values: number[]): Uint8Array {
  const nameBytes = new TextEncoder().encode(name)
  const namePad = pad8(nameBytes.length)
  const dataBytes = values.length * 8
  const dataPad = pad8(dataBytes)

  const body: number[] = []
  // Array flags (mxDOUBLE_CLASS = 6)
  matWriteTag(body, 6 /* miUINT32 */, 8)
  body.push(6, 0, 0, 0, 0, 0, 0, 0)
  // Dimensions (N x 1)
  matWriteTag(body, 5 /* miINT32 */, 8)
  const dim = new DataView(new ArrayBuffer(8))
  dim.setInt32(0, values.length, true)
  dim.setInt32(4, 1, true)
  body.push(...new Uint8Array(dim.buffer))
  // Array name
  matWriteTag(body, 1 /* miINT8 */, nameBytes.length)
  body.push(...nameBytes)
  for (let i = 0; i < namePad; i++) body.push(0)
  // Data (miDOUBLE = 9)
  matWriteTag(body, 9 /* miDOUBLE */, dataBytes)
  const dv = new DataView(new ArrayBuffer(dataBytes))
  for (let i = 0; i < values.length; i++) dv.setFloat64(i * 8, values[i], true)
  body.push(...new Uint8Array(dv.buffer))
  for (let i = 0; i < dataPad; i++) body.push(0)

  const full: number[] = []
  matWriteTag(full, 14 /* miMATRIX */, body.length)
  full.push(...body)
  return new Uint8Array(full)
}

/** Minimal MATLAB v5 (.mat) writer exporting selected numeric series columns. */
export function logMat(log: LogData, seriesNames?: string[]): Uint8Array {
  const header = new Uint8Array(128)
  const label = 'MATLAB 5.0 MAT-file, Platform: Skynox GCS'
  for (let i = 0; i < Math.min(116, label.length); i++) header[i] = label.charCodeAt(i)
  // Version 0x0100 + endian indicator 'IM'
  header[124] = 0x00
  header[125] = 0x01
  header[126] = 0x49 // 'I'
  header[127] = 0x4d // 'M'

  const chunks: Uint8Array[] = [header]
  const names = seriesNames?.length ? seriesNames : [...log.types.keys()]
  for (const name of names) {
    const s = log.types.get(name)
    if (!s) continue
    chunks.push(matWriteMatrixDouble(`${name}_time_s`, s.time))
    for (const [col, vals] of Object.entries(s.num)) {
      const safe = `${name}_${col}`.replace(/[^A-Za-z0-9_]/g, '_')
      chunks.push(matWriteMatrixDouble(safe, vals))
    }
  }
  const total = chunks.reduce((a, b) => a + b.length, 0)
  const out = new Uint8Array(total)
  let off = 0
  for (const c of chunks) { out.set(c, off); off += c.length }
  return out
}
