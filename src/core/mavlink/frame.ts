import { registry } from './registry'
import { crcAccumulate } from './dialect'
import { decodePayload, encodePayload } from './codec'
import { sha256 } from './sha256'
import type { MessageMap, MessageName } from './generated/messages'

export const STX_V1 = 0xfe
export const STX_V2 = 0xfd
const INCOMPAT_SIGNED = 0x01

export interface MavPacket {
  version: 1 | 2
  seq: number
  sysid: number
  compid: number
  msgid: number
  incompat: number
  compat: number
  payload: Uint8Array
  signed: boolean
  signatureValid?: boolean
  linkId?: number
  sigTimestamp?: number
  raw: Uint8Array
  name: string
  msg: Record<string, any>
  time: number // ms epoch, receive time
}

export function x25(buf: Uint8Array, start: number, end: number, extra?: number): number {
  let crc = 0xffff
  for (let i = start; i < end; i++) crc = crcAccumulate(buf[i], crc)
  if (extra !== undefined) crc = crcAccumulate(extra, crc)
  return crc
}

/** MAVLink 2 signing: SHA-256(secret + header + payload + crc + linkId + timestamp)[0:6]. */
export class Signer {
  private lastTs = 0
  constructor(public secretKey: Uint8Array, public linkId = 0) {
    if (secretKey.length !== 32) throw new Error('MAVLink signing key must be 32 bytes')
  }
  static epochTimestamp(): number {
    // units of 10 microseconds since 1 Jan 2015 GMT
    return Math.floor((Date.now() - Date.UTC(2015, 0, 1)) * 100)
  }
  nextTimestamp() {
    const now = Signer.epochTimestamp()
    this.lastTs = Math.max(now, this.lastTs + 1)
    return this.lastTs
  }
  signature(frameNoSig: Uint8Array, linkId: number, ts: number): Uint8Array {
    const tsBytes = new Uint8Array(6)
    let t = ts
    for (let i = 0; i < 6; i++) { tsBytes[i] = t % 256; t = Math.floor(t / 256) }
    const data = new Uint8Array(32 + frameNoSig.length + 7)
    data.set(this.secretKey, 0)
    data.set(frameNoSig, 32)
    data[32 + frameNoSig.length] = linkId
    data.set(tsBytes, 32 + frameNoSig.length + 1)
    const hash = sha256(data)
    const sig = new Uint8Array(13)
    sig[0] = linkId
    sig.set(tsBytes, 1)
    sig.set(hash.subarray(0, 6), 7)
    return sig
  }
  sign(frameNoSig: Uint8Array): Uint8Array {
    return this.signature(frameNoSig, this.linkId, this.nextTimestamp())
  }
  verify(raw: Uint8Array): boolean {
    const n = raw.length - 13
    const linkId = raw[n]
    let ts = 0
    for (let i = 5; i >= 0; i--) ts = ts * 256 + raw[n + 1 + i]
    const expect = this.signature(raw.subarray(0, n), linkId, ts)
    for (let i = 7; i < 13; i++) if (expect[i] !== raw[n + i]) return false
    return true
  }
}

export interface ParserStats {
  packets: number
  bytes: number
  crcErrors: number
  unknown: number
  lost: number
  badSignature: number
}

/** Streaming MAVLink v1/v2 frame parser. */
export class MavParser {
  private buf = new Uint8Array(4096)
  private len = 0
  private lastSeq = new Map<number, number>()
  stats: ParserStats = { packets: 0, bytes: 0, crcErrors: 0, unknown: 0, lost: 0, badSignature: 0 }
  signer?: Signer
  /** if true and signer set, unsigned/invalid packets are dropped */
  requireSigned = false
  /** called with raw bytes that were not part of valid MAVLink frames (for protocol sniffing / NSH console) */
  onGarbage?: (b: number) => void

  constructor(private onPacket: (p: MavPacket) => void) {}

  push(chunk: Uint8Array) {
    this.stats.bytes += chunk.length
    if (this.len + chunk.length > this.buf.length) {
      const nb = new Uint8Array(Math.max(this.buf.length * 2, this.len + chunk.length))
      nb.set(this.buf.subarray(0, this.len))
      this.buf = nb
    }
    this.buf.set(chunk, this.len)
    this.len += chunk.length
    this.process()
  }

