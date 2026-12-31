import { sleep } from '../util/emitter'
import type { Vehicle } from './Vehicle'

// MAVLink FTP opcodes (https://mavlink.io/en/services/ftp.html)
export const FtpOp = {
  None: 0, TerminateSession: 1, ResetSessions: 2, ListDirectory: 3, OpenFileRO: 4, ReadFile: 5, CreateFile: 6,
  WriteFile: 7, RemoveFile: 8, CreateDirectory: 9, RemoveDirectory: 10, OpenFileWO: 11, TruncateFile: 12,
  Rename: 13, CalcFileCRC32: 14, BurstReadFile: 15, ACK: 128, NAK: 129,
} as const
export const FtpErr = ['None', 'Fail', 'FailErrno', 'InvalidDataSize', 'InvalidSession', 'NoSessionsAvailable', 'EOF', 'UnknownCommand', 'FileExists', 'FileProtected', 'FileNotFound']

export interface FtpEntry { name: string; type: 'file' | 'dir'; size: number }
interface FtpMsg { seq: number; session: number; opcode: number; size: number; reqOpcode: number; burstComplete: number; offset: number; data: Uint8Array }

const DATA_MAX = 239
const enc = new TextEncoder()
const dec = new TextDecoder()

export class FtpError extends Error {
  constructor(public code: number, msg: string) { super(msg) }
}

/** MAVLink FTP client (list/read with burst/write/remove/mkdir/crc). */
export class FtpClient {
  private seq = 0
  private lock: Promise<unknown> = Promise.resolve()
  constructor(private v: Vehicle) {}

  private pack(m: Omit<FtpMsg, 'seq' | 'burstComplete'> & { seq?: number }): number[] {
    const b = new Uint8Array(251)
    const dv = new DataView(b.buffer)
    dv.setUint16(0, m.seq ?? this.seq, true)
    b[2] = m.session; b[3] = m.opcode; b[4] = m.size; b[5] = m.reqOpcode; b[6] = 0
    dv.setUint32(8, m.offset >>> 0, true)
    b.set(m.data.subarray(0, DATA_MAX), 12)
    return [...b]
  }
  private unpack(payload: number[]): FtpMsg {
    const b = Uint8Array.from(payload)
    const dv = new DataView(b.buffer)
    return { seq: dv.getUint16(0, true), session: b[2], opcode: b[3], size: b[4], reqOpcode: b[5], burstComplete: b[6], offset: dv.getUint32(8, true), data: b.subarray(12, 12 + b[4]) }
  }

  private sendRaw(m: Omit<FtpMsg, 'seq' | 'burstComplete'>) {
    this.seq = (this.seq + 1) & 0xffff
    this.v.conn.send('FILE_TRANSFER_PROTOCOL', { target_network: 0, target_system: this.v.sysid, target_component: this.v.compid, payload: this.pack({ ...m, seq: this.seq }) })
    return this.seq
  }

  /** only replies on the primary link: redundant links (mavlink-router, MAVProxy) deliver each one again, late */
  private onPrimary() { return this.v.rxLink === this.v.conn }

