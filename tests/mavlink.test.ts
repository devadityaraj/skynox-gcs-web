import { describe, it, expect } from 'vitest'
import { MavEncoder, MavParser, Signer, registry, tlogRecord, parseTlog, type MavPacket } from '../src/core/mavlink'
import { sha256 } from '../src/core/mavlink/sha256'
import { compileDialect } from '../src/core/mavlink/dialect'

const hex = (u: Uint8Array) => [...u].map((b) => b.toString(16).padStart(2, '0')).join('')

describe('MAVLink dialect', () => {
  it('computes official CRC_EXTRA values', () => {
    const crc = (n: string) => registry.byName.get(n)!.crcExtra
    expect(crc('HEARTBEAT')).toBe(50)
    expect(crc('SYS_STATUS')).toBe(124)
    expect(crc('ATTITUDE')).toBe(39)
    expect(crc('GLOBAL_POSITION_INT')).toBe(104)
    expect(crc('PARAM_VALUE')).toBe(220)
    expect(crc('MISSION_ITEM_INT')).toBe(38)
    expect(crc('COMMAND_LONG')).toBe(152)
    expect(crc('COMMAND_ACK')).toBe(143)
    expect(crc('STATUSTEXT')).toBe(83)
    expect(crc('RC_CHANNELS')).toBe(118)
  })
  it('orders fields by size with extensions last', () => {
    const d = registry.byName.get('COMMAND_ACK')!
    expect(d.fields.map((f) => f.name).slice(0, 2)).toEqual(['command', 'result'])
    expect(d.minLength).toBe(3)
    expect(d.fields.filter((f) => f.ext).length).toBeGreaterThan(0)
  })
  it('compiles a custom dialect at runtime', () => {
    const d = compileDialect('x.xml', `<mavlink><messages><message id="60000" name="SKY_TEST"><field type="uint8_t" name="a">a</field><field type="float" name="b">b</field><extensions/><field type="char[4]" name="c">c</field></message></messages></mavlink>`)
    expect(d.messages[0].fields.map((f) => f.name)).toEqual(['b', 'a', 'c'])
  })
})

describe('MAVLink framing', () => {
  it('round-trips v2 with truncation', () => {
    const enc = new MavEncoder(1, 1)
    const frame = enc.encode('HEARTBEAT', { type: 2, autopilot: 3, base_mode: 81, custom_mode: 0, system_status: 3, mavlink_version: 3 })
    const got: MavPacket[] = []
    new MavParser((p) => got.push(p)).push(frame)
    expect(got).toHaveLength(1)
    expect(got[0].name).toBe('HEARTBEAT')
    expect(got[0].msg).toMatchObject({ type: 2, autopilot: 3, base_mode: 81, system_status: 3 })
  })
  it('round-trips v1 and handles split chunks + garbage', () => {
    const enc = new MavEncoder(7, 9, 1)
    const f = enc.encode('ATTITUDE', { time_boot_ms: 1234, roll: 0.1, pitch: -0.2, yaw: 3, rollspeed: 0, pitchspeed: 0, yawspeed: 0 })
    const stream = new Uint8Array([1, 2, 3, ...f, 0xfe, ...f])
    const got: MavPacket[] = []
    const p = new MavParser((x) => got.push(x))
    for (const b of stream) p.push(new Uint8Array([b]))
    expect(got).toHaveLength(2)
    expect(got[0].version).toBe(1)
    expect(got[0].msg.roll).toBeCloseTo(0.1)
    expect(got[1].msg.time_boot_ms).toBe(1234)
  })
  it('decodes strings and arrays', () => {
    const enc = new MavEncoder()
    const f = enc.encode('PARAM_SET', { target_system: 1, target_component: 1, param_id: 'ATC_RAT_RLL_P', param_value: 0.135, param_type: 9 })
    const got: MavPacket[] = []
    new MavParser((x) => got.push(x)).push(f)
    expect(got[0].msg.param_id).toBe('ATC_RAT_RLL_P')
    expect(got[0].msg.param_value).toBeCloseTo(0.135)
    const r = enc.encode('RC_CHANNELS_OVERRIDE', { target_system: 1, target_component: 1, chan1_raw: 1500, chan2_raw: 1600 })
    const got2: MavPacket[] = []
    new MavParser((x) => got2.push(x)).push(r)
    expect(got2[0].msg.chan2_raw).toBe(1600)
  })
  it('detects CRC errors and packet loss', () => {
    const enc = new MavEncoder(1, 1)
    const a = enc.encode('HEARTBEAT', { type: 1 })
    enc.encode('HEARTBEAT', { type: 1 }) // dropped (seq 1)
    const c = enc.encode('HEARTBEAT', { type: 1 })
    const bad = a.slice(); bad[bad.length - 1] ^= 0xff
    const p = new MavParser(() => {})
    p.push(bad); p.push(a); p.push(c)
    expect(p.stats.crcErrors).toBeGreaterThan(0)
    expect(p.stats.packets).toBe(2)
    expect(p.stats.lost).toBe(1)
  })
  it('signs and verifies MAVLink 2 packets', () => {
    const key = sha256(new TextEncoder().encode('skynox-secret'))
    const enc = new MavEncoder(255, 190, 2, new Signer(key, 3))
    const f = enc.encode('COMMAND_LONG', { target_system: 1, target_component: 1, command: 400, param1: 1 })
    const ok: MavPacket[] = []
    const p = new MavParser((x) => ok.push(x))
    p.signer = new Signer(key); p.requireSigned = true
    p.push(f)
    expect(ok[0].signed).toBe(true)
    expect(ok[0].signatureValid).toBe(true)
    expect(ok[0].linkId).toBe(3)
    const p2 = new MavParser(() => {})
    p2.signer = new Signer(sha256(new Uint8Array([1]))); p2.requireSigned = true
    p2.push(f)
    expect(p2.stats.badSignature).toBe(1)
  })
  it('writes and reads tlog', () => {
    const enc = new MavEncoder(1, 1)
    const t0 = Date.now()
    const log = new Uint8Array([...tlogRecord(enc.encode('HEARTBEAT', { type: 2 }), t0), ...tlogRecord(enc.encode('VFR_HUD', { groundspeed: 5 }), t0 + 100)])
    const pk = parseTlog(log)
    expect(pk.map((p) => p.name)).toEqual(['HEARTBEAT', 'VFR_HUD'])
    expect(Math.round(pk[1].time - pk[0].time)).toBe(100)
  })
})

describe('sha256', () => {
  it('matches FIPS vectors', () => {
    expect(hex(sha256(new TextEncoder().encode('abc')))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    expect(hex(sha256(new Uint8Array(0)))).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
    expect(hex(sha256(new TextEncoder().encode('a'.repeat(1000))))).toBe('41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3')
  })
})