  private process() {
    const b = this.buf
    let i = 0
    while (i < this.len) {
      const stx = b[i]
      if (stx !== STX_V1 && stx !== STX_V2) { this.onGarbage?.(stx); i++; continue }
      const hdr = stx === STX_V2 ? 10 : 6
      if (this.len - i < hdr) break
      const plen = b[i + 1]
      const incompat = stx === STX_V2 ? b[i + 2] : 0
      if (stx === STX_V2 && (incompat & ~INCOMPAT_SIGNED) !== 0) { i++; continue }
      const sigLen = incompat & INCOMPAT_SIGNED ? 13 : 0
      const total = hdr + plen + 2 + sigLen
      const msgid = stx === STX_V2 ? b[i + 7] | (b[i + 8] << 8) | (b[i + 9] << 16) : b[i + 5]
      const def = registry.byId.get(msgid)
      // validate header before waiting for the body, so a stray STX byte resyncs immediately
      if (!def) { this.stats.unknown++; this.onGarbage?.(stx); i++; continue }
      if (plen > def.maxLength || (stx === STX_V1 && plen < def.minLength)) { this.onGarbage?.(stx); i++; continue }
      if (this.len - i < total) break
      const crc = x25(b, i + 1, i + hdr + plen, def.crcExtra)
      const rxCrc = b[i + hdr + plen] | (b[i + hdr + plen + 1] << 8)
      if (crc !== rxCrc) { this.stats.crcErrors++; i++; continue }
      if (stx === STX_V1 && plen < def.minLength) { this.stats.crcErrors++; i++; continue }
      const raw = b.slice(i, i + total)
      const payload = raw.subarray(hdr, hdr + plen)
      const pkt: MavPacket = {
        version: stx === STX_V2 ? 2 : 1,
        seq: b[i + (stx === STX_V2 ? 4 : 2)],
        sysid: b[i + (stx === STX_V2 ? 5 : 3)],
        compid: b[i + (stx === STX_V2 ? 6 : 4)],
        msgid,
        incompat,
        compat: stx === STX_V2 ? b[i + 3] : 0,
        payload,
        signed: sigLen > 0,
        raw,
        name: def.name,
        msg: decodePayload(def, payload),
        time: Date.now(),
      }
      if (pkt.signed) {
        const n = raw.length - 13
        pkt.linkId = raw[n]
        let ts = 0
        for (let k = 5; k >= 0; k--) ts = ts * 256 + raw[n + 1 + k]
        pkt.sigTimestamp = ts
        if (this.signer) pkt.signatureValid = this.signer.verify(raw)
      }
      i += total
      if (this.signer && this.requireSigned && !pkt.signatureValid) { this.stats.badSignature++; continue }
      // packet loss accounting per source
      const key = (pkt.sysid << 8) | pkt.compid
      const last = this.lastSeq.get(key)
      if (last !== undefined) {
        const gap = (pkt.seq - last - 1 + 256) & 0xff
        if (gap < 128) this.stats.lost += gap
      }
      this.lastSeq.set(key, pkt.seq)
      this.stats.packets++
      this.onPacket(pkt)
    }
    if (i > 0) {
      this.buf.copyWithin(0, i, this.len)
      this.len -= i
    }
  }
}

/** Encodes outgoing messages with our own system/component id and sequence counter. */
export class MavEncoder {
  private seq = 0
  constructor(public sysid = 255, public compid = 190, public version: 1 | 2 = 2, public signer?: Signer) {}

  encode<N extends MessageName>(name: N, msg: Partial<MessageMap[N]> | Record<string, any>): Uint8Array {
    const def = registry.byName.get(name)
    if (!def) throw new Error(`Unknown MAVLink message ${name}`)
    return this.encodeDef(def.id, msg)
  }

  encodeDef(id: number, msg: Record<string, any>): Uint8Array {
    const def = registry.byId.get(id)!
    let payload = encodePayload(def, msg)
    const seq = this.seq
    this.seq = (this.seq + 1) & 0xff
    if (this.version === 1 && id < 256) {
      payload = payload.subarray(0, def.minLength)
      const f = new Uint8Array(6 + payload.length + 2)
      f[0] = STX_V1; f[1] = payload.length; f[2] = seq; f[3] = this.sysid; f[4] = this.compid; f[5] = id
      f.set(payload, 6)
      const crc = x25(f, 1, 6 + payload.length, def.crcExtra)
      f[6 + payload.length] = crc & 0xff
      f[7 + payload.length] = crc >> 8
      return f
    }
    // MAVLink 2 payload truncation of trailing zeros (keep at least one byte)
    let plen = payload.length
    while (plen > 1 && payload[plen - 1] === 0) plen--
    const signed = !!this.signer
    const f = new Uint8Array(10 + plen + 2 + (signed ? 13 : 0))
    f[0] = STX_V2; f[1] = plen; f[2] = signed ? INCOMPAT_SIGNED : 0; f[3] = 0
    f[4] = seq; f[5] = this.sysid; f[6] = this.compid
    f[7] = id & 0xff; f[8] = (id >> 8) & 0xff; f[9] = (id >> 16) & 0xff
    f.set(payload.subarray(0, plen), 10)
    const crc = x25(f, 1, 10 + plen, def.crcExtra)
    f[10 + plen] = crc & 0xff
    f[11 + plen] = crc >> 8
    if (signed) f.set(this.signer!.sign(f.subarray(0, 12 + plen)), 12 + plen)
    return f
  }
}

/** tlog record: 8-byte big-endian microsecond timestamp followed by the raw frame. */
export function tlogRecord(raw: Uint8Array, timeMs = Date.now()): Uint8Array {
  const out = new Uint8Array(8 + raw.length)
  new DataView(out.buffer).setBigUint64(0, BigInt(Math.floor(timeMs * 1000)))
  out.set(raw, 8)
  return out
}

/** Parse a .tlog buffer into timestamped packets. */
export function parseTlog(data: Uint8Array): MavPacket[] {
  const out: MavPacket[] = []
  let pendingTs = 0
  const parser = new MavParser((p) => { p.time = pendingTs; out.push(p) })
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength)
  let i = 0
  while (i + 8 < data.length) {
    const ts = Number(dv.getBigUint64(i)) / 1000
    const stx = data[i + 8]
    if (stx !== STX_V1 && stx !== STX_V2) { i++; continue }
    const plen = data[i + 9]
    const hdr = stx === STX_V2 ? 10 : 6
    const sig = stx === STX_V2 && data[i + 10] & 1 ? 13 : 0
    const total = hdr + plen + 2 + sig
    if (i + 8 + total > data.length) break
    pendingTs = ts
    const before = out.length
    parser.push(data.subarray(i + 8, i + 8 + total))
    i += out.length > before ? 8 + total : 1
  }
  return out
}
