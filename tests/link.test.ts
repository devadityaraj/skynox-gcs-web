import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { Connection, type Transport } from '../src/core/link/Connection'
import { Gcs } from '../src/core/Gcs'

describe('Connection / Gcs', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('close() during open() leaves no heartbeat/stats timers and closes the transport', async () => {
    let finishOpen!: () => void
    const t: Transport = { open: () => new Promise<void>((r) => { finishOpen = r }), close: vi.fn(async () => {}), write: vi.fn() }
    const c = new Connection({ type: 'tcp', host: 'test', port: 1 }, t)
    const opening = c.open()
    await c.close()
    finishOpen()
    await expect(opening).rejects.toThrow('Link closed while opening')
    expect(vi.getTimerCount()).toBe(0)
    expect(t.close).toHaveBeenCalledTimes(2)
    expect(c.state).toBe('closed')
  })

  it('applies signing up front and reports a link that only opens on a reconnect retry', async () => {
    let fails = 1
    const t: Transport = { open: async () => { if (fails-- > 0) throw new Error('port busy') }, close: async () => {}, write: () => {} }
    const gcs = new Gcs(() => t)
    const opened: Connection[] = []
    gcs.on('linkOpened', (l) => opened.push(l))
    await expect(gcs.connect({ type: 'tcp', host: 'test', port: 1 }, { signing: { key: new Uint8Array(32).fill(7), requireSigned: true } })).rejects.toThrow('port busy')
    const link = gcs.links[0]
    expect(link.encoder.signer).toBeDefined()
    expect(link.parser.requireSigned).toBe(true)
    expect(opened).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(2000) // first back-off retry
    expect(opened).toEqual([link])
    expect(link.encoder.signer).toBeDefined()
    await gcs.disconnectAll()
  })
})
