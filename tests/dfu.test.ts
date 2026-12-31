// DFU / Intel HEX tests. All simulated: tests/helpers/fakeDfu.ts stands in for an STM32 ROM bootloader; no hardware.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { parseIntelHex, parseMemoryLayout, checkImageFits, binSegments, checkDfuBoard, normalizeMcu, dfuChip, DfuDevice, DfuError, DFU_MIN_POLL_MS, DFU_ERASE_TIMEOUT_MS, type Segment } from '../src/core/firmware/dfu'
import { FakeDfu, F4_NAMES } from './helpers/fakeDfu'

const rec = (len: number, addr: number, type: number, data: number[]) => {
  const b = [len, addr >> 8, addr & 0xff, type, ...data]
  const sum = (0x100 - (b.reduce((a, x) => a + x, 0) & 0xff)) & 0xff
  return ':' + [...b, sum].map((x) => x.toString(16).padStart(2, '0').toUpperCase()).join('')
}
const EOF = rec(0, 0, 1, [])

describe('Intel HEX (simulated files)', () => {
  it('merges contiguous records with extended linear address', () => {
    const segs = parseIntelHex([rec(2, 0, 4, [0x08, 0x00]), rec(4, 0x0000, 0, [1, 2, 3, 4]), rec(4, 0x0004, 0, [5, 6, 7, 8]), rec(2, 0x1000, 0, [9, 9]), EOF].join('\n'))
    expect(segs).toHaveLength(2)
    expect(segs[0].address).toBe(0x08000000)
    expect([...segs[0].data]).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(segs[1].address).toBe(0x08001000)
  })
  it('handles extended segment address (02), ignores start addresses (03/05), accepts CRLF and addresses above 0x80000000', () => {
    const segs = parseIntelHex([rec(2, 0, 2, [0x10, 0x00]), rec(2, 0x0010, 0, [1, 2]), rec(4, 0, 3, [0, 0, 1, 0]), rec(4, 0, 5, [0x08, 0, 1, 0x89]), rec(2, 0, 4, [0x90, 0x00]), rec(1, 0, 0, [7]), EOF].join('\r\n') + '\r\n')
    expect(segs.map((s) => s.address)).toEqual([0x10010, 0x90000000])
    expect([...segs[0].data]).toEqual([1, 2])
  })
  it('rejects checksum errors', () => { expect(() => parseIntelHex(':0400000001020304FF')).toThrow(/checksum/) })
  it('rejects a missing EOF record (truncated download)', () => {
    expect(() => parseIntelHex([rec(2, 0, 4, [0x08, 0x00]), rec(4, 0, 0, [1, 2, 3, 4])].join('\n'))).toThrow(/no end-of-file/)
    expect(() => parseIntelHex('')).toThrow(/no end-of-file/)
  })
  it('rejects a record whose length byte does not match its data', () => {
    const short = (() => { const b = [4, 0, 0, 0, 1, 2, 3]; return ':' + [...b, (0x100 - (b.reduce((a, x) => a + x, 0) & 0xff)) & 0xff].map((x) => x.toString(16).padStart(2, '0')).join('') })()
    expect(() => parseIntelHex([short, EOF].join('\n'))).toThrow(/line 1: record says 4 data bytes but has 3/)
    expect(() => parseIntelHex([rec(4, 0, 0, [1, 2, 3, 4]).slice(0, -3), EOF].join('\n'))).toThrow(/malformed/)
  })
  it('rejects data after EOF, unsupported record types and non-HEX input', () => {
    expect(() => parseIntelHex([rec(1, 0, 0, [1]), EOF, rec(1, 1, 0, [2])].join('\n'))).toThrow(/line 3: data after the end-of-file/)
    expect(() => parseIntelHex([rec(1, 0, 6, [1]), EOF].join('\n'))).toThrow(/unsupported record type 6/)
    expect(() => parseIntelHex([rec(1, 0, 4, [8]), EOF].join('\n'))).toThrow(/2 data bytes/)
    expect(() => parseIntelHex('hello\n')).toThrow(/Not an Intel HEX/)
  })
})

