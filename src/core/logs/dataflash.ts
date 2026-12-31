// ArduPilot DataFlash (.BIN / .log) binary parser (pure TypeScript, browser & Node compatible).
export interface LogSeries {
  name: string
  cols: string[]
  time: number[]
  num: Record<string, number[]>
  str: Record<string, string[]>
  length: number
}

export interface LogMessage {
  time: number
  text: string
}

export interface LogMode {
  time: number
  mode: string
  modeNum: number
}

export interface LogData {
  kind: 'dataflash' | 'tlog'
  name?: string
  duration: number
  startUtc: number
  types: Map<string, LogSeries>
  messages: LogMessage[]
  modes: LogMode[]
}

const HEAD1 = 0xa3
const HEAD2 = 0x95
const FMT_TYPE = 128

const FIELD_SIZE: Record<string, number> = {
  a: 64, b: 1, B: 1, h: 2, H: 2, i: 4, I: 4, f: 4, d: 8,
  n: 4, N: 16, Z: 64, c: 2, C: 2, e: 4, E: 4, L: 4, M: 1, q: 8, Q: 8,
}

const textDec = new TextDecoder()

function readCString(data: Uint8Array, offset: number, len: number): string {
  let end = offset
  const max = Math.min(data.length, offset + len)
  while (end < max && data[end] !== 0) end++
  return textDec.decode(data.subarray(offset, end)).trim()
}

export function isDataflash(data: Uint8Array): boolean {
  if (data.length < 92) return false
  for (let i = 0; i < Math.min(data.length - 3, 256); i++) {
    if (data[i] === HEAD1 && data[i + 1] === HEAD2 && data[i + 2] === FMT_TYPE) return true
  }
  return false
}

interface FmtDef {
  type: number
  length: number
  name: string
  format: string
  cols: string[]
}

const GPS_EPOCH_MS = Date.UTC(1980, 0, 6)

export function parseDataflash(
  data: Uint8Array,
  onProgress?: (pct: number) => void,
  modeName?: (n: number) => string,
): LogData {
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const fmts = new Map<number, FmtDef>()
  const types = new Map<string, LogSeries>()
  const messages: LogMessage[] = []
  const modes: LogMode[] = []

  let firstTimeUs = Infinity
  let lastTimeUs = 0
  let startUtc = 0

  const getSeries = (f: FmtDef): LogSeries => {
    let s = types.get(f.name)
    if (!s) {
      s = { name: f.name, cols: f.cols, time: [], num: {}, str: {}, length: 0 }
      types.set(f.name, s)
    }
    return s
  }

  let off = 0
  const len = data.length
  let lastPct = -1

  while (off + 3 <= len) {
    if (data[off] !== HEAD1 || data[off + 1] !== HEAD2) {
      off++
      continue
    }
    const type = data[off + 2]
    if (type === FMT_TYPE) {
      if (off + 89 > len) break
      const msgType = data[off + 3]
      const msgLen = data[off + 4]
      const name = readCString(data, off + 5, 4)
      const format = readCString(data, off + 9, 16)
      const cols = readCString(data, off + 25, 64).split(',').map((c) => c.trim()).filter(Boolean)
      fmts.set(msgType, { type: msgType, length: msgLen, name, format, cols })
      off += 89
      continue
    }

    const f = fmts.get(type)
    if (!f || f.length < 3 || off + f.length > len) {
      off++
      continue
    }

    const s = getSeries(f)
    let p = off + 3
    let timeUs: number | null = null
    let gpsWk = 0
    let gpsMs = 0
    let msgText = ''
    let modeVal: number | null = null

    for (let i = 0; i < f.format.length; i++) {
      const ch = f.format[i]
      const sz = FIELD_SIZE[ch] ?? 0
      if (!sz || p + sz > off + f.length) break
      const col = f.cols[i] ?? `c${i}`

      if (ch === 'n' || ch === 'N' || ch === 'Z') {
        const val = readCString(data, p, sz)
        ;(s.str[col] ??= []).push(val)
        if (f.name === 'MSG' && col === 'Message') msgText = val
      } else if (ch === 'a') {
        // int16[32] array — skip storing raw bytes in numeric table
        p += sz
        continue
      } else {
        let v = 0
        switch (ch) {
          case 'b': v = dv.getInt8(p); break
          case 'B': case 'M': v = dv.getUint8(p); break
          case 'h': v = dv.getInt16(p, true); break
          case 'H': v = dv.getUint16(p, true); break
          case 'c': v = dv.getInt16(p, true) / 100; break
          case 'C': v = dv.getUint16(p, true) / 100; break
          case 'i': v = dv.getInt32(p, true); break
          case 'I': v = dv.getUint32(p, true); break
          case 'e': v = dv.getInt32(p, true) / 100; break
          case 'E': v = dv.getUint32(p, true) / 100; break
          case 'L': v = dv.getInt32(p, true) * 1e-7; break
          case 'f': v = dv.getFloat32(p, true); break
          case 'd': v = dv.getFloat64(p, true); break
          case 'q': v = Number(dv.getBigInt64(p, true)); break
          case 'Q': v = Number(dv.getBigUint64(p, true)); break
        }
        ;(s.num[col] ??= []).push(v)
        if (col === 'TimeUS') timeUs = v
        if (f.name === 'GPS') {
          if (col === 'GWk') gpsWk = v
          if (col === 'GMS') gpsMs = v
        }
        if (f.name === 'MODE' && (col === 'ModeNum' || (col === 'Mode' && modeVal === null))) {
          modeVal = v
        }
      }
      p += sz
    }

    if (timeUs !== null && Number.isFinite(timeUs)) {
      if (timeUs < firstTimeUs) firstTimeUs = timeUs
      if (timeUs > lastTimeUs) lastTimeUs = timeUs
      s.time.push((timeUs - firstTimeUs) / 1e6)
    } else {
      s.time.push(s.length ? s.time[s.length - 1] : 0)
    }
    s.length++

    const tSec = s.time[s.time.length - 1]
    if (f.name === 'MSG' && msgText) messages.push({ time: tSec, text: msgText })
    if (f.name === 'MODE' && modeVal !== null) {
      modes.push({ time: tSec, modeNum: modeVal, mode: modeName ? modeName(modeVal) : String(modeVal) })
    }
    if (!startUtc && f.name === 'GPS' && gpsWk > 1000 && gpsMs > 0) {
      startUtc = GPS_EPOCH_MS + gpsWk * 7 * 86400_000 + gpsMs
    }

    off += f.length
    if (onProgress) {
      const pct = Math.floor((off / len) * 100)
      if (pct !== lastPct) { lastPct = pct; onProgress(pct) }
    }
  }

  // Normalize all series times if an earlier message had a smaller TimeUS than initial entries
  const duration = Number.isFinite(firstTimeUs) && lastTimeUs >= firstTimeUs ? (lastTimeUs - firstTimeUs) / 1e6 : 0
  return { kind: 'dataflash', duration, startUtc, types, messages, modes }
}
