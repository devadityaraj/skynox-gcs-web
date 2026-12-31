// Connection service: serial auto-detect (VID/PID + baud probing for MAVLink / MSP / CRSF),
// auto-reconnect, connection history and per-session tlog recording.
import { create } from 'zustand'
import { gcs, toast, useApp } from '../state/app'
import { useSettings } from '../state/settings'
import { ipc, isDesktop, db, saveAs } from '../platform/bridge'
import { listWebSerialPorts, requestWebSerialPort } from '../platform/webSerial'
import { makeTransport } from '../platform/transports'
import { MavParser, tlogRecord, MavEncoder } from '../../core/mavlink'
import { BAUD_CANDIDATES, lookupUsb } from '../../core/data/usbIds'
import { describeLink, type Connection, type LinkConfig } from '../../core/link/Connection'
import { sha256 } from '../../core/mavlink/sha256'

export interface PortInfo { path: string; manufacturer?: string; serialNumber?: string; vendorId?: string; productId?: string; friendlyName?: string; pnpId?: string }
export type Detected = { protocol: 'mavlink' | 'msp' | 'crsf' | 'none'; baud: number; detail?: string }

interface ConnStore {
  ports: PortInfo[]
  scanning: boolean
  scanLog: string[]
  history: { cfg: LinkConfig; time: number; label: string; ok: boolean }[]
  lastPort: PortInfo | null
}
export const useConn = create<ConnStore>(() => ({ ports: [], scanning: false, scanLog: [], history: [], lastPort: null }))
const log = (m: string) => useConn.setState((s) => ({ scanLog: [...s.scanLog.slice(-60), m] }))

export async function listPorts(): Promise<PortInfo[]> {
  if (isDesktop) {
    const ports: PortInfo[] = await ipc.invoke('links:listPorts')
    useConn.setState({ ports })
    return ports
  }
  const ports = await listWebSerialPorts().catch(() => [])
  useConn.setState({ ports })
  return ports
}

export async function requestPort(): Promise<PortInfo> {
  const p = await requestWebSerialPort()
  const ports = await listWebSerialPorts().catch(() => [p])
  useConn.setState({ ports, lastPort: p })
  return p
}

export function portLabel(p: PortInfo) {
  const u = lookupUsb(p.vendorId, p.productId)
  return `${p.path} — ${u?.name ?? p.friendlyName ?? p.manufacturer ?? 'Serial port'}`
}

function scorePort(p: PortInfo) {
  const u = lookupUsb(p.vendorId, p.productId)
  if (!u) return /bluetooth|BTHENUM/i.test(p.pnpId ?? '') ? 1 : 2
  return { fc: 10, vcp: 9, radio: 8, bridge: 5, bootloader: 0, dfu: 0 }[u.kind]
}

// MSP v1 request: $M< size cmd payload checksum
function mspRequest(cmd: number) { return new Uint8Array([0x24, 0x4d, 0x3c, 0, cmd, cmd]) }
function crsfCrc(buf: Uint8Array, start: number, end: number) {
  let crc = 0
  for (let i = start; i < end; i++) { crc ^= buf[i]; for (let k = 0; k < 8; k++) crc = crc & 0x80 ? ((crc << 1) ^ 0xd5) & 0xff : (crc << 1) & 0xff }
  return crc
}

/** Open a port at one baud rate and look for MAVLink, MSP or CRSF traffic. */
export async function probe(path: string, baud: number, ms = 1300): Promise<Detected> {
  const t = makeTransport({ type: 'serial', path, baud })
  let mav = 0, msp = false, crsf = 0, detail = ''
  const raw: number[] = []
  const parser = new MavParser((p) => { mav++; if (p.name === 'HEARTBEAT') detail = `sys ${p.sysid}` })
  t.onData = (d) => {
    parser.push(d)
    for (const b of d) raw.push(b)
    const s = String.fromCharCode(...raw.slice(-512))
    if (s.includes('$M>') || s.includes('$X>')) msp = true
    for (let i = 0; i + 3 < raw.length; i++) {
      if ((raw[i] === 0xc8 || raw[i] === 0xee || raw[i] === 0xea) && raw[i + 1] >= 2 && raw[i + 1] <= 62 && i + 2 + raw[i + 1] <= raw.length) {
        const arr = Uint8Array.from(raw.slice(i, i + 2 + raw[i + 1]))
        if (crsfCrc(arr, 2, arr.length - 1) === arr[arr.length - 1]) crsf++
      }
    }
    if (raw.length > 4096) raw.splice(0, raw.length - 1024)
  }
  try {
    await t.open()
  } catch (e) { return { protocol: 'none', baud, detail: (e as Error).message } }
  const enc = new MavEncoder(255, 190)
  const hb = enc.encode('HEARTBEAT', { type: 6, autopilot: 8, system_status: 4, mavlink_version: 3 })
  const t0 = performance.now()
  let i = 0
  while (performance.now() - t0 < ms && !mav && !msp) {
    if (i % 4 === 0) { t.write(hb); t.write(mspRequest(1)) } // MSP_API_VERSION
    i++
    await new Promise((r) => setTimeout(r, 100))
    if (mav >= 2) break
  }
  await t.close()
  await new Promise((r) => setTimeout(r, 150))
  if (mav) return { protocol: 'mavlink', baud, detail }
  if (msp) return { protocol: 'msp', baud, detail: 'Betaflight / iNav (MSP)' }
  if (crsf > 2) return { protocol: 'crsf', baud, detail: 'CRSF / ELRS frames' }
  return { protocol: 'none', baud }
}

