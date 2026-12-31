import { Connection, type LinkConfig, type LinkState, type Transport } from './link/Connection'
import { Vehicle, isAutopilotHeartbeat } from './vehicle/Vehicle'
import type { MavPacket } from './mavlink'
import { Emitter } from './util/emitter'
import type { StatusText } from './vehicle/types'

export type TransportFactory = (cfg: LinkConfig) => Transport

export interface GcsEvents {
  vehicles: Vehicle[]
  active: Vehicle | null
  links: Connection[]
  linkState: { link: Connection; state: LinkState }
  /** a link's transport opened for the first time (also when that happens on an auto-reconnect retry after connect() threw) */
  linkOpened: Connection
  statustext: { vehicle: Vehicle; text: StatusText }
  vehicleAdded: Vehicle
  packet: { link: Connection; packet: MavPacket }
}

/** Owns every link and every vehicle. UI and AI read vehicle state from here (single source of truth). */
export class Gcs extends Emitter<GcsEvents> {
  links: Connection[] = []
  vehicles = new Map<number, Vehicle>()
  active: Vehicle | null = null
  sysid = 255
  compid = 190
  onRawPacket?: (link: Connection, p: MavPacket) => void

  constructor(public transportFactory: TransportFactory) { super() }

  /** `signing` is applied before the first open, so it also covers a link that only comes up on a reconnect retry. */
  async connect(cfg: LinkConfig, opts: { autoReconnect?: boolean; signing?: { key: Uint8Array; linkId?: number; requireSigned?: boolean } } = {}): Promise<Connection> {
    const link = new Connection(cfg, this.transportFactory(cfg), this.sysid, this.compid)
    link.autoReconnect = opts.autoReconnect ?? cfg.type !== 'replay'
    if (opts.signing) link.setSigning(opts.signing.key, opts.signing.linkId, opts.signing.requireSigned)
    link.once('open', () => this.emit('linkOpened', link))
    this.links.push(link)
    link.on('packet', (p) => this.route(link, p))
    link.on('state', (state) => this.emit('linkState', { link, state }))
    this.emit('links', [...this.links])
    try {
      await link.open()
    } catch (e) {
      if (!link.autoReconnect) await this.disconnect(link)
      throw e
    }
    return link
  }

  async disconnect(link: Connection) {
    await link.close()
    this.links = this.links.filter((l) => l !== link)
    for (const [id, v] of this.vehicles) {
      v.forgetLink(link)
      if (v.conn === link) {
        const alt = this.links.find((l) => l.stats.lastRx > Date.now() - 5000)
        if (alt) v.conn = alt
        else { v.dispose(); this.vehicles.delete(id) }
      }
    }
    if (this.active && !this.vehicles.has(this.active.sysid)) this.setActive([...this.vehicles.values()][0] ?? null)
    this.emit('links', [...this.links])
    this.emit('vehicles', [...this.vehicles.values()])
  }

  async disconnectAll() {
    for (const l of [...this.links]) await this.disconnect(l)
  }

  setActive(v: Vehicle | null) {
    this.active = v
    this.emit('active', v)
  }

  private route(link: Connection, p: MavPacket) {
    this.onRawPacket?.(link, p)
    this.emit('packet', { link, packet: p })
    if (p.sysid === this.sysid) return // our own / other GCS echo
    let v = this.vehicles.get(p.sysid)
    if (!v) {
      if (p.name !== 'HEARTBEAT' || !isAutopilotHeartbeat(p.msg)) return
      v = new Vehicle(link, p.sysid, p.compid)
      this.vehicles.set(p.sysid, v)
      const veh = v
      v.on('statustext', (text) => this.emit('statustext', { vehicle: veh, text }))
      this.emit('vehicleAdded', v)
      this.emit('vehicles', [...this.vehicles.values()])
      if (!this.active) this.setActive(v)
    }
    v.handle(p, link) // redundant links: Vehicle picks the primary link and fails over (see Vehicle.handle)
  }
}
