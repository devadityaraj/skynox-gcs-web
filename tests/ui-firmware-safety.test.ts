import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { bootloaderLink, takeProgress, dfuStep, parseLoadAddress, isNetworkLink, NETWORK_NOT_BOARD, flashRoute, FPV_DFU_HINT, rebootNote, addLine, flashReport, redactPaths, anyArmed, ARMED_BLOCK, bootButtonOnly, searchHint, catalogError, CATALOG_OFFLINE, ipcMessage } from '../src/ui/firmware/safety'
import { checkDfuBoard, binSegments } from '../src/core/firmware/dfu'

const serial = (path: string) => ({ type: 'serial' as const, path, baud: 115200 })

describe('D7: reboot into the bootloader only over the flight controller\'s own USB', () => {
  it('flight-controller USB IDs (exact, or a VID used only by FCs) are USB', () => {
    const ports = [{ path: 'COM3', vendorId: '1209', productId: '5740' }, { path: 'COM5', vendorId: '2DAE', productId: '9999' }]
    for (const p of ports) expect(bootloaderLink(serial(p.path), ports)).toEqual({ usb: true, kind: 'USB' })
  })
  it('the generic STM32/AT32 VCP counts only after MSP identify; shared MCU VIDs need an exact VID:PID', () => {
    const ports = [{ path: 'COM4', vendorId: '0483', productId: '5740' }, { path: 'COM11', vendorId: '2e3c', productId: '5740' }, { path: 'COM12', vendorId: '0483', productId: '374b' }, { path: 'COM13', vendorId: '1209', productId: 'abcd' }, { path: 'COM14', vendorId: '1fc9', productId: '0143' }]
    expect(bootloaderLink(serial('COM4'), ports, { msp: true })).toEqual({ usb: true, kind: 'USB' })
    expect(bootloaderLink(serial('COM11'), ports, { msp: true }).usb).toBe(true)
    expect(bootloaderLink(serial('COM4'), ports)).toMatchObject({ usb: false, kind: expect.stringMatching(/STM32 Virtual COM.*radio handset or another STM32 device/) })
    for (const path of ['COM11', 'COM12', 'COM13', 'COM14']) expect(bootloaderLink(serial(path), ports).usb).toBe(false) // ST-LINK, pid.codes, MCU-Link
    expect(bootloaderLink(serial('COM12'), ports, { msp: true }).usb).toBe(false)
  })
  // Future guard only: USB_DB has no 16d0 / 28e9 rows today, so this passes through the SHARED_VIDS rule alone and would
  // catch a later USB_DB entry under those vendors being mistaken for the FC's own USB.
  it('MCS Electronics (16d0) and GigaDevice (28e9) are shared VIDs: an unknown PID under them is not the FC\'s own USB', () => {
    for (const vid of ['16d0', '28e9']) {
      const ports = [{ path: 'COM9', vendorId: vid, productId: '0753' }]
      expect(bootloaderLink(serial('COM9'), ports).usb).toBe(false)
      expect(bootloaderLink(serial('COM9'), ports).kind).toMatch(/may be a telemetry radio/)
    }
    // an exact flight-controller VID:PID under a shared VID still counts (pid.codes 1209:5740, as before)
    expect(bootloaderLink(serial('COM3'), [{ path: 'COM3', vendorId: '1209', productId: '5740' }])).toEqual({ usb: true, kind: 'USB' })
  })
  it('telemetry radios, USB-serial adapters and unknown ports are not', () => {
    const ports = [{ path: 'COM6', vendorId: '0403', productId: '6015' }, { path: 'COM7', vendorId: '10c4', productId: 'ea60' }, { path: 'COM8', vendorId: '1a86', productId: '7523' }, { path: 'COM9', vendorId: '0403', productId: '1234' }, { path: 'COM10' }]
    const r = (path: string) => bootloaderLink(serial(path), ports)
    expect(r('COM6')).toMatchObject({ usb: false, kind: expect.stringMatching(/^a telemetry radio \(FTDI FT231X/) })
    expect(r('COM7').kind).toMatch(/telemetry radio/)
    expect(r('COM8')).toMatchObject({ usb: false, kind: expect.stringMatching(/CH340.*may be a telemetry radio/) })
    expect(r('COM9')).toMatchObject({ usb: false, kind: expect.stringMatching(/USB 0403:1234/) }) // FTDI VID, unknown PID: not an FC
    expect(r('COM10').usb).toBe(false) // no USB IDs
    expect(r('COM99').kind).toMatch(/cannot identify/) // not in the port list
  })
  it('network, Bluetooth and replay links are never USB', () => {
    expect(bootloaderLink({ type: 'udp', mode: 'server', port: 14550 }, [])).toEqual({ usb: false, kind: 'UDP (network)' })
    expect(bootloaderLink({ type: 'tcp', host: 'h', port: 5760 }, []).usb).toBe(false)
    expect(bootloaderLink({ type: 'ble' }, []).kind).toBe('Bluetooth LE')
    expect(bootloaderLink({ type: 'websocket', url: 'ws://x' }, []).usb).toBe(false)
  })
})

describe('flash dialog progress filter', () => {
  it('ignores Identify / prefetch events and other jobs, latches the step\'s job id, records a skipped verify', () => {
    const cur: { id?: number; skipped?: boolean } = {}
    expect(takeProgress({ kind: 'identify', jobId: 1 }, cur)).toBe(false)
    expect(takeProgress({ kind: 'prefetch', jobId: 2 }, cur)).toBe(false)
    expect(cur.id).toBeUndefined()
    expect(takeProgress({ kind: 'flash', jobId: 3 }, cur)).toBe(true)
    expect(takeProgress({ kind: 'flash', jobId: 4 }, cur)).toBe(false)
    expect(takeProgress({}, cur)).toBe(true) // older backend without ids
    expect(takeProgress({ kind: 'flash', jobId: 3, skipped: true }, cur)).toBe(true)
    expect(cur.skipped).toBe(true)
    cur.id = undefined // next step
    expect(takeProgress({ kind: 'flash', jobId: 4 }, cur)).toBe(true)
  })
})

describe('DFU board check → UI step', () => {
  const f405 = { vendorId: 0x0483, altNames: ['@Internal Flash  /0x08000000/04*016Kg,01*064Kg,07*128Kg', '@Option Bytes  /0x1FFFC000/01*016 e'] }
  it('ok flashes, a known mismatch needs the typed override, an unconfirmed board a confirm', () => {
    expect(dfuStep(checkDfuBoard({ ...f405, mcu: 'STM32F405' }, { mcu: 'STM32F405' }))).toBe('flash')
    expect(dfuStep(checkDfuBoard({ ...f405, mcu: 'STM32F405' }, { mcu: 'STM32F7X2' }))).toBe('override')
    expect(dfuStep(checkDfuBoard(f405, { boardId: 140 }))).toBe('confirm') // ArduPilot .hex over DFU
    expect(dfuStep(checkDfuBoard({ vendorId: 0x0483 }, {}))).toBe('confirm') // custom file: MCU unknown
  })
})

describe('.bin load address', () => {
  it('parses hex with or without 0x and rejects junk / unaligned', () => {
    expect(parseLoadAddress(' 0x08000000 ')).toBe(0x08000000)
    expect(parseLoadAddress('08008000')).toBe(0x08008000)
    expect(() => parseLoadAddress('8000000g')).toThrow(/not a hex address/)
    expect(() => parseLoadAddress('0x123456789')).toThrow(/not a hex address/)
    expect(() => parseLoadAddress('0x08000002')).toThrow(/not word aligned/)
  })
  it('every error the dialog loops on mentions "address"; a proven image needs no question', () => {
    const img = new Uint8Array(0x8000), dv = new DataView(img.buffer)
    dv.setUint32(0, 0x20020000, true)
    for (let i = 1; i < 8; i++) dv.setUint32(4 * i, 0x08008101 + 4 * i, true) // linked at 0x08008000 (after a bootloader)
    expect(() => binSegments(img)).toThrow(/address/)
    expect(() => binSegments(img, parseLoadAddress('0x08000000'))).toThrow(/wrong load address/) // its handlers fall outside the image
    expect(() => binSegments(img, parseLoadAddress('0x08010000'))).toThrow(/wrong load address/)
    expect(binSegments(img, parseLoadAddress('0x08008000'))[0].address).toBe(0x08008000)
    expect(() => parseLoadAddress('zz')).toThrow(/address/)
  })
})

describe('P8b: flashing screens', () => {
  it('a network link (simulator / telemetry) is never treated as the board on USB', () => {
    expect(isNetworkLink({ type: 'tcp', host: '127.0.0.1', port: 5760 })).toBe(true)
    expect(isNetworkLink({ type: 'udp', mode: 'server', port: 14550 })).toBe(true)
    expect(isNetworkLink({ type: 'ble' })).toBe(true)
    expect(isNetworkLink(serial('COM3'))).toBe(false) // serial links keep the D7 rule (typed override unless the FC's own USB)
    expect(isNetworkLink(undefined)).toBe(false)
    expect(NETWORK_NOT_BOARD).toMatch(/^Connected over network \(simulator or telemetry\): not the board's USB\./)
  })
  it('install route: DFU leads on a Betaflight/INAV board or a .hex-only board, serial once ArduPilot is known, both when unknown', () => {
    expect(flashRoute({ msp: true })).toBe('dfu')
    expect(flashRoute({ hexOnly: true, bootloaderSeen: true })).toBe('dfu')
    expect(flashRoute({ bootloaderSeen: true })).toBe('serial')
    expect(flashRoute({ autopilotOverSerial: true })).toBe('serial')
    expect(flashRoute({ msp: true, autopilotOverSerial: true })).toBe('dfu') // an open MSP session means the board runs Betaflight/INAV
    expect(flashRoute({})).toBe('unknown')
    expect(FPV_DFU_HINT).toBe('Boards running Betaflight/INAV have no ArduPilot bootloader: hold BOOT while plugging in USB, then use DFU.')
  })
  it('a rejected / unsupported / unacknowledged reboot is a visible reason, and the flow keeps waiting', () => {
    expect(rebootNote(new Error('Reboot rejected: UNSUPPORTED'))).toMatch(/^The autopilot did not confirm the reboot into its bootloader \(Reboot rejected: UNSUPPORTED\)\. Still waiting/)
    expect(rebootNote('timeout')).toMatch(/\(timeout\)/)
  })
  it('log lines: status counters collapse, every distinct step (and port-by-port detail) is kept whole', () => {
    let log: string[] = []
    for (const m of ['Downloading 10 KiB', 'Downloading 20 KiB', 'Waiting for bootloader… 28 s left', 'Waiting for bootloader… 26 s left (COM3 (0483:5740): opened, but no bootloader answered; COM7 (10c4:ea60): not probed, not a known flight-controller USB ID)', '1 segment', '2 segments', 'Bootloader found on COM3']) log = addLine(log, m)
    expect(log).toEqual(['Downloading 20 KiB', 'Waiting for bootloader… 26 s left (COM3 (0483:5740): opened, but no bootloader answered; COM7 (10c4:ea60): not probed, not a known flight-controller USB ID)', '1 segment', '2 segments', 'Bootloader found on COM3'])
    expect(addLine(['a'], 'a')).toEqual(['a'])
    let many: string[] = []
    for (let i = 0; i < 500; i++) many = addLine(many, `step ${String.fromCharCode(65 + (i % 26))}${i}`)
    expect(many).toHaveLength(400)
  })
  it('"Copy log": app, OS, ports with USB IDs, board, file name, the full log and the error; no serial numbers or home paths', () => {
    const text = flashReport({
      app: { version: '1.4.0', platform: 'win32', arch: 'x64', electron: '33.0.0' },
      ports: [{ path: 'COM3', vendorId: '483', productId: '5740', manufacturer: 'STMicroelectronics', serialNumber: 'SECRET123' } as any, { path: 'COM1' }],
      method: 'serial bootloader', firmware: 'ArduPilot Copter 4.6.2 for MatekH743', file: 'C:\\Users\\someone\\AppData\\Roaming\\skynox\\fw\\arducopter.apj', board: 'MatekH743 (ID 1013)', link: 'tcp',
      log: ['Connected over network (simulator or telemetry): not the board\'s USB.', 'Waiting for bootloader… 2 s left (COM3 (0483:5740): opened, but no bootloader answered)'],
      error: 'No bootloader found (COM3 (0483:5740): opened, but no bootloader answered). Unplug the board, press Flash, then plug it in within 30 seconds. Saved to C:\\Users\\someone\\x.log',
    })
    for (const s of ['App: 1.4.0 (Electron 33.0.0)', 'OS: win32 x64', 'Method: serial bootloader · ArduPilot Copter 4.6.2 for MatekH743', 'File: arducopter.apj', 'Board: MatekH743 (ID 1013)', 'Active link: tcp', '  COM3  0483:5740  STMicroelectronics', '  COM1  no USB ID', '  Waiting for bootloader… 2 s left (COM3 (0483:5740): opened, but no bootloader answered)', 'Result: ERROR: No bootloader found (COM3 (0483:5740)']) expect(text).toContain(s)
    expect(text).not.toMatch(/SECRET123|someone/)
    expect(text).toContain('Saved to ~\\x.log')
    expect(redactPaths('/home/pilot/fw.hex and /Users/pilot/x')).toBe('~/fw.hex and ~/x')
  })
  it('home folders are redacted whole: user names with spaces, any letter case', () => {
    expect(redactPaths('C:\\Users\\Jane Doe\\AppData\\x.apj')).toBe('~\\AppData\\x.apj') // a user name with a space
    expect(redactPaths('c:\\users\\a b\\x')).toBe('~\\x')
    expect(redactPaths('/home/jo/x')).toBe('~/x')
    expect(redactPaths('saved C:/Users/Jo Ann Smith/fw/x.hex\nnext line')).toBe('saved ~/fw/x.hex\nnext line')
  })
  it('flashing, Identify and DFU entry are blocked while any connected vehicle is armed', () => {
    expect(anyArmed([{ state: { armed: false } }, { state: { armed: true } }])).toBe(true)
    expect(anyArmed(new Map([[1, { state: { armed: false } }]]).values())).toBe(false)
    expect(anyArmed([])).toBe(false)
    expect(ARMED_BLOCK).toBe('A connected vehicle is armed. Disarm and land it before flashing a board.')
  })
  it('DFU entry: only a serial ArduPilot/PX4 vehicle without an MSP session means "BOOT button only"', () => {
    const ap = (cfg: any) => ({ isArdupilot: true, isPx4: false, conn: { config: cfg } })
    expect(bootButtonOnly(ap(serial('COM3')), false)).toBe(true)
    expect(bootButtonOnly(ap({ type: 'tcp', host: '127.0.0.1', port: 5760 }), false)).toBe(false) // SITL: the port entry still runs
    expect(bootButtonOnly(ap(serial('COM3')), true)).toBe(false)
    expect(bootButtonOnly({ isArdupilot: false, isPx4: false, conn: { config: serial('COM3') } }, false)).toBe(false)
    expect(bootButtonOnly(null, false)).toBe(false)
  })
  it('network mode: the last port is a search hint only when it is a flight controller\'s own USB', () => {
    const ports = [{ path: 'COM3', vendorId: '1209', productId: '5740' }, { path: 'COM7', vendorId: '10c4', productId: 'ea60' }]
    expect(searchHint('COM3', ports)).toBe('COM3')
    expect(searchHint('COM7', ports)).toBeUndefined() // a CP210x: may be a telemetry radio
    expect(searchHint('COM9', ports)).toBeUndefined()
    expect(searchHint(undefined, ports)).toBeUndefined()
  })
  it('error-like log lines are never merged into the next status line', () => {
    let log: string[] = []
    for (const m of ['COM3 (0483:5740): open failed 1', 'COM3 (0483:5740): open failed 2', 'Waiting for bootloader… 20 s left', 'Waiting for bootloader… 18 s left']) log = addLine(log, m)
    expect(log).toEqual(['COM3 (0483:5740): open failed 1', 'COM3 (0483:5740): open failed 2', 'Waiting for bootloader… 18 s left'])
    for (const w of ['Error 5', 'Access denied 3', 'timeout 2', 'refused 1', 'mismatch 4']) expect(addLine([w.replace(/\d/, '9')], w)).toHaveLength(2)
  })
  it('catalog and download errors read plainly: no Electron IPC prefix; offline as one sentence', () => {
    expect(catalogError(new Error("Error invoking remote method 'fw:ardupilotBoards': Error: Catalog unavailable offline (net::ERR_NAME_NOT_RESOLVED)"))).toBe(CATALOG_OFFLINE)
    expect(CATALOG_OFFLINE).toBe('The firmware catalog can\'t be loaded offline. Check your internet connection, or pick a local .apj/.hex file.')
    expect(catalogError(new Error("Error invoking remote method 'fw:download': Error: Download failed 404: https://x/y.apj"))).toBe('Download failed 404: https://x/y.apj')
    expect(catalogError('plain text')).toBe('plain text')
    expect(ipcMessage("Error invoking remote method 'fw:identify': Error: No bootloader found")).toBe('No bootloader found')
    const src = readFileSync('src/ui/firmware/FirmwarePanel.tsx', 'utf8')
    expect(src).not.toMatch(/Error invoking remote method/) // one shared helper, not inline regexes
    expect(src).not.toMatch(/setErr\(\(?e(?: as Error\))?\.message\)/)
  })
})
