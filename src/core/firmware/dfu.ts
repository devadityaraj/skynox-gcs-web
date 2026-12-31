// STM32 USB DFU (DfuSe extension, ST AN3156 / UM0424) over WebUSB, plus Intel HEX parsing.
// Used for Betaflight / INAV / EmuFlight / Rotorflight boards in DFU mode (VID 0483 PID DF11).
export interface Segment { address: number; data: Uint8Array }

const hex8 = (n: number) => '0x' + n.toString(16).padStart(8, '0')

/** Intel HEX: types 00 data, 01 EOF, 02/04 extended address. 03/05 (start address) are ignored: the MCU boots from its vector table.
 *  Anything malformed or truncated throws, so a partial download is never flashed. */
export function parseIntelHex(text: string): Segment[] {
  const segs: Segment[] = []
  let base = 0, cur: { address: number; bytes: number[] } | null = null, eof = false, n = 0
  for (const raw of text.split(/\r?\n/)) {
    n++
    const line = raw.trim()
    if (!line) continue
    if (line[0] !== ':') throw new Error('Not an Intel HEX file')
    if (eof) throw new Error(`HEX line ${n}: data after the end-of-file record`)
    if (!/^:(?:[0-9a-f]{2}){5,}$/i.test(line)) throw new Error(`HEX line ${n}: malformed record`)
    const b = line.slice(1).match(/../g)!.map((h) => parseInt(h, 16))
    const len = b[0], addr = (b[1] << 8) | b[2], type = b[3]
    if (b.length !== len + 5) throw new Error(`HEX line ${n}: record says ${len} data bytes but has ${b.length - 5} (file truncated or corrupt)`)
    const sum = b.reduce((a, x) => (a + x) & 0xff, 0)
    if (sum !== 0) throw new Error(`HEX checksum error at line ${n} "${line.slice(0, 20)}…"`)
    const data = b.slice(4, 4 + len)
    if (type === 0) {
      const a = base + addr
      if (cur && cur.address + cur.bytes.length === a) cur.bytes.push(...data)
      else { if (cur) segs.push({ address: cur.address, data: new Uint8Array(cur.bytes) }); cur = { address: a, bytes: [...data] } }
    } else if (type === 1) eof = true
    else if (type === 2 || type === 4) {
      if (len !== 2) throw new Error(`HEX line ${n}: extended address record must have 2 data bytes`)
      base = type === 2 ? ((data[0] << 8) | data[1]) << 4 : (((data[0] << 8) | data[1]) << 16) >>> 0
    } else if (type !== 3 && type !== 5) throw new Error(`HEX line ${n}: unsupported record type ${type}`)
  }
  if (!eof) throw new Error('HEX file is truncated: no end-of-file record')
  if (cur) segs.push({ address: cur.address, data: new Uint8Array(cur.bytes) })
  return segs
}

interface Sector { start: number; size: number; readable: boolean; erasable: boolean; writable: boolean }

/** Parse a DfuSe alt-setting name like "@Internal Flash  /0x08000000/04*016Kg,01*064Kg,07*128Kg" (several /0xADDR/list blocks allowed).
 *  The type letter is a bit field + 'a' - 1: 1 readable, 2 erasable, 4 writable (UM0424). */
export function parseMemoryLayout(name: string): Sector[] {
  const out: Sector[] = []
  for (const m of name.matchAll(/\/0x([0-9a-f]+)\/([^/]*)/gi)) {
    let addr = parseInt(m[1], 16)
    for (const part of m[2].split(',')) {
      const p = part.trim().match(/^(\d+)\*(\d+)([ KM ])([a-g])$/i)
      if (!p) break // addresses after an unreadable entry are unknown
      const size = +p[2] * (p[3].toUpperCase() === 'K' ? 1024 : p[3].toUpperCase() === 'M' ? 1048576 : 1)
      const bits = p[4].toLowerCase().charCodeAt(0) - 96
      for (let i = 0; i < +p[1]; i++) { out.push({ start: addr, size, readable: !!(bits & 1), erasable: !!(bits & 2), writable: !!(bits & 4) }); addr += size }
    }
  }
  return out
}