let autoTimer: ReturnType<typeof setInterval> | null = null
let knownPaths = new Set<string>()
let autoPaused = 0
/** Firmware flashing owns the serial ports: stop auto-connect from grabbing the bootloader port meanwhile. */
export function pauseAutoConnect(on: boolean) { autoPaused = Math.max(0, autoPaused + (on ? 1 : -1)) }

/** Scan all ports and connect to the first one speaking MAVLink. */
export async function autoConnect(opts: { quiet?: boolean; onlyNew?: boolean } = {}): Promise<Connection | null> {
  if (useConn.getState().scanning || autoPaused) return null
  useConn.setState({ scanning: true, scanLog: [] })
  try {
    const ports = (await listPorts()).filter((p) => scorePort(p) > 0)
    const busy = new Set(gcs.links.filter((l) => l.config.type === 'serial').map((l) => (l.config as any).path))
    const cands = ports.filter((p) => !busy.has(p.path) && (!opts.onlyNew || !knownPaths.has(p.path))).sort((a, b) => scorePort(b) - scorePort(a))
    if (!cands.length) { log('No candidate serial ports found'); if (!opts.quiet) toast('warn', 'No flight controller found', 'Plug in your flight controller or telemetry radio via USB.'); return null }
    for (const p of cands) {
      const u = lookupUsb(p.vendorId, p.productId)
      const bauds = u?.kind === 'radio' || u?.kind === 'bridge' ? [57600, 115200, 921600, 460800, 230400, 1500000, 38400, 19200, 9600] : u?.kind === 'fc' ? [115200] : BAUD_CANDIDATES
      for (const baud of bauds) {
        log(`Probing ${p.path} @ ${baud}…`)
        const r = await probe(p.path, baud)
        if (r.protocol === 'none') continue
        log(`✓ ${p.path} @ ${baud}: ${r.protocol.toUpperCase()} ${r.detail ?? ''}`)
        if (r.protocol === 'mavlink') {
          useConn.setState({ lastPort: p })
          return await connect({ type: 'serial', path: p.path, baud, label: `${u?.name ?? p.path} (${p.path})` }, { quiet: opts.quiet }).catch((e) => { if (isConnectCancelled(e)) return null; throw e })
        }
        if (r.protocol === 'msp') {
          toast('info', 'Betaflight / iNav board detected', `${p.path} speaks MSP — opening the FPV configurator.`)
          const { openMsp } = await import('../fpv/mspSession')
          await openMsp(p.path, baud)
          useApp.getState().open('fpv')
          return null
        }
        if (r.protocol === 'crsf') toast('info', 'CRSF receiver detected', `${p.path} carries CRSF/ELRS frames (receiver diagnostics only).`)
        break
      }
    }
    if (!opts.quiet) toast('warn', 'No MAVLink detected', 'Ports were found but none answered with MAVLink. Try Manual mode or check the baud rate.')
    return null
  } finally {
    knownPaths = new Set(useConn.getState().ports.map((p) => p.path))
    useConn.setState({ scanning: false })
  }
}

/** Watch for newly plugged USB devices previously paired with Web Serial. */
export function startAutoWatch() {
  if (autoTimer) return
  if (isDesktop) {
    listPorts().then((p) => (knownPaths = new Set(p.map((x) => x.path))))
    autoTimer = setInterval(async () => {
      if (!useSettings.getState().connection.auto || useConn.getState().scanning || autoPaused) return
      const ports = await listPorts().catch(() => [])
      const fresh = ports.filter((p) => !knownPaths.has(p.path) && scorePort(p) >= 5)
      knownPaths = new Set(ports.map((p) => p.path))
      if (fresh.length && !gcs.links.some((l) => l.state === 'connected')) {
        await new Promise((r) => setTimeout(r, 1200)) // let the USB device settle
        autoConnect({ quiet: true, onlyNew: false })
      }
    }, 2000)
    return
  }
  const nav = typeof navigator !== 'undefined' ? (navigator as any) : undefined
  if (!nav?.serial?.addEventListener) return
  nav.serial.addEventListener('connect', async () => {
    await listPorts()
    if (useSettings.getState().connection.auto && !useConn.getState().scanning && !autoPaused && !gcs.links.some((l) => l.state === 'connected')) {
      setTimeout(() => autoConnect({ quiet: true }), 800)
    }
  })
  nav.serial.addEventListener('disconnect', () => { listPorts().catch(() => {}) })
  autoTimer = setInterval(() => {}, 1 << 30) // mark watcher initialized
}