  /** request/response with retries; resolves on ACK, throws on NAK */
  private async request(m: Omit<FtpMsg, 'seq' | 'burstComplete'>, signal?: AbortSignal, timeout = 1000): Promise<FtpMsg> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const seq = this.sendRaw(m)
      try {
        const p = await this.v.msg.waitFor('FILE_TRANSFER_PROTOCOL', (p) => {
          if (!this.onPrimary()) return false
          const r = this.unpack(p.msg.payload)
          // a read reply carries its offset: a late duplicate for another offset would put data in the wrong place
          return r.reqOpcode === m.opcode && (r.seq === ((seq + 1) & 0xffff) || r.seq === seq) && (m.opcode !== FtpOp.ReadFile || r.opcode === FtpOp.NAK || r.offset === m.offset)
        }, timeout, signal)
        const r = this.unpack(p.msg.payload)
        if (r.opcode === FtpOp.NAK) {
          const code = r.data[0] ?? 1
          throw new FtpError(code, FtpErr[code] ?? `Error ${code}`)
        }
        return r
      } catch (e) {
        if (e instanceof FtpError || signal?.aborted) throw e
      }
    }
    throw new Error('MAVFTP: no response from vehicle')
  }

  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.lock.catch(() => {}).then(fn)
    this.lock = run
    return run
  }

  resetSessions() { return this.exclusive(() => this.request({ session: 0, opcode: FtpOp.ResetSessions, size: 0, reqOpcode: 0, offset: 0, data: new Uint8Array() }).catch(() => undefined)) }

  list(path: string, signal?: AbortSignal): Promise<FtpEntry[]> {
    return this.exclusive(async () => {
      const out: FtpEntry[] = []
      const p = enc.encode(path)
      let offset = 0
      while (true) {
        let r: FtpMsg
        try {
          r = await this.request({ session: 0, opcode: FtpOp.ListDirectory, size: p.length, reqOpcode: 0, offset, data: p }, signal)
        } catch (e) {
          if (e instanceof FtpError && e.code === 6) break // EOF
          throw e
        }
        const parts = dec.decode(r.data).split('\0').filter(Boolean)
        if (!parts.length) break
        for (const part of parts) {
          offset++
          if (part[0] === 'F') {
            const [name, size] = part.slice(1).split('\t')
            out.push({ name, type: 'file', size: Number(size) || 0 })
          } else if (part[0] === 'D') {
            const name = part.slice(1)
            if (name !== '.' && name !== '..') out.push({ name, type: 'dir', size: 0 })
          }
        }
      }
      return out.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1))
    })
  }

  read(path: string, onProgress?: (done: number, total: number) => void, signal?: AbortSignal): Promise<Uint8Array> {
    return this.exclusive(async () => {
      const p = enc.encode(path)
      const open = await this.request({ session: 0, opcode: FtpOp.OpenFileRO, size: p.length, reqOpcode: 0, offset: 0, data: p }, signal)
      const session = open.session
      const size = new DataView(open.data.buffer, open.data.byteOffset).getUint32(0, true)
      const buf = new Uint8Array(size)
      const have = new Map<number, number>() // offset -> len
      let received = 0
      try {
        // burst read
        let lastRx = Date.now()
        let eof = false
        const off = this.v.onMsg('FILE_TRANSFER_PROTOCOL', (pkt) => {
          if (!this.onPrimary()) return
          const r = this.unpack(pkt.msg.payload)
          if (r.session !== session || r.reqOpcode !== FtpOp.BurstReadFile) return
          lastRx = Date.now()
          if (r.opcode === FtpOp.NAK) { eof = true; return }
          if (!have.has(r.offset) && r.offset < size) {
            const n = Math.min(r.size, size - r.offset)
            buf.set(r.data.subarray(0, n), r.offset)
            have.set(r.offset, n)
            received += n
            onProgress?.(received, size)
          }
          if (r.burstComplete && received < size) {
            // continue burst from first gap
            this.sendRaw({ session, opcode: FtpOp.BurstReadFile, size: DATA_MAX, reqOpcode: 0, offset: this.firstGap(have, size), data: new Uint8Array() })
          }
        })
        try {
          this.sendRaw({ session, opcode: FtpOp.BurstReadFile, size: DATA_MAX, reqOpcode: 0, offset: 0, data: new Uint8Array() })
          while (received < size && !eof && Date.now() - lastRx < 1500) await sleep(20, signal)
        } finally { off() }
        // fill any gaps with plain reads
        let guard = 0
        while (received < size && guard++ < 10000) {
          const ofs = this.firstGap(have, size)
          const r = await this.request({ session, opcode: FtpOp.ReadFile, size: DATA_MAX, reqOpcode: 0, offset: ofs, data: new Uint8Array() }, signal)
          const n = Math.min(r.size, size - ofs)
          if (n <= 0) break
          buf.set(r.data.subarray(0, n), ofs)
          have.set(ofs, n)
          received += n
          onProgress?.(received, size)
        }
      } finally {
        await this.request({ session, opcode: FtpOp.TerminateSession, size: 0, reqOpcode: 0, offset: 0, data: new Uint8Array() }).catch(() => {})
      }
      return buf
    })
  }

  private firstGap(have: Map<number, number>, size: number) {
    const sorted = [...have.entries()].sort((a, b) => a[0] - b[0])
    let pos = 0
    for (const [o, n] of sorted) { if (o > pos) return pos; pos = Math.max(pos, o + n) }
    return pos < size ? pos : size
  }

  write(path: string, data: Uint8Array, onProgress?: (done: number, total: number) => void, signal?: AbortSignal): Promise<void> {
    return this.exclusive(async () => {
      const p = enc.encode(path)
      const c = await this.request({ session: 0, opcode: FtpOp.CreateFile, size: p.length, reqOpcode: 0, offset: 0, data: p }, signal)
      const session = c.session
      try {
        for (let ofs = 0; ofs < data.length; ofs += DATA_MAX) {
          const chunk = data.subarray(ofs, ofs + DATA_MAX)
          await this.request({ session, opcode: FtpOp.WriteFile, size: chunk.length, reqOpcode: 0, offset: ofs, data: chunk }, signal)
          onProgress?.(Math.min(ofs + DATA_MAX, data.length), data.length)
        }
      } finally {
        await this.request({ session, opcode: FtpOp.TerminateSession, size: 0, reqOpcode: 0, offset: 0, data: new Uint8Array() }).catch(() => {})
      }
    })
  }

  private simple(op: number, path: string) {
    return this.exclusive(async () => {
      const p = enc.encode(path)
      await this.request({ session: 0, opcode: op, size: p.length, reqOpcode: 0, offset: 0, data: p })
    })
  }
  remove(path: string) { return this.simple(FtpOp.RemoveFile, path) }
  mkdir(path: string) { return this.simple(FtpOp.CreateDirectory, path) }
  rmdir(path: string) { return this.simple(FtpOp.RemoveDirectory, path) }
  crc32(path: string) {
    return this.exclusive(async () => {
      const p = enc.encode(path)
      const r = await this.request({ session: 0, opcode: FtpOp.CalcFileCRC32, size: p.length, reqOpcode: 0, offset: 0, data: p }, undefined, 5000)
      return new DataView(r.data.buffer, r.data.byteOffset).getUint32(0, true)
    })
  }
}
