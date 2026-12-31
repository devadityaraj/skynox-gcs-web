import type { FieldDef, MessageDef } from './dialect'

const textDecoder = new TextDecoder()

function readScalar(dv: DataView, f: FieldDef, off: number): number {
  switch (f.type) {
    case 'char':
    case 'uint8_t': return dv.getUint8(off)
    case 'int8_t': return dv.getInt8(off)
    case 'uint16_t': return dv.getUint16(off, true)
    case 'int16_t': return dv.getInt16(off, true)
    case 'uint32_t': return dv.getUint32(off, true)
    case 'int32_t': return dv.getInt32(off, true)
    case 'float': return dv.getFloat32(off, true)
    case 'double': return dv.getFloat64(off, true)
    case 'uint64_t': return Number(dv.getBigUint64(off, true))
    case 'int64_t': return Number(dv.getBigInt64(off, true))
  }
}

function writeScalar(dv: DataView, f: FieldDef, off: number, v: unknown) {
  const n = typeof v === 'bigint' ? v : Number(v ?? 0)
  switch (f.type) {
    case 'char':
    case 'uint8_t': dv.setUint8(off, Number(n) & 0xff); break
    case 'int8_t': dv.setInt8(off, Number(n)); break
    case 'uint16_t': dv.setUint16(off, Number(n) & 0xffff, true); break
    case 'int16_t': dv.setInt16(off, Number(n), true); break
    case 'uint32_t': dv.setUint32(off, Number(n) >>> 0, true); break
    case 'int32_t': dv.setInt32(off, Number(n) | 0, true); break
    case 'float': dv.setFloat32(off, Number(n), true); break
    case 'double': dv.setFloat64(off, Number(n), true); break
    case 'uint64_t': dv.setBigUint64(off, BigInt.asUintN(64, BigInt(typeof n === 'bigint' ? n : Math.trunc(n))), true); break
    case 'int64_t': dv.setBigInt64(off, BigInt.asIntN(64, BigInt(typeof n === 'bigint' ? n : Math.trunc(n))), true); break
  }
}

/** Decode a (possibly truncated, MAVLink2) payload into a plain object. */
export function decodePayload(def: MessageDef, payload: Uint8Array): Record<string, any> {
  let buf = payload
  if (payload.length < def.maxLength) {
    buf = new Uint8Array(def.maxLength)
    buf.set(payload.subarray(0, def.maxLength))
  }
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  const out: Record<string, any> = {}
  for (const f of def.fields) {
    if (f.arrayLength) {
      if (f.type === 'char') {
        const bytes = buf.subarray(f.offset, f.offset + f.size)
        const z = bytes.indexOf(0)
        out[f.name] = textDecoder.decode(z >= 0 ? bytes.subarray(0, z) : bytes)
      } else {
        const el = f.size / f.arrayLength
        const arr = new Array(f.arrayLength)
        for (let i = 0; i < f.arrayLength; i++) arr[i] = readScalar(dv, f, f.offset + i * el)
        out[f.name] = arr
      }
    } else out[f.name] = readScalar(dv, f, f.offset)
  }
  return out
}

/** Encode an object into a full-length payload (caller truncates for v2). */
export function encodePayload(def: MessageDef, msg: Record<string, any>): Uint8Array {
  const buf = new Uint8Array(def.maxLength)
  const dv = new DataView(buf.buffer)
  for (const f of def.fields) {
    const v = msg[f.name]
    if (v === undefined || v === null) continue
    if (f.arrayLength) {
      if (f.type === 'char') {
        const s = typeof v === 'string' ? v : String(v)
        for (let i = 0; i < Math.min(s.length, f.arrayLength); i++) buf[f.offset + i] = s.charCodeAt(i) & 0xff
      } else if (v instanceof Uint8Array && (f.type === 'uint8_t' || f.type === 'int8_t')) {
        buf.set(v.subarray(0, f.arrayLength), f.offset)
      } else {
        const el = f.size / f.arrayLength
        const arr = v as ArrayLike<number>
        for (let i = 0; i < Math.min(arr.length, f.arrayLength); i++) writeScalar(dv, f, f.offset + i * el, arr[i])
      }
    } else writeScalar(dv, f, f.offset, v)
  }
  return buf
}