/** Throw unless every byte of the image lands in writable sectors. Called before anything is erased. */
export function checkImageFits(segs: Segment[], layout: Sector[]) {
  if (!layout.length) throw new Error('Could not determine the flash layout from the DFU descriptor; nothing was erased')
  if (!segs.some((s) => s.data.length)) throw new Error('The firmware image is empty')
  const w = layout.filter((s) => s.writable)
  const span = w.length ? `${hex8(w[0].start)}–${hex8(w[w.length - 1].start + w[w.length - 1].size - 1)}` : 'none'
  for (const s of segs) {
    for (let a = s.address, end = s.address + s.data.length; a < end;) {
      const sec = w.find((x) => a >= x.start && a < x.start + x.size)
      if (!sec) throw new Error(`Firmware does not fit this board: ${hex8(a)} is outside its writable flash (${span}); nothing was erased`)
      a = sec.start + sec.size
    }
  }
}

const FLASH_BASE = 0x08000000

/** Segments for a raw .bin. With `address` it goes there (after a sanity check of the vector table). Without, it goes to 0x08000000 only
 *  when its vector table proves it is linked there; otherwise this throws and the user must give the address
 *  (ArduPilot .bin files are linked after their bootloader: use the _with_bl.hex instead). */
export function binSegments(data: Uint8Array, address?: number): Segment[] {
  if (data.length < 64) throw new Error('The .bin file is too small to be firmware')
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const sp = dv.getUint32(0, true)
  const vec = Array.from({ length: 15 }, (_, i) => dv.getUint32(4 + 4 * i, true)).filter((v) => v !== 0) // reset + system handlers
  const valid = sp >= 0x10000000 && sp < 0x40000000 && (sp & 3) === 0 && vec.length >= 2 && vec.every((v) => v & 1)
  const lo = Math.min(...vec) - 1, hi = Math.max(...vec)
  if (address !== undefined) {
    if (valid && (lo < address || hi >= address + data.length)) throw new Error(`This .bin's vector table points to ${hex8(lo)}–${hex8(hi)}, outside ${hex8(address)} + ${data.length} bytes: wrong load address`)
    return [{ address, data }]
  }
  if (!valid) throw new Error('This .bin has no recognisable Cortex-M vector table: enter its load address')
  // ponytail: 0x08000000 is proven only by a handler below 0x08004000 (no flight-controller bootloader is under 16 KiB); anything else asks
  if (lo >= FLASH_BASE && lo < FLASH_BASE + 0x4000 && hi < FLASH_BASE + data.length) return [{ address: FLASH_BASE, data }]
  throw new Error(`Cannot tell where this .bin starts (its code begins at ${hex8(lo)}; it may be linked after a bootloader): use the .hex or enter the load address`)
}

/** What is known about the device in DFU: from WebUSB, plus `mcu` from MSP BOARD_INFO (unified-target name) when it was read before rebooting. */
export interface DfuIdentity { vendorId?: number; product?: string; altNames?: string[]; mcu?: string }
/** Flash size of the MCUs Betaflight builds for, where it is fixed per MCU name. Others are "unknown" (override needed). */
const MCU_FLASH_KB: Record<string, number> = { STM32F405: 1024, STM32F411: 512, STM32F446: 512, STM32F7X2: 512, STM32F745: 1024, STM32H743: 2048, STM32H750: 128, STM32H723: 1024, STM32H725: 1024, STM32H730: 128, STM32G47X: 512 }
/** "STM32F405RG" → "STM32F405", "stm32f7x2" → "STM32F7X2"; undefined for anything else (e.g. a legacy target name). */
export function normalizeMcu(s?: string) { const m = s?.toUpperCase().match(/^(STM32|AT32|APM32|GD32)([A-Z]\d[0-9X]{2})/); return m ? m[1] + m[2] : undefined }
const familyOf = (mcu: string) => mcu.slice(0, -2)
const sameMcu = (a: string, b: string) => a.length === b.length && [...a].every((c, i) => c === b[i] || c === 'X' || b[i] === 'X')

