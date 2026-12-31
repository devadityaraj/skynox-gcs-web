import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { E } from '../src/core/mavlink'
import { CommandBus, type CommandDef, type BusPolicy } from '../src/core/commandBus'
import type { Gcs } from '../src/core/Gcs'
import type { Vehicle } from '../src/core/vehicle/Vehicle'
import { motorKill } from '../src/core/vehicle/actions'
import { Connection } from '../src/core/link/Connection'
import { fakeVehicle, fakeTransport, HB } from './helpers/fakeVehicle'

const CAL = E.MAV_CMD.PREFLIGHT_CALIBRATION
const flush = () => vi.advanceTimersByTimeAsync(0) // send() starts on the next microtask (per-command chain)
const ack = (result: number, extra: Record<string, any> = {}) => ({ command: CAL, result, target_system: 255, ...extra })

describe('CommandManager', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('keeps the normal retry timing: 1 + 3 sends, then NO RESPONSE after 4 x 1.5 s', async () => {
    const { v, count } = fakeVehicle()
    const p = v.cmd.send(CAL, [1])
    await vi.advanceTimersByTimeAsync(5999)
    expect(count('COMMAND_LONG')).toBe(4)
    await vi.advanceTimersByTimeAsync(1)
    expect((await p).resultName).toBe('NO RESPONSE (timeout)')
    v.dispose()
  })

  it('gives up on an IN_PROGRESS command when the link goes silent, and releases the per-command chain', async () => {
    const { v, rx, count } = fakeVehicle()
    rx('HEARTBEAT', HB)
    const p = v.cmd.send(CAL, [1])
    await flush()
    rx('COMMAND_ACK', ack(E.MAV_RESULT.IN_PROGRESS, { progress: 10 }))
    let r: any
    p.then((x) => (r = x))
    await vi.advanceTimersByTimeAsync(20_000) // no heartbeat, no ACK: link dropped mid-calibration
    expect(r?.ok).toBe(false)
    expect(r?.resultName).toMatch(/link lost/)
    const before = count('COMMAND_LONG')
    const next = v.cmd.send(CAL, [1])
    await flush()
    expect(count('COMMAND_LONG')).toBe(before + 1) // the next send of the same command is not stuck behind the dead one
    rx('COMMAND_ACK', ack(E.MAV_RESULT.ACCEPTED))
    expect((await next).ok).toBe(true)
    v.dispose()
  })

  it('keeps waiting while heartbeats arrive, finishes on the final ACK', async () => {
    const { v, rx } = fakeVehicle()
    const p = v.cmd.send(CAL, [1])
    await flush()
    rx('COMMAND_ACK', ack(E.MAV_RESULT.IN_PROGRESS))
    for (let i = 0; i < 120; i++) { rx('HEARTBEAT', HB); await vi.advanceTimersByTimeAsync(1000) }
    rx('COMMAND_ACK', ack(E.MAV_RESULT.ACCEPTED))
    expect((await p).ok).toBe(true)
    v.dispose()
  })

  it('caps the total IN_PROGRESS wait even when the link stays alive', async () => {
    const { v, rx } = fakeVehicle()
    let r: any
    v.cmd.send(CAL, [1], { maxWaitMs: 30_000 }).then((x) => (r = x))
    await flush()
    rx('COMMAND_ACK', ack(E.MAV_RESULT.IN_PROGRESS))
    for (let i = 0; i < 25; i++) { rx('HEARTBEAT', HB); await vi.advanceTimersByTimeAsync(1000) }
    expect(r).toBeUndefined()
    for (let i = 0; i < 15; i++) { rx('HEARTBEAT', HB); await vi.advanceTimersByTimeAsync(1000) }
    expect(r?.resultName).toMatch(/still in progress/)
    v.dispose()
  })

  it('abort while IN_PROGRESS sends COMMAND_CANCEL, rejects and releases the chain', async () => {
    const { v, rx, count } = fakeVehicle()
    const ac = new AbortController()
    const p = v.cmd.send(CAL, [1], { signal: ac.signal })
    await flush()
    rx('COMMAND_ACK', ack(E.MAV_RESULT.IN_PROGRESS))
    ac.abort()
    await expect(p).rejects.toThrow('Cancelled')
    expect(count('COMMAND_CANCEL')).toBe(1)
    const next = v.cmd.send(CAL, [1])
    await flush()
    rx('COMMAND_ACK', ack(E.MAV_RESULT.ACCEPTED))
    expect((await next).ok).toBe(true)
    v.dispose()
  })

  it('redundant links: takes the ACK on the primary only, and on the new primary right after a failover', async () => {
    const { v, conn, rx } = fakeVehicle()
    const lte = new Connection({ type: 'tcp', host: 'lte', port: 2 }, fakeTransport())
    conn.state = 'connected'; lte.state = 'connected'
    rx('HEARTBEAT', HB); rx('HEARTBEAT', HB, 1, lte)
    let r: any
    v.cmd.send(CAL, [1]).then((x) => (r = x))
    await flush()
    rx('COMMAND_ACK', ack(E.MAV_RESULT.ACCEPTED), 1, lte) // not the sending link
    await flush()
    expect(r).toBeUndefined()
    rx('COMMAND_ACK', ack(E.MAV_RESULT.ACCEPTED))
    await flush()
    expect(r?.ok).toBe(true)
    await vi.advanceTimersByTimeAsync(5001)
    rx('HEARTBEAT', HB, 1, lte) // the radio was silent over 5 s: LTE takes over
    expect(v.conn).toBe(lte)
    const p = v.cmd.send(CAL, [1])
    await flush()
    rx('COMMAND_ACK', ack(E.MAV_RESULT.ACCEPTED), 1, lte)
    expect((await p).ok).toBe(true)
    v.dispose()
  })

  it('redundant links: takes the final ACK of a long command on the link it went out on, after a switch to the other link', async () => {
    const { v, conn, rx } = fakeVehicle()
    const lte = new Connection({ type: 'tcp', host: 'lte', port: 2 }, fakeTransport())
    conn.state = 'connected'; lte.state = 'connected'
    rx('HEARTBEAT', HB); rx('HEARTBEAT', HB, 1, lte)
    let r: any
    v.cmd.send(CAL, [1]).then((x) => (r = x))
    await flush()
    rx('COMMAND_ACK', ack(E.MAV_RESULT.IN_PROGRESS))
    for (let i = 0; i < 6; i++) { await vi.advanceTimersByTimeAsync(1000); rx('HEARTBEAT', HB, 1, lte) } // radio heartbeats lost: LTE takes over
    expect(v.conn).toBe(lte)
    rx('COMMAND_ACK', ack(E.MAV_RESULT.ACCEPTED)) // the autopilot answers on the radio, where the command came in
    await flush()
    expect(r?.ok).toBe(true)
    v.dispose()
  })
})