describe('DfuSe memory layout', () => {
  it('parses STM32F4 sector map', () => {
    const s = parseMemoryLayout('@Internal Flash  /0x08000000/04*016Kg,01*064Kg,07*128Kg')
    expect(s).toHaveLength(12)
    expect(s[4]).toMatchObject({ start: 0x08010000, size: 65536, erasable: true, writable: true, readable: true })
    expect(s[11].start + s[11].size).toBe(0x08100000)
  })
  it('parses F7, H7 and G4 maps', () => {
    const f7 = parseMemoryLayout('@Internal Flash  /0x08000000/04*032Kg,01*128Kg,03*256Kg')
    expect(f7.map((x) => x.size / 1024)).toEqual([32, 32, 32, 32, 128, 256, 256, 256])
    expect(f7[7].start + f7[7].size).toBe(0x08100000)
    const h7 = parseMemoryLayout('@Internal Flash   /0x08000000/16*128Kg')
    expect(h7).toHaveLength(16)
    expect(h7[15].start + h7[15].size).toBe(0x08200000)
    const g4 = parseMemoryLayout('@Internal Flash   /0x08000000/256*02Kg')
    expect(g4).toHaveLength(256)
    expect(g4[255].start + g4[255].size).toBe(0x08080000)
  })
  it('decodes attribute letters (a readable, b erasable, d writable) and byte sizes', () => {
    const [ob] = parseMemoryLayout('@Option Bytes  /0x1FFFC000/01*016 e')
    expect(ob).toEqual({ start: 0x1fffc000, size: 16, readable: true, erasable: false, writable: true })
    const s = parseMemoryLayout('/0x0/01*1Ka,01*1Kb,01*1Kc,01*1Kd,01*1Mf')
    expect(s.map((x) => [x.readable, x.erasable, x.writable])).toEqual([[true, false, false], [false, true, false], [true, true, false], [false, false, true], [false, true, true]])
    expect(s[4].size).toBe(1048576)
  })
  it('handles several address blocks and stops a block at an unreadable entry', () => {
    const s = parseMemoryLayout('@Flash /0x08000000/02*016Kg/0x08100000/01*016Kg,zz,01*016Kg')
    expect(s.map((x) => x.start)).toEqual([0x08000000, 0x08004000, 0x08100000])
    expect(parseMemoryLayout('@Internal Flash')).toEqual([])
  })
})

describe('image fits the layout', () => {
  const f4 = parseMemoryLayout(F4_NAMES[0])
  const seg = (address: number, n: number): Segment => ({ address, data: new Uint8Array(n) })
  it('accepts an image inside writable flash, across sector boundaries', () => {
    expect(() => checkImageFits([seg(0x08000000, 0x20000), seg(0x080f0000, 0x10000)], f4)).not.toThrow()
  })
  it('rejects an oversized image, an image outside flash, and non-writable sectors', () => {
    expect(() => checkImageFits([seg(0x08000000, 0x100001)], f4)).toThrow(/does not fit.*0x08100000.*nothing was erased/)
    expect(() => checkImageFits([seg(0x07fff000, 16)], f4)).toThrow(/0x07fff000 is outside/)
    expect(() => checkImageFits([seg(0x08000000, 16)], parseMemoryLayout('/0x08000000/01*016Ka'))).toThrow(/does not fit/)
  })
  it('rejects an empty layout and an empty image', () => {
    expect(() => checkImageFits([seg(0x08000000, 16)], [])).toThrow(/flash layout/)
    expect(() => checkImageFits([], f4)).toThrow(/empty/)
  })
})

