// The shared vehicle ticker (src/ui/hooks/ticker.ts): hz-limited subscribers never keep stale data.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { tickSubscribers, type TickSub } from '../src/ui/hooks/ticker'

const sub = (hz: number) => { const s: TickSub & { calls: number[] } = { hz, last: 0, calls: [], fn: () => s.calls.push(t) }; return s }
let t = 0

describe('vehicle ticker', () => {
  it('a vehicle switch or disappearance reaches every subscriber at once, whatever its hz (A → none → B)', () => {
    const fast = sub(0), slow = sub(1)
    t = 1000; tickSubscribers([fast, slow], t, true, true) // A connects
    expect([fast.calls, slow.calls]).toEqual([[1000], [1000]])
    t = 1100; tickSubscribers([fast, slow], t, true, false) // A streams: the 1 Hz one waits
    expect(slow.calls).toEqual([1000])
    t = 1200; tickSubscribers([fast, slow], t, true, true) // A disappears: both at once
    expect([fast.calls.at(-1), slow.calls.at(-1)]).toEqual([1200, 1200])
    t = 1300; tickSubscribers([fast, slow], t, true, true) // B connects 100 ms later: both again
    expect([fast.calls.at(-1), slow.calls.at(-1)]).toEqual([1300, 1300])
  })
  it('an update skipped by the hz limit is delivered once the interval has passed, even if nothing changes after it', () => {
    const slow = sub(2) // every 500 ms
    t = 0; tickSubscribers([slow], 1000, true, false)
    tickSubscribers([slow], 1100, true, false) // the last packet of the stream: skipped (too soon)
    expect(slow.calls.length).toBe(1)
    tickSubscribers([slow], 1300, false, false) // no change, still too soon
    expect(slow.calls.length).toBe(1)
    tickSubscribers([slow], 1500, false, false) // interval passed: the pending update goes out
    expect(slow.calls.length).toBe(2)
    tickSubscribers([slow], 2500, false, false) // nothing pending: no call
    expect(slow.calls.length).toBe(2)
  })
  it('useVehicle drives it with "switched" = the active vehicle object changed', () => {
    const src = readFileSync('src/ui/hooks/useVehicle.ts', 'utf8')
    expect(src).toMatch(/const switched = v !== lastVehicle, changed = switched \|\| rev !== lastRev/)
    expect(src).toMatch(/tickSubscribers\(subs, t, changed, switched\)/)
  })
})