/** MCU family (from the ST ROM bootloader's option-bytes address, or the vendor) and flash size, as far as DFU reveals them. */
export function dfuChip(id: DfuIdentity): { family?: string; flashKb?: number } {
  const names = id.altNames ?? []
  const fl = names.find((n) => /internal flash/i.test(n))
  const flashKb = (fl && parseMemoryLayout(fl).reduce((a, s) => a + s.size, 0) / 1024) || undefined
  const ob = names.find((n) => /option bytes/i.test(n))?.match(/\/0x([0-9a-f]+)\//i)?.[1].toUpperCase()
  const st = id.vendorId === undefined || id.vendorId === 0x0483
  // ponytail: 0x1FFF7800 is also the L4/G0 option-bytes address; read as G4 because no flight controller uses those
  const family = id.vendorId === 0x2e3c ? 'AT32F4' : !st ? undefined : ob === '1FFFC000' ? 'STM32F4' : ob === '1FFF0000' ? 'STM32F7' : ob?.startsWith('520020') ? 'STM32H7' : ob === '1FFF7800' ? 'STM32G4' : undefined
  return { family, flashKb }
}

/** Board-identity check before a DFU flash (decision D7). ok = identity confirmed. Otherwise the UI needs an explicit override:
 *  mismatch = the device is known to differ (block, typed override); !mismatch = could not be confirmed (explicit confirm). */
export function checkDfuBoard(dev: DfuIdentity, target: { mcu?: string; boardId?: number }): { ok: boolean; mismatch: boolean; reason: string } {
  const want = normalizeMcu(target.mcu)
  const unknown = (why: string) => ({ ok: false, mismatch: false, reason: `${why} Confirm the board yourself to flash anyway.` })
  const bad = (why: string) => ({ ok: false, mismatch: true, reason: why })
  if (!want) return unknown(target.boardId !== undefined ? `A DFU bootloader cannot report an ArduPilot board ID (the image is for board ${target.boardId}).` : 'The firmware does not say which MCU it is built for.')
  const have = normalizeMcu(dev.mcu), { family, flashKb } = dfuChip(dev), wantKb = MCU_FLASH_KB[want]
  if (have && !sameMcu(have, want)) return bad(`The flight controller reported ${have}; this firmware is for ${want}.`)
  if (family && family !== familyOf(want)) return bad(`The DFU device is an ${family}; this firmware is for ${want}.`)
  if (flashKb && wantKb && flashKb !== wantKb) return bad(`The DFU device has ${flashKb} KiB of flash; ${want} has ${wantKb} KiB.`)
  if (have) return { ok: true, mismatch: false, reason: `The flight controller reported ${have}, matching the firmware.` }
  const twin = Object.keys(MCU_FLASH_KB).find((m) => m !== want && familyOf(m) === familyOf(want) && MCU_FLASH_KB[m] === wantKb)
  if (family && flashKb && wantKb && twin) return unknown(`${want} and ${twin} both have ${wantKb} KiB; DFU cannot tell them apart.`)
  if (family && flashKb && wantKb) return { ok: true, mismatch: false, reason: `${family} with ${flashKb} KiB flash matches ${want} (DFU does not report the exact part).` }
  return unknown(`Could not identify the MCU of this DFU device (${family ?? 'unknown family'}, ${flashKb ? `${flashKb} KiB` : 'unknown flash size'}).`)
}

const DNLOAD = 1, UPLOAD = 2, GETSTATUS = 3, CLRSTATUS = 4, ABORT = 6
const ST = { dfuIDLE: 2, dfuDNBUSY: 4, dfuDNLOAD_IDLE: 5, dfuMANIFEST: 7, dfuERROR: 10 }
const isDfuAlt = (a: USBAlternateInterface) => a.interfaceClass === 0xfe && a.interfaceSubclass === 0x01
/** Wait at least this long between GETSTATUS polls (AT32/GD32 ROM bootloaders report bwPollTimeout = 0). */
export const DFU_MIN_POLL_MS = 5
/** Give up on a busy device after this long: erase (sector or mass erase of a 2 MiB H7) gets far more than a write. */
export const DFU_ERASE_TIMEOUT_MS = 60000, DFU_BUSY_TIMEOUT_MS = 10000

const WINUSB_HELP = 'On Windows the DFU device must use the WinUSB driver (not ST\'s DfuSe driver, and not "no driver"): install it with Zadig (Options → List All Devices, select "STM32 BOOTLOADER" or "DFU in FS Mode", choose WinUSB, Replace Driver) or with ImpulseRC Driver Fixer, then unplug and replug the board.'
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const usbId = (d: USBDevice) => `${d.vendorId.toString(16).padStart(4, '0')}:${d.productId.toString(16).padStart(4, '0')}`

/** Why a DFU device could not be reached. code 'no-device': none appeared (or the chooser had none / was cancelled);
 *  'open-failed': one appeared but could not be opened (driver, WebUSB access, or another program holds it).
 *  `message` is shown to the user as-is; `cause` is the original browser error. */
export class DfuError extends Error {
  constructor(public readonly code: 'no-device' | 'open-failed', message: string, cause?: unknown) { super(message, { cause }); this.name = 'DfuError' }
}
const noDevice = (cause?: unknown) => new DfuError('no-device', `No DFU device appeared. Put the board in DFU mode (hold BOOT while plugging in USB) and use a USB cable that carries data. ${WINUSB_HELP}${cause ? ` (${errText(cause)})` : ''}`, cause)

export class DfuDevice {
  intf = 0
  alt = 0
  transferSize = 2048
  /** bitCanUpload from the DFU functional descriptor: read-back verify is possible. */
  canUpload = false
  layout: Sector[] = []
  altNames: string[] = []
  constructor(public dev: USBDevice) {}

  /** STM32 (0483:df11), AT32 (2e3c:df11) and GD32 (28e9:0189) ROM bootloaders, or any device exposing a DFU interface. */
  static readonly FILTERS: USBDeviceFilter[] = [{ vendorId: 0x0483, productId: 0xdf11 }, { vendorId: 0x2e3c, productId: 0xdf11 }, { vendorId: 0x28e9, productId: 0x0189 }, { classCode: 0xfe, subclassCode: 0x01 }]
  static isDfu(d: USBDevice) {
    if ((d.vendorId === 0x0483 || d.vendorId === 0x2e3c) && d.productId === 0xdf11) return true
    if (d.vendorId === 0x28e9 && d.productId === 0x0189) return true
    return !!d.configurations?.some((c) => c.interfaces.some((i) => i.alternates.some(isDfuAlt)))
  }
  /** A DFU device that is already plugged in and permitted (no chooser, no user gesture needed). */
  static async find(): Promise<USBDevice | undefined> {
    if (typeof navigator === 'undefined' || !navigator.usb) return undefined
    return (await navigator.usb.getDevices()).find((d) => DfuDevice.isDfu(d))
  }
  /** Poll until a DFU device appears (the board re-enumerates after a reboot into its ROM bootloader). undefined when
   *  none appeared in time; throws DfuError 'no-device' with the real error when listing USB devices itself kept failing. */
  static async waitFor(timeoutMs: number, signal?: { aborted: boolean }): Promise<USBDevice | undefined> {
    const t0 = Date.now()
    let lastError: unknown
    while (Date.now() - t0 < timeoutMs) {
      if (signal?.aborted) return undefined
      try { const d = await DfuDevice.find(); lastError = undefined; if (d) return d } catch (e) { lastError = e }
      await new Promise((r) => setTimeout(r, 400))
    }
    if (lastError !== undefined) throw noDevice(lastError)
    return undefined
  }
  /** Open `dev`, else a permitted DFU device, else ask the browser chooser. Throws DfuError: 'no-device' when there is
   *  none (chooser empty or cancelled), 'open-failed' when it cannot be opened (see WINUSB_HELP). */
  static async connect(dev?: USBDevice): Promise<DfuDevice> {
    let found = dev ?? (await DfuDevice.find().catch(() => undefined))
    if (!found) {
      if (typeof navigator === 'undefined' || !navigator.usb) throw noDevice(new Error('WebUSB is not available here'))
      try { found = await navigator.usb.requestDevice({ filters: DfuDevice.FILTERS }) } catch (e) { throw noDevice(e) }
    }
    const d = new DfuDevice(found)
    try { await d.open() } catch (e) {
      try { await found.close() } catch { /* never opened */ }
      throw new DfuError('open-failed', `A DFU device was found (${found.productName || 'DFU device'}, ${usbId(found)}) but could not be opened: ${errText(e).replace(/\.$/, '')}. ${WINUSB_HELP} Also close other flashing tools (STM32CubeProgrammer, Betaflight Configurator) that may be using it.`, e)
    }
    return d
  }
  static async request(): Promise<DfuDevice> { return DfuDevice.connect() }

  async open() {
    await this.dev.open()
    if (!this.dev.configuration) await this.dev.selectConfiguration(1)
    const alts = this.dev.configuration!.interfaces.flatMap((i) => i.alternates.filter(isDfuAlt).map((a) => ({ intf: i.interfaceNumber, alt: a.alternateSetting, name: a.interfaceName ?? '' })))
    // configuration descriptor: wTransferSize / bitCanUpload, and the alt-setting names when the browser did not supply them
    try {
      const d = await this.descriptor(0x0200, 0, 512)
      for (let i = 0; i + 1 < d.length; i += d[i] || 1) {
        if (d[i + 1] === 0x21 && d[i] >= 7) { this.transferSize = d[i + 5] | (d[i + 6] << 8); this.canUpload = !!(d[i + 2] & 2) }
        const a = d[i + 1] === 0x04 && d[i] >= 9 && d[i + 8] ? alts.find((x) => x.intf === d[i + 2] && x.alt === d[i + 3] && !x.name) : undefined
        if (a) { const s = await this.descriptor(0x0300 | d[i + 8], 0x0409, 255); a.name = new TextDecoder('utf-16le').decode(s.subarray(2, s[0])) }
      }
    } catch { /* keep defaults */ }
    // pick the internal flash alt setting
    const pick = alts.find((a) => /internal flash/i.test(a.name)) ?? alts[0]
    this.altNames = alts.map((a) => a.name)
    if (pick) { this.intf = pick.intf; this.alt = pick.alt; this.layout = parseMemoryLayout(pick.name) }
    await this.dev.claimInterface(this.intf)
    await this.dev.selectAlternateInterface(this.intf, this.alt)
  }
  private async descriptor(value: number, index: number, len: number) {
    const r = await this.dev.controlTransferIn({ requestType: 'standard', recipient: 'device', request: 6, value, index }, len)
    return new Uint8Array(r.data!.buffer, r.data!.byteOffset, r.data!.byteLength)
  }

  get name() { return `${this.dev.manufacturerName ?? ''} ${this.dev.productName ?? 'DFU device'}`.trim() }
  /** Input for checkDfuBoard (add `mcu` from MSP when known). */
  get identity(): DfuIdentity { return { vendorId: this.dev.vendorId, product: this.dev.productName, altNames: this.altNames } }

  private out(request: number, value: number, data?: Uint8Array) {
    return this.dev.controlTransferOut({ requestType: 'class', recipient: 'interface', request, value, index: this.intf }, data as BufferSource | undefined)
  }
  async status() {
    const r = await this.dev.controlTransferIn({ requestType: 'class', recipient: 'interface', request: GETSTATUS, value: 0, index: this.intf }, 6)
    const d = new Uint8Array(r.data!.buffer)
    return { status: d[0], poll: d[1] | (d[2] << 8) | (d[3] << 16), state: d[4] }
  }
  /** DfuSe: GETSTATUS, and while the device is busy wait its bwPollTimeout (at least DFU_MIN_POLL_MS) and ask again,
   *  until it is idle or `timeoutMs` has passed. A requested wait that would end more than 5 s past the limit (a device
   *  reporting a huge bwPollTimeout) fails at once instead of sleeping through it. */
  private async waitIdle(timeoutMs = DFU_BUSY_TIMEOUT_MS, expect = ST.dfuDNLOAD_IDLE) {
    const t0 = Date.now()
    for (;;) {
      const s = await this.status()
      if (s.state === ST.dfuERROR || s.status !== 0) throw new Error(`DFU error (status ${s.status}, state ${s.state})`)
      if (s.state === expect || s.state === ST.dfuIDLE) return s
      const wait = Math.max(DFU_MIN_POLL_MS, s.poll)
      if (Date.now() - t0 >= timeoutMs || Date.now() - t0 + wait > timeoutMs + 5000) throw new Error(`DFU device stopped responding (still busy after ${Math.round(timeoutMs / 1000)} s)`)
      await new Promise((r) => setTimeout(r, wait))
    }
  }
  async reset() {
    const s = await this.status()
    if (s.state === ST.dfuERROR) await this.out(CLRSTATUS, 0)
    else if (s.state !== ST.dfuIDLE) await this.out(ABORT, 0)
  }
  private async command(cmd: number, addr?: number) {
    const buf = addr === undefined ? new Uint8Array([cmd]) : new Uint8Array([cmd, addr & 0xff, (addr >> 8) & 0xff, (addr >> 16) & 0xff, (addr >>> 24) & 0xff])
    await this.out(DNLOAD, 0, buf)
    await this.waitIdle(cmd === 0x41 ? DFU_ERASE_TIMEOUT_MS : DFU_BUSY_TIMEOUT_MS)
  }
  /** DfuSe read: abort to idle, set the address pointer, abort again, UPLOAD block 2 (= the pointer). */
  private async upload(addr: number, len: number) {
    await this.out(ABORT, 0)
    await this.command(0x21, addr)
    await this.out(ABORT, 0)
    const r = await this.dev.controlTransferIn({ requestType: 'class', recipient: 'interface', request: UPLOAD, value: 2, index: this.intf }, len)
    if (r.status !== 'ok' || !r.data || r.data.byteLength !== len) throw new Error(`read of ${hex8(addr)} returned ${r.data?.byteLength ?? 0}/${len} bytes (${r.status})`)
    return new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength)
  }

  /** Check the image fits, erase only the sectors it touches (or all), write, read back when the device allows it, start the firmware.
   *  `verified` is true only if every byte was read back and matched. A mismatch throws and leaves the board in DFU. */
  async flash(segs: Segment[], opts: { fullErase?: boolean; verify?: boolean; onProgress?: (stage: string, pct: number, msg: string) => void } = {}): Promise<{ verified: boolean; note: string }> {
    const emit = opts.onProgress ?? (() => {})
    checkImageFits(segs, this.layout)
    await this.reset()
    // erase
    const touched = this.layout.filter((s) => segs.some((g) => g.address < s.start + s.size && g.address + g.data.length > s.start))
    const sectors = opts.fullErase ? this.layout.filter((s) => s.erasable) : touched.filter((s) => s.erasable)
    if (!sectors.length && !opts.fullErase) throw new Error('The DFU layout has no erasable sector under this image')
    if (opts.fullErase && !sectors.length) { emit('erase', 0, 'Mass erase…'); await this.command(0x41); }
    for (let i = 0; i < sectors.length; i++) {
      emit('erase', (100 * i) / sectors.length, `Erasing sector at 0x${sectors[i].start.toString(16)} (${sectors[i].size / 1024} KiB)`)
      await this.command(0x41, sectors[i].start)
    }
    emit('erase', 100, `Erased ${sectors.length} sector(s)`)
    // program
    const total = segs.reduce((a, s) => a + s.data.length, 0)
    let done = 0
    for (const seg of segs) {
      for (let off = 0; off < seg.data.length; off += this.transferSize) {
        const chunk = seg.data.subarray(off, off + this.transferSize)
        await this.command(0x21, seg.address + off)
        await this.out(DNLOAD, 2, chunk)
        await this.waitIdle()
        done += chunk.length
        if ((done / this.transferSize) % 8 === 0 || done === total) emit('program', (100 * done) / total, `Writing ${Math.round(done / 1024)} / ${Math.round(total / 1024)} KiB`)
      }
    }
    emit('program', 100, 'Write complete')
    // verify
    let verified = false, note = 'Read-back verify was skipped; the write was checked by device status only'
    if (opts.verify !== false && !(this.canUpload && touched.every((s) => s.readable))) note = 'This DFU device does not allow read-back; the write was checked by device status only'
    else if (opts.verify !== false) {
      done = 0
      try {
        for (const seg of segs) {
          for (let off = 0; off < seg.data.length; off += this.transferSize) {
            const want = seg.data.subarray(off, off + this.transferSize), got = await this.upload(seg.address + off, want.length)
            const i = want.findIndex((b, k) => b !== got[k])
            if (i >= 0) throw Object.assign(new Error(`Verify failed at ${hex8(seg.address + off + i)}: flash has 0x${got[i].toString(16)}, image has 0x${want[i].toString(16)}. The board was left in DFU; flash again.`), { mismatch: true })
            done += want.length
            if ((done / this.transferSize) % 8 === 0 || done === total) emit('verify', (100 * done) / total, `Verifying ${Math.round(done / 1024)} / ${Math.round(total / 1024)} KiB`)
          }
        }
        verified = true; note = 'Read back and matched the image'
      } catch (e) {
        if ((e as { mismatch?: boolean }).mismatch) throw e
        note = `Read-back failed (${(e as Error).message}); the write was checked by device status only`
      }
      emit('verify', 100, note)
    }
    // leave DFU and start the application
    emit('reboot', 50, 'Starting firmware…')
    try { await this.reset(); await this.command(0x21, segs[0].address); await this.out(DNLOAD, 0, new Uint8Array(0)); await this.status() } catch { /* device resets: expected */ }
    emit('reboot', 100, 'Done — the board restarts with the new firmware')
    try { await this.dev.close() } catch { /* already gone */ }
    return { verified, note }
  }
}
