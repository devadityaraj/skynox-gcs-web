// REST / WebSocket API for third-party integrations. Requests arrive from the main process and are
// served from the Vehicle Model and Command Bus (commands keep their safety confirmations).
import { create } from 'zustand'
import { ipc } from '../platform/bridge'
import { gcs, toast } from '../state/app'
import { bus } from '../state/commands'
import { useSettings } from '../state/settings'
import { usePlan } from '../mission/planStore'
import { ipcMessage } from '../settings/settingsLogic'

/** Why the last API start failed ('' = running, stopped or not tried). */
export const useApiStatus = create<{ error: string }>(() => ({ error: '' }))

let started = false
let telemTimer: ReturnType<typeof setInterval> | null = null

function stateJson() {
  const v = gcs.active
  if (!v) return null
  const { trail, statustext, adsb, ...rest } = v.state
  return { ...rest, statustext: statustext.slice(-20), adsbCount: Object.keys(adsb).length }
}

async function handle(req: { method: string; path: string; body?: any }): Promise<[number, unknown]> {
  const p = req.path.replace(/\/+$/, '')
  const m = req.method.toUpperCase()
  if (p === '/api' || p === '') return [200, { name: 'Skynox GCS API', version: 1, endpoints: ['/api/vehicles', '/api/vehicle', '/api/vehicle/state', '/api/commands', '/api/commands/{id}', '/api/params', '/api/params/{name}', '/api/mission'] }]
  if (p === '/api/vehicles') return [200, [...gcs.vehicles.values()].map((v) => ({ sysid: v.sysid, firmware: v.firmware, vclass: v.vclass, mode: v.state.mode, armed: v.state.armed, connected: v.state.connected, lat: v.state.pos.lat, lon: v.state.pos.lon, alt: v.state.pos.relAlt }))]
  if (p === '/api/vehicle') return [200, gcs.active ? await bus.run('vehicle.status', {}, { actor: 'api' }) : null]
  if (p === '/api/vehicle/state') return [200, stateJson()]
  if (p === '/api/commands' && m === 'GET') return [200, bus.list().map((d) => ({ id: d.id, title: d.title, description: d.description, category: d.category, risk: d.risk, args: d.args ?? {}, available: bus.availability(d.id, 'api') }))]
  const cm = p.match(/^\/api\/commands\/([\w.]+)$/)
  if (cm && m === 'POST') {
    try { return [200, { ok: true, result: await bus.run(cm[1], req.body ?? {}, { actor: 'api' }) }] } catch (e) { return [400, { ok: false, error: (e as Error).message }] }
  }
  if (p === '/api/params') return [200, gcs.active ? Object.fromEntries(gcs.active.params.list.map((x) => [x.name, x.value])) : {}]
  const pm = p.match(/^\/api\/params\/([A-Z0-9_]+)$/i)
  if (pm && m === 'GET') return [200, { name: pm[1], value: gcs.active?.params.get(pm[1].toUpperCase()) ?? null }]
  if (pm && (m === 'PUT' || m === 'POST')) {
    try { return [200, await bus.run('params.set', { name: pm[1].toUpperCase(), value: Number(req.body?.value) }, { actor: 'api' })] } catch (e) { return [400, { error: (e as Error).message }] }
  }
  if (p === '/api/mission') { const s = usePlan.getState(); return [200, { home: s.home, items: s.items, fence: s.fence, rally: s.rally }] }
  return [404, { error: 'not found' }]
}

export function startApiBridge() {
  if (started) return
  started = true
  ipc.on('api:request', async (id: string, req: any) => {
    const [status, body] = await handle(req).catch((e) => [500, { error: (e as Error).message }] as [number, unknown])
    ipc.send('api:response', id, status, body)
  })
  // options the server was last started (or tried) with: saving a generated token must not restart it a second time,
  // and a failed start is retried only when the API settings really change
  let live = ''
  const applyNow = async () => {
    const a = useSettings.getState().api
    if (JSON.stringify(a) === live) return
    live = JSON.stringify(a)
    if (a.enabled) {
      try {
        // no token → the main process generates one ({ port, token, generated }); keep it so clients survive restarts
        const r: { port: number; token: string; generated: boolean } = await ipc.invoke('api:start', { port: a.port, token: a.token, lan: a.lan })
        useApiStatus.setState({ error: '' })
        if (r.generated) { live = JSON.stringify({ ...a, token: r.token }); useSettings.getState().setPath('api.token', r.token) }
      } catch (e) {
        const why = ipcMessage((e as Error).message)
        useApiStatus.setState({ error: why })
        toast('crit', 'Local API', `Could not start on port ${a.port}: ${why}`)
      }
      if (!telemTimer) telemTimer = setInterval(() => { const st = stateJson(); if (st) ipc.send('api:broadcast', { type: 'telemetry', t: Date.now(), state: { mode: st.mode, armed: st.armed, att: st.att, pos: st.pos, vfr: st.vfr, battery: st.battery, gps: st.gps } }) }, 200)
    } else {
      useApiStatus.setState({ error: '' })
      await ipc.invoke('api:stop').catch(() => {})
      if (telemTimer) { clearInterval(telemTimer); telemTimer = null }
    }
  }
  // one start/stop at a time, in order
  let q = Promise.resolve()
  const apply = () => (q = q.then(applyNow, applyNow))
  apply()
  useSettings.subscribe((n, o) => { if (n.api !== o.api) apply() })
}
