// Onboard dataflash (blackbox) download loop, kept pure for tests/ui-fpv-blackbox.test.ts.

/** Read `total` bytes in chunks from address 0. A reply for another address (a late answer to an earlier, timed-out request) is
 *  retried up to `retries` times per chunk; any other error throws. An empty reply ends the read early: `complete` is then false. */
export async function readDataflash(read: (addr: number) => Promise<Uint8Array>, total: number, onProgress: (done: number) => void, retries = 3) {
  const once = async (addr: number, left: number): Promise<Uint8Array> => {
    try { return await read(addr) } catch (e) { if (left > 0 && /^Dataflash reply for /.test((e as Error).message)) return once(addr, left - 1); throw e }
  }
  const buf = new Uint8Array(total)
  for (let a = 0; a < total;) {
    const d = await once(a, retries)
    if (!d.length) return { data: buf.slice(0, a), complete: false }
    buf.set(d.subarray(0, total - a), a)
    a += d.length
    onProgress(Math.min(a, total))
  }
  return { data: buf, complete: true }
}