describe('motorKill', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })
  const ARM = E.MAV_CMD.COMPONENT_ARM_DISARM, TERM = E.MAV_CMD.DO_FLIGHTTERMINATION
  const armed = { ...HB, base_mode: E.MAV_MODE_FLAG.SAFETY_ARMED }
  const ack400 = (result: number) => ({ command: ARM, result, target_system: 255 })
  const setup = (hb: Record<string, any>, pendingArm: boolean) => {
    const f = fakeVehicle()
    f.rx('HEARTBEAT', hb)
    if (pendingArm) f.v.cmd.send(ARM, [1], { timeoutMs: 3000, retries: 1 }) // arm still waiting for its ACK
    const st: { done: boolean; err?: Error } = { done: false }
    const kill = async () => {
      await flush()
      motorKill(f.v).then(() => { st.done = true }, (e) => { st.done = true; st.err = e })
      await flush()
    }
    const terms = () => f.sent.filter((s) => s.name === 'COMMAND_LONG' && s.msg.command === TERM).length
    return { ...f, st, kill, terms }
  }

  it('pending arm: an ACCEPTED ACK 400 while heartbeats still show armed → flight termination', async () => {
    const { v, rx, sent, st, kill, terms } = setup(armed, true)
    await kill()
    expect(sent.filter((s) => s.name === 'COMMAND_LONG' && s.msg.command === ARM).map((s) => s.msg.param2)).toEqual([0, 21196]) // not queued behind the arm
    rx('COMMAND_ACK', ack400(E.MAV_RESULT.ACCEPTED)) // could be the arm's late ACK
    for (let i = 0; i < 4 && !terms(); i++) { await vi.advanceTimersByTimeAsync(1000); rx('HEARTBEAT', armed) }
    expect(terms()).toBe(1)
    rx('COMMAND_ACK', { command: TERM, result: E.MAV_RESULT.ACCEPTED, target_system: 255 })
    await flush()
    expect(st).toEqual({ done: true })
    v.dispose()
  })

  it('pending arm: a REJECTED ACK 400 then a disarmed heartbeat → no flight termination', async () => {
    const { v, rx, st, kill, terms } = setup(HB, true)
    await kill()
    rx('COMMAND_ACK', ack400(E.MAV_RESULT.DENIED)) // the arm's pre-arm rejection
    await vi.advanceTimersByTimeAsync(500)
    expect(st.done).toBe(false) // waits for a heartbeat after the ACK
    rx('HEARTBEAT', HB)
    await vi.advanceTimersByTimeAsync(100)
    expect(st).toEqual({ done: true })
    await vi.advanceTimersByTimeAsync(10_000)
    expect(terms()).toBe(0)
    v.dispose()
  })

  it('pending arm: stale disarmed heartbeats from a lagging redundant link do not count → flight termination', async () => {
    const { v, conn, rx, st, kill, terms } = setup(armed, true)
    const lte = new Connection({ type: 'tcp', host: 'lte', port: 2 }, fakeTransport())
    conn.state = 'connected'; lte.state = 'connected'
    await kill()
    rx('COMMAND_ACK', ack400(E.MAV_RESULT.ACCEPTED))
    for (let i = 0; i < 4 && !terms(); i++) {
      await vi.advanceTimersByTimeAsync(500); rx('HEARTBEAT', HB, 1, lte) // LTE still shows the pre-arm "disarmed"
      await vi.advanceTimersByTimeAsync(500); rx('HEARTBEAT', armed)
    }
    expect(terms()).toBe(1)
    rx('COMMAND_ACK', { command: TERM, result: E.MAV_RESULT.ACCEPTED, target_system: 255 })
    await flush()
    expect(st).toEqual({ done: true })
    v.dispose()
  })

  const twoLinks = (conn: Connection) => {
    const lte = new Connection({ type: 'tcp', host: 'lte', port: 2 }, fakeTransport())
    conn.state = 'connected'; lte.state = 'connected'
    return lte
  }
  const att = (bootMs: number) => ({ roll: 0, pitch: 0, yaw: 0, rollspeed: 0, pitchspeed: 0, yawspeed: 0, time_boot_ms: bootMs })

  it('pending arm: the radio went quiet after its ACK, LTE (fresh clock) shows disarmed → no termination', async () => {
    const { v, conn, rx, st, kill, terms } = setup(armed, true)
    const lte = twoLinks(conn), t0 = Date.now(), clock = () => 100_000 + Date.now() - t0
    for (let i = 0; i < 5; i++) { rx('ATTITUDE', att(clock())); rx('ATTITUDE', att(clock()), 1, lte); await vi.advanceTimersByTimeAsync(200) } // radio heartbeats lost for 1 s
    await kill()
    rx('COMMAND_ACK', ack400(E.MAV_RESULT.ACCEPTED)) // the radio's last packet
    for (let i = 1; i <= 15 && !st.done; i++) {
      await vi.advanceTimersByTimeAsync(200); rx('ATTITUDE', att(clock()), 1, lte)
      if (i % 5 === 0) rx('HEARTBEAT', HB, 1, lte)
    }
    expect(st).toEqual({ done: true })
    await vi.advanceTimersByTimeAsync(10_000)
    expect(terms()).toBe(0)
    v.dispose()
  })

  it('pending arm: radio without ATTITUDE shows armed, LTE 3 s behind shows the pre-arm "disarmed" → flight termination', async () => {
    const { v, conn, rx, st, kill, terms } = setup(armed, true) // the radio streams no ATTITUDE (low-rate port)
    const lte = twoLinks(conn), t0 = Date.now(), lteAtt = () => rx('ATTITUDE', att(100_000 + Date.now() - t0 - 3000), 1, lte)
    for (let i = 0; i < 5; i++) { lteAtt(); await vi.advanceTimersByTimeAsync(200) }
    await kill()
    rx('COMMAND_ACK', ack400(E.MAV_RESULT.ACCEPTED)) // the arm's ACK, the kill frame was lost
    for (let i = 1; i <= 20 && !terms() && !st.done; i++) {
      await vi.advanceTimersByTimeAsync(200); lteAtt()
      if (i % 5 === 0) { rx('HEARTBEAT', HB, 1, lte); rx('HEARTBEAT', armed) }
    }
    expect(terms()).toBe(1)
    rx('COMMAND_ACK', { command: TERM, result: E.MAV_RESULT.ACCEPTED, target_system: 255 })
    await flush()
    expect(st).toEqual({ done: true })
    v.dispose()
  })

  it('pending arm: LTE 3 s behind (by its clock) still shows the pre-arm "disarmed" → flight termination', async () => {
    const { v, conn, rx, st, kill, terms } = setup(armed, true)
    const lte = twoLinks(conn), t0 = Date.now(), clock = () => 100_000 + Date.now() - t0
    const both = () => { rx('ATTITUDE', att(clock())); rx('ATTITUDE', att(clock() - 3000), 1, lte) }
    for (let i = 0; i < 5; i++) { both(); await vi.advanceTimersByTimeAsync(200) }
    await kill()
    rx('COMMAND_ACK', ack400(E.MAV_RESULT.ACCEPTED))
    for (let i = 1; i <= 20 && !terms(); i++) {
      await vi.advanceTimersByTimeAsync(200); both()
      if (i % 5 === 0) { rx('HEARTBEAT', HB, 1, lte); rx('HEARTBEAT', armed) }
    }
    expect(terms()).toBe(1)
    rx('COMMAND_ACK', { command: TERM, result: E.MAV_RESULT.ACCEPTED, target_system: 255 })
    await flush()
    expect(st).toEqual({ done: true })
    v.dispose()
  })

  it('pending arm: the radio ATTITUDE stalled, LTE 9.5 s behind shows the pre-arm "disarmed" → flight termination', async () => {
    const { v, conn, rx, st, kill, terms } = setup(armed, false)
    const lte = twoLinks(conn), t0 = Date.now(), clock = () => 100_000 + Date.now() - t0
    const lteAtt = () => rx('ATTITUDE', att(clock() - 9500), 1, lte)
    rx('ATTITUDE', att(clock())) // the radio's last ATTITUDE
    for (let i = 1; i <= 50; i++) { // 10 s: the radio sends heartbeats only
      await vi.advanceTimersByTimeAsync(200); lteAtt()
      if (i % 5 === 0) { rx('HEARTBEAT', armed); rx('HEARTBEAT', HB, 1, lte) }
    }
    v.cmd.send(ARM, [1], { timeoutMs: 3000, retries: 1 }) // arm still waiting for its ACK
    await kill()
    rx('COMMAND_ACK', ack400(E.MAV_RESULT.ACCEPTED))
    for (let i = 1; i <= 20 && !terms() && !st.done; i++) {
      await vi.advanceTimersByTimeAsync(200); lteAtt(); rx('HEARTBEAT', HB, 1, lte)
      if (i % 5 === 0) rx('HEARTBEAT', armed)
    }
    expect(terms()).toBe(1)
    v.dispose()
  })

  it('pending arm: LTE (3 s behind) takes over by failover during the wait → its pre-arm "disarmed" still does not count', async () => {
    const { v, conn, rx, st, kill, terms } = setup(armed, false) // the radio's last heartbeat
    const lte = twoLinks(conn), t0 = Date.now(), clock = () => 100_000 + Date.now() - t0
    lte.send = conn.send // record what goes out after the failover too
    const lteSend = () => { rx('ATTITUDE', att(clock() - 3000), 1, lte); rx('HEARTBEAT', HB, 1, lte) }
    for (let i = 0; i < 14; i++) { rx('ATTITUDE', att(clock())); lteSend(); await vi.advanceTimersByTimeAsync(200) }
    v.cmd.send(ARM, [1], { timeoutMs: 3000, retries: 1 }) // arm still waiting for its ACK
    await kill()
    rx('COMMAND_ACK', ack400(E.MAV_RESULT.ACCEPTED)) // the radio's last packet
    for (let i = 1; i <= 20 && !terms() && !st.done; i++) { await vi.advanceTimersByTimeAsync(200); lteSend() }
    expect(v.conn).toBe(lte) // radio heartbeats silent over 5 s
    expect(terms()).toBe(1)
    v.dispose()
  })

  it('a late copy of the earlier arm ACK on the lagging link does not confirm the kill', async () => {
    const { v, conn, rx, sent, st, kill, terms } = setup(armed, false)
    const lte = twoLinks(conn)
    const arming = v.cmd.send(ARM, [1], { timeoutMs: 3000, retries: 1 })
    await flush()
    rx('COMMAND_ACK', ack400(E.MAV_RESULT.ACCEPTED)) // arm ACKed on the radio
    expect((await arming).ok).toBe(true)
    await kill()
    rx('COMMAND_ACK', ack400(E.MAV_RESULT.ACCEPTED), 1, lte) // LTE's copy of the arm's ACK
    await vi.advanceTimersByTimeAsync(2500)
    expect(st.done).toBe(false)
    expect(sent.filter((s) => s.name === 'COMMAND_LONG' && s.msg.command === ARM && s.msg.param2 === 21196)).toHaveLength(3) // retries go on
    rx('COMMAND_ACK', ack400(E.MAV_RESULT.ACCEPTED)) // the kill's own ACK
    await flush()
    expect(st).toEqual({ done: true })
    expect(terms()).toBe(0)
    v.dispose()
  })

  it('no pending arm: ACCEPTED → done at once, no termination', async () => {
    const { v, rx, st, kill, terms } = setup(armed, false)
    await kill()
    rx('COMMAND_ACK', ack400(E.MAV_RESULT.ACCEPTED))
    await flush()
    expect(st).toEqual({ done: true })
    await vi.advanceTimersByTimeAsync(10_000)
    expect(terms()).toBe(0)
    v.dispose()
  })

  it('no pending arm, dead link: falls back to flight termination as before', async () => {
    const { v, st, kill, terms } = setup(armed, false)
    await kill()
    await vi.advanceTimersByTimeAsync(5999)
    expect(terms()).toBe(0)
    await vi.advanceTimersByTimeAsync(1)
    expect(terms()).toBe(1)
    await vi.advanceTimersByTimeAsync(4000)
    expect(terms()).toBe(4)
    expect(st.err?.message).toMatch(/Flight termination rejected: NO RESPONSE/)
    v.dispose()
  })
})

