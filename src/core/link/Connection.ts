import { MavEncoder, MavParser, Signer, type MavPacket, type MessageName } from '../mavlink'
import { Emitter } from '../util/emitter'

export type LinkConfig =
  | { type: 'serial'; path: string; baud: number; label?: string }
  | { type: 'udp'; mode: 'server' | 'client' | 'broadcast'; host?: string; port: number; label?: string }
  | { type: 'tcp'; host: string; port: number; label?: string }
  | { type: 'websocket'; url: string; label?: string }
  | { type: 'ble'; label?: string }
  | { type: 'replay'; path: string; speed: number; label?: string }

export type LinkState = 'connecting' | 'connected' | 'lost' | 'closed' | 'error'

/** Byte transport abstraction (serial/udp/tcp in main process, websocket/ble in renderer, sockets in tests). */
export interface Transport {
  open(): Promise<void>
  close(): Promise<void>
  write(data: Uint8Array): void
  onData?: (d: Uint8Array) => void
  onClose?: (reason?: string) => void
}

export interface LinkStats {
  rxBytes: number
  txBytes: number
  rxPackets: number
  lost: number
  crcErrors: number
  rxRate: number // bytes/s
  txRate: number
  pktRate: number
  lossPct: number
  lastRx: number
  /** last RADIO_STATUS received on this link (a SiK radio reports only on its own link); null until one arrives */
  radio: LinkRadio | null
  /** last TIMESYNC round trip on this link, and an exponential average of it (alpha 0.25); null until measured */
  latencyMs: number | null
  latencySmoothMs: number | null
  /** 0-100, see linkQuality(); 0 when nothing parsed for 2 s */
  qualityPct: number
}

export interface LinkRadio { rssi: number; remrssi: number; noise: number; remnoise: number; txbuf: number; rxerrors: number; fixed: number; t: number }

/** One 1 Hz history sample. rssi is the weaker of rssi/remrssi (raw SiK units), null without a fresh RADIO_STATUS. */
export interface LinkSample { t: number; rssi: number | null; quality: number; lossPct: number; latencyMs: number | null; rxRate: number; txRate: number; pktRate: number }

export const HISTORY_LEN = 60

/** Weaker of local/remote RSSI (remrssi 0 = no remote report), or null when there is no RADIO_STATUS from the last 5 s. */
const weakRssi = (r: LinkRadio | null, now: number) => (r && now - r.t < 5000 ? (r.remrssi > 0 ? Math.min(r.rssi, r.remrssi) : r.rssi) : null)

/** Link quality 0-100: 100 - lossPct, capped by signal when a fresh RADIO_STATUS exists. Signal % maps the SiK RSSI
 *  (dBm = raw / 1.9 - 127) linearly from -120 dBm (0 %) to -70 dBm (100 %).
 *  ponytail: SiK scale only; other radios that send RADIO_STATUS (mLRS, ELRS via the FC) use other scales. */
export function linkQuality(lossPct: number, rssi: number | null): number {
  const loss = 100 - lossPct
  if (rssi === null) return Math.max(0, loss)
  const sig = Math.min(100, Math.max(0, (rssi / 1.9 - 127 + 120) * 2))
  return Math.max(0, Math.min(loss, sig))
}

const T0 = Date.now()

export function describeLink(c: LinkConfig): string {
  if (c.label) return c.label
  switch (c.type) {
    case 'serial': return `${c.path} @ ${c.baud}`
    case 'udp': return `UDP ${c.mode} ${c.host ?? '0.0.0.0'}:${c.port}`
    case 'tcp': return `TCP ${c.host}:${c.port}`
    case 'websocket': return c.url
    case 'ble': return 'Bluetooth LE'
    case 'replay': return `Replay ${c.path.split(/[\\/]/).pop()}`
  }
}

let nextId = 1

