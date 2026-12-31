// Simulated STM32 DfuSe ROM bootloader (no hardware): the WebUSB calls DfuDevice makes, with the DFU state machine
// (DNLOAD -> dnBUSY on the first GETSTATUS, dnIDLE on the next), DfuSe commands 0x21 set-address / 0x41 erase,
// flash that only programs erased bytes, and DfuSe UPLOAD read-back.
import { parseMemoryLayout } from '../../src/core/firmware/dfu'

export interface FakeDfuOpts {
  names?: string[]
  transferSize?: number
  canUpload?: boolean
  /** Alt names only in string descriptors (interfaceName missing, as some platforms report). */
  namesInDescriptor?: boolean
  failEraseAt?: number
  /** Flip the byte written at this address (bad flash). */
  corruptAt?: number
  vendorId?: number
  /** USBDevice.open() rejects with this message (e.g. Windows without the WinUSB driver: "Access denied."). */
  openError?: string
  /** bwPollTimeout reported by GETSTATUS (AT32/GD32 report 0). Default 1 ms. */
  pollMs?: number
  /** An erase keeps the device in dfuDNBUSY this long (ms, by Date.now) before it finishes. */
  eraseBusyMs?: number
}

export const F4_NAMES = ['@Internal Flash  /0x08000000/04*016Kg,01*064Kg,07*128Kg', '@Option Bytes  /0x1FFFC000/01*016 e', '@OTP Memory /0x1FFF7800/01*512 e,01*016 e', '@Device Feature/0xFFFF0000/01*004 e']

const IDLE = 2, DNBUSY = 4, DNIDLE = 5, MANIFEST = 7, UPIDLE = 9, ERROR = 10

export class FakeDfu {
  state = IDLE
  status = 0
  ptr = 0
  pending: (() => number) | null = null
  written = new Map<number, number>()
  erased = new Set<number>()
  log: string[] = []
  left = false
  busyUntil = 0
  polls = 0
  opts: Required<Omit<FakeDfuOpts, 'failEraseAt' | 'corruptAt' | 'openError'>> & FakeDfuOpts
  constructor(o: FakeDfuOpts = {}) { this.opts = { names: F4_NAMES, transferSize: 256, canUpload: true, namesInDescriptor: false, vendorId: 0x0483, pollMs: 1, eraseBusyMs: 0, ...o } }

  get layout() { return parseMemoryLayout(this.opts.names[0] ?? '') }
  read(a: number) { return this.written.get(a) ?? (this.erased.has(this.layout.find((s) => a >= s.start && a < s.start + s.size)?.start ?? -1) ? 0xff : 0x00) }
  bytes(a: number, n: number) { return Uint8Array.from({ length: n }, (_, i) => this.read(a + i)) }

  // ---- USBDevice surface used by DfuDevice
  get vendorId() { return this.opts.vendorId }
  productId = 0xdf11
  productName = 'STM32  BOOTLOADER'
  manufacturerName = 'STMicroelectronics'
  get configuration() {
    return { configurationValue: 1, interfaces: [{ interfaceNumber: 0, alternates: this.opts.names.map((n, k) => ({ alternateSetting: k, interfaceClass: 0xfe, interfaceSubclass: 1, interfaceProtocol: 2, interfaceName: this.opts.namesInDescriptor ? null : n })) }] }
  }
  async open() { if (this.opts.openError) throw new Error(this.opts.openError) }
  async close() { this.log.push('close') }
  async selectConfiguration() {}
  async claimInterface(n: number) { this.log.push(`claim ${n}`) }
  async selectAlternateInterface(n: number, alt: number) { this.log.push(`alt ${n}/${alt}`) }

