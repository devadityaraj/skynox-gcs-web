// Pure video helpers (no DOM, no React): reconnect backoff, fMP4 init-segment parsing, MSE buffer decisions.

/** Delay before reconnect attempt `n` (1-based): 1 s, 2 s, 4 s, 8 s, then 15 s. */
export const backoffMs = (attempt: number) => Math.min(15_000, 1000 * 2 ** Math.max(0, attempt - 1))
/** Attempt number after a stream fails: back to 1 if it had been live for ≥ 10 s, otherwise one more. */
export const nextAttempt = (prev: number, liveMs: number) => (liveMs >= 10_000 ? 1 : prev + 1)

/** FFmpeg's error message without Electron's "Error invoking remote method …" wrapper. */
export const ipcError = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
/** One readable line for a video:ended event: the last line of FFmpeg's stderr tail, else the exit code. */
export function endedMessage(code: number | null, tail: string) {
  return (tail ?? '').split('\n').map((s) => s.trim()).filter(Boolean).pop() ?? `FFmpeg stopped${code ? ` (exit code ${code})` : ''}`
}

/** Recording / snapshot file name with a millisecond timestamp: the main-process writer opens in append mode, so two
 * recordings started within the same second must not share a name. */
export const stampName = (feed: string, ext: string, d = new Date()) => `${feed.replace(/\W+/g, '_')}_${d.toISOString().slice(0, 23).replace(/[:T.]/g, '-')}.${ext}`

/** Biggest init segment we wait for; FFmpeg's ftyp + moov is a few KB. */
export const INIT_CAP = 1 << 20

export function concat(parts: Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) { out.set(p, o); o += p.length }
  return out
}

/** End offset of the fMP4 init segment (top-level boxes up to and including moov).
 * -1 = need more bytes; 0 = not a usable MP4 box stream (garbage, or media boxes before moov). */
export function initEnd(b: Uint8Array): number {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
  for (let o = 0; o + 8 <= b.length;) {
    let size = dv.getUint32(o)
    const type = String.fromCharCode(b[o + 4], b[o + 5], b[o + 6], b[o + 7])
    if (!/^[\x20-\x7e]{4}$/.test(type)) return 0
    if (size === 1) { if (o + 16 > b.length) return -1; size = Number(dv.getBigUint64(o + 8)) }
    if (size < 8 || type === 'moof' || type === 'mdat') return 0 // size 0 ("to end of file") can't end a live init segment
    if (type === 'moov') return o + size <= b.length ? o + size : -1
    o += size
  }
  return -1
}

const indexOf = (b: Uint8Array, tag: string) => {
  const c = [...tag].map((x) => x.charCodeAt(0))
  for (let i = 0; i + 4 <= b.length; i++) if (b[i] === c[0] && b[i + 1] === c[1] && b[i + 2] === c[2] && b[i + 3] === c[3]) return i + 4
  return -1
}
const hex = (x: number) => x.toString(16).toUpperCase()
const rev32 = (x: number) => { let r = 0; for (let i = 0; i < 32; i++) { r = (r << 1) | (x & 1); x >>>= 1 } return r >>> 0 }

/** RFC 6381 codec string from the init segment's avcC / hvcC box (ISO/IEC 14496-15), or null when neither is there. */
export function codecFrom(init: Uint8Array): string | null {
  const a = indexOf(init, 'avcC')
  if (a > 0 && a + 4 <= init.length) return `avc1.${[init[a + 1], init[a + 2], init[a + 3]].map((x) => x.toString(16).padStart(2, '0')).join('')}`
  const h = indexOf(init, 'hvcC')
  if (h > 0 && h + 13 <= init.length) {
    const p = init[h + 1], dv = new DataView(init.buffer, init.byteOffset, init.byteLength)
    const cons = [...init.subarray(h + 6, h + 12)]
    while (cons.length && !cons[cons.length - 1]) cons.pop()
    return [indexOf(init, 'hev1') > 0 ? 'hev1' : 'hvc1', `${['', 'A', 'B', 'C'][p >> 6]}${p & 0x1f}`, hex(rev32(dv.getUint32(h + 2))), `${p & 0x20 ? 'H' : 'L'}${init[h + 12]}`, ...cons.map(hex)].join('.')
  }
  return null
}

/** Seek target to jump back to the live edge when playback lags > 1.2 s behind the buffered end, else null. */
export const liveEdge = (end: number, t: number) => (end - t > 1.2 ? end - 0.15 : null)
/** SourceBuffer range to remove: normally once > 30 s is buffered behind the playhead (keep 10 s);
 * after a QuotaExceededError everything but the last 2 s. Null = nothing to remove. */
export function trimRange(start: number, t: number, quota = false): [number, number] | null {
  if (!quota && t - start <= 30) return null
  const end = t - (quota ? 2 : 10)
  return end > start ? [start, end] : null
}
