import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { Connection } from '../src/core/link/Connection'
import { FtpOp } from '../src/core/vehicle/ftp'
import { fakeVehicle, fakeTransport } from './helpers/fakeVehicle'

const file = Uint8Array.from({ length: 600 }, (_, i) => (i * 7) & 0xff)
const le32 = (n: number) => [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff]
type Req = { seq: number; opcode: number; offset: number; session: number }
type Reply = { opcode: number; offset: number; data: number[]; burstComplete: number }

/** A Vehicle whose autopilot answers MAVLink FTP for `file`. `inject` runs before each real reply (to add stale copies). */
function setup(opts: { burst?: boolean; inject?: (q: Req, reply: (o: Partial<Reply>, link?: Connection) => void, lte: Connection) => void } = {}) {
  const f = fakeVehicle()
  const lte = new Connection({ type: 'tcp', host: 'lte', port: 2 }, fakeTransport())
  const answer = (payload: number[]) => {
    const b = Uint8Array.from(payload), dv = new DataView(b.buffer)
    const q: Req = { seq: dv.getUint16(0, true), opcode: b[3], offset: dv.getUint32(8, true), session: b[2] }
    const reply = (o: Partial<Reply>, link = f.conn) => {
      const r = new Uint8Array(251), rv = new DataView(r.buffer), data = o.data ?? []
      rv.setUint16(0, (q.seq + 1) & 0xffff, true)
      r[2] = 1; r[3] = o.opcode ?? FtpOp.ACK; r[4] = data.length; r[5] = q.opcode; r[6] = o.burstComplete ?? 0
      rv.setUint32(8, o.offset ?? q.offset, true); r.set(data, 12)
      f.rx('FILE_TRANSFER_PROTOCOL', { target_network: 0, target_system: 255, target_component: 190, payload: [...r] }, 1, link)
    }
    opts.inject?.(q, reply, lte)
    const chunk = (o: number) => [...file.subarray(o, o + 239)]
    switch (q.opcode) {
      case FtpOp.OpenFileRO: return reply({ data: le32(file.length) })
      case FtpOp.BurstReadFile:
        if (!opts.burst) return reply({ opcode: FtpOp.NAK, data: [6] }) // EOF: the client falls back to plain reads
        for (let o = q.offset; o < file.length; o += 239) reply({ offset: o, data: chunk(o), burstComplete: o + 239 >= file.length ? 1 : 0 })
        return
      case FtpOp.ReadFile: return reply({ data: chunk(q.offset) })
      case FtpOp.CalcFileCRC32: return reply({ data: le32(0x1234) })
      default: return reply({})
    }
  }
  f.conn.send = ((name: string, msg: Record<string, any>) => { if (name === 'FILE_TRANSFER_PROTOCOL') queueMicrotask(() => answer(msg.payload)) }) as Connection['send']
  return { ...f, lte }
}

describe('MAVLink FTP', () => {
  beforeEach(() => { vi.useFakeTimers({ now: new Date('2026-01-01T00:00:00Z') }) })
  afterEach(() => { vi.useRealTimers() })

  it('downloads a file over one link (burst)', async () => {
    const { v } = setup({ burst: true })
    const got = v.ftp.read('/x')
    await vi.advanceTimersByTimeAsync(100)
    expect([...(await got)]).toEqual([...file])
    v.dispose()
  })

  it('ignores a stale reply copy from the other link', async () => {
    const { v } = setup({ inject: (q, reply, lte) => { if (q.opcode === FtpOp.CalcFileCRC32) reply({ data: le32(0xdead) }, lte) } })
    const crc = v.ftp.crc32('/x')
    await vi.advanceTimersByTimeAsync(10)
    expect(await crc).toBe(0x1234)
    v.dispose()
  })

  it('ignores burst data from the other link', async () => {
    const { v } = setup({ burst: true, inject: (q, reply, lte) => { if (q.opcode === FtpOp.BurstReadFile) reply({ offset: 0, data: new Array(239).fill(0xee) }, lte) } })
    const got = v.ftp.read('/x')
    await vi.advanceTimersByTimeAsync(100)
    expect([...(await got)]).toEqual([...file])
    v.dispose()
  })

  it('gap fill fails at once on a NAK, whatever offset it carries', async () => {
    const { v } = setup({ inject: (q, reply) => { if (q.opcode === FtpOp.ReadFile && q.offset === 239) reply({ opcode: FtpOp.NAK, offset: 0, data: [2] }) } })
    let err: Error | undefined
    v.ftp.read('/x').catch((e) => { err = e })
    await vi.advanceTimersByTimeAsync(100)
    expect(err?.message).toBe('FailErrno')
    v.dispose()
  })

  it('gap fill only takes the reply for the offset it asked for', async () => {
    const { v } = setup({ inject: (q, reply) => { if (q.opcode === FtpOp.ReadFile && q.offset === 0) reply({ offset: 239, data: new Array(239).fill(0xee) }) } })
    const got = v.ftp.read('/x')
    await vi.advanceTimersByTimeAsync(100)
    expect([...(await got)]).toEqual([...file])
    v.dispose()
  })
})
