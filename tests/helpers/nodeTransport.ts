import net from 'node:net'
import dgram from 'node:dgram'
import type { LinkConfig, Transport } from '../../src/core/link/Connection'

/** Node socket transports used by tests (Electron main has its own equivalents). */
export function nodeTransport(cfg: LinkConfig): Transport {
  if (cfg.type === 'tcp') {
    let sock: net.Socket | null = null
    const t: Transport = {
      open: () => new Promise((resolve, reject) => {
        sock = net.connect(cfg.port, cfg.host, () => resolve())
        sock.setNoDelay(true)
        sock.on('data', (d: Buffer) => t.onData?.(new Uint8Array(d)))
        sock.on('error', reject)
        sock.on('close', () => t.onClose?.('closed'))
      }),
      close: async () => { sock?.destroy() },
      write: (d) => { sock?.write(d) },
    }
    return t
  }
  if (cfg.type === 'udp') {
    const s = dgram.createSocket('udp4')
    let remote: { address: string; port: number } | null = cfg.mode === 'client' ? { address: cfg.host!, port: cfg.port } : null
    const t: Transport = {
      open: () => new Promise((resolve) => {
        s.on('message', (m, r) => { if (cfg.mode !== 'client') remote = r; t.onData?.(new Uint8Array(m)) })
        if (cfg.mode === 'client') resolve()
        else s.bind(cfg.port, () => resolve())
      }),
      close: async () => { s.close() },
      write: (d) => { if (remote) s.send(d, remote.port, remote.address) },
    }
    return t
  }
  throw new Error(`unsupported in tests: ${cfg.type}`)
}
