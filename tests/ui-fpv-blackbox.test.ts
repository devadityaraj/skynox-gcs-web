import { describe, it, expect } from 'vitest'
import { readDataflash } from '../src/ui/fpv/blackbox'

const mismatch = (got: number, asked: number) => new Error(`Dataflash reply for 0x${got.toString(16)}, asked 0x${asked.toString(16)}`)
const flash = (n: number) => Uint8Array.from({ length: n }, (_, i) => i & 0xff)

describe('blackbox download', () => {
  it('reads every chunk and clips the last one to the used size', async () => {
    const src = flash(10000), seen: number[] = []
    const r = await readDataflash(async (a) => src.slice(a, a + 4096), 9000, (d) => seen.push(d))
    expect(r.complete).toBe(true)
    expect(r.data).toEqual(src.slice(0, 9000))
    expect(seen).toEqual([4096, 8192, 9000])
  })
  it('retries a reply for the wrong address, bounded', async () => {
    const src = flash(8192)
    let fails = 2
    const r = await readDataflash(async (a) => { if (a === 4096 && fails-- > 0) throw mismatch(0, a); return src.slice(a, a + 4096) }, 8192, () => {})
    expect(r).toEqual({ data: src, complete: true })
    await expect(readDataflash(async (a) => { throw mismatch(0, a) }, 8192, () => {}, 3)).rejects.toThrow(/Dataflash reply for/)
    let calls = 0
    await readDataflash(async (a) => { calls++; throw mismatch(0, a) }, 8192, () => {}, 3).catch(() => {})
    expect(calls).toBe(4)
  })
  it('other errors are not retried', async () => {
    let calls = 0
    await expect(readDataflash(async () => { calls++; throw new Error('MSP timeout') }, 100, () => {})).rejects.toThrow('MSP timeout')
    expect(calls).toBe(1)
  })
  it('an empty reply ends the download as incomplete with only the bytes read', async () => {
    const src = flash(4096)
    const r = await readDataflash(async (a) => src.slice(a, a + 4096), 8192, () => {})
    expect(r.complete).toBe(false)
    expect(r.data).toEqual(src)
    expect(r.data.buffer.byteLength).toBe(4096) // a copy, not a view of the full-size buffer
  })
})