  private fail(status: number) { this.state = ERROR; this.status = status; return { status: 'stall' as const, bytesWritten: 0 } }
  async controlTransferOut(s: USBControlTransferParameters, data?: BufferSource) {
    const d = data ? new Uint8Array(data as ArrayBuffer) : new Uint8Array(0)
    if (s.request === 6) { this.state = IDLE; return { status: 'ok' as const, bytesWritten: 0 } } // ABORT
    if (s.request === 4) { this.state = IDLE; this.status = 0; return { status: 'ok' as const, bytesWritten: 0 } } // CLRSTATUS
    if (s.request !== 1 || (this.state !== IDLE && this.state !== DNIDLE)) return this.fail(0x0f)
    const addr = d[1] | (d[2] << 8) | (d[3] << 16) | (d[4] << 24)
    if (s.value === 0 && !d.length) { this.log.push('leave'); this.left = true; this.state = MANIFEST; return { status: 'ok' as const, bytesWritten: 0 } }
    if (s.value === 0 && d[0] === 0x21) { this.log.push(`addr 0x${(addr >>> 0).toString(16)}`); this.pending = () => ((this.ptr = addr >>> 0), 0) }
    else if (s.value === 0 && d[0] === 0x41 && d.length === 1) { this.log.push('mass-erase'); this.pending = () => { for (const x of this.layout) this.erased.add(x.start); this.written.clear(); return 0 } }
    else if (s.value === 0 && d[0] === 0x41) {
      this.log.push(`erase 0x${(addr >>> 0).toString(16)}`)
      this.busyUntil = Date.now() + this.opts.eraseBusyMs
      this.pending = () => {
        const sec = this.layout.find((x) => x.start === addr >>> 0)
        if (!sec || !sec.erasable || this.opts.failEraseAt === addr >>> 0) return 0x04 // errERASE
        this.erased.add(sec.start); for (let a = sec.start; a < sec.start + sec.size; a++) this.written.delete(a)
        return 0
      }
    } else if (s.value >= 2) {
      const at = this.ptr + (s.value - 2) * this.opts.transferSize
      this.log.push(`write 0x${at.toString(16)} ${d.length}`)
      this.pending = () => {
        for (let i = 0; i < d.length; i++) {
          if (!this.layout.some((x) => x.writable && at + i >= x.start && at + i < x.start + x.size)) return 0x08 // errADDRESS
          if (this.read(at + i) !== 0xff) return 0x06 // errPROG: not erased
          this.written.set(at + i, at + i === this.opts.corruptAt ? d[i] ^ 0xff : d[i])
        }
        return 0
      }
    } else return this.fail(0x0f)
    this.state = DNBUSY
    return { status: 'ok' as const, bytesWritten: d.length }
  }

  async controlTransferIn(s: USBControlTransferParameters, len: number): Promise<USBInTransferResult> {
    const res = (b: number[] | Uint8Array) => ({ status: 'ok' as const, data: new DataView(Uint8Array.from(b).buffer) })
    if (s.requestType === 'standard' && s.request === 6) {
      if (s.value === 0x0200) {
        const ts = this.opts.transferSize, intf = this.opts.names.flatMap((_, k) => [9, 4, 0, k, 0, 0xfe, 1, 2, this.opts.namesInDescriptor ? 4 + k : 0])
        const body = [...intf, 9, 0x21, 0x09 | (this.opts.canUpload ? 2 : 0), 255, 0, ts & 0xff, ts >> 8, 0x1a, 1]
        return res([9, 2, (body.length + 9) & 0xff, (body.length + 9) >> 8, 1, 1, 0, 0x80, 50, ...body].slice(0, len))
      }
      const name = this.opts.names[(s.value & 0xff) - 4]
      if ((s.value >> 8) !== 3 || name === undefined) return { status: 'stall' }
      const u = new Uint8Array(2 + name.length * 2); u[0] = u.length; u[1] = 3
      for (let i = 0; i < name.length; i++) u[2 + 2 * i] = name.charCodeAt(i)
      return res(u)
    }
    if (s.request === 3) { // GETSTATUS
      if (this.state === MANIFEST) throw new Error('device disconnected (reset into firmware)')
      this.polls++
      const shown = this.state, poll = this.opts.pollMs
      if (this.state === DNBUSY && Date.now() < this.busyUntil) return res([0, poll & 0xff, (poll >> 8) & 0xff, poll >> 16, DNBUSY, 0]) // still erasing
      if (this.state === DNBUSY) { const r = this.pending ? this.pending() : 0; this.pending = null; this.state = r ? ERROR : DNIDLE; this.status = r }
      return res([shown === DNBUSY ? 0 : this.status, poll & 0xff, (poll >> 8) & 0xff, poll >> 16, shown, 0])
    }
    if (s.request === 2) { // UPLOAD
      if (!this.opts.canUpload || (this.state !== IDLE && this.state !== UPIDLE) || s.value < 2) { this.fail(0x0f); return { status: 'stall' } }
      const at = this.ptr + (s.value - 2) * len
      this.log.push(`read 0x${at.toString(16)} ${len}`)
      this.state = UPIDLE
      return res(this.bytes(at, len))
    }
    return { status: 'stall' }
  }

  asUsb() { return this as unknown as USBDevice }
}
