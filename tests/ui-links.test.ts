import { describe, it, expect, vi } from 'vitest'
import { level, sikDbm, weakDbm, staleSec, sparkPath, scaleHi, fraction, fmtValue, METRICS, SPARK_W, SPARK_H, STALE_MS, RADIO_FRESH_MS } from '../src/ui/cc/links/linkModel'
import { linkQuality, type LinkSample } from '../src/core/link/Connection'

vi.mock('../src/ui/platform/transports', () => ({ makeTransport: () => ({}) }))
vi.mock('../src/ui/mission/planStore', () => ({ downloadPlan: async () => {} }))
vi.mock('../src/ui/platform/bridge', async (orig) => ({
  ...(await orig<any>()),
  ipc: { invoke: async () => {}, send: () => {}, on: () => () => {} },
  db: { get: async () => undefined, set: async () => {} },
}))

describe('link thresholds', () => {
  it('quality: ≥80 ok, 50–80 warn, <50 crit', () => {
    expect([100, 80, 79.9, 50, 49.9, 0].map((v) => level('quality', v))).toEqual(['ok', 'ok', 'warn', 'warn', 'crit', 'crit'])
  })
  it('loss: <2 ok, 2–10 warn, >10 crit', () => {
    expect([0, 1.9, 2, 10, 10.1, 50].map((v) => level('loss', v))).toEqual(['ok', 'ok', 'warn', 'warn', 'crit', 'crit'])
  })
  it('latency: <150 ok, 150–500 warn, >500 crit', () => {
    expect([20, 149, 150, 500, 501].map((v) => level('latency', v))).toEqual(['ok', 'ok', 'warn', 'warn', 'crit'])
  })
  it('signal: ≥ −90 ok, −90…−105 warn, < −105 crit', () => {
    expect([-60, -90, -90.1, -105, -105.1].map((v) => level('signal', v))).toEqual(['ok', 'ok', 'warn', 'warn', 'crit'])
  })
  it('no value, no level', () => {
    expect(level('latency', null)).toBeNull(); expect(level('quality', NaN)).toBeNull()
  })
})

describe('SiK dBm', () => {
  it('raw / 1.9 − 127, the scale core linkQuality uses (−120 dBm = 0 %, −70 dBm = 100 %)', () => {
    expect(sikDbm(0)).toBe(-127); expect(sikDbm(190)).toBeCloseTo(-27)
    for (const raw of [20, 60, 100, 150]) expect(linkQuality(0, raw)).toBeCloseTo(Math.min(100, Math.max(0, (sikDbm(raw) + 120) * 2)))
  })
  it('signal is the weaker radio; remrssi 0 = no remote report', () => {
    const r = { rssi: 120, remrssi: 100, noise: 40, remnoise: 40, txbuf: 100, rxerrors: 0, fixed: 0, t: 0 }
    expect(weakDbm(r)).toBeCloseTo(sikDbm(100)); expect(weakDbm({ ...r, remrssi: 0 })).toBeCloseTo(sikDbm(120))
    const sig = METRICS.find((m) => m.id === 'signal')!
    expect(sig.value({ radio: null } as any)).toBeNull()
    expect(fmtValue(sig.value({ radio: null } as any), 0)).toBe('—')
  })
  it('a RADIO_STATUS older than 5 s no longer counts (same Date.now clock as core)', () => {
    const sig = METRICS.find((m) => m.id === 'signal')!
    const radio = (age: number) => ({ radio: { rssi: 120, remrssi: 0, noise: 40, remnoise: 0, txbuf: 100, rxerrors: 0, fixed: 0, t: Date.now() - age } }) as any
    expect(sig.value(radio(1000))).toBeCloseTo(sikDbm(120))
    expect(sig.value(radio(RADIO_FRESH_MS + 1000))).toBeNull()
  })
})

describe('stale detection', () => {
  it(`stale after ${STALE_MS} ms without a packet, in whole seconds`, () => {
    expect(staleSec(10_000, 12_000)).toBeNull()
    expect(staleSec(10_000, 12_001)).toBe(2)
    expect(staleSec(10_000, 13_500)).toBe(3)
    expect(staleSec(0, 5_000)).toBe(5) // nothing received yet
  })
})

describe('sparklines', () => {
  it('right-aligns the samples, newest at the right edge, scaled lo…hi with y down', () => {
    expect(sparkPath([0, 50, 100], 0, 100)).toBe(`M${SPARK_W - 2} ${SPARK_H}L${SPARK_W - 1} ${SPARK_H / 2}L${SPARK_W} 0`)
  })
  it('breaks the line at nulls (gaps stay gaps) and clamps out-of-range values', () => {
    expect(sparkPath([10, null, 20, 30], 0, 20)).toBe(`M${SPARK_W - 3} ${SPARK_H / 2} M${SPARK_W - 1} 0L${SPARK_W} 0`)
    expect(sparkPath([null, null], 0, 1)).toBe('')
    expect(sparkPath([], 0, 1)).toBe('')
  })
  it('scales grow to the 60 s peak unless fixed', () => {
    const h = (rxRate: number, quality = 90): LinkSample => ({ t: 0, rssi: null, quality, lossPct: 0, latencyMs: null, rxRate, txRate: 0, pktRate: 0 })
    const din = METRICS.find((m) => m.id === 'in')!, q = METRICS.find((m) => m.id === 'quality')!
    expect(scaleHi(din, [h(512)])).toBe(1); expect(scaleHi(din, [h(4096), h(512)])).toBe(4)
    expect(scaleHi(q, [h(0, 150)])).toBe(100)
    expect(fraction(2, 0, 4)).toBe(0.5); expect(fraction(null, 0, 4)).toBe(0); expect(fraction(9, 0, 4)).toBe(1)
  })
})

describe('UI TIMESYNC removed', () => {
  it('startServices schedules no periodic ping; the RTT signal reads the active link latency', async () => {
    const { startServices } = await import('../src/ui/services/startup')
    vi.useFakeTimers()
    try {
      startServices()
      expect(vi.getTimerCount()).toBe(0)
    } finally { vi.useRealTimers() }
    const { SIGNALS } = await import('../src/ui/myscreen/signals')
    const rtt = SIGNALS.get('latency')!
    expect(rtt.get({} as any, { conn: { stats: { latencySmoothMs: 42.5 } } } as any)).toBe(42.5)
    expect(rtt.get({} as any, { conn: { stats: { latencySmoothMs: null } } } as any)).toBeNaN()
  })
})