describe('CommandBus', () => {
  const policy = (confirm: BusPolicy['confirm']): BusPolicy => ({ confirm, aiAllowed: () => true, aiEnabled: () => true, role: () => 'pilot', confirmUserRisky: () => true })
  const vehicle = (s: { connected: boolean; armed: boolean }) => ({ state: s }) as unknown as Vehicle
  const def = (over: Partial<CommandDef>): CommandDef => ({ id: 'x', title: 'X', description: '', category: 'control', risk: 'normal', needsVehicle: true, run: vi.fn(async () => 'ran'), ...over })

  it('re-checks availability after the confirmation dialog', async () => {
    const st = { connected: true, armed: false }
    const bus = new CommandBus({ active: vehicle(st) } as unknown as Gcs, policy(async () => { st.armed = true; return true }))
    const d = def({ id: 'reboot', title: 'Reboot', risk: 'risky', disarmedOnly: true })
    bus.register(d)
    await expect(bus.run('reboot')).rejects.toThrow('Not allowed while armed')
    expect(d.run).not.toHaveBeenCalled()
  })

  it('allows emergency commands while the heartbeat is stale, blocks the rest', async () => {
    const bus = new CommandBus({ active: vehicle({ connected: false, armed: true }) } as unknown as Gcs, policy(async () => true))
    bus.register(def({ id: 'land' }))
    bus.register(def({ id: 'kill', risk: 'critical', emergency: true }))
    expect(bus.availability('land')).toBe('Vehicle link lost')
    expect(bus.availability('kill')).toBe(true)
    expect(await bus.run('kill')).toBe('ran')
    const none = new CommandBus({ active: null } as unknown as Gcs, policy(async () => true))
    none.register(def({ id: 'kill', emergency: true }))
    expect(none.availability('kill')).toBe('No vehicle connected')
  })
})