describe('raw .bin base address', () => {
  const bin = (len: number, sp: number, handlers: number[]) => {
    const b = new Uint8Array(len), dv = new DataView(b.buffer)
    dv.setUint32(0, sp, true); handlers.forEach((h, i) => dv.setUint32(4 + 4 * i, h, true))
    return b
  }
  it('places an image linked at 0x08000000 there', () => {
    expect(binSegments(bin(0x8000, 0x20020000, [0x08000201, 0x08000301, 0x08000301]))[0].address).toBe(0x08000000)
  })
  it('asks for an address when the image may be linked after a bootloader, and checks an explicit one', () => {
    const ap = bin(0x8000, 0x20020000, [0x08008201, 0x08008301, 0x08008301])
    expect(() => binSegments(ap)).toThrow(/Cannot tell where this \.bin starts/)
    expect(binSegments(ap, 0x08008000)[0].address).toBe(0x08008000)
    expect(() => binSegments(bin(0x400, 0x20020000, [0x08008201, 0x08008301]), 0x08000000)).toThrow(/wrong load address/)
  })
  it('requires an explicit address without a vector table, and rejects tiny files', () => {
    const junk = new Uint8Array(1024).fill(0xaa)
    expect(() => binSegments(junk)).toThrow(/vector table/)
    expect(binSegments(junk, 0x08000000)[0].data).toBe(junk)
    expect(() => binSegments(new Uint8Array(16))).toThrow(/too small/)
  })
})

describe('DFU board identity (decision D7)', () => {
  const F411 = ['@Internal Flash  /0x08000000/04*016Kg,01*064Kg,03*128Kg', '@Option Bytes  /0x1FFFC000/01*016 e']
  const F722 = ['@Internal Flash  /0x08000000/04*016Kg,01*064Kg,03*128Kg', '@Option Bytes  /0x1FFF0000/01*032 e']
  const H743 = ['@Internal Flash   /0x08000000/16*128Kg', '@Option Bytes   /0x5200201C/01*128 e']
  const G474 = ['@Internal Flash   /0x08000000/256*02Kg', '@Option Bytes   /0x1FFF7800/01*048 e']
  it('normalizes MCU names', () => {
    expect(normalizeMcu('stm32f405rg')).toBe('STM32F405')
    expect(normalizeMcu('STM32F7X2')).toBe('STM32F7X2')
    expect(normalizeMcu('AT32F435G')).toBe('AT32F435')
    expect(normalizeMcu('OMNIBUSF4SD')).toBeUndefined()
  })
  it('reads family and flash size from the ST bootloader', () => {
    expect(dfuChip({ vendorId: 0x0483, altNames: F4_NAMES })).toEqual({ family: 'STM32F4', flashKb: 1024 })
    expect(dfuChip({ altNames: H743 })).toEqual({ family: 'STM32H7', flashKb: 2048 })
    expect(dfuChip({ vendorId: 0x28e9, altNames: F4_NAMES }).family).toBeUndefined() // GD32 mimics ST addresses
  })
  it('matches when family and flash size agree, or the FC reported the same MCU', () => {
    expect(checkDfuBoard({ vendorId: 0x0483, altNames: F4_NAMES }, { mcu: 'STM32F405' })).toMatchObject({ ok: true })
    expect(checkDfuBoard({ altNames: F722 }, { mcu: 'STM32F7X2' }).ok).toBe(true)
    expect(checkDfuBoard({ altNames: H743 }, { mcu: 'STM32H743' }).ok).toBe(true)
    expect(checkDfuBoard({ altNames: G474 }, { mcu: 'STM32G47X' }).ok).toBe(true)
    expect(checkDfuBoard({ mcu: 'STM32F722' }, { mcu: 'STM32F7X2' })).toMatchObject({ ok: true, reason: expect.stringMatching(/STM32F722/) })
  })
  it('blocks a known mismatch', () => {
    expect(checkDfuBoard({ altNames: F411 }, { mcu: 'STM32F405' })).toMatchObject({ ok: false, mismatch: true, reason: expect.stringMatching(/512 KiB.*1024 KiB/) })
    expect(checkDfuBoard({ altNames: F722 }, { mcu: 'STM32F411' })).toMatchObject({ ok: false, mismatch: true, reason: expect.stringMatching(/STM32F7/) })
    expect(checkDfuBoard({ mcu: 'STM32F405', altNames: F4_NAMES }, { mcu: 'STM32F7X2' })).toMatchObject({ ok: false, mismatch: true })
    expect(checkDfuBoard({ vendorId: 0x2e3c, altNames: F4_NAMES }, { mcu: 'STM32F405' })).toMatchObject({ ok: false, mismatch: true })
  })
  it('does not claim a match when another MCU of the same family has the same flash size', () => {
    const H7_128 = ['@Internal Flash   /0x08000000/01*128Kg', '@Option Bytes   /0x5200201C/01*128 e']
    expect(checkDfuBoard({ altNames: F411 }, { mcu: 'STM32F411' })).toMatchObject({ ok: false, mismatch: false, reason: expect.stringMatching(/STM32F411 and STM32F446 both have 512 KiB/) })
    expect(checkDfuBoard({ altNames: F411 }, { mcu: 'STM32F446' })).toMatchObject({ ok: false, mismatch: false })
    expect(checkDfuBoard({ altNames: H7_128 }, { mcu: 'STM32H750' })).toMatchObject({ ok: false, mismatch: false, reason: expect.stringMatching(/STM32H730/) })
    expect(checkDfuBoard({ mcu: 'STM32F411', altNames: F411 }, { mcu: 'STM32F411' }).ok).toBe(true) // exact MCU from MSP settles it
  })
  it('needs an explicit override when identity is unknown', () => {
    expect(checkDfuBoard({ altNames: ['', ''] }, { mcu: 'STM32F405' })).toMatchObject({ ok: false, mismatch: false, reason: expect.stringMatching(/Could not identify/) })
    expect(checkDfuBoard({ altNames: F4_NAMES }, { boardId: 140 })).toMatchObject({ ok: false, mismatch: false, reason: expect.stringMatching(/board ID.*140/) })
    expect(checkDfuBoard({ altNames: F4_NAMES }, {})).toMatchObject({ ok: false, mismatch: false })
    expect(checkDfuBoard({ vendorId: 0x2e3c, altNames: F4_NAMES }, { mcu: 'AT32F435G' })).toMatchObject({ ok: false, mismatch: false })
  })
})

