// Browser-native transports: Web Serial (USB/radios/MSP/NMEA), WebSocket, Web Bluetooth (BLE),
// and in-browser .tlog replay.
import type { LinkConfig, Transport } from '../../core/link/Connection'
import { files } from './bridge'
import { webSerialTransport } from './webSerial'
import { parseTlog, type MavPacket } from '../../core/mavlink'

function wsTransport(cfg: Extract<LinkConfig, { type: 'websocket' }>): Transport {
  let ws: WebSocket | null = null
  const t: Transport = {
    open: () => new Promise((resolve, reject) => {
      try {
        ws = new WebSocket(cfg.url)
      } catch (e) {
        return reject(new Error(`Invalid WebSocket URL "${cfg.url}": ${(e as Error).message}`))
      }
      ws.binaryType = 'arraybuffer'
      ws.onopen = () => resolve()
      ws.onerror = () => reject(new Error(`WebSocket ${cfg.url} failed. Make sure the endpoint is reachable (use wss:// when hosted on HTTPS).`))
      ws.onmessage = (e) => { if (e.data instanceof ArrayBuffer) t.onData?.(new Uint8Array(e.data)) }
      ws.onclose = () => t.onClose?.('closed')
    }),
    async close() { ws?.close() },
    write(d) { if (ws?.readyState === 1) ws.send(d as Uint8Array<ArrayBuffer>) },
  }
  return t
}

// Nordic UART Service, used by ESP32/HM-10 style BLE MAVLink bridges
const NUS = '6e400001-b5a3-f393-e0a9-e50e24dcca9e'
const NUS_RX = '6e400002-b5a3-f393-e0a9-e50e24dcca9e'
const NUS_TX = '6e400003-b5a3-f393-e0a9-e50e24dcca9e'
const HM10 = 0xffe0, HM10_CH = 0xffe1

function bleTransport(): Transport {
  let rx: any = null
  let dev: any = null
  const queue: Uint8Array[] = []
  let writing = false
  const pump = async () => {
    if (writing || !rx) return
    writing = true
    while (queue.length) {
      const chunk = queue.shift()!
      for (let i = 0; i < chunk.length; i += 180) await rx.writeValueWithoutResponse(chunk.subarray(i, i + 180)).catch(() => {})
    }
    writing = false
  }
  const t: Transport = {
    async open() {
      const bt = (navigator as any).bluetooth
      if (!bt) throw new Error('Web Bluetooth is not available in this browser. Use Chrome or Edge over HTTPS (or localhost).')
      dev = await bt.requestDevice({ acceptAllDevices: true, optionalServices: [NUS, HM10] })
      const server = await dev.gatt.connect()
      let txc: any
      try {
        const svc = await server.getPrimaryService(NUS)
        rx = await svc.getCharacteristic(NUS_RX)
        txc = await svc.getCharacteristic(NUS_TX)
      } catch {
        const svc = await server.getPrimaryService(HM10)
        rx = txc = await svc.getCharacteristic(HM10_CH)
      }
      await txc.startNotifications()
      txc.addEventListener('characteristicvaluechanged', (e: any) => t.onData?.(new Uint8Array(e.target.value.buffer)))
      dev.addEventListener('gattserverdisconnected', () => t.onClose?.('BLE disconnected'))
    },
    async close() { dev?.gatt?.disconnect() },
    write(d) { queue.push(d); pump() },
  }
  return t
}

/** Optional in-memory replay buffer cache (also backed by virtual files in bridge.ts). */
const replayBuffers = new Map<string, Uint8Array>()
export function registerReplayData(path: string, data: Uint8Array) {
  replayBuffers.set(path, data)
}

/** Replays a .tlog at original timing as a virtual link. */
export const replayControl = {
  packets: [] as MavPacket[],
  index: 0,
  speed: 1,
  paused: false,
  startWall: 0,
  startLog: 0,
  duration: 0,
  listeners: new Set<() => void>(),
  seek(frac: number) {
    const target = this.packets[0]?.time + frac * this.duration
    this.index = Math.max(0, this.packets.findIndex((p) => p.time >= target))
    this.startWall = performance.now()
    this.startLog = this.packets[this.index]?.time ?? 0
  },
  get progress() { return this.duration ? ((this.packets[this.index]?.time ?? 0) - (this.packets[0]?.time ?? 0)) / this.duration : 0 },
}

function replayTransport(cfg: Extract<LinkConfig, { type: 'replay' }>): Transport {
  let timer: ReturnType<typeof setInterval> | null = null
  const rc = replayControl
  const t: Transport = {
    async open() {
      const data = replayBuffers.get(cfg.path) ?? await files.read(cfg.path)
      rc.packets = parseTlog(data)
      if (!rc.packets.length) throw new Error('No MAVLink packets found in log')
      rc.index = 0
      rc.speed = cfg.speed || 1
      rc.paused = false
      rc.duration = rc.packets[rc.packets.length - 1].time - rc.packets[0].time
      rc.startWall = performance.now()
      rc.startLog = rc.packets[0].time
      timer = setInterval(() => {
        if (rc.paused) { rc.startWall = performance.now(); rc.startLog = rc.packets[rc.index]?.time ?? rc.startLog; return }
        const logNow = rc.startLog + (performance.now() - rc.startWall) * rc.speed
        const chunks: Uint8Array[] = []
        while (rc.index < rc.packets.length && rc.packets[rc.index].time <= logNow) chunks.push(rc.packets[rc.index++].raw)
        for (const c of chunks) t.onData?.(c)
        rc.listeners.forEach((f) => f())
        if (rc.index >= rc.packets.length) { rc.paused = true }
      }, 20)
    },
    async close() { if (timer) clearInterval(timer) },
    write() { /* replay is read-only */ },
  }
  return t
}

function unsupportedSocketTransport(proto: 'UDP' | 'TCP'): Transport {
  return {
    async open() {
      throw new Error(
        `Direct ${proto} links are available on the Skynox GCS Desktop App only. Only USB / Serial (plus Bluetooth LE, WebSocket, and .tlog replay) are available in the browser beta.`,
      )
    },
    async close() {},
    write() {},
  }
}

export function makeTransport(cfg: LinkConfig): Transport {
  switch (cfg.type) {
    case 'serial': return webSerialTransport(cfg.path, cfg.baud)
    case 'udp': return unsupportedSocketTransport('UDP')
    case 'tcp': return unsupportedSocketTransport('TCP')
    case 'websocket': return wsTransport(cfg)
    case 'ble': return bleTransport()
    case 'replay': return replayTransport(cfg)
  }
}

/** Raw TCP streams are not available directly in a browser tab. */
export function rawTcp(_host: string, _port: number, _onData: (d: Uint8Array) => void, _onClose: (r?: string) => void): Transport {
  return unsupportedSocketTransport('TCP')
}
