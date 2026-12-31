// MSP v1/v2 parser and client tests. All simulated: a fake serial transport stands in for the flight controller; no hardware.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { encodeMsp, crc8DvbS2, MspParser, MspClient, CliTimeoutError, MSP, type MspFrame } from '../src/core/msp/msp'

/** A reply from the FC: same framing, direction '>' (or '!' for an error). */
const reply = (cmd: number, payload: number[] = [], v2 = cmd > 254, dir = 0x3e) => { const f = encodeMsp(cmd, Uint8Array.from(payload), v2); f[2] = dir; return f }
/** Betaflight v1 jumbo frame: size byte 255, cmd, 16-bit size, payload, XOR over everything from the size byte. */
const jumbo = (cmd: number, payload: Uint8Array) => {
  const f = [0x24, 0x4d, 0x3e, 0xff, cmd, payload.length & 0xff, payload.length >> 8, ...payload]
  return Uint8Array.from([...f, f.slice(3).reduce((a, x) => a ^ x, 0)])
}
const parse = (chunks: Uint8Array[]) => {
  const frames: MspFrame[] = [], other: number[] = []
  const p = new MspParser((f) => frames.push(f), (b) => other.push(...b))
  for (const c of chunks) p.push(c)
  return { frames, other }
}
/** Value of a promise that must already have settled: fails at once instead of hanging until the test timeout. */
const settled = async <T>(p: Promise<T>): Promise<T> => {
  let v: { r: T } | { e: unknown } | undefined
  p.then((r) => (v = { r }), (e) => (v = { e }))
  await vi.advanceTimersByTimeAsync(0)
  if (!v) throw new Error('promise still pending')
  if ('e' in v) throw v.e
  return v.r
}
const bytewise = (d: Uint8Array) => [...d].map((b) => Uint8Array.of(b))

describe('MSP parser (simulated byte streams)', () => {
  it('round-trips v1 and v2 frames', () => {
    const { frames } = parse([reply(MSP.ATTITUDE, [1, 2, 3, 4, 5, 6]), reply(0x1005, [9, 8], true)])
    expect(frames).toEqual([
      { cmd: MSP.ATTITUDE, payload: Uint8Array.of(1, 2, 3, 4, 5, 6), error: false, v2: false },
      { cmd: 0x1005, payload: Uint8Array.of(9, 8), error: false, v2: true },
    ])
    const v2 = encodeMsp(0x1005, Uint8Array.of(9, 8))
    expect(v2[8 + 2]).toBe(crc8DvbS2(v2, 3, 10))
  })
  it('reassembles frames split into single bytes', () => {
    const { frames } = parse([...bytewise(reply(MSP.RC, [1, 2])), ...bytewise(reply(0x2000, [7], true))])
    expect(frames.map((f) => [f.cmd, [...f.payload]])).toEqual([[MSP.RC, [1, 2]], [0x2000, [7]]])
  })
  it('resyncs after garbage and drops frames with a bad checksum', () => {
    const bad = reply(MSP.STATUS, [5]); bad[bad.length - 1] ^= 1
    const { frames, other } = parse([Uint8Array.of(0x41, 0x24, 0x51), bad, Uint8Array.of(0x42), reply(MSP.ANALOG, [3])])
    expect(frames.map((f) => f.cmd)).toEqual([MSP.ANALOG])
    expect(other).toContain(0x41)
    expect(other).toContain(0x42)
  })
  it('flags error frames (v1 and v2)', () => {
    const { frames } = parse([reply(MSP.BOARD_INFO, [], false, 0x21), reply(0x3000, [], true, 0x21)])
    expect(frames.map((f) => f.error)).toEqual([true, true])
  })
  it('reads v1 jumbo frames (length 255 + 16-bit length), split or whole', () => {
    const payload = Uint8Array.from({ length: 4103 }, (_, i) => i & 0xff)
    const f = jumbo(MSP.DATAFLASH_READ, payload)
    for (const chunks of [[f], [f.subarray(0, 5), f.subarray(5, 7), f.subarray(7, 3000), f.subarray(3000)]]) {
      const { frames } = parse([...chunks, reply(MSP.ATTITUDE, [1])])
      expect(frames).toHaveLength(2)
      expect(frames[0]).toMatchObject({ cmd: MSP.DATAFLASH_READ, v2: false })
      expect(frames[0].payload).toEqual(payload)
    }
    const bad = jumbo(MSP.DATAFLASH_READ, payload); bad[bad.length - 1] ^= 1
    expect(parse([bad, reply(MSP.ATTITUDE, [1])]).frames.map((x) => x.cmd)).toEqual([MSP.ATTITUDE])
  })
  it('treats a jumbo header on a request or with an absurd length as noise instead of waiting for it', () => {
    const req = Uint8Array.of(0x24, 0x4d, 0x3c, 0xff, MSP.DATAFLASH_READ, 0x10, 0x00)
    const huge = Uint8Array.of(0x24, 0x4d, 0x3e, 0xff, MSP.DATAFLASH_READ, 0x20, 0x4e) // 20000 bytes
    for (const noise of [req, huge]) expect(parse([noise, reply(MSP.ATTITUDE, [1])]).frames.map((x) => x.cmd)).toEqual([MSP.ATTITUDE])
  })
})

