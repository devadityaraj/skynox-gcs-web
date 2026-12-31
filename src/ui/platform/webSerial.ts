// Web Serial API helper and Transport for Chromium-based browsers (Chrome, Edge, Opera).
import type { Transport } from '../../core/link/Connection'
import { lookupUsb } from '../../core/data/usbIds'

export interface WebSerialPortInfo {
  path: string
  vendorId?: string
  productId?: string
  manufacturer?: string
  friendlyName?: string
  serialNumber?: string
  pnpId?: string
}

interface SerialLikePort {
  open(opts: { baudRate: number; dataBits?: number; stopBits?: number; parity?: string; bufferSize?: number }): Promise<void>
  close(): Promise<void>
  readable: ReadableStream<Uint8Array> | null
  writable: WritableStream<Uint8Array> | null
  getInfo?(): { usbVendorId?: number; usbProductId?: number }
  addEventListener?(type: string, fn: () => void): void
  removeEventListener?(type: string, fn: () => void): void
}

interface NavigatorWithSerial {
  serial?: {
    getPorts(): Promise<SerialLikePort[]>
    requestPort(opts?: { filters?: { usbVendorId?: number; usbProductId?: number }[] }): Promise<SerialLikePort>
    addEventListener?(type: string, fn: (e: any) => void): void
  }
}

const serialApi = () => (typeof navigator !== 'undefined' ? (navigator as NavigatorWithSerial).serial : undefined)

export const isWebSerialSupported = () => !!serialApi()

const portByPath = new Map<string, SerialLikePort>()
const pathByPort = new WeakMap<SerialLikePort, string>()
let nextPortNum = 1

const hex4 = (n?: number) => (typeof n === 'number' ? n.toString(16).padStart(4, '0').toLowerCase() : undefined)

function registerPort(port: SerialLikePort): WebSerialPortInfo {
  let path = pathByPort.get(port)
  if (!path) {
    path = `usb-serial-${nextPortNum++}`
    pathByPort.set(port, path)
  }
  portByPath.set(path, port)
  const info = port.getInfo?.() ?? {}
  const vendorId = hex4(info.usbVendorId)
  const productId = hex4(info.usbProductId)
  const usb = lookupUsb(vendorId, productId)
  return {
    path,
    vendorId,
    productId,
    manufacturer: usb?.vendor,
    friendlyName: usb?.name ?? (vendorId && productId ? `USB Serial (${vendorId}:${productId})` : 'Serial device'),
  }
}

export async function listWebSerialPorts(): Promise<WebSerialPortInfo[]> {
  const api = serialApi()
  if (!api) return []
  const ports = await api.getPorts()
  return ports.map(registerPort)
}

export async function requestWebSerialPort(): Promise<WebSerialPortInfo> {
  const api = serialApi()
  if (!api) throw new Error('Web Serial is not supported in this browser. Use Chrome or Edge over HTTPS (or localhost).')
  const port = await api.requestPort()
  return registerPort(port)
}

export function getWebSerialPort(path: string): SerialLikePort | undefined {
  return portByPath.get(path)
}

export function webSerialTransport(path: string, baud: number): Transport {
  let port: SerialLikePort | undefined
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null
  let writer: WritableStreamDefaultWriter<Uint8Array> | null = null
  let closed = false
  let onDisconnect: (() => void) | null = null
  const writeQueue: Uint8Array[] = []
  let pumping = false
  let writeErrors = 0

  const pumpWrites = async () => {
    if (pumping || closed || !writer) return
    pumping = true
    try {
      while (!closed && writer && writeQueue.length > 0) {
        const chunk = writeQueue.shift()!
        try {
          await writer.write(chunk)
          writeErrors = 0
        } catch (e) {
          writeErrors++
          if (writeErrors >= 3 && !closed) {
            closed = true
            t.onClose?.((e as Error).message || 'Serial write failed')
            break
          }
        }
      }
    } finally {
      pumping = false
    }
  }

  const t: Transport = {
    async open() {
      if (!isWebSerialSupported()) {
        throw new Error('Web Serial is not supported in this browser. Use Chrome or Edge over HTTPS (or localhost).')
      }
      port = portByPath.get(path)
      if (!port) {
        const ports = await listWebSerialPorts()
        const match = ports.find((p) => p.path === path)
        if (match) port = portByPath.get(match.path)
      }
      if (!port) {
        throw new Error('Serial device not paired yet. Click "Select USB / Serial device…" to grant browser access.')
      }
      closed = false
      await port.open({ baudRate: baud, dataBits: 8, stopBits: 1, parity: 'none', bufferSize: 65536 })
      writer = port.writable?.getWriter() ?? null

      onDisconnect = () => {
        if (!closed) {
          closed = true
          t.onClose?.('USB device disconnected')
        }
      }
      port.addEventListener?.('disconnect', onDisconnect)

      // Pump incoming bytes asynchronously
      const r = port.readable?.getReader() ?? null
      reader = r
      if (r) {
        ;(async () => {
          try {
            while (!closed) {
              const { value, done } = await r.read()
              if (done) break
              if (value?.length) t.onData?.(value)
            }
          } catch (e) {
            if (!closed) t.onClose?.((e as Error).message || 'Serial read error')
          } finally {
            try { r.releaseLock() } catch { /* ignore */ }
            if (!closed) {
              closed = true
              t.onClose?.('closed')
            }
          }
        })()
      }
    },
    async close() {
      if (closed) return
      closed = true
      writeQueue.length = 0
      if (onDisconnect) port?.removeEventListener?.('disconnect', onDisconnect)
      onDisconnect = null
      try { await reader?.cancel() } catch { /* ignore */ }
      try { reader?.releaseLock() } catch { /* ignore */ }
      reader = null
      try { await writer?.close() } catch { /* ignore */ }
      try { writer?.releaseLock() } catch { /* ignore */ }
      writer = null
      try { await port?.close() } catch { /* ignore */ }
    },
    write(d) {
      if (closed || !writer) return
      // Cap pending queue to prevent unbounded memory growth if a USB cable stalls
      if (writeQueue.length >= 256) writeQueue.shift()
      writeQueue.push(d)
      void pumpWrites()
    },
  }
  return t
}
