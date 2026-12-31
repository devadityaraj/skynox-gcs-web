import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { Connection, linkQuality, HISTORY_LEN, type Transport, type LinkConfig } from '../src/core/link/Connection'
import { Gcs } from '../src/core/Gcs'
import { MavEncoder, MavParser, type MavPacket } from '../src/core/mavlink'
import { HB } from './helpers/fakeVehicle'

const TCP: LinkConfig = { type: 'tcp', host: 'test', port: 1 }
const RADIO = { rssi: 180, remrssi: 170, noise: 40, remnoise: 45, rxerrors: 2, fixed: 1, txbuf: 90 }

/** A transport that records what the GCS sends (decoded) and lets the test inject vehicle packets. */
function fakeLink() {
  const out: MavPacket[] = [], parser = new MavParser((p) => out.push(p)), vehicle = new MavEncoder(1, 1)
  const t: Transport = { open: async () => {}, close: async () => {}, write: (d) => parser.push(d) }
  const rx = (name: string, msg: Record<string, any>) => t.onData!(vehicle.encode(name as any, msg))
  const sent = (name: string) => out.filter((p) => p.name === name)
  return { t, rx, sent }
}

describe('per-link statistics', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('RADIO_STATUS on link B updates B only, and the vehicle radio state still updates', async () => {
    const a = fakeLink(), b = fakeLink(), ts = [a.t, b.t]
    const gcs = new Gcs(() => ts.shift()!)
    const la = await gcs.connect(TCP), lb = await gcs.connect(TCP)
    a.rx('HEARTBEAT', HB)
    b.rx('HEARTBEAT', HB)
    b.rx('RADIO_STATUS', RADIO)
    expect(lb.stats.radio).toMatchObject(RADIO)
    expect(la.stats.radio).toBeNull()
    expect(gcs.vehicles.get(1)!.state.link).toMatchObject(RADIO)
    // a real SiK radio reports as sysid 51 / compid 68: the link picks it up, Gcs makes no vehicle for it
    b.t.onData!(new MavEncoder(51, 68).encode('RADIO_STATUS', { ...RADIO, rssi: 99 }))
    expect(lb.stats.radio).toMatchObject({ rssi: 99 })
    expect(la.stats.radio).toBeNull()
    expect([...gcs.vehicles.keys()]).toEqual([1])
    await gcs.disconnectAll()
  })

  it('measures TIMESYNC round trip from a vehicle echo and smooths it', async () => {
    const f = fakeLink(), c = new Connection(TCP, f.t)
    await c.open()
    f.rx('HEARTBEAT', HB) // link becomes connected
    await vi.advanceTimersByTimeAsync(1000)
    const [req] = f.sent('TIMESYNC')
    expect(req.msg.tc1).toBe(0)
    expect(req.sysid).toBe(255)
    await vi.advanceTimersByTimeAsync(120)
    f.rx('TIMESYNC', { tc1: 123456789, ts1: req.msg.ts1 })
    expect(c.stats.latencyMs).toBe(120)
    expect(c.stats.latencySmoothMs).toBe(120)
    f.rx('TIMESYNC', { tc1: 123456789, ts1: req.msg.ts1 }) // duplicate reply: stamp already used
    expect(c.stats.latencyMs).toBe(120)
    await vi.advanceTimersByTimeAsync(880)
    const req2 = f.sent('TIMESYNC')[1]
    expect(req2.msg.ts1).toBeGreaterThan(req.msg.ts1)
    await vi.advanceTimersByTimeAsync(40)
    f.rx('TIMESYNC', { tc1: 1, ts1: req2.msg.ts1 })
    expect(c.stats.latencyMs).toBe(40)
    expect(c.stats.latencySmoothMs).toBe(100) // 120 + 0.25 * (40 - 120)
    await c.close()
  })

  it('ignores unknown stamps and vehicle requests (tc1 = 0)', async () => {
    const f = fakeLink(), c = new Connection(TCP, f.t)
    await c.open()
    f.rx('HEARTBEAT', HB)
    await vi.advanceTimersByTimeAsync(1000)
    const [req] = f.sent('TIMESYNC')
    f.rx('TIMESYNC', { tc1: 5, ts1: req.msg.ts1 + 7 })
    f.rx('TIMESYNC', { tc1: 0, ts1: req.msg.ts1 })
    expect(c.stats.latencyMs).toBeNull()
    await c.close()
  })

  it('sends no TIMESYNC on replay, not-yet-connected or closed links', async () => {
    const r = fakeLink(), replay = new Connection({ type: 'replay', path: 'x.tlog', speed: 1 }, r.t)
    await replay.open()
    r.rx('HEARTBEAT', HB)
    await vi.advanceTimersByTimeAsync(3000)
    expect(r.sent('TIMESYNC')).toHaveLength(0)
    await replay.close()

    const q = fakeLink(), quiet = new Connection(TCP, q.t)
    await quiet.open() // open but nothing received yet: state is 'connecting'
    await vi.advanceTimersByTimeAsync(3000)
    expect(q.sent('TIMESYNC')).toHaveLength(0)
    await quiet.close()

    const k = fakeLink(), closed = new Connection(TCP, k.t)
    await closed.open()
    k.rx('HEARTBEAT', HB)
    await closed.close()
    await vi.advanceTimersByTimeAsync(3000)
    expect(k.sent('TIMESYNC')).toHaveLength(0)
  })

  it('keeps a rolling 60-sample history with quality from loss and RSSI', async () => {
    const f = fakeLink(), c = new Connection(TCP, f.t)
    await c.open()
    f.rx('HEARTBEAT', HB)
    f.rx('RADIO_STATUS', RADIO)
    await vi.advanceTimersByTimeAsync(1000)
    expect(c.history).toHaveLength(1)
    expect(c.history[0]).toMatchObject({ rssi: 170, lossPct: 0, pktRate: 2, latencyMs: null })
    expect(c.stats.qualityPct).toBe(linkQuality(0, 170))
    for (let i = 0; i < 70; i++) { f.rx('HEARTBEAT', HB); await vi.advanceTimersByTimeAsync(1000) }
    expect(c.history).toHaveLength(HISTORY_LEN)
    expect(c.history[HISTORY_LEN - 1].t - c.history[0].t).toBe((HISTORY_LEN - 1) * 1000)
    expect(c.history[HISTORY_LEN - 1].t).toBe(Date.now())
    expect(c.history[HISTORY_LEN - 1].rssi).toBeNull() // RADIO_STATUS is older than 5 s
    expect(c.stats.qualityPct).toBe(100)
    await c.close()
  })

  it('quality is 0 when nothing parses (wrong baud) or the link goes silent', async () => {
    const g = fakeLink(), garbage = new Connection(TCP, g.t)
    await garbage.open()
    g.t.onData!(new Uint8Array([1, 2, 3]))
    await vi.advanceTimersByTimeAsync(1000)
    expect(garbage.stats.lossPct).toBe(0)
    expect(garbage.stats.qualityPct).toBe(0)
    expect(garbage.history[0].quality).toBe(0)
    await garbage.close()

    const f = fakeLink(), c = new Connection(TCP, f.t)
    await c.open()
    for (let i = 0; i < 3; i++) { f.rx('HEARTBEAT', HB); await vi.advanceTimersByTimeAsync(1000) }
    expect(c.stats.qualityPct).toBe(100)
    await vi.advanceTimersByTimeAsync(3000)
    expect(c.stats.qualityPct).toBe(0)
    expect(c.history.map((h) => h.quality)).toEqual([100, 100, 100, 100, 0, 0])
    await c.close()
  })

  it('linkQuality blends loss and SiK RSSI', () => {
    expect(linkQuality(3, null)).toBe(97)
    expect(linkQuality(0, 200)).toBe(100) // -21.7 dBm
    expect(linkQuality(0, 10)).toBe(0) // -121.7 dBm
    expect(linkQuality(0, 95)).toBeCloseTo((95 / 1.9 - 7) * 2, 9) // -77 dBm -> 86 %
    expect(linkQuality(20, 200)).toBe(80)
    expect(linkQuality(150, null)).toBe(0)
  })
})
