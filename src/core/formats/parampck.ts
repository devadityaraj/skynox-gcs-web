// ArduPilot packed parameter file (@PARAM/param.pck via MAVFTP).
// Header: u16 magic (0x671b, or 0x671c when defaults are included), u16 num_params, u16 total_params.
// Entry: [type:4|flags:4] [common_len:4|name_len-1:4] name-suffix value [default when flags&1].
// Zero bytes between entries are padding.
export interface PckParam { name: string; value: number; type: number; default?: number }

const SIZE: Record<number, number> = { 1: 1, 2: 2, 3: 4, 4: 4 }

export function parseParamPck(data: Uint8Array): PckParam[] {
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength)
  if (data.length < 6) throw new Error('param.pck too short')
  const magic = dv.getUint16(0, true)
  if (magic !== 0x671b && magic !== 0x671c) throw new Error(`Bad param.pck magic 0x${magic.toString(16)}`)
  const withDefaults = magic === 0x671c
  const out: PckParam[] = []
  let off = 6, last = ''
  const read = (type: number) => {
    const v = type === 1 ? dv.getInt8(off) : type === 2 ? dv.getInt16(off, true) : type === 3 ? dv.getInt32(off, true) : dv.getFloat32(off, true)
    off += SIZE[type]
    return type === 4 ? +v.toPrecision(7) : v
  }
  while (off < data.length) {
    const b0 = data[off]
    if (b0 === 0) { off++; continue }
    const type = b0 & 0x0f, flags = b0 >> 4
    if (!SIZE[type] || off + 2 > data.length) break
    const b1 = data[off + 1]
    const common = b1 & 0x0f, nameLen = (b1 >> 4) + 1
    off += 2
    if (off + nameLen + SIZE[type] > data.length) break
    const name = last.slice(0, common) + String.fromCharCode(...data.subarray(off, off + nameLen))
    off += nameLen
    const value = read(type)
    const p: PckParam = { name, value, type }
    if (withDefaults && flags & 1) p.default = read(type)
    else if (withDefaults) p.default = value
    out.push(p)
    last = name
  }
  return out
}