export class Connection extends Emitter<{
  packet: MavPacket
  state: LinkState
  rawRx: Uint8Array
  garbage: number
  /** the transport opened (first open and every reconnect) */
  open: void
}> {
  readonly id = `link${nextId++}`
  state: LinkState = 'closed'
  parser: MavParser
  encoder: MavEncoder
  stats: LinkStats = { rxBytes: 0, txBytes: 0, rxPackets: 0, lost: 0, crcErrors: 0, rxRate: 0, txRate: 0, pktRate: 0, lossPct: 0, lastRx: 0, radio: null, latencyMs: null, latencySmoothMs: null, qualityPct: 0 }
  /** last HISTORY_LEN 1 Hz samples, oldest first; mutated in place by the stats tick */
  readonly history: LinkSample[] = []
  /** TIMESYNC stamps we sent and when (ms) */
  private pings = new Map<number, number>()
  private lastStamp = 0
  autoReconnect = true
  /** last open/close error (plain text) and consecutive failed attempts, for the UI */
  lastError = ''
  attempts = 0
  nextRetryAt = 0
  private hbTimer?: ReturnType<typeof setInterval>
  private statTimer?: ReturnType<typeof setInterval>
  private reconnectTimer?: ReturnType<typeof setTimeout>
  private closing = false
  private prev = { rx: 0, tx: 0, pk: 0, lost: 0 }
  sendHeartbeat = true
  passthrough = false // when true (e.g. CLI/NSH mode) raw bytes are emitted and MAVLink parsing still runs

  constructor(public config: LinkConfig, public transport: Transport, gcsSysid = 255, gcsCompid = 190) {
    super()
    this.parser = new MavParser((p) => {
      this.stats.rxPackets++
      this.stats.lastRx = Date.now()
      this.track(p)
      this.emit('packet', p)
    })
    this.parser.onGarbage = (b) => this.emit('garbage', b)
    this.encoder = new MavEncoder(gcsSysid, gcsCompid)
    transport.onData = (d) => {
      this.stats.rxBytes += d.length
      if (this.state !== 'connected') { this.attempts = 0; this.lastError = ''; this.setState('connected') }
      this.emit('rawRx', d)
      this.parser.push(d)
    }
    transport.onClose = (reason) => this.handleClose(reason)
  }

  get label() { return describeLink(this.config) }

  setSigning(key: Uint8Array | null, linkId = 0, requireSigned = false) {
    if (key) {
      this.encoder.signer = new Signer(key, linkId)
      this.parser.signer = new Signer(key, linkId)
      this.parser.requireSigned = requireSigned
    } else {
      this.encoder.signer = undefined
      this.parser.signer = undefined
      this.parser.requireSigned = false
    }
  }

  private setState(s: LinkState) {
    if (this.state === s) return
    this.state = s
    this.emit('state', s)
  }

  async open() {
    this.closing = false
    this.setState('connecting')
    try {
      await this.transport.open()
    } catch (e) {
      this.lastError = (e as Error).message
      this.attempts++
      if (!this.closing) this.setState('error')
      this.scheduleReconnect()
      throw e
    }
    if (this.closing) { this.transport.close().catch(() => {}); throw new Error('Link closed while opening') }
    this.hbTimer = setInterval(() => {
      if (!this.sendHeartbeat) return
      this.send('HEARTBEAT', { type: 6, autopilot: 8, base_mode: 0, custom_mode: 0, system_status: 4, mavlink_version: 3 })
    }, 1000)
    this.statTimer = setInterval(() => this.updateStats(), 1000)
    this.emit('open', undefined)
  }

  private updateStats() {
    const s = this.stats
    s.lost = this.parser.stats.lost
    s.crcErrors = this.parser.stats.crcErrors
    s.rxRate = s.rxBytes - this.prev.rx
    s.txRate = s.txBytes - this.prev.tx
    s.pktRate = s.rxPackets - this.prev.pk
    const lostNow = s.lost - this.prev.lost
    s.lossPct = s.pktRate + lostNow > 0 ? (100 * lostNow) / (s.pktRate + lostNow) : 0
    this.prev = { rx: s.rxBytes, tx: s.txBytes, pk: s.rxPackets, lost: s.lost }
    const now = Date.now(), rssi = weakRssi(s.radio, now)
    s.qualityPct = now - s.lastRx > 2000 ? 0 : linkQuality(s.lossPct, rssi) // loss is only counted when a packet arrives
    this.history.push({ t: now, rssi, quality: s.qualityPct, lossPct: s.lossPct, latencyMs: s.latencyMs, rxRate: s.rxRate, txRate: s.txRate, pktRate: s.pktRate })
    if (this.history.length > HISTORY_LEN) this.history.shift()
    if (this.state === 'connected' && now - s.lastRx > 5000) this.setState('lost')
    if (this.state === 'connected' && this.config.type !== 'replay') this.ping(now)
  }

  /** TIMESYNC request with a unique ns-style stamp (ns since app start, stays exact as a double for ~100 days).
   *  The send time is kept on the monotonic performance clock so a wall-clock step cannot skew the RTT. */
  private ping(now: number) {
    const t = performance.now()
    for (const [k, sent] of this.pings) if (t - sent > 5000) this.pings.delete(k)
    const ts1 = this.lastStamp = Math.max(this.lastStamp + 1, (now - T0) * 1e6)
    this.pings.set(ts1, t)
    // ponytail: broadcast (target 0) because a Connection does not know the vehicle sysid, so every component may answer
    // and the RTT is the first reply's; target the autopilot if per-component latency is ever needed.
    this.send('TIMESYNC', { tc1: 0, ts1 })
  }

  /** Per-link state from RADIO_STATUS and replies (tc1 != 0) to our own TIMESYNC stamps; anything else is ignored. */
  private track(p: MavPacket) {
    const s = this.stats, m = p.msg, now = s.lastRx
    if (p.name === 'RADIO_STATUS') s.radio = { rssi: m.rssi, remrssi: m.remrssi, noise: m.noise, remnoise: m.remnoise, txbuf: m.txbuf, rxerrors: m.rxerrors, fixed: m.fixed, t: now }
    else if (p.name === 'TIMESYNC' && m.tc1 !== 0 && this.pings.has(m.ts1)) {
      const rtt = performance.now() - this.pings.get(m.ts1)!
      this.pings.delete(m.ts1)
      s.latencyMs = rtt
      s.latencySmoothMs = s.latencySmoothMs === null ? rtt : s.latencySmoothMs + 0.25 * (rtt - s.latencySmoothMs)
    }
  }

  private handleClose(reason?: string) {
    clearInterval(this.hbTimer)
    clearInterval(this.statTimer)
    if (this.closing) { this.setState('closed'); return }
    if (reason) this.lastError = reason
    this.setState('lost')
    this.scheduleReconnect(reason)
  }

  private scheduleReconnect(_reason?: string) {
    if (!this.autoReconnect || this.closing) return
    clearTimeout(this.reconnectTimer)
    // back off 2 s → 4 s → 8 s → 15 s so an unplugged or busy port is not hammered
    const delay = Math.min(15000, 2000 * 2 ** Math.min(3, Math.max(0, this.attempts - 1)))
    this.nextRetryAt = Date.now() + delay
    this.reconnectTimer = setTimeout(() => { this.open().catch(() => {}) }, delay)
  }

  write(data: Uint8Array) {
    if (this.state === 'closed') return
    this.stats.txBytes += data.length
    try { this.transport.write(data) } catch { /* transport reports via onClose */ }
  }

  send<N extends MessageName>(name: N, msg: Record<string, any>) {
    this.write(this.encoder.encode(name, msg))
  }

  async close() {
    this.closing = true
    clearTimeout(this.reconnectTimer)
    clearInterval(this.hbTimer)
    clearInterval(this.statTimer)
    try { await this.transport.close() } catch { /* ignore */ }
    this.setState('closed')
  }
}
