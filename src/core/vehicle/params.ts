import { E, type MavPacket } from '../mavlink'
import { Emitter, sleep } from '../util/emitter'
import type { Vehicle } from './Vehicle'
import { resolveAlias } from '../data/paramAliases'

export interface ParamEntry { name: string; value: number; type: number; index: number }
export type ParamLoadState = 'idle' | 'loading' | 'ready' | 'partial' | 'error'

const f32 = new Float32Array(1)
const u32 = new Uint32Array(f32.buffer)
const i32 = new Int32Array(f32.buffer)

/** Parameter microservice: full download with gap filling, set with echo confirmation. */
export class ParamManager extends Emitter<{ progress: number; loaded: void; changed: ParamEntry; state: ParamLoadState }> {
  params = new Map<string, ParamEntry>()
  count = 0
  state: ParamLoadState = 'idle'
  bytewise = false
  /** values when params were first downloaded this session (for "modified since connect") */
  initial = new Map<string, number>()
  private got = new Set<number>()
  private lastRx = 0
  private loading?: Promise<void>

  constructor(private v: Vehicle) {
    super()
    v.onMsg('PARAM_VALUE', (p) => this.onValue(p))
  }

  get progress() { return this.count ? this.got.size / this.count : 0 }
  get list(): ParamEntry[] { return [...this.params.values()].sort((a, b) => a.name.localeCompare(b.name)) }
  get(name: string): number | undefined { return this.params.get(name)?.value }
  has(name: string) { return this.params.has(name) }

  /** Resolve a semantic key (see data/paramAliases) to the name used by this firmware. */
  resolve(key: string): string | undefined { return resolveAlias(key, (n) => this.params.has(n))?.name }
  /** Read a semantic key in its canonical unit (e.g. 'rtlAlt' in metres regardless of firmware version). */
  getAlias(key: string): number | undefined {
    const a = resolveAlias(key, (n) => this.params.has(n))
    if (!a) return undefined
    return (this.params.get(a.name)!.value) * (a.scale ?? 1)
  }
  /** Write a semantic key given in its canonical unit. */
  async setAlias(key: string, canonical: number, signal?: AbortSignal): Promise<number> {
    const a = resolveAlias(key, (n) => this.params.has(n))
    if (!a) throw new Error(`Parameter "${key}" is not available on this firmware`)
    const stored = canonical / (a.scale ?? 1)
    return (await this.set(a.name, stored, signal)) * (a.scale ?? 1)
  }

  private decode(raw: number, type: number): number {
    if (!this.bytewise) return raw
    f32[0] = raw
    switch (type) {
      case E.MAV_PARAM_TYPE.UINT8: return u32[0] & 0xff
      case E.MAV_PARAM_TYPE.INT8: return (i32[0] << 24) >> 24
      case E.MAV_PARAM_TYPE.UINT16: return u32[0] & 0xffff
      case E.MAV_PARAM_TYPE.INT16: return (i32[0] << 16) >> 16
      case E.MAV_PARAM_TYPE.UINT32: return u32[0]
      case E.MAV_PARAM_TYPE.INT32: return i32[0]
      default: return raw
    }
  }
  private encode(value: number, type: number): number {
    if (!this.bytewise || type === E.MAV_PARAM_TYPE.REAL32) return value
    if (type === E.MAV_PARAM_TYPE.UINT32 || type === E.MAV_PARAM_TYPE.UINT8 || type === E.MAV_PARAM_TYPE.UINT16) u32[0] = value >>> 0
    else i32[0] = value | 0
    return f32[0]
  }

  private onValue(p: MavPacket) {
    if (p.compid !== this.v.compid) return
    const m = p.msg
    const name: string = m.param_id
    const value = this.decode(m.param_value, m.param_type)
    const e: ParamEntry = { name, value: Number.isInteger(value) ? value : Number(value.toPrecision(7)), type: m.param_type, index: m.param_index }
    const prev = this.params.get(name)
    if (prev && e.index === 65535) e.index = prev.index
    this.params.set(name, e)
    if (!this.initial.has(name)) this.initial.set(name, e.value)
    if (m.param_count && m.param_count !== 65535) this.count = m.param_count
    if (m.param_index !== 65535) this.got.add(m.param_index)
    this.lastRx = Date.now()
    if (this.state === 'loading') this.emit('progress', this.progress)
    if (prev && prev.value !== e.value) this.emit('changed', e)
    else if (!prev && this.state === 'ready') this.emit('changed', e)
  }

  private setState(s: ParamLoadState) { this.state = s; this.emit('state', s); this.v.touch() }

  /** Download the complete parameter set. */
  fetchAll(signal?: AbortSignal): Promise<void> {
    if (this.loading) return this.loading
    this.loading = this.doFetch(signal).finally(() => { this.loading = undefined })
    return this.loading
  }

