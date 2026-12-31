import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { Emitter } from '../src/core/util/emitter'

vi.mock('../src/ui/platform/transports', () => ({ makeTransport: () => ({}) }))
vi.mock('../src/ui/mission/planStore', () => ({ downloadPlan: async () => {} }))
vi.mock('../src/ui/platform/bridge', async (orig) => ({
  ...(await orig<any>()),
  ipc: { invoke: async () => {}, send: () => {}, on: () => () => {} },
  db: { get: async () => undefined, set: async () => {} },
}))
const { useApp, toast, visibleToasts, gcs } = await import('../src/ui/state/app')
const { useSettings } = await import('../src/ui/state/settings')
const { startServices } = await import('../src/ui/services/startup')
const { connectFailedKey } = await import('../src/ui/services/connection')
const titles = () => useApp.getState().toasts.map((t) => t.title)
useSettings.setState({ alerts: { ...useSettings.getState().alerts, voice: false, sound: false } })
let started = false
/** start the boot services once and add a fake vehicle (an Emitter with a sysid) */
const addVehicle = (sysid: number) => {
  if (!started) { startServices(); started = true }
  const v = Object.assign(new Emitter<any>(), { sysid }) as any
  gcs.emit('vehicleAdded', v)
  return v
}

describe('toasts', () => {
  beforeEach(() => { vi.useFakeTimers(); useApp.setState({ toasts: [] }) })
  afterEach(() => vi.useRealTimers())

  it('auto-dismiss after 5 s, or after an explicit ttl', () => {
    toast('ok', 'Saved'); toast('info', 'Quick', undefined, 1500)
    vi.advanceTimersByTime(1500)
    expect(titles()).toEqual(['Saved'])
    vi.advanceTimersByTime(3500)
    expect(titles()).toEqual([])
  })

  it('crit stays until dismissed', () => {
    toast('crit', 'Motor failure', 'ESC 3 not responding')
    vi.advanceTimersByTime(60_000)
    const [t] = useApp.getState().toasts
    expect(t.title).toBe('Motor failure')
    useApp.getState().dismiss(t.id)
    expect(titles()).toEqual([])
  })

  it('a crit survives 3 later non-crit toasts (the oldest non-crit go first)', () => {
    toast('crit', 'Link lost'); toast('ok', 'A'); toast('ok', 'B'); toast('ok', 'C')
    expect(titles()).toEqual(['Link lost', 'B', 'C'])
  })

  it('with 3 crit on screen a new non-crit removes no crit', () => {
    toast('crit', 'C1'); toast('crit', 'C2'); toast('crit', 'C3'); toast('warn', 'W')
    expect(titles()).toEqual(['C1', 'C2', 'C3', 'W'])
  })

  it('every crit stays in state; the view shows the newest 3 and folds the rest into "+N more"', () => {
    for (const n of [1, 2, 3, 4, 5]) toast('crit', `C${n}`)
    toast('ok', 'Saved')
    const list = useApp.getState().toasts
    expect(list.filter((t) => t.kind === 'crit')).toHaveLength(5)
    const v = visibleToasts(list)
    expect(v.hidden.map((t) => t.title)).toEqual(['C1', 'C2'])
    expect(v.shown.map((t) => t.title)).toEqual(['C3', 'C4', 'C5', 'Saved'])
    expect(visibleToasts(list, true).shown).toHaveLength(6)
    expect(visibleToasts(list.slice(2)).hidden).toEqual([])
  })

  it('a keyed crit raised again replaces the old one; dismissKey clears only that key', () => {
    toast('crit', 'Telemetry lost', 'No heartbeat from vehicle 1', undefined, undefined, 'link-lost:1')
    toast('crit', 'Motor failure')
    toast('crit', 'Telemetry lost', 'still nothing', undefined, undefined, 'link-lost:1')
    expect(useApp.getState().toasts.map((t) => t.body ?? t.title)).toEqual(['Motor failure', 'still nothing'])
    useApp.getState().dismissKey('link-lost:1')
    vi.advanceTimersByTime(60_000)
    expect(titles()).toEqual(['Motor failure'])
  })

  it('linkLost raises a keyed crit; linkRegained clears it and shows a short "Telemetry restored"', () => {
    const v = addVehicle(7)
    v.emit('linkRegained') // first heartbeat: nothing to restore
    expect(titles()).toEqual([])
    v.emit('linkLost'); v.emit('linkLost')
    expect(useApp.getState().toasts.map((t) => [t.kind, t.title, t.key])).toEqual([['crit', 'Telemetry lost', 'link-lost:7']])
    v.emit('linkRegained')
    expect(useApp.getState().toasts.map((t) => [t.kind, t.title])).toEqual([['ok', 'Telemetry restored']])
    vi.advanceTimersByTime(5000)
    expect(titles()).toEqual([])
  })

  it('a reconnected Vehicle with the same sysid clears the old "Telemetry lost" on its first heartbeat', () => {
    toast('crit', 'Telemetry lost', 'No heartbeat from vehicle 8', undefined, undefined, 'link-lost:8')
    addVehicle(8).emit('linkRegained')
    expect(titles()).toEqual([])
  })

  it('"Connection failed" for a link clears once that link opens (auto-reconnect retry)', () => {
    const cfg = { type: 'udp', mode: 'server', host: '127.0.0.1', port: 14550 } as any
    toast('crit', 'Connection failed', 'EADDRINUSE', undefined, undefined, connectFailedKey(cfg))
    toast('crit', 'Connection failed', 'ENOENT', undefined, undefined, connectFailedKey({ type: 'serial', path: 'COM9', baud: 57600 } as any))
    gcs.emit('linkOpened', Object.assign(new Emitter<any>(), { id: 'L1', config: cfg, label: 'x', state: 'connected' }) as any)
    expect(useApp.getState().toasts.map((t) => t.body)).toEqual(['ENOENT'])
  })
})
