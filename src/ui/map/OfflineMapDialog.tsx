import { useMemo, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { Modal, Button, Field, Progress, Toggle } from '../components/ui'
import { tileUrl } from './mapRef'
import { fmtBytes } from '../../core/units'
import { toast } from '../state/app'

const PROVIDERS = [
  { id: 'satellite', label: 'Satellite imagery' }, { id: 'labels', label: 'Labels (for hybrid)' }, { id: 'dem', label: 'Elevation (3D terrain & terrain following)' },
  { id: 'osm', label: 'Street map (small areas only — OSM policy)' }, { id: 'topo', label: 'Topographic (small areas only)' },
]

function tilesFor(bbox: [number, number, number, number], minZ: number, maxZ: number): [number, number, number][] {
  const [minLon, minLat, maxLon, maxLat] = bbox
  const out: [number, number, number][] = []
  const lon2x = (lon: number, z: number) => Math.floor(((lon + 180) / 360) * (1 << z))
  const lat2y = (lat: number, z: number) => {
    const r = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180
    return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * (1 << z))
  }
  for (let z = minZ; z <= maxZ; z++) {
    const x0 = Math.min(lon2x(minLon, z), lon2x(maxLon, z))
    const x1 = Math.max(lon2x(minLon, z), lon2x(maxLon, z))
    const y0 = Math.min(lat2y(maxLat, z), lat2y(minLat, z))
    const y1 = Math.max(lat2y(maxLat, z), lat2y(minLat, z))
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push([z, x, y])
  }
  return out
}

export function OfflineMapDialog({ bbox, onClose }: { bbox: [number, number, number, number]; onClose: () => void }) {
  const [minZ, setMinZ] = useState(10)
  const [maxZ, setMaxZ] = useState(16)
  const [sel, setSel] = useState<Record<string, boolean>>({ satellite: true, labels: true, dem: true })
  const [job, setJob] = useState<{ done: number; total: number; failed: number; bytes: number; finished?: boolean } | null>(null)
  const cancelRef = useRef(false)
  const canCache = typeof caches !== 'undefined'

  const tiles = useMemo(() => tilesFor(bbox, minZ, maxZ), [bbox, minZ, maxZ])
  const count = tiles.length
  const ids = Object.entries(sel).filter(([, v]) => v).map(([k]) => k)

  const start = async () => {
    if (!canCache) return toast('warn', 'Cache API unavailable', 'Browser offline caching requires HTTPS or localhost.')
    cancelRef.current = false
    const total = count * ids.length
    let done = 0, failed = 0, bytes = 0
    setJob({ done, total, failed, bytes })
    try {
      const cache = await caches.open('skynox-tiles-v1')
      const queue: string[] = []
      for (const id of ids) {
        const tpl = tileUrl(id)
        for (const [z, x, y] of tiles) queue.push(tpl.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y)))
      }
      const workers = Array.from({ length: 6 }, async () => {
        while (queue.length && !cancelRef.current) {
          const url = queue.shift()!
          try {
            const existing = await cache.match(url)
            if (!existing) {
              const res = await fetch(url, { mode: 'cors' })
              if (res.ok) {
                const clone = res.clone()
                const buf = await res.arrayBuffer()
                bytes += buf.byteLength
                await cache.put(url, clone)
              } else { failed++ }
            }
          } catch { failed++ }
          done++
          if (done % 5 === 0 || done === total) setJob({ done, total, failed, bytes })
        }
      })
      await Promise.all(workers)
      setJob({ done, total, failed, bytes, finished: true })
      toast(cancelRef.current ? 'warn' : 'ok', cancelRef.current ? 'Download cancelled' : 'Offline maps cached', `${done} tiles, ${fmtBytes(bytes)}${failed ? `, ${failed} failed` : ''}`)
    } catch (e) {
      toast('crit', 'Offline download', (e as Error).message)
      setJob(null)
    }
  }

  return (
    <Modal title="Download offline maps" icon={<Download size={18} />} onClose={() => { cancelRef.current = true; onClose() }} width={560}
      footer={job && !job.finished ? <Button variant="danger" onClick={() => { cancelRef.current = true }}>Cancel</Button> : <><Button onClick={onClose}>Close</Button><Button variant="primary" disabled={!ids.length || !canCache || count === 0} onClick={start}>Cache {(count * ids.length).toLocaleString()} tiles</Button></>}>
      <div className="col">
        <div className="dim small mono">Area: {bbox.map((v) => v.toFixed(4)).join(', ')}</div>
        {!canCache && <div className="small warn">Offline tile caching requires HTTPS (or localhost) and a browser with Cache API support.</div>}
        <div className="grid2">
          <Field label={`Min zoom: ${minZ}`}><input type="range" min={1} max={18} value={minZ} onChange={(e) => setMinZ(Math.min(+e.target.value, maxZ))} /></Field>
          <Field label={`Max zoom: ${maxZ}`}><input type="range" min={1} max={19} value={maxZ} onChange={(e) => setMaxZ(Math.max(+e.target.value, minZ))} /></Field>
        </div>
        {PROVIDERS.map((p) => <Toggle key={p.id} on={!!sel[p.id]} onChange={(v) => setSel({ ...sel, [p.id]: v })} label={p.label} />)}
        <div className="small dim">≈ {(count * ids.length).toLocaleString()} tiles, roughly {fmtBytes(count * ids.length * 22000)}. Cached inside browser storage for this site.</div>
        {job && <><Progress value={(100 * job.done) / Math.max(1, job.total)} /><div className="small mono">{job.done}/{job.total} · {fmtBytes(job.bytes)}{job.failed ? ` · ${job.failed} failed` : ''}</div></>}
        <div className="tiny faint">Respect each provider's terms of use. OpenStreetMap's tile servers do not allow bulk downloads; use satellite or your own tile server for large areas.</div>
      </div>
    </Modal>
  )
}