describe('DfuDevice against a simulated DfuSe bootloader', () => {
  const image = (address: number, n: number, seed = 1): Segment => ({ address, data: Uint8Array.from({ length: n }, (_, i) => (i * 7 + seed) & 0xff) })
  const open = async (fake: FakeDfu) => { const d = new DfuDevice(fake.asUsb()); await d.open(); return d }

  it('reads transfer size, upload support and alt names on open', async () => {
    const d = await open(new FakeDfu({ transferSize: 1024 }))
    expect(d.transferSize).toBe(1024)
    expect(d.canUpload).toBe(true)
    expect(d.layout).toHaveLength(12)
    expect(d.identity).toMatchObject({ vendorId: 0x0483, altNames: F4_NAMES })
    const fromStrings = await open(new FakeDfu({ namesInDescriptor: true }))
    expect(fromStrings.layout).toHaveLength(12)
    expect(fromStrings.altNames[1]).toMatch(/Option Bytes/)
  })

  it('erases only touched sectors, sets the address before every block, verifies and leaves', async () => {
    const fake = new FakeDfu(), d = await open(fake)
    const segs = [image(0x08000000, 600), image(0x08010000, 100, 5)]
    const stages = new Set<string>()
    const r = await d.flash(segs, { onProgress: (s) => stages.add(s) })
    expect(r).toEqual({ verified: true, note: expect.stringMatching(/matched/) })
    expect(fake.log.filter((l) => l.startsWith('erase'))).toEqual(['erase 0x8000000', 'erase 0x8010000'])
    const w = fake.log.filter((l) => /^(addr|write)/.test(l)).slice(0, 8)
    expect(w).toEqual(['addr 0x8000000', 'write 0x8000000 256', 'addr 0x8000100', 'write 0x8000100 256', 'addr 0x8000200', 'write 0x8000200 88', 'addr 0x8010000', 'write 0x8010000 100'])
    expect(fake.bytes(0x08000000, 600)).toEqual(segs[0].data)
    expect(fake.bytes(0x08010000, 100)).toEqual(segs[1].data)
    expect(fake.log.filter((l) => l.startsWith('read'))).toHaveLength(4)
    expect(fake.log.indexOf('leave')).toBeGreaterThan(fake.log.lastIndexOf('read 0x8010000 100'))
    expect([...stages]).toEqual(['erase', 'program', 'verify', 'reboot'])
  })

  it('full erase erases every erasable internal-flash sector', async () => {
    const fake = new FakeDfu(), d = await open(fake)
    await d.flash([image(0x08000000, 64)], { fullErase: true, verify: false })
    expect(fake.log.filter((l) => l.startsWith('erase'))).toHaveLength(12)
  })

  it('refuses an empty layout and an oversized image before erasing anything', async () => {
    const empty = new FakeDfu({ names: ['@Internal Flash', '@Option Bytes  /0x1FFFC000/01*016 e'] })
    await expect((await open(empty)).flash([image(0x08000000, 64)], { fullErase: true })).rejects.toThrow(/flash layout/)
    const big = new FakeDfu()
    await expect((await open(big)).flash([image(0x08000000, 0x100000 + 1)])).rejects.toThrow(/does not fit/)
    for (const f of [empty, big]) expect(f.log.some((l) => /^(erase|mass-erase|write)/.test(l))).toBe(false)
  })

  it('propagates a device error and stops', async () => {
    const fake = new FakeDfu({ failEraseAt: 0x08010000 }), d = await open(fake)
    await expect(d.flash([image(0x08000000, 0x10010)])).rejects.toThrow(/DFU error \(status 4, state 10\)/)
    expect(fake.log.some((l) => l.startsWith('write'))).toBe(false)
    expect(fake.left).toBe(false)
  })

  it('a read-back mismatch throws and leaves the board in DFU', async () => {
    const fake = new FakeDfu({ corruptAt: 0x08000105 }), d = await open(fake)
    await expect(d.flash([image(0x08000000, 600)])).rejects.toThrow(/Verify failed at 0x08000105/)
    expect(fake.left).toBe(false)
  })

  it('waits out a long erase on a bootloader that reports a 0 ms poll interval (AT32/GD32)', async () => {
    vi.useFakeTimers()
    try {
      const fake = new FakeDfu({ pollMs: 0, eraseBusyMs: 5000 }), d = await open(fake)
      const p = d.flash([image(0x08000000, 300)], { verify: false })
      const done = vi.fn(); p.then(done, done)
      await vi.advanceTimersByTimeAsync(4000)
      expect(done).not.toHaveBeenCalled() // still erasing, not "stopped responding"
      await vi.advanceTimersByTimeAsync(2000)
      expect(await p).toMatchObject({ verified: false })
      expect(fake.bytes(0x08000000, 300)).toEqual(image(0x08000000, 300).data)
      expect(fake.polls).toBeLessThan(5000 / DFU_MIN_POLL_MS + 50) // the poll floor, not a busy spin
    } finally { vi.useRealTimers() }
  })

  it('honours a poll interval above the floor (100 ms → about 10 polls for a 1 s erase)', async () => {
    vi.useFakeTimers()
    try {
      const fake = new FakeDfu({ pollMs: 100, eraseBusyMs: 1000 }), d = await open(fake)
      let afterErase = -1
      const p = d.flash([image(0x08000000, 300)], { verify: false, onProgress: (s, pct) => { if (s === 'erase' && pct === 100) afterErase = fake.polls } })
      await vi.advanceTimersByTimeAsync(5000)
      await p
      const erasePolls = afterErase - 1 // minus the reset GETSTATUS before erasing
      expect(erasePolls).toBeGreaterThanOrEqual(10)
      expect(erasePolls).toBeLessThanOrEqual(12)
    } finally { vi.useRealTimers() }
  })

  it('fails at once when the device asks for a wait far past the limit, instead of sleeping through it', async () => {
    vi.useFakeTimers()
    try {
      const fake = new FakeDfu({ pollMs: 120000, eraseBusyMs: 1e9 }), d = await open(fake)
      const done = vi.fn()
      const r = d.flash([image(0x08000000, 300)]).catch((e) => { done(); return e })
      await vi.advanceTimersByTimeAsync(10)
      expect(done).toHaveBeenCalled()
      expect((await r).message).toBe(`DFU device stopped responding (still busy after ${DFU_ERASE_TIMEOUT_MS / 1000} s)`)
    } finally { vi.useRealTimers() }
  })

  it('gives up on an erase that never finishes, after the erase timeout', async () => {
    vi.useFakeTimers()
    try {
      const fake = new FakeDfu({ pollMs: 0, eraseBusyMs: 1e9 }), d = await open(fake)
      const r = expect(d.flash([image(0x08000000, 300)])).rejects.toThrow(`DFU device stopped responding (still busy after ${DFU_ERASE_TIMEOUT_MS / 1000} s)`)
      await vi.advanceTimersByTimeAsync(DFU_ERASE_TIMEOUT_MS + 1000)
      await r
      expect(fake.log.some((l) => l.startsWith('write'))).toBe(false)
    } finally { vi.useRealTimers() }
  })

  it('reports verified: false when the device cannot read back, or verify is off', async () => {
    const noUp = new FakeDfu({ canUpload: false })
    expect(await (await open(noUp)).flash([image(0x08000000, 300)])).toEqual({ verified: false, note: expect.stringMatching(/does not allow read-back/) })
    expect(noUp.left).toBe(true)
    const off = new FakeDfu()
    expect((await (await open(off)).flash([image(0x08000000, 300)], { verify: false })).verified).toBe(false)
    expect(off.log.some((l) => l.startsWith('read'))).toBe(false)
  })
})