describe('MSP client (simulated FC)', () => {
  let writes: Uint8Array[], client: MspClient
  const fc = (d: Uint8Array) => client.t.onData!(d)
  const sent = () => writes.map((w) => (w[0] === 0x24 ? (w[1] === 0x4d ? w[4] : w[4] | (w[5] << 8)) : new TextDecoder().decode(w)))
  beforeEach(() => { vi.useFakeTimers(); writes = []; client = new MspClient({ write: (d) => writes.push(d) }) })
  afterEach(() => vi.useRealTimers())

  it('resolves a request with its payload; error frames reject', async () => {
    const p = client.request(MSP.ATTITUDE)
    fc(reply(MSP.ATTITUDE, [1, 2]))
    expect([...(await p)]).toEqual([1, 2])
    const e = client.request(MSP.BOARD_INFO)
    fc(reply(MSP.BOARD_INFO, [], false, 0x21))
    await expect(e).rejects.toThrow(/not supported/)
  })

  it('retries twice, then rejects with a timeout', async () => {
    const p = client.request(MSP.STATUS, undefined, 1000)
    const r = expect(p).rejects.toThrow(/MSP 101 timeout/)
    expect(writes).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1000); expect(writes).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(1000); expect(writes).toHaveLength(3)
    await vi.advanceTimersByTimeAsync(1000); await r
    expect(writes).toHaveLength(3)
  })

  it('a retry is answered', async () => {
    const p = client.request(MSP.RC)
    await vi.advanceTimersByTimeAsync(1000)
    fc(reply(MSP.RC, [4]))
    expect([...(await p)]).toEqual([4])
  })

  it('sends one request at a time, in order', async () => {
    const a = client.request(MSP.ATTITUDE), b = client.request(MSP.RC), c = client.request(MSP.ANALOG)
    expect(sent()).toEqual([MSP.ATTITUDE])
    fc(reply(MSP.ATTITUDE)); await a
    expect(sent()).toEqual([MSP.ATTITUDE, MSP.RC])
    fc(reply(MSP.ANALOG)) // unsolicited: ignored
    fc(reply(MSP.RC)); await b
    expect(sent()).toEqual([MSP.ATTITUDE, MSP.RC, MSP.ANALOG])
    fc(reply(MSP.ANALOG, [1])); expect([...(await c)]).toEqual([1])
  })

  it('drops the late replies to a request that already timed out (one per send, within one timeout)', async () => {
    const old = client.request(MSP.ATTITUDE)
    const r = expect(old).rejects.toThrow(/timeout/)
    await vi.advanceTimersByTimeAsync(3000); await r // sent 3 times
    const next = client.request(MSP.ATTITUDE)
    let done = false; next.then(() => (done = true))
    for (let i = 0; i < 3; i++) fc(reply(MSP.ATTITUDE, [0xee])) // late answers to the old request
    await vi.advanceTimersByTimeAsync(0)
    expect(done).toBe(false)
    fc(reply(MSP.ATTITUDE, [1]))
    expect([...(await settled(next))]).toEqual([1])
  })

  it('a shorter timeout does not shorten an earlier, longer drop window', async () => {
    const long = expect(client.request(MSP.ATTITUDE, undefined, 5000)).rejects.toThrow(/timeout/)
    await vi.advanceTimersByTimeAsync(15000); await long // window open for 5 s
    const short = expect(client.request(MSP.ATTITUDE, undefined, 100)).rejects.toThrow(/timeout/)
    await vi.advanceTimersByTimeAsync(300); await short
    await vi.advanceTimersByTimeAsync(700) // past the short window, inside the long one
    const next = client.request(MSP.ATTITUDE)
    fc(reply(MSP.ATTITUDE, [1]))
    await expect(settled(next)).rejects.toThrow(/still pending/)
  })

  it('stops dropping once the timeout window has passed', async () => {
    const r = expect(client.request(MSP.ATTITUDE)).rejects.toThrow(/timeout/)
    await vi.advanceTimersByTimeAsync(3000); await r
    const next = client.request(MSP.ATTITUDE)
    await vi.advanceTimersByTimeAsync(1000) // window over; next was resent
    fc(reply(MSP.ATTITUDE, [2]))
    expect([...(await settled(next))]).toEqual([2])
  })

  it('Stop all motors drops queued motor commands and is written at once', async () => {
    const poll = client.request(MSP.ATTITUDE) // in flight
    const queued = [client.setMotors([1300, 1300, 1300, 1300]), client.setMotors([1400, 1400, 1400, 1400])]
    const rej = queued.map((q) => expect(q).rejects.toThrow(/cancelled by Stop/))
    const stop = client.setMotors([1000, 1000, 1000, 1000])
    await Promise.all(rej)
    expect(sent()).toEqual([MSP.ATTITUDE, MSP.SET_MOTOR])
    expect(new DataView(writes[1].buffer, 5).getUint16(0, true)).toBe(1000)
    fc(reply(MSP.ATTITUDE, [1])); await settled(poll)
    fc(reply(MSP.SET_MOTOR)); await settled(stop)
    expect(sent()).toEqual([MSP.ATTITUDE, MSP.SET_MOTOR]) // nothing else was sent after the stop
  })

  it('Stop cancels an in-flight motor command and does not take its late ack as confirmation', async () => {
    const spin = client.setMotors([1500, 1500, 1500, 1500])
    const r = expect(spin).rejects.toThrow(/cancelled by Stop/)
    const stop = client.setMotors([])
    await r
    expect(writes).toHaveLength(2)
    let done = false; stop.then(() => (done = true))
    fc(reply(MSP.SET_MOTOR)) // ack of the cancelled 1500 command
    await vi.advanceTimersByTimeAsync(0)
    expect(done).toBe(false)
    fc(reply(MSP.SET_MOTOR)) // ack of the stop
    await settled(stop)
  })

  it('Stop owes one dropped reply per send of the cancelled command', async () => {
    const spin = client.setMotors([1500, 1500, 1500, 1500])
    const r = expect(spin).rejects.toThrow(/cancelled by Stop/)
    await vi.advanceTimersByTimeAsync(1000) // the 1500 command was resent
    const stop = client.setMotors([])
    await r
    expect(writes).toHaveLength(3)
    let done = false; stop.then(() => (done = true))
    fc(reply(MSP.SET_MOTOR)); fc(reply(MSP.SET_MOTOR)) // both acks belong to the cancelled command
    await vi.advanceTimersByTimeAsync(0)
    expect(done).toBe(false)
    fc(reply(MSP.SET_MOTOR))
    await settled(stop)
  })

  it('the stop frame is written before any queued request', async () => {
    const spin = client.setMotors([1500, 1500, 1500, 1500]), poll = client.request(MSP.ATTITUDE)
    spin.catch(() => {})
    const stop = client.setMotors([])
    expect(sent()).toEqual([MSP.SET_MOTOR, MSP.SET_MOTOR, MSP.ATTITUDE])
    expect(new DataView(writes[1].buffer, 5).getUint16(0, true)).toBe(1000)
    fc(reply(MSP.SET_MOTOR)); fc(reply(MSP.SET_MOTOR)); await settled(stop)
    fc(reply(MSP.ATTITUDE)); await settled(poll)
  })

  it('dataflash read rejects a reply for a different address', async () => {
    const block = (a: number, data: number[]) => reply(MSP.DATAFLASH_READ, [a & 0xff, (a >> 8) & 0xff, (a >> 16) & 0xff, a >>> 24, data.length, 0, 0, ...data])
    const ok = client.dataflashRead(0x1000, 3)
    fc(block(0x1000, [7, 8, 9]))
    expect(await settled(ok)).toEqual({ addr: 0x1000, data: Uint8Array.of(7, 8, 9) })
    const bad = client.dataflashRead(0x1000, 3)
    fc(block(0x2000, [1, 2, 3]))
    await expect(bad).rejects.toThrow('Dataflash reply for 0x2000, asked 0x1000')
  })

  describe('CLI', () => {
    const prompt = (s = '') => fc(new TextEncoder().encode(s + '\r\n# '))
    const enter = async () => { const p = client.enterCli(); prompt("\r\nEntering CLI Mode, type 'exit' to return, or 'help'\r\n"); await vi.advanceTimersByTimeAsync(30); return p }

    it('enters, runs a command and returns its output', async () => {
      expect(await enter()).toMatch(/Entering CLI Mode/)
      const p = client.cli('get motor_poles')
      fc(new TextEncoder().encode('get motor_poles\r\nmotor_poles = 14\r\nAllowed range: 4 - 255\r\n\r\n# '))
      await vi.advanceTimersByTimeAsync(30)
      expect(await p).toBe('motor_poles = 14\nAllowed range: 4 - 255')
      await expect(client.request(MSP.STATUS)).rejects.toThrow(/CLI mode/)
    })

    it('a command that never returns its prompt rejects with the partial output', async () => {
      await enter()
      const p = client.cli('diff all', 1500)
      fc(new TextEncoder().encode('diff all\r\n# version\r\nset a = 1'))
      const r = expect(p).rejects.toSatisfy((e: unknown) => e instanceof CliTimeoutError && /did not finish/.test(e.message) && e.partial.includes('set a = 1'))
      await vi.advanceTimersByTimeAsync(1600)
      await r
      expect(client.cliMode).toBe(true)
    })

    it('failing to enter the CLI rejects and leaves it without a reboot', async () => {
      const p = client.enterCli()
      const r = expect(p).rejects.toThrow(/did not open its CLI/)
      await vi.advanceTimersByTimeAsync(3100)
      await r
      expect(client.cliMode).toBe(false)
      expect(sent()).toEqual(['#', 'exit noreboot\n'])
    })

    it('read-only sessions exit without reboot; anything else reboots; save saves', async () => {
      await enter()
      const g = client.cli('get name'); prompt('get name\r\nname = -'); await vi.advanceTimersByTimeAsync(30); await g
      client.sendRawCli('diff all\n')
      await client.exitCli(false)
      expect(sent().at(-1)).toBe('exit noreboot\n')
      expect(client.cliMode).toBe(false)

      await enter()
      const s = client.cli('set motor_poles = 12'); prompt('set motor_poles = 12\r\nmotor_poles set to 12'); await vi.advanceTimersByTimeAsync(30); await s
      await client.exitCli(false)
      expect(sent().at(-1)).toBe('exit\n')

      await enter()
      client.sendRawCli('resource MOTOR 1 B00\n')
      await client.exitCli(false)
      expect(sent().at(-1)).toBe('exit\n')

      await enter()
      await client.exitCli(true)
      expect(sent().at(-1)).toBe('save\n')
    })

    it('a bare profile / rateprofile only reads the index; profile N switches it and makes the session dirty', async () => {
      await enter()
      const p = client.cli('profile'); prompt('profile\r\nprofile 0'); await vi.advanceTimersByTimeAsync(30); await p
      const r = client.cli('rateprofile '); prompt('rateprofile\r\nrateprofile 0'); await vi.advanceTimersByTimeAsync(30); await r
      expect(client.cliDirty).toBe(false)
      await client.exitCli(false)
      expect(sent().at(-1)).toBe('exit noreboot\n')

      await enter()
      const s = client.cli('profile 1'); prompt('profile 1\r\nprofile 1'); await vi.advanceTimersByTimeAsync(30); await s
      await client.exitCli(false)
      expect(sent().at(-1)).toBe('exit\n')
    })

    it('cliDirty is a public read-only flag: false on entry, true after a change, reset by the next session', async () => {
      await enter()
      expect(client.cliDirty).toBe(false)
      client.sendRawCli('set motor_poles = 12\n')
      expect(client.cliDirty).toBe(true)
      expect(() => { (client as unknown as { cliDirty: boolean }).cliDirty = false }).toThrow(TypeError) // getter only
      await client.exitCli(false)
      await enter()
      expect(client.cliDirty).toBe(false)
    })
  })
})
