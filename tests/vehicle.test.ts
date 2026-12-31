import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { Connection } from '../src/core/link/Connection'
import { E, type MavPacket } from '../src/core/mavlink'
import { Gcs } from '../src/core/Gcs'
import { fakeVehicle, fakeTransport, HB } from './helpers/fakeVehicle'
import { channelHasData } from '../src/core/vehicle/rcCal'

const GIMBAL = 154

describe('Vehicle', () => {
  beforeEach(() => { vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z') }) }) // fixed clock: nothing depends on real time
  afterEach(() => { vi.useRealTimers() })

  it('only lets the autopilot component update autopilot state', () => {
    const { v, rx } = fakeVehicle()
    const att = (roll: number) => ({ roll, pitch: 0, yaw: 0, rollspeed: 0, pitchspeed: 0, yawspeed: 0, time_boot_ms: 1000 })
    const gps = (sats: number) => ({ fix_type: 3, satellites_visible: sats, eph: 100, epv: 100, lat: 0, lon: 0, alt: 0, vel: 0, cog: 0 })
    rx('ATTITUDE', att(0.1))
    rx('ATTITUDE', att(0.9), GIMBAL)
    rx('VFR_HUD', { airspeed: 1, groundspeed: 1, heading: 10, throttle: 0, alt: 5, climb: 0 })
    rx('VFR_HUD', { airspeed: 9, groundspeed: 9, heading: 90, throttle: 0, alt: 50, climb: 0 }, GIMBAL)
    rx('GPS_RAW_INT', gps(12))
    rx('GPS_RAW_INT', gps(3), GIMBAL)
    rx('HOME_POSITION', { latitude: 1e7, longitude: 2e7, altitude: 0 }, GIMBAL)
    rx('BATTERY_STATUS', { id: 1, voltages: [4000, 4000], current_battery: 100, battery_remaining: 50, current_consumed: 0, energy_consumed: 0, temperature: 2500, type: 0, battery_function: 0 }, GIMBAL)
    expect(v.state.att.roll).toBe(0.1)
    expect(v.state.vfr.heading).toBe(10)
    expect(v.state.gps.sats).toBe(12)
    expect(v.state.home).toBeNull()
    expect(v.state.battery.find((b) => b.id === 1)).toBeUndefined()
    // peripheral messages still apply from any component
    rx('MOUNT_STATUS', { pointing_a: -4500, pointing_b: 0, pointing_c: 0 }, GIMBAL)
    expect(v.state.gimbal?.pitch).toBe(-45)
    v.dispose()
  })

  it('keeps message stats per component without breaking plain-name readers', () => {
    const { v, rx } = fakeVehicle()
    const att = { roll: 0, pitch: 0, yaw: 0, rollspeed: 0, pitchspeed: 0, yawspeed: 0, time_boot_ms: 1000 }
    rx('ATTITUDE', att, GIMBAL) // gimbal first: it owns the plain name until the autopilot shows up
    expect(v.messages.get('ATTITUDE')?.compid).toBe(GIMBAL)
    rx('ATTITUDE', att)
    rx('ATTITUDE', att, GIMBAL)
    expect(v.messages.get('ATTITUDE')).toMatchObject({ compid: 1, count: 1 })
    expect(v.messages.get(`ATTITUDE:${GIMBAL}`)).toMatchObject({ compid: GIMBAL, count: 2 })
    rx('MOUNT_STATUS', { pointing_a: 0, pointing_b: 0, pointing_c: 0 }, GIMBAL) // only sender keeps the plain name
    expect(v.messages.get('MOUNT_STATUS')?.compid).toBe(GIMBAL)
    v.dispose()
  })

  it('only treats real pre-arm / arm-check texts as pre-arm failures', () => {
    const { v, rx } = fakeVehicle()
    const say = (text: string) => rx('STATUSTEXT', { severity: 4, text, id: 0, chunk_seq: 0 })
    say('Arming motors')
    say('Armed')
    expect(v.state.prearm.messages).toEqual([])
    say('PreArm: Compass not calibrated')
    say('Arm: Throttle too high')
    expect(v.state.prearm.messages).toEqual(['Arm: Throttle too high', 'Compass not calibrated'])
    expect(v.state.prearm.ok).toBe(false)
    v.dispose()
  })

  it('re-runs init (streams, version, home) after the autopilot reboots', () => {
    const { v, rx, count } = fakeVehicle()
    const att = (t: number) => ({ roll: 0, pitch: 0, yaw: 0, rollspeed: 0, pitchspeed: 0, yawspeed: 0, time_boot_ms: t })
    rx('HEARTBEAT', HB)
    const once = count('REQUEST_DATA_STREAM')
    expect(once).toBeGreaterThan(0)
    rx('ATTITUDE', att(600_000))
    rx('ATTITUDE', att(599_950)) // small reorder is not a reboot
    rx('HEARTBEAT', HB)
    expect(count('REQUEST_DATA_STREAM')).toBe(once)
    rx('ATTITUDE', att(800)) // boot clock restarted
    rx('HEARTBEAT', HB)
    expect(count('REQUEST_DATA_STREAM')).toBe(2 * once)
    rx('HEARTBEAT', HB)
    expect(count('REQUEST_DATA_STREAM')).toBe(2 * once)
    v.dispose()
  })

  it('does not re-init when position and attitude are stamped from different time bases', () => {
    const { v, rx, count } = fakeVehicle()
    rx('HEARTBEAT', HB)
    const once = count('REQUEST_DATA_STREAM')
    for (let k = 0; k < 300; k++) { // 30 s at 10 Hz
      vi.advanceTimersByTime(100)
      rx('ATTITUDE', { roll: 0, pitch: 0, yaw: 0, rollspeed: 0, pitchspeed: 0, yawspeed: 0, time_boot_ms: 100_000 + k * 100 })
      rx('GLOBAL_POSITION_INT', { lat: 1e7 + k, lon: 1e7, alt: 0, relative_alt: 0, vx: 0, vy: 0, vz: 0, hdg: 65535, time_boot_ms: 5_000 + k * 100 })
      if (k % 10 === 0) rx('HEARTBEAT', HB)
    }
    expect(count('REQUEST_DATA_STREAM')).toBe(once)
    expect(v.state.pos.lat).toBeCloseTo(1 + 299 * 1e-7, 9)
    v.dispose()
  })

  it('does not mistake a lagging redundant link for a reboot', () => {
    const { v, rx, count } = fakeVehicle()
    const lte = new Connection({ type: 'tcp', host: 'lte', port: 2 }, fakeTransport())
    const att = (t: number) => ({ roll: 0, pitch: 0, yaw: 0, rollspeed: 0, pitchspeed: 0, yawspeed: 0, time_boot_ms: t })
    rx('HEARTBEAT', HB)
    const once = count('REQUEST_DATA_STREAM')
    for (let t = 600_000; t < 610_000; t += 100) { // LTE runs 3 s behind the radio
      rx('ATTITUDE', att(t))
      rx('ATTITUDE', att(t - 3000), 1, lte)
      rx('HEARTBEAT', HB)
    }
    expect(count('REQUEST_DATA_STREAM')).toBe(once)
    rx('ATTITUDE', att(500), 1, lte) // real reboot seen on one link
    rx('HEARTBEAT', HB)
    rx('ATTITUDE', att(600)) // the other link catching up must not re-init a second time
    rx('HEARTBEAT', HB)
    expect(count('REQUEST_DATA_STREAM')).toBe(2 * once)
    v.dispose()
  })

  it('RC_CHANNELS keeps only the channels the link delivers: no 0 / UINT16_MAX placeholders', () => {
    const { v, rx } = fakeVehicle()
    const rc = (count: number, fill: (i: number) => number) => {
      const m: Record<string, number> = { chancount: count, rssi: 200, time_boot_ms: 0 }
      for (let i = 1; i <= 18; i++) m[`chan${i}_raw`] = fill(i)
      rx('RC_CHANNELS', m)
      return v.state.rc.channels
    }
    expect(rc(6, (i) => (i <= 6 ? 1500 + i : i <= 8 ? 0 : 65535))).toEqual([1501, 1502, 1503, 1504, 1505, 1506])
    expect(v.state.rc.count).toBe(6)
    expect(v.state.rc.channels[6]).toBeUndefined() // CH7: not delivered
    expect(channelHasData(v.state, 6)).toBe(true)
    expect(channelHasData(v.state, 7)).toBe(false)
    expect(rc(18, () => 1500)).toHaveLength(18)
    expect(channelHasData(v.state, 18)).toBe(true)
    expect(channelHasData(v.state, 19)).toBe(false) // beyond what MAVLink can carry
    expect(rc(0, () => 0)).toEqual([]) // no receiver
    expect(rc(16, (i) => (i <= 12 ? 1500 : 65535))).toHaveLength(12) // "unused" marker ends the delivered run
  })

  it('setMessageRate pins a rate, stops a message, or hands it back to the autopilot default', async () => {
    const { v } = fakeVehicle()
    const send = vi.spyOn(v.cmd, 'send').mockResolvedValue({ ok: true } as any)
    await v.setMessageRate(65, 10)
    await v.setMessageRate(65, 0)
    await v.setMessageRate(65, 'default')
    expect(send.mock.calls).toEqual([[E.MAV_CMD.SET_MESSAGE_INTERVAL, [65, 1e5]], [E.MAV_CMD.SET_MESSAGE_INTERVAL, [65, -1]], [E.MAV_CMD.SET_MESSAGE_INTERVAL, [65, 0]]])
  })

  it('stores HIGHRES_IMU in the same units as SCALED_IMU (mG, mrad/s, mgauss)', () => {
    const { v, rx } = fakeVehicle()
    rx('HIGHRES_IMU', { xacc: 0, yacc: 0, zacc: -9.80665, xgyro: 0.5, ygyro: 0, zgyro: 0, xmag: 0.25, ymag: 0, zmag: 0, temperature: 40 })
    expect(v.state.imu.zacc).toBeCloseTo(-1000, 6)
    expect(v.state.imu.xgyro).toBeCloseTo(500, 6)
    expect(v.state.imu.xmag).toBeCloseTo(250, 6)
    expect(v.state.imu.temp).toBe(40)
    rx('SCALED_IMU', { xacc: 0, yacc: 0, zacc: -1000, xgyro: 500, ygyro: 0, zgyro: 0, xmag: 250, ymag: 0, zmag: 0, temperature: 4000 })
    expect(v.state.imu).toMatchObject({ zacc: -1000, xgyro: 500, xmag: 250, temp: 40 })
    v.dispose()
  })

  it('expires ADS-B traffic by age even when the feed stops', async () => {
    const { v, rx } = fakeVehicle()
    rx('ADSB_VEHICLE', { ICAO_address: 0xabc123, callsign: 'TEST1', lat: 0, lon: 0, altitude: 0, heading: 0, hor_velocity: 0, ver_velocity: 0, emitter_type: 0, squawk: 0 }, 156)
    expect(Object.keys(v.state.adsb)).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(29_000)
    expect(Object.keys(v.state.adsb)).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(3_000)
    expect(Object.keys(v.state.adsb)).toHaveLength(0)
    v.dispose()
  })
  describe('redundant links (LTE 3 s behind the radio)', () => {
    // vehicle state at second k: arms at 5, Loiter (5) from 8, flies north
    const hb = (k: number) => ({ ...HB, base_mode: k >= 5 ? E.MAV_MODE_FLAG.SAFETY_ARMED : 0, custom_mode: k >= 8 ? 5 : 0 })
    const pos = (k: number) => ({ lat: 1e7 + k * 100, lon: 1e7, alt: 0, relative_alt: 0, vx: 0, vy: 0, vz: 0, hdg: 65535, time_boot_ms: k * 1000 })
    const setup = () => {
      const f = fakeVehicle()
      const lte = new Connection({ type: 'tcp', host: 'lte', port: 2 }, fakeTransport())
      f.conn.state = 'connected'; lte.state = 'connected'
      f.rx('HEARTBEAT', hb(0)) // Gcs creates the vehicle on its first heartbeat
      const events: string[] = [], lats: number[] = []
      f.v.on('armed', (a) => events.push(`armed:${a}`))
      f.v.on('mode', (m) => events.push(`mode:${m.to}`))
      f.v.on('linkLost', () => events.push('linkLost'))
      const tick = (k: number, radio: boolean) => {
        vi.advanceTimersByTime(1000)
        if (radio) { f.rx('HEARTBEAT', hb(k)); f.rx('GLOBAL_POSITION_INT', pos(k)) }
        if (k >= 3) { f.rx('HEARTBEAT', hb(k - 3), 1, lte); f.rx('GLOBAL_POSITION_INT', pos(k - 3), 1, lte) }
        lats.push(f.v.state.pos.lat)
      }
      return { ...f, lte, events, lats, tick }
    }
    const ascending = (xs: number[]) => xs.every((x, i) => i === 0 || x >= xs[i - 1])

    it('never rolls armed, mode or position back to the lagging link', () => {
      const { v, events, lats, tick } = setup()
      for (let k = 0; k < 16; k++) tick(k, true)
      expect(events.filter((e) => e.startsWith('armed'))).toEqual(['armed:true'])
      expect(events.filter((e) => e.startsWith('mode'))).toHaveLength(1)
      expect(v.state.customMode).toBe(5)
      expect(ascending(lats)).toBe(true)
      expect(v.state.pos.lat).toBeCloseTo(1 + 15 * 1e-5, 9)
      v.dispose()
    })

    it('fails over to the other link once the primary goes quiet, without a link-lost alarm', () => {
      const { v, conn, lte, events, lats, tick } = setup()
      for (let k = 0; k < 10; k++) tick(k, true) // radio's last heartbeat at k = 9
      const k9 = v.state.lastHeartbeat
      for (let k = 10; k < 15; k++) tick(k, false) // radio silent up to 5 s: state holds, LTE keeps the vehicle alive
      expect(v.conn).toBe(conn)
      expect(v.state.lastHeartbeat).toBe(k9)
      tick(15, false) // over 5 s: LTE takes over (state and sending)
      expect(v.conn).toBe(lte)
      expect(v.state.linkId).toBe(lte.id)
      expect(v.state.lastHeartbeat).toBeGreaterThan(k9)
      expect(v.state.pos.lat).toBeCloseTo(1 + 12 * 1e-5, 9)
      for (let k = 16; k < 20; k++) tick(k, false)
      expect(v.state.pos.lat).toBeCloseTo(1 + 16 * 1e-5, 9)
      expect(v.state).toMatchObject({ connected: true, armed: true, customMode: 5 })
      expect(events).not.toContain('linkLost')
      expect(ascending(lats)).toBe(true)
      v.dispose()
    })

    const att = (k: number) => ({ roll: k, pitch: 0, yaw: 0, rollspeed: 0, pitchspeed: 0, yawspeed: 0, time_boot_ms: k * 1000 })
    const gps = (k: number) => ({ time_usec: k * 1e6, fix_type: 3, satellites_visible: 10 + k, eph: 100, epv: 100, lat: 0, lon: 0, alt: 0, vel: 0, cog: 0 })

    it('takes timestamped telemetry from the other link while the primary heartbeats but its streams stalled', () => {
      const { v, conn, rx, lte } = setup()
      for (let k = 1; k <= 12; k++) {
        vi.advanceTimersByTime(1000)
        rx('HEARTBEAT', hb(k))
        if (k <= 5) { rx('ATTITUDE', att(k)); rx('GLOBAL_POSITION_INT', pos(k)) } // radio streams stop after 5 s
        if (k >= 3) { rx('ATTITUDE', att(k - 3), 1, lte); rx('GLOBAL_POSITION_INT', pos(k - 3), 1, lte) }
      }
      expect(v.conn).toBe(conn)
      expect(v.state.att.roll).toBe(9)
      expect(v.state.pos.lat).toBeCloseTo(1 + 9 * 1e-5, 9)
      v.dispose()
    })

    it('takes the freshest timestamped sample even when the lagging link is the primary', () => {
      const { v, conn, rx, lte } = setup() // here `conn` (primary, heartbeating) lags 3 s behind `lte`
      const rolls: number[] = [], sats: number[] = []
      for (let k = 3; k <= 10; k++) {
        vi.advanceTimersByTime(1000)
        rx('ATTITUDE', att(k), 1, lte); rx('GPS_RAW_INT', gps(k), 1, lte)
        rx('HEARTBEAT', hb(k - 3)); rx('ATTITUDE', att(k - 3)); rx('GPS_RAW_INT', gps(k - 3))
        rolls.push(v.state.att.roll); sats.push(v.state.gps.sats)
      }
      expect(v.conn).toBe(conn)
      expect(rolls).toEqual([3, 4, 5, 6, 7, 8, 9, 10])
      expect(sats).toEqual([13, 14, 15, 16, 17, 18, 19, 20])
      v.dispose()
    })

    it("accepts a rebooted clock but not the lagging link's pre-reboot samples", () => {
      const { v, rx, lte } = setup()
      for (let k = 600; k <= 605; k++) { vi.advanceTimersByTime(1000); rx('ATTITUDE', att(k)); rx('ATTITUDE', att(k - 3), 1, lte) }
      expect(v.state.att.roll).toBe(605)
      rx('ATTITUDE', att(0.5)) // the radio sees the reboot first: clock jumped back > 10 s
      expect(v.state.att.roll).toBe(0.5)
      rx('ATTITUDE', att(603), 1, lte) // LTE still delivers the previous boot: newer clock, older data
      expect(v.state.att.roll).toBe(0.5)
      rx('GPS_RAW_INT', gps(0.5)); rx('GPS_RAW_INT', { ...gps(603), fix_type: 0 }, 1, lte) // GPS has no boot clock: judged by the link's
      expect(v.state.gps.fix).toBe(3)
      rx('ATTITUDE', att(1.5))
      rx('ATTITUDE', att(604), 1, lte)
      rx('ATTITUDE', att(0.7), 1, lte) // LTE reaches the reboot, then lags like before
      expect(v.state.att.roll).toBe(1.5)
      rx('ATTITUDE', att(2), 1, lte)
      expect(v.state.att.roll).toBe(2)
      v.dispose()
    })

    it('takes untimestamped status from the primary, and from the other link once the primary stream stalls', () => {
      const { v, rx, lte } = setup()
      const vfr = (k: number) => ({ airspeed: k, groundspeed: k, heading: 0, throttle: 0, alt: k, climb: 0 })
      const cur: number[] = []
      for (let k = 1; k <= 14; k++) {
        vi.advanceTimersByTime(1000)
        rx('HEARTBEAT', hb(k))
        if (k <= 6) { rx('MISSION_CURRENT', { seq: k }); rx('VFR_HUD', vfr(k)) } // radio status stream stops after 6 s
        if (k >= 3) { rx('MISSION_CURRENT', { seq: k - 3 }, 1, lte); rx('VFR_HUD', vfr(k - 3), 1, lte) }
        cur.push(v.state.mission.current)
      }
      expect(cur).toEqual([1, 2, 3, 4, 5, 6, 6, 6, 6, 6, 6, 9, 10, 11]) // LTE fills in once the radio was silent for 5 s
      expect(v.state.vfr.alt).toBe(11)
      v.dispose()
    })

    it('shows a STATUSTEXT once when both links deliver it, but keeps real repeats', () => {
      const { v, rx, lte } = setup()
      const texts: string[] = []
      v.on('statustext', (t) => texts.push(t.text))
      const say = (text: string, link?: typeof lte, id = 0, chunk_seq = 0) => rx('STATUSTEXT', { severity: 4, text, id, chunk_seq }, 1, link)
      say('Throttle high'); say('Throttle high') // a real repeat on the radio
      vi.advanceTimersByTime(3000)
      say('Throttle high', lte); say('Throttle high', lte); say('Throttle high', lte) // LTE's two copies, plus one the radio lost
      say('EKF ok', lte); say('EKF ok') // LTE first this time
      const head = 'A'.repeat(50) // chunked text, chunks interleaved across the links
      say(head, undefined, 7, 0); say(head, lte, 7, 0); say('tail', undefined, 7, 1); say('tail', lte, 7, 1)
      expect(texts).toEqual(['Throttle high', 'Throttle high', 'Throttle high', 'EKF ok', head + 'tail'])
      expect(v.state.statustext).toHaveLength(5)
      vi.advanceTimersByTime(6000)
      say('EKF ok', lte) // later: a new message
      expect(texts).toHaveLength(6)
      v.dispose()
    })

    it('switches back to the original link once it is fresher again', () => {
      const { v, conn, rx, lte, events } = setup()
      const step = (k: number, radio: boolean) => {
        vi.advanceTimersByTime(1000)
        if (radio) { rx('HEARTBEAT', hb(k)); rx('ATTITUDE', att(k)) }
        rx('HEARTBEAT', hb(k - 3), 1, lte); rx('ATTITUDE', att(k - 3), 1, lte)
      }
      for (let k = 3; k < 10; k++) step(k, true)
      expect(v.conn).toBe(conn) // the fresher primary is kept
      for (let k = 10; k < 17; k++) step(k, false)
      expect(v.conn).toBe(lte)
      step(17, true)
      step(18, true) // the radio is back and its clock runs 3 s ahead of LTE's
      expect(v.conn).toBe(conn)
      expect(v.state.linkId).toBe(conn.id)
      expect(events.filter((e) => e.startsWith('armed'))).toEqual(['armed:true']) // no roll-back on either switch
      expect(events.filter((e) => e.startsWith('mode'))).toHaveLength(1)
      for (let k = 19; k < 25; k++) step(k, true)
      expect(v.conn).toBe(conn) // no flapping
      v.dispose()
    })

    it("keeps the primary while its ATTITUDE stalls but its heartbeats go on: the lagging link's clock doesn't count as fresher", () => {
      const { v, conn, rx, lte, events } = setup()
      for (let k = 1; k <= 20; k++) {
        vi.advanceTimersByTime(1000)
        rx('HEARTBEAT', hb(k)); if (k <= 3) rx('ATTITUDE', att(k)) // radio ATTITUDE stops after 3 s
        if (k >= 3) { rx('HEARTBEAT', hb(k - 3), 1, lte); rx('ATTITUDE', att(k - 3), 1, lte) }
      }
      expect(v.conn).toBe(conn)
      expect(events.filter((e) => e.startsWith('armed'))).toEqual(['armed:true'])
      expect(events.filter((e) => e.startsWith('mode'))).toHaveLength(1)
      expect(v.state.att.roll).toBe(17) // LTE still fills in timestamped telemetry
      v.dispose()
    })

    it("follows one link's own clock back (replay seek, early reboot) but not an equal stamp from the other link", () => {
      const { v, rx, lte } = setup()
      rx('ATTITUDE', att(100)); rx('ATTITUDE', att(95)) // tlog replay seeks back 5 s
      expect(v.state.att.roll).toBe(95)
      rx('GLOBAL_POSITION_INT', pos(8)); rx('GLOBAL_POSITION_INT', pos(0.5)) // rebooted at 8 s uptime
      expect(v.state.pos.lat).toBeCloseTo(1 + 0.5 * 1e-5, 9)
      rx('GPS_RAW_INT', gps(5)); rx('GPS_RAW_INT', { ...gps(5), fix_type: 0 }, 1, lte) // the lagging link's copy of the same sample
      expect(v.state.gps.fix).toBe(3)
      v.dispose()
    })

    it('takes GPS from the other link once the link owning the newest fix time stops delivering it, also time_usec 0', () => {
      const { v, rx, lte } = setup()
      const fix = (sats: number, t: number) => ({ ...gps(0), time_usec: t, satellites_visible: sats }) // time_usec = last fix time
      const noFix = { ...fix(0, 0), fix_type: 0 } // time_usec 0: before the first fix of this boot
      rx('GPS_RAW_INT', fix(12, 5e6)); rx('GPS_RAW_INT', noFix, 1, lte) // LTE's stale pre-fix sample
      expect(v.state.gps).toMatchObject({ fix: 3, sats: 12 })
      rx('GPS_RAW_INT', fix(12, 50e6)); rx('GPS_RAW_INT', fix(11, 50e6), 1, lte)
      expect(v.state.gps.sats).toBe(12)
      const sats: number[] = []
      for (let k = 1; k <= 7; k++) { vi.advanceTimersByTime(1000); rx('GPS_RAW_INT', fix(8, 49e6), 1, lte); sats.push(v.state.gps.sats) } // radio gone, no new fix
      expect(sats).toEqual([12, 12, 12, 12, 12, 8, 8])
      vi.advanceTimersByTime(6000) // LTE gone too
      rx('GPS_RAW_INT', noFix) // the radio is back after a reboot, no fix yet: nothing live holds it back
      expect(v.state.gps).toMatchObject({ fix: 0, sats: 0 })
      v.dispose()
    })

    it('lets a position-only link catch up with a reboot', () => {
      const { v, rx, lte } = setup()
      for (let k = 600; k <= 605; k++) { vi.advanceTimersByTime(1000); rx('ATTITUDE', att(k)); rx('GLOBAL_POSITION_INT', pos(k)); rx('GLOBAL_POSITION_INT', pos(k - 3), 1, lte) }
      rx('ATTITUDE', att(0.5)); rx('GLOBAL_POSITION_INT', pos(0.5)) // reboot seen on the radio, which then goes quiet
      rx('GLOBAL_POSITION_INT', pos(603), 1, lte) // previous boot: ignored
      expect(v.state.pos.lat).toBeCloseTo(1 + 0.5 * 1e-5, 9)
      rx('GLOBAL_POSITION_INT', pos(0.4), 1, lte) // LTE reaches the reboot
      rx('GLOBAL_POSITION_INT', pos(2), 1, lte)
      expect(v.state.pos.lat).toBeCloseTo(1 + 2 * 1e-5, 9)
      v.dispose()
    })

    it('forgets a link removed from the Gcs', async () => {
      const gcs = new Gcs(() => fakeTransport())
      const radio = await gcs.connect({ type: 'tcp', host: 'radio', port: 1 }), lte = await gcs.connect({ type: 'tcp', host: 'lte', port: 2 })
      const pkt = (name: string, msg: Record<string, any>) => ({ name, msg, sysid: 1, compid: 1, time: Date.now() }) as MavPacket
      radio.emit('packet', pkt('HEARTBEAT', HB))
      const v = gcs.vehicles.get(1)!
      radio.emit('packet', pkt('ATTITUDE', att(10)))
      lte.emit('packet', pkt('ATTITUDE', att(7)))
      expect(v.state.att.roll).toBe(10)
      lte.stats.lastRx = Date.now()
      await gcs.disconnect(radio)
      expect(v.conn).toBe(lte)
      lte.emit('packet', pkt('ATTITUDE', att(8))) // no longer held back by the removed link's newer sample
      expect(v.state.att.roll).toBe(8)
      await gcs.disconnectAll()
    })
  })
})