  private async doFetch(signal?: AbortSignal) {
    this.setState('loading')
    this.got.clear()
    this.count = 0
    const v = this.v
    let tries = 0
    // initial request until we start receiving
    while (!this.count && tries < 5) {
      v.send('PARAM_REQUEST_LIST', {})
      const start = Date.now()
      while (!this.count && Date.now() - start < 2000) await sleep(50, signal)
      tries++
    }
    if (!this.count) { this.setState('error'); throw new Error('Vehicle did not respond to parameter request') }
    // wait for the stream to go quiet
    while (this.got.size < this.count && Date.now() - this.lastRx < 1000) await sleep(50, signal)
    // fill gaps
    for (let round = 0; round < 10 && this.got.size < this.count; round++) {
      const missing: number[] = []
      for (let i = 0; i < this.count; i++) if (!this.got.has(i)) missing.push(i)
      for (let k = 0; k < missing.length; k++) {
        v.send('PARAM_REQUEST_READ', { param_id: '', param_index: missing[k] })
        if (k % 10 === 9) await sleep(20, signal)
      }
      const start = Date.now()
      while (this.got.size < this.count && Date.now() - start < 1500) await sleep(50, signal)
    }
    this.setState(this.got.size >= this.count ? 'ready' : 'partial')
    this.emit('loaded', undefined)
  }

  /** Read a single parameter from the vehicle. */
  async refresh(name: string, signal?: AbortSignal): Promise<number> {
    for (let i = 0; i < 3; i++) {
      this.v.send('PARAM_REQUEST_READ', { param_id: name, param_index: -1 })
      try {
        const p = await this.v.msg.waitFor('PARAM_VALUE', (x) => x.msg.param_id === name, 1500, signal)
        return this.decode(p.msg.param_value, p.msg.param_type)
      } catch (e) { if (signal?.aborted) throw e }
    }
    throw new Error(`Parameter ${name} not found`)
  }

  /** Write a parameter and wait for the vehicle to echo the new value. */
  async set(name: string, value: number, signal?: AbortSignal): Promise<number> {
    const existing = this.params.get(name)
    if (!existing && (this.state === 'ready' || this.state === 'partial')) throw new Error(`Unknown parameter ${name} on this firmware`)
    const type = existing?.type ?? E.MAV_PARAM_TYPE.REAL32
    if (!Number.isFinite(value)) throw new Error(`Invalid value for ${name}`)
    for (let i = 0; i < 4; i++) {
      this.v.send('PARAM_SET', { param_id: name, param_value: this.encode(value, type), param_type: type })
      try {
        const p = await this.v.msg.waitFor('PARAM_VALUE', (x) => x.msg.param_id === name, 1500, signal)
        const got = this.decode(p.msg.param_value, p.msg.param_type)
        if (Math.abs(got - value) > Math.max(1e-6, Math.abs(value) * 1e-5)) {
          throw new Error(`${name}: vehicle kept ${got} (rejected ${value})`)
        }
        return got
      } catch (e) {
        if (signal?.aborted || (e as Error).message.includes('rejected')) throw e
      }
    }
    throw new Error(`No response writing ${name}`)
  }

  /** Write many parameters sequentially; returns failures. */
  async setMany(values: Record<string, number>, onProgress?: (done: number, total: number) => void, signal?: AbortSignal) {
    const entries = Object.entries(values)
    const failed: { name: string; error: string }[] = []
    let i = 0
    for (const [k, val] of entries) {
      try { await this.set(k, val, signal) } catch (e) { failed.push({ name: k, error: (e as Error).message }) }
      onProgress?.(++i, entries.length)
    }
    return failed
  }

  /** Reset all parameters to defaults (ArduPilot: MAV_CMD_PREFLIGHT_STORAGE param1=2). Requires reboot. */
  resetToDefaults() {
    return this.v.cmd.run(E.MAV_CMD.PREFLIGHT_STORAGE, [2, -1, 0, 0, 0, 0, 0])
  }
}

// ---------------- parameter file formats ----------------
export function exportParamFile(params: ParamEntry[], format: 'param' | 'json' = 'param', header = ''): string {
  if (format === 'json') return JSON.stringify(Object.fromEntries(params.map((p) => [p.name, p.value])), null, 2)
  return (header ? header.split('\n').map((l) => `# ${l}`).join('\n') + '\n' : '') +
    params.map((p) => `${p.name},${Number.isInteger(p.value) ? p.value : +p.value.toPrecision(7)}`).join('\n') + '\n'
}

/** Parses Mission Planner (.param: NAME,VALUE), QGC (.params: sys comp NAME VALUE TYPE), space-separated (.parm) and JSON. */
export function parseParamFile(text: string): Record<string, number> {
  const out: Record<string, number> = {}
  const t = text.trim()
  if (t.startsWith('{')) {
    const j = JSON.parse(t)
    for (const [k, v] of Object.entries(j)) if (typeof v === 'number') out[k] = v
    return out
  }
  for (const raw of t.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim()
    if (!line) continue
    const parts = line.split(/[\s,\t]+/).filter(Boolean)
    if (parts.length >= 5 && /^\d+$/.test(parts[0]) && /^\d+$/.test(parts[1])) out[parts[2]] = Number(parts[3]) // QGC
    else if (parts.length >= 2 && /^[A-Z0-9_]+$/i.test(parts[0]) && Number.isFinite(Number(parts[1]))) out[parts[0]] = Number(parts[1])
  }
  return out
}

export interface ParamDiff { name: string; a?: number; b?: number }
export function diffParams(a: Record<string, number>, b: Record<string, number>): ParamDiff[] {
  const names = new Set([...Object.keys(a), ...Object.keys(b)])
  const out: ParamDiff[] = []
  for (const n of [...names].sort()) {
    const x = a[n], y = b[n]
    if (x === undefined || y === undefined || Math.abs(x - y) > Math.max(1e-6, Math.abs(x) * 1e-5)) out.push({ name: n, a: x, b: y })
  }
  return out
}