const tlogs = new Map<string, { path: string; buf: Uint8Array[]; chunks: Uint8Array[]; bytes: number; timer?: ReturnType<typeof setInterval>; webOnly?: boolean }>()
gcs.onRawPacket = (link, p) => {
  const t = tlogs.get(link.id)
  if (t) {
    const rec = tlogRecord(p.raw, p.time)
    t.buf.push(rec)
    if (t.webOnly && t.bytes < 64 * 1024 * 1024) {
      t.chunks.push(rec)
      t.bytes += rec.byteLength
    }
  }
}

async function startTlog(link: Connection) {
  if (!useSettings.getState().connection.tlog || link.config.type === 'replay') return
  const d = new Date()
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}_${String(d.getHours()).padStart(2, '0')}-${String(d.getMinutes()).padStart(2, '0')}-${String(d.getSeconds()).padStart(2, '0')}`
  const filename = `${stamp}_${link.label.replace(/[^\w.-]+/g, '_').slice(0, 40)}.tlog`
  if (isDesktop) {
    const { paths } = await import('../platform/bridge')
    const dir = (await paths()).tlogs
    const path = `${dir}/${filename}`
    await ipc.invoke('stream:open', path)
    if (link.state === 'closed') { ipc.invoke('stream:close', path); return }
    const entry = {
      path,
      buf: [] as Uint8Array[],
      chunks: [] as Uint8Array[],
      bytes: 0,
      timer: setInterval(() => {
        if (!entry.buf.length) return
        const total = entry.buf.reduce((a, b) => a + b.length, 0)
        const out = new Uint8Array(total)
        let o = 0
        for (const b of entry.buf) { out.set(b, o); o += b.length }
        entry.buf = []
        ipc.send('stream:write', path, out)
      }, 250),
    }
    tlogs.set(link.id, entry)
    return
  }
  tlogs.set(link.id, { path: filename, buf: [], chunks: [], bytes: 0, webOnly: true })
}
export function stopTlog(linkId: string) {
  const t = tlogs.get(linkId)
  if (!t) return
  if (t.timer) clearInterval(t.timer)
  if (t.webOnly) {
    if (t.chunks.length > 0) {
      const out = new Uint8Array(t.bytes)
      let o = 0
      for (const c of t.chunks) { out.set(c, o); o += c.length }
      saveAs(t.path, out).catch(() => {})
      toast('ok', 'Telemetry log downloaded', t.path)
    }
  } else {
    ipc.invoke('stream:close', t.path)
  }
  tlogs.delete(linkId)
}
export const currentTlog = (linkId: string) => tlogs.get(linkId)?.path

/** Key of the "Connection failed" crit toast for a link config, cleared once that link opens (e.g. on an auto-reconnect retry). */
export const connectFailedKey = (cfg: LinkConfig) => `connect-failed:${describeLink(cfg)}`

// one tlog per link, started on its first successful open (also when that only happens on a reconnect retry)
gcs.on('linkOpened', (link) => {
  useApp.getState().dismissKey(connectFailedKey(link.config))
  link.on('state', (st) => { if (st === 'closed') stopTlog(link.id) })
  startTlog(link).catch((e) => toast('warn', 'Telemetry log not started', (e as Error).message))
})
// main process closed a tlog stream after a failed write (disk full, permissions…)
ipc.on('stream:error', (e: { path: string; message: string }) => {
  for (const [id, t] of tlogs) {
    if (t.path !== e.path) continue
    stopTlog(id)
    const armed = [...gcs.vehicles.values()].some((v) => v.state.armed)
    toast(armed ? 'crit' : 'warn', `Telemetry log stopped: ${e.message}`, e.path)
  }
})

/** connect() rejected because the link was closed (disconnect / cancel) while it was still opening. */
export const isConnectCancelled = (e: unknown) => (e as Error)?.message === 'Link closed while opening'

export async function connect(cfg: LinkConfig, opts: { quiet?: boolean } = {}): Promise<Connection> {
  const s = useSettings.getState()
  gcs.sysid = s.connection.gcsSysid
  const key = s.connection.signingKey
  try {
    const link = await gcs.connect(cfg, key ? { signing: { key: sha256(new TextEncoder().encode(key)), linkId: 0, requireSigned: s.connection.requireSigned } } : {})
    addHistory(cfg, true)
    if (!opts.quiet) toast('ok', 'Link open', describeLink(cfg), 2500)
    return link
  } catch (e) {
    if (!isConnectCancelled(e)) addHistory(cfg, false)
    throw e
  }
}

export async function disconnect(link: Connection) {
  stopTlog(link.id)
  await gcs.disconnect(link)
}

function addHistory(cfg: LinkConfig, ok: boolean) {
  const h = [{ cfg, time: Date.now(), label: describeLink(cfg), ok }, ...useConn.getState().history.filter((x) => describeLink(x.cfg) !== describeLink(cfg))].slice(0, 30)
  useConn.setState({ history: h })
  db.set('connection', 'history', h)
}
db.get('connection', 'history').then((h) => { if (h) useConn.setState({ history: h }) }).catch(() => {})
