import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { E } from '../src/core/mavlink'
import { Connection } from '../src/core/link/Connection'
import { toIntItem, type MissionItem } from '../src/core/vehicle/mission'
import { fakeVehicle, fakeTransport } from './helpers/fakeVehicle'

const OK = E.MAV_MISSION_RESULT.MAV_MISSION_ACCEPTED
const ERR = E.MAV_MISSION_RESULT.MAV_MISSION_ERROR
const wp = (lat: number): MissionItem => ({ command: 16, frame: 3, param1: 0, param2: 0, param3: 0, param4: 0, x: lat, y: 8, z: 20, autocontinue: 1 })

function setup() {
  const f = fakeVehicle()
  f.v.state.systemStatus = E.MAV_STATE.STANDBY
  const track = <T>(p: Promise<T>) => {
    const s: { done: boolean; err?: Error } = { done: false }
    p.then(() => { s.done = true }, (e) => { s.done = true; s.err = e })
    return s
  }
  return { ...f, track }
}

describe('Mission protocol', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('upload ignores foreign, misaddressed and stale ACKs', async () => {
    const { v, rx, sent, track } = setup()
    const st = track(v.mission.upload(0, [wp(47), wp(48)]))
    await vi.advanceTimersByTimeAsync(50)
    expect(sent.some((s) => s.name === 'MISSION_COUNT')).toBe(true)
    rx('MISSION_ACK', { type: OK, mission_type: 0, target_system: 255 }, 154) // camera component
    rx('MISSION_ACK', { type: OK, mission_type: 0, target_system: 42 }) // meant for another GCS
    rx('MISSION_ACK', { type: OK, mission_type: 0, target_system: 255 }) // stale: no item sent yet
    rx('MISSION_REQUEST_INT', { seq: 0, mission_type: 0, target_system: 42 }) // another GCS's transfer
    await vi.advanceTimersByTimeAsync(100)
    expect(st.done).toBe(false)
    expect(sent.filter((s) => s.name === 'MISSION_ITEM_INT')).toHaveLength(0)
    rx('MISSION_REQUEST_INT', { seq: 0, mission_type: 0, target_system: 255 })
    rx('MISSION_REQUEST_INT', { seq: 1, mission_type: 0, target_system: 255 })
    rx('MISSION_ACK', { type: OK, mission_type: 0, target_system: 255 })
    await vi.advanceTimersByTimeAsync(50)
    expect(st).toEqual({ done: true })
    expect(sent.filter((s) => s.name === 'MISSION_ITEM_INT').map((s) => s.msg.seq)).toEqual([0, 1])
    expect(v.state.mission.total).toBe(2)
    expect(v.mission.busy).toBe(false)
    v.dispose()
  })

  it('upload still fails on an error ACK mid-transfer', async () => {
    const { v, rx, track } = setup()
    const st = track(v.mission.upload(0, [wp(47), wp(48)]))
    await vi.advanceTimersByTimeAsync(50)
    rx('MISSION_REQUEST_INT', { seq: 0, mission_type: 0 })
    rx('MISSION_ACK', { type: ERR, mission_type: 0 })
    await vi.advanceTimersByTimeAsync(50)
    expect(st.err?.message).toMatch(/rejected plan: ERROR/)
    v.dispose()
  })

  it('clear is guarded against concurrent transfers and fails on a rejection', async () => {
    const { v, rx, track } = setup()
    const st = track(v.mission.clear(0))
    await expect(v.mission.clear(0)).rejects.toThrow('Another mission transfer')
    await expect(v.mission.download(0)).rejects.toThrow('Another mission transfer')
    rx('MISSION_ACK', { type: OK, mission_type: 0 }, 154) // not from the autopilot
    rx('MISSION_ACK', { type: ERR, mission_type: 0 })
    await vi.advanceTimersByTimeAsync(0)
    expect(st.err?.message).toMatch(/rejected clear: ERROR/)
    expect(v.mission.busy).toBe(false)
    const ok = track(v.mission.clear(0))
    rx('MISSION_ACK', { type: OK, mission_type: 0, target_system: 255 })
    await vi.advanceTimersByTimeAsync(0)
    expect(ok).toEqual({ done: true })
    v.dispose()
  })

  it('verify accepts anything back for a NaN ("unchanged") param1 but still catches a changed one', async () => {
    const gcs = { sysid: 255, compid: 190 }
    const verify = async (sent: MissionItem, echoed: MissionItem) => {
      const { v, rx } = setup()
      const p = v.mission.uploadAndVerify(0, [wp(47), sent])
      await vi.advanceTimersByTimeAsync(50)
      rx('MISSION_REQUEST_INT', { seq: 0, mission_type: 0, target_system: 255 })
      rx('MISSION_REQUEST_INT', { seq: 1, mission_type: 0, target_system: 255 })
      rx('MISSION_ACK', { type: OK, mission_type: 0, target_system: 255 })
      await vi.advanceTimersByTimeAsync(50)
      rx('MISSION_COUNT', { count: 2, mission_type: 0, target_system: 255 })
      for (const [seq, it] of [wp(47), echoed].entries()) { await vi.advanceTimersByTimeAsync(50); rx('MISSION_ITEM_INT', toIntItem(it, seq, 0, gcs)) }
      await vi.advanceTimersByTimeAsync(50)
      const r = await p
      v.dispose()
      return r
    }
    const nan = { ...wp(48), param1: NaN }
    expect(await verify(nan, nan)).toEqual({ ok: true, mismatches: [] })
    expect(await verify(nan, wp(48))).toEqual({ ok: true, mismatches: [] }) // vehicle stored 0
    expect(await verify({ ...wp(48), param1: 2 }, wp(48))).toEqual({ ok: false, mismatches: [1] })
  })

  it('verify ignores x/y/z that ArduPilot drops from position-less commands, but not real positions or PX4', async () => {
    const gcs = { sysid: 255, compid: 190 }
    const item = (command: number, z: number, frame = 2, x = 0, y = 0): MissionItem => ({ command, frame, param1: 0, param2: 0, param3: 0, param4: 0, x, y, z, autocontinue: 1 })
    const stored = (it: MissionItem): MissionItem => ({ ...it, frame: 0, x: 0, y: 0, z: 0 }) // how AP_Mission returns them
    const verify = async (firmware: 'ardupilot' | 'px4', sent: MissionItem[], echoed: MissionItem[]) => {
      const { v, rx } = setup()
      v.state.firmware = firmware
      const p = v.mission.uploadAndVerify(0, sent)
      await vi.advanceTimersByTimeAsync(50)
      for (let seq = 0; seq < sent.length; seq++) rx('MISSION_REQUEST_INT', { seq, mission_type: 0, target_system: 255 })
      rx('MISSION_ACK', { type: OK, mission_type: 0, target_system: 255 })
      await vi.advanceTimersByTimeAsync(50)
      rx('MISSION_COUNT', { count: echoed.length, mission_type: 0, target_system: 255 })
      for (const [seq, it] of echoed.entries()) { await vi.advanceTimersByTimeAsync(50); rx('MISSION_ITEM_INT', toIntItem(it, seq, 0, gcs)) }
      await vi.advanceTimersByTimeAsync(50)
      const r = await p
      v.dispose()
      return r
    }
    const home = wp(47), rtl = item(20, 60), speed = { ...item(178, 60), param1: 1, x: 5 }, delay = item(93, 30), cond = item(112, 40), servo = item(183, 10)
    const sent = [home, wp(48), speed, delay, cond, servo, rtl]
    expect(await verify('ardupilot', sent, [home, wp(48), ...[speed, delay, cond, servo, rtl].map(stored)])).toEqual({ ok: true, mismatches: [] })
    expect(await verify('ardupilot', [home, wp(48), rtl], [home, { ...wp(48), z: 25 }, stored(rtl)])).toEqual({ ok: false, mismatches: [1] }) // real waypoint altitude still checked
    expect(await verify('ardupilot', [home, rtl], [home, { ...stored(rtl), command: 21 }])).toEqual({ ok: false, mismatches: [1] }) // command still checked
    expect(await verify('ardupilot', [home, speed], [home, { ...stored(speed), param1: 2 }])).toEqual({ ok: false, mismatches: [1] }) // param1 still checked
    const roi = item(195, 50, 3, 47.1, 8.1) // DO_SET_ROI_LOCATION carries a position
    expect(await verify('ardupilot', [home, roi], [home, stored(roi)])).toEqual({ ok: false, mismatches: [1] })
    const goAround = item(191, 50, 3, 47.1, 8.1) // DO_GO_AROUND: ArduPilot stores it with a location
    expect(await verify('ardupilot', [home, goAround], [home, stored(goAround)])).toEqual({ ok: false, mismatches: [1] })
    expect(await verify('px4', [home, rtl], [home, stored(rtl)])).toEqual({ ok: false, mismatches: [1] }) // PX4 stays strict
  })

  describe('redundant links', () => {
    const lteOf = (sent: { name: string; msg: Record<string, any> }[]) => {
      const lte = new Connection({ type: 'tcp', host: 'lte', port: 2 }, fakeTransport())
      lte.send = ((name: string, msg: Record<string, any>) => { sent.push({ name, msg: { ...msg, via: 'lte' } }) }) as Connection['send']
      return lte
    }

    it('upload answers each request once, ignores the other link and follows a failover', async () => {
      const { v, rx, sent, track } = setup()
      const lte = lteOf(sent)
      const st = track(v.mission.upload(0, [wp(47), wp(48), wp(49)]))
      await vi.advanceTimersByTimeAsync(50)
      const req = (seq: number, link?: Connection) => rx('MISSION_REQUEST_INT', { seq, mission_type: 0, target_system: 255 }, 1, link)
      req(0); req(0, lte) // the same request on both links
      rx('MISSION_ACK', { type: ERR, mission_type: 0 }, 1, lte) // a lagging ACK of an earlier transfer
      req(1)
      v.conn = lte // failover mid-transfer: sends and replies move to LTE
      req(1, lte); req(2); req(2, lte)
      rx('MISSION_ACK', { type: OK, mission_type: 0 }, 1, lte)
      await vi.advanceTimersByTimeAsync(50)
      expect(st).toEqual({ done: true })
      expect(sent.filter((s) => s.name === 'MISSION_ITEM_INT').map((s) => `${s.msg.seq}${s.msg.via ?? ''}`)).toEqual(['0', '1', '1lte', '2lte'])
      v.dispose()
    })

    it("download ignores the other link's replies", async () => {
      const { v, rx, sent, track } = setup()
      const lte = lteOf(sent)
      let items: MissionItem[] = []
      const st = track(v.mission.download(0).then((x) => { items = x }))
      await vi.advanceTimersByTimeAsync(50)
      const gcs = { sysid: 255, compid: 190 }
      rx('MISSION_COUNT', { count: 5, mission_type: 0, target_system: 255 }, 1, lte) // lagging reply to an older request
      rx('MISSION_COUNT', { count: 1, mission_type: 0, target_system: 255 })
      await vi.advanceTimersByTimeAsync(50)
      rx('MISSION_ITEM_INT', toIntItem(wp(9), 0, 0, gcs), 1, lte)
      rx('MISSION_ITEM_INT', toIntItem(wp(47), 0, 0, gcs))
      await vi.advanceTimersByTimeAsync(50)
      expect(st).toEqual({ done: true })
      expect(items.map((i) => i.x)).toEqual([47])
      v.dispose()
    })
  })
})
