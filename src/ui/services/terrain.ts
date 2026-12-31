// Terrain elevation from Terrarium DEM tiles (cached by the skytile:// protocol, so it works offline).
import { tileUrl } from '../map/mapRef'
import type { LatLon } from '../../core/util/geo'

const Z = 12
const cache = new Map<string, Promise<ImageData | null>>()

function tileXY(lat: number, lon: number, z: number) {
  const n = 1 << z
  const x = ((lon + 180) / 360) * n
  const r = (lat * Math.PI) / 180
  const y = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n
  return { x, y }
}

function loadTile(z: number, x: number, y: number): Promise<ImageData | null> {
  const key = `${z}/${x}/${y}`
  let p = cache.get(key)
  if (!p) {
    p = new Promise((resolve) => {
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.onload = () => {
        const c = document.createElement('canvas')
        c.width = img.width; c.height = img.height
        const ctx = c.getContext('2d', { willReadFrequently: true })!
        ctx.drawImage(img, 0, 0)
        resolve(ctx.getImageData(0, 0, c.width, c.height))
      }
      img.onerror = () => resolve(null)
      img.src = tileUrl('dem').replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y))
    })
    cache.set(key, p)
    if (cache.size > 400) cache.delete(cache.keys().next().value!)
  }
  return p
}

/** Ground elevation AMSL (m) at a point, or NaN if unavailable. */
export async function elevation(lat: number, lon: number): Promise<number> {
  const t = tileXY(lat, lon, Z)
  const tx = Math.floor(t.x), ty = Math.floor(t.y)
  const img = await loadTile(Z, tx, ty)
  if (!img) return NaN
  const px = Math.min(img.width - 1, Math.floor((t.x - tx) * img.width))
  const py = Math.min(img.height - 1, Math.floor((t.y - ty) * img.height))
  const i = (py * img.width + px) * 4
  return img.data[i] * 256 + img.data[i + 1] + img.data[i + 2] / 256 - 32768
}

/** Sample elevation along a path every `step` metres. */
export async function profile(path: LatLon[], samples = 120): Promise<{ d: number; elev: number; lat: number; lon: number }[]> {
  if (path.length < 2) return []
  const seg: { a: LatLon; b: LatLon; len: number; start: number }[] = []
  let total = 0
  const { distance } = await import('../../core/util/geo')
  for (let i = 1; i < path.length; i++) { const len = distance(path[i - 1], path[i]); seg.push({ a: path[i - 1], b: path[i], len, start: total }); total += len }
  const out: { d: number; elev: number; lat: number; lon: number }[] = []
  for (let k = 0; k <= samples; k++) {
    const d = (total * k) / samples
    const s = seg.find((x) => d <= x.start + x.len) ?? seg[seg.length - 1]
    const f = s.len ? (d - s.start) / s.len : 0
    const lat = s.a.lat + (s.b.lat - s.a.lat) * f, lon = s.a.lon + (s.b.lon - s.a.lon) * f
    out.push({ d, elev: await elevation(lat, lon), lat, lon })
  }
  return out
}
