import { describe, it, expect, vi, beforeEach } from 'vitest'
import { Emitter } from '../src/core/util/emitter'
import { sha256 } from '../src/core/mavlink/sha256'

const h = vi.hoisted(() => ({ invoke: [] as unknown[][], on: new Map<string, (...a: any[]) => void>() }))
vi.mock('../src/ui/platform/transports', () => ({ makeTransport: () => ({}) }))
vi.mock('../src/ui/platform/bridge', async (orig) => ({
  ...(await orig<any>()),
  isDesktop: true,
  ipc: { invoke: async (...a: unknown[]) => { h.invoke.push(a); return a[1] }, send: () => {}, on: (ch: string, fn: any) => { h.on.set(ch, fn); return () => {} } },
  paths: async () => ({ tlogs: '/tlogs' }),
  db: { get: async () => undefined, set: async () => {}, list: async () => [], del: async () => {} },
}))
const { gcs, useApp } = await import('../src/ui/state/app')
const { useSettings } = await import('../src/ui/state/settings')
const { connect, currentTlog, isConnectCancelled, useConn } = await import('../src/ui/services/connection')

const fakeLink = (id: string) => Object.assign(new Emitter<any>(), { id, label: `link ${id}`, config: { type: 'udp' }, state: 'connecting', setSigning: vi.fn() }) as any
const opened = (ch: string) => h.invoke.filter((a) => a[0] === ch).map((a) => a[1])

describe('tlog lifecycle', () => {
  beforeEach(() => { h.invoke.length = 0; useApp.setState({ toasts: [] }); gcs.vehicles.clear() })

  it('starts one tlog when a link first opens and stops it when the link closes', async () => {
    const l = fakeLink('A')
    gcs.emit('linkOpened', l)
    await vi.waitFor(() => expect(currentTlog('A')).toBeDefined())
    expect(opened('stream:open')).toHaveLength(1)
    l.state = 'closed'; l.emit('state', 'closed')
    expect(currentTlog('A')).toBeUndefined()
    expect(opened('stream:close')).toEqual(opened('stream:open'))
  })

  it('stops the tlog on stream:error and warns (crit when armed)', async () => {
    gcs.emit('linkOpened', fakeLink('B'))
    await vi.waitFor(() => expect(currentTlog('B')).toBeDefined())
    const path = currentTlog('B')!
    gcs.vehicles.set(1, { state: { armed: true } } as any)
    h.on.get('stream:error')!({ path: '/recordings/other.mp4', message: 'x' })
    expect(currentTlog('B')).toBe(path) // other paths (video) are ignored
    h.on.get('stream:error')!({ path, message: 'ENOSPC: no space left on device' })
    expect(currentTlog('B')).toBeUndefined()
    expect(useApp.getState().toasts.map((t) => [t.kind, t.title])).toEqual([['crit', 'Telemetry log stopped: ENOSPC: no space left on device']])
  })
})

describe('connect()', () => {
  beforeEach(() => useSettings.setState((s) => ({ connection: { ...s.connection, signingKey: 'secret', requireSigned: true } })))

  it('passes signing to gcs.connect instead of setting it after open', async () => {
    const l = fakeLink('C')
    const spy = vi.spyOn(gcs, 'connect').mockResolvedValue(l)
    await connect({ type: 'udp', host: '127.0.0.1', port: 14550 } as any, { quiet: true })
    expect(spy.mock.calls[0][1]).toEqual({ signing: { key: sha256(new TextEncoder().encode('secret')), linkId: 0, requireSigned: true } })
    expect(l.setSigning).not.toHaveBeenCalled()
  })

  it('a link closed while opening rejects as cancelled and is not recorded as a failure', async () => {
    vi.spyOn(gcs, 'connect').mockRejectedValue(new Error('Link closed while opening'))
    const before = useConn.getState().history.length
    const err = await connect({ type: 'udp', host: '127.0.0.1', port: 14551 } as any).catch((e) => e)
    expect(isConnectCancelled(err)).toBe(true)
    expect(useConn.getState().history.length).toBe(before)
  })
})
