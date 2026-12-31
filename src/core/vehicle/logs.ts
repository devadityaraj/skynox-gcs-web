import { sleep } from '../util/emitter'
import type { Vehicle } from './Vehicle'

export interface LogEntry { id: number; numLogs: number; lastLogNum: number; timeUtc: number; size: number }

export interface LogDownloadProgress { id: number; received: number; size: number; rate: number; eta: number }

/** Partial download state so an interrupted transfer can resume from the last good block. */
export interface LogResumeState { id: number; size: number; data: Uint8Array; have: Uint8Array }

const BLOCK = 90

/** MAVLink log transfer microservice (LOG_REQUEST_LIST / LOG_REQUEST_DATA / LOG_DATA). */
export class LogManager {
  busy = false
  constructor(private v: Vehicle) {}

  async list(signal?: AbortSignal): Promise<LogEntry[]> {
    const v = this.v
    const entries = new Map<number, LogEntry>()
    let total = -1
    let last = Date.now()
    const off = v.onMsg('LOG_ENTRY', (p) => {
      const m = p.msg
      total = m.num_logs
      last = Date.now()
      if (m.num_logs > 0) entries.set(m.id, { id: m.id, numLogs: m.num_logs, lastLogNum: m.last_log_num, timeUtc: m.time_utc, size: m.size })
    })
    try {
      for (let attempt = 0; attempt < 3 && total < 0; attempt++) {
        v.send('LOG_REQUEST_LIST', { start: 0, end: 0xffff })
        const t0 = Date.now()
        while (total < 0 && Date.now() - t0 < 3000) await sleep(50, signal)
      }
      if (total < 0) throw new Error('Vehicle did not answer the log list request')
      while (entries.size < total && Date.now() - last < 1500) await sleep(50, signal)
      // request missing entries individually
      if (entries.size < total && entries.size > 0) {
        const ids = [...entries.keys()]
        const lo = Math.min(...ids), hi = Math.max(...ids)
        for (let id = lo; id <= hi; id++) if (!entries.has(id)) v.send('LOG_REQUEST_LIST', { start: id, end: id })
        const t0 = Date.now()
        while (entries.size < total && Date.now() - t0 < 2000) await sleep(50, signal)
      }
      return [...entries.values()].sort((a, b) => a.id - b.id)
    } finally { off() }
  }

  /**
   * Download one log. Supports pause (abort + keep resume state) and lost-packet re-requests.
   * Pass `resume` from a previous interrupted attempt to continue where it stopped.
   */
  async download(entry: { id: number; size: number }, onProgress?: (p: LogDownloadProgress) => void, signal?: AbortSignal, resume?: LogResumeState): Promise<Uint8Array> {
    if (this.busy) throw new Error('A log download is already running')
    this.busy = true
    const v = this.v
    const size = entry.size
    const nBlocks = Math.ceil(size / BLOCK)
    const state: LogResumeState = resume && resume.id === entry.id && resume.size === size ? resume : { id: entry.id, size, data: new Uint8Array(size), have: new Uint8Array(nBlocks) }
    this.lastResume = state
    let received = state.have.reduce((a, b) => a + b, 0) * BLOCK
    let lastRx = Date.now()
    const t0 = Date.now()
    const startBytes = received
    const off = v.onMsg('LOG_DATA', (p) => {
      const m = p.msg
      if (m.id !== entry.id || m.count === 0) return
      const blk = Math.floor(m.ofs / BLOCK)
      if (blk >= nBlocks || state.have[blk]) return
      const n = Math.min(m.count, size - m.ofs)
      state.data.set((m.data as number[]).slice(0, n), m.ofs)
      state.have[blk] = 1
      received += BLOCK
      lastRx = Date.now()
    })
    const report = () => {
      const dt = (Date.now() - t0) / 1000
      const rate = dt > 0 ? (received - startBytes) / dt : 0
      onProgress?.({ id: entry.id, received: Math.min(received, size), size, rate, eta: rate > 0 ? (size - received) / rate : Infinity })
    }
    try {
      const missingRanges = () => {
        const ranges: [number, number][] = []
        let start = -1
        for (let b = 0; b <= nBlocks; b++) {
          const miss = b < nBlocks && !state.have[b]
          if (miss && start < 0) start = b
          if (!miss && start >= 0) { ranges.push([start, b]); start = -1 }
        }
        return ranges
      }
      let stalls = 0
      while (true) {
        const ranges = missingRanges()
        if (!ranges.length) break
        // request up to 32 ranges at a time, large contiguous first
        for (const [a, b] of ranges.slice(0, 32)) {
          v.send('LOG_REQUEST_DATA', { id: entry.id, ofs: a * BLOCK, count: Math.min((b - a) * BLOCK, size - a * BLOCK) })
        }
        lastRx = Date.now()
        const before = received
        while (Date.now() - lastRx < 700) { await sleep(100, signal); report() }
        if (received === before) { if (++stalls > 8) throw new Error('Log download stalled (link lost?)') }
        else stalls = 0
      }
      report()
      v.send('LOG_REQUEST_END', {})
      this.lastResume = undefined
      return state.data
    } finally {
      off()
      this.busy = false
    }
  }

  /** Resume state of the most recent interrupted download. */
  lastResume?: LogResumeState

  async erase() {
    this.v.send('LOG_ERASE', {})
    await sleep(500)
  }
}
