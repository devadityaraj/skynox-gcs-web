import { describe, it, expect } from 'vitest'
import { backoffMs, nextAttempt, ipcError, endedMessage, stampName, concat, initEnd, codecFrom, liveEdge, trimRange, INIT_CAP } from '../src/ui/video/videoLogic'

/** One ISO-BMFF box: 32-bit size + 4-char type + payload. */
const box = (type: string, ...payload: (Uint8Array | number[])[]) => {
  const body = concat(payload.map((p) => Uint8Array.from(p)))
  const b = new Uint8Array(8 + body.length)
  new DataView(b.buffer).setUint32(0, b.length)
  b.set([...type].map((c) => c.charCodeAt(0)), 4); b.set(body, 8)
  return b
}
const ftyp = box('ftyp', [...'isom'].map((c) => c.charCodeAt(0)), [0, 0, 2, 0])
// avcC: version 1, profile 0x64 (High), compat 0x00, level 0x28 (4.0)
const avcInit = concat([ftyp, box('moov', box('trak', box('avc1', new Array(78).fill(0), box('avcC', [1, 0x64, 0x00, 0x28, 0xff]))))])
const moof = box('moof', [0, 0, 0, 0])

describe('reconnect backoff', () => {
  it('1, 2, 4, 8 s then capped at 15 s', () => {
    expect([1, 2, 3, 4, 5, 6, 20].map(backoffMs)).toEqual([1000, 2000, 4000, 8000, 15000, 15000, 15000])
  })
  it('counts up while failing fast, resets after ≥ 10 s live', () => {
    let a = 0
    for (let i = 0; i < 3; i++) a = nextAttempt(a, 0)
    expect(a).toBe(3)
    expect(nextAttempt(a, 9_999)).toBe(4)
    expect(nextAttempt(a, 10_000)).toBe(1)
    expect(backoffMs(nextAttempt(7, 60_000))).toBe(1000)
  })
})

describe('stampName', () => {
  it('safe name with a millisecond timestamp, distinct within the same second', () => {
    const t = Date.UTC(2026, 10, 4, 9, 5, 7, 42)
    expect(stampName('Cam 1 / SIYI', 'webm', new Date(t))).toBe('Cam_1_SIYI_2026-11-04-09-05-07-042.webm')
    expect(stampName('a', 'webm', new Date(t + 1))).not.toBe(stampName('a', 'webm', new Date(t)))
  })
})

describe('error text', () => {
  it('strips the Electron IPC wrapper', () => {
    expect(ipcError(new Error("Error invoking remote method 'video:start': Error: FFmpeg not found — install it"))).toBe('FFmpeg not found — install it')
    expect(ipcError(new Error('plain'))).toBe('plain')
  })
  it('video:ended shows the last stderr line, else the exit code', () => {
    expect(endedMessage(1, 'x\nrtsp: 404 Not Found\n\nNo video data for 10 s (source stopped or unreachable)\n')).toBe('No video data for 10 s (source stopped or unreachable)')
    expect(endedMessage(255, '')).toBe('FFmpeg stopped (exit code 255)')
    expect(endedMessage(null, '  \n')).toBe('FFmpeg stopped')
  })
})

describe('fMP4 init segment', () => {
  it('finds the end of moov, also when split across chunks', () => {
    const all = concat([avcInit, moof])
    expect(initEnd(all)).toBe(avcInit.length)
    for (const cut of [0, 3, 8, ftyp.length, ftyp.length + 7, avcInit.length - 1]) expect(initEnd(all.subarray(0, cut))).toBe(-1)
    expect(initEnd(all.subarray(0, avcInit.length))).toBe(avcInit.length)
  })
  it('handles a 64-bit largesize box', () => {
    const big = new Uint8Array(16 + 4); const dv = new DataView(big.buffer)
    dv.setUint32(0, 1); big.set([...'free'].map((c) => c.charCodeAt(0)), 4); dv.setBigUint64(8, 20n)
    expect(initEnd(concat([big, avcInit.subarray(ftyp.length)]))).toBe(20 + avcInit.length - ftyp.length)
    expect(initEnd(big.subarray(0, 12))).toBe(-1)
  })
  it('rejects garbage and media before moov', () => {
    expect(initEnd(Uint8Array.from([0x47, 0x40, 0x11, 0x10, 0, 0x42, 0xf0, 0x25, 1, 2]))).toBe(0) // MPEG-TS sync byte
    expect(initEnd(concat([ftyp, moof]))).toBe(0)
    expect(initEnd(Uint8Array.from([0, 0, 0, 4, ...[...'ftyp'].map((c) => c.charCodeAt(0))]))).toBe(0) // size < 8
    expect(INIT_CAP).toBeGreaterThan(avcInit.length)
  })
})

describe('codecFrom', () => {
  it('H.264 from avcC', () => expect(codecFrom(avcInit)).toBe('avc1.640028'))
  it('H.265 from hvcC (Main, tier L, level 3.1)', () => {
    // version 1; profile_space 0, tier 0, profile_idc 1; compat flags 0x60000000; constraints B0 00 00 00 00 00; level 93
    const hvcC = box('hvcC', [1, 0x01, 0x60, 0, 0, 0, 0xb0, 0, 0, 0, 0, 0, 93, 0xf0])
    expect(codecFrom(concat([ftyp, box('moov', box('hvc1', hvcC))]))).toBe('hvc1.1.6.L93.B0')
    expect(codecFrom(concat([ftyp, box('moov', box('hev1', hvcC))]))).toBe('hev1.1.6.L93.B0')
    // Main 10, high tier, level 5.1, no constraint bytes
    expect(codecFrom(concat([ftyp, box('moov', box('hvc1', box('hvcC', [1, 0x22, 0x20, 0, 0, 0, 0, 0, 0, 0, 0, 0, 153])))]))).toBe('hvc1.2.4.H153')
  })
  it('null for other codecs or a truncated box', () => {
    expect(codecFrom(concat([ftyp, box('moov', box('mp4v', [0, 0]))]))).toBeNull()
    expect(codecFrom(concat([ftyp, box('moov', box('avcC', [1, 0x64]))]).subarray(0, -1))).toBeNull()
  })
})

describe('MSE buffer decisions', () => {
  it('jumps to the live edge only when lagging > 1.2 s', () => {
    expect(liveEdge(10, 9)).toBeNull()
    expect(liveEdge(10, 8.5)).toBeCloseTo(9.85)
  })
  it('trims > 30 s behind the playhead down to 10 s; quota trim keeps 2 s', () => {
    expect(trimRange(0, 30)).toBeNull()
    expect(trimRange(5, 40)).toEqual([5, 30])
    expect(trimRange(0, 5, true)).toEqual([0, 3])
    expect(trimRange(0, 1.5, true)).toBeNull() // nothing left to free
  })
})