describe('finding and opening the DFU device (WebUSB stubbed, no hardware)', () => {
  const usb = (devices: () => Promise<USBDevice[]>, chooser: () => Promise<USBDevice>) => vi.stubGlobal('navigator', { usb: { getDevices: devices, requestDevice: chooser } })
  const cancelled = async (): Promise<USBDevice> => { throw new DOMException('No device selected.', 'NotFoundError') }
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

  it('a device that appears but cannot be opened (no WinUSB driver) gives open-failed with the real error', async () => {
    const fake = new FakeDfu({ openError: 'Access denied.' })
    usb(async () => [fake.asUsb()], cancelled)
    const e = await DfuDevice.connect().catch((x) => x)
    expect(e).toBeInstanceOf(DfuError)
    expect(e.code).toBe('open-failed')
    expect(e.message).toMatch(/^A DFU device was found \(STM32 {2}BOOTLOADER, 0483:df11\) but could not be opened: Access denied\. On Windows the DFU device must use the WinUSB driver/)
    expect(e.message).toMatch(/Zadig.*ImpulseRC Driver Fixer/)
    expect((e.cause as Error).message).toBe('Access denied.')
    const direct = await DfuDevice.connect(fake.asUsb()).catch((x) => x) // device handed over by enterDfu
    expect(direct.code).toBe('open-failed')
  })

  it('no device at all (chooser empty or cancelled) gives no-device, not a bare "No device selected."', async () => {
    usb(async () => [], cancelled)
    const e = await DfuDevice.connect().catch((x) => x)
    expect(e).toBeInstanceOf(DfuError)
    expect(e.code).toBe('no-device')
    expect(e.message).toMatch(/^No DFU device appeared\. Put the board in DFU mode.*WinUSB.*\(No device selected\.\)$/)
  })

  it('opens a permitted device without the chooser', async () => {
    const chooser = vi.fn(cancelled)
    usb(async () => [new FakeDfu().asUsb()], chooser)
    expect((await DfuDevice.connect()).layout).toHaveLength(12)
    expect(chooser).not.toHaveBeenCalled()
  })

  it('waitFor: undefined when nothing appears, the real error when listing devices keeps failing', async () => {
    vi.useFakeTimers()
    usb(async () => [], cancelled)
    const none = DfuDevice.waitFor(1000)
    await vi.advanceTimersByTimeAsync(1500)
    expect(await none).toBeUndefined()
    usb(async () => { throw new Error('USB service unavailable') }, cancelled)
    const broken = expect(DfuDevice.waitFor(1000)).rejects.toMatchObject({ code: 'no-device', message: expect.stringMatching(/\(USB service unavailable\)$/) })
    await vi.advanceTimersByTimeAsync(1500)
    await broken
  })
})
