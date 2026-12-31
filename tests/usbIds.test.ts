import { describe, it, expect } from 'vitest'
import { lookupUsb, USB_DB } from '../src/core/data/usbIds'

describe('USB VID/PID database', () => {
  it('names CUAV, ARK and ArduPilot boards as flight controllers', () => {
    expect(lookupUsb('3163', '004C')).toMatchObject({ vendor: 'CUAV', name: expect.stringMatching(/^CUAV flight controller \(PX4: Nora, X7, 7-Nano/), kind: 'fc' })
    expect(USB_DB.filter((d) => d.vid === '3163').map((d) => d.pid)).toEqual(['004c']) // one PID for every CUAV PX4 board
    expect(lookupUsb('0x3185', '0x0039')).toMatchObject({ vendor: 'ARK Electronics', name: 'ARK FMU v6X', kind: 'fc' })
    expect(lookupUsb('1209', '5740')).toMatchObject({ vendor: 'ArduPilot (pid.codes)', kind: 'fc' })
    expect(lookupUsb('1209', '5741')?.kind).toBe('bootloader')
  })
  it('a telemetry radio is not a flight controller', () => {
    expect(lookupUsb('0403', '6015')).toMatchObject({ vendor: 'FTDI', kind: 'radio' })
  })
  it('an unknown PID is an fc only for vendors that make no radios or adapters', () => {
    expect(lookupUsb('3163', '9999')).toMatchObject({ vendor: 'CUAV', kind: 'fc' })
    expect(lookupUsb('0403', '1234')?.kind).toBe('bridge')
    expect(lookupUsb('10c4', '0001')?.kind).toBe('bridge')
    expect(lookupUsb('ffff', '0001')).toBeUndefined()
    expect(lookupUsb(undefined, '0001')).toBeUndefined()
  })
  // Every USBID in the public ArduPilot firmware manifest (firmware.ardupilot.org/manifest.json.gz, read 2026-11-18)
  const MANIFEST_USBIDS = [
    '0483:5740', '1209:5740', '1209:5741', '16d0:1542', '26ac:0010', '26ac:0011', '26ac:0012', '26ac:0013', '26ac:0030', '26ac:0032', '26ac:1124',
    '27ac:0201', '27ac:1151', '27ac:1152', '27ac:1154', '27ac:1351', '27ac:1910', '2dae:1002', '2dae:1005', '2dae:1011', '2dae:1012', '2dae:1015',
    '2dae:1016', '2dae:1017', '2dae:1058', '2dae:1059', '2dae:1101', '3162:0047', '3162:0049', '3162:004b', '3162:004e', '3162:0051', '3162:0053',
    '3185:0035', '3185:0038', '35a7:0001', '35a7:0002',
  ]
  // Deliberately not in USB_DB: the VID is shared / sub-licensed, so a row would make every unknown port of that VID an
  // "fc" (lookupUsb) and the flight controller's own USB (safety.ts bootloaderLink). Still probed via BOOTLOADER_VIDS + BOOTLOADER_PIDS.
  const NOT_IN_DB = ['16d0:1542'] // MCS Electronics sub-licensed PID (TUSTIN_MACH)
  it('knows every USB ID in the ArduPilot manifest exactly, with the manifest board names where they were wrong', () => {
    for (const id of MANIFEST_USBIDS.filter((x) => !NOT_IN_DB.includes(x))) {
      const [vid, pid] = id.split(':')
      expect(USB_DB.find((d) => d.vid === vid && d.pid === pid), id).toBeDefined()
    }
    for (const vid of ['16d0', '28e9']) expect(lookupUsb(vid, '0001'), vid).toBeUndefined() // shared VIDs: no rows at all
    expect(lookupUsb('3185', '0035')).toMatchObject({ name: 'Pixhawk 6X (ArduPilot)', kind: 'fc' })
    expect(lookupUsb('3185', '0038')).toMatchObject({ name: 'Pixhawk 6C (ArduPilot)', kind: 'fc' })
    expect(lookupUsb('27ac', '1151')).toMatchObject({ name: 'VRBrain v5.1', boards: ['VRBrain-v51'] })
    expect(lookupUsb('3162', '0049')).toMatchObject({ name: 'Holybro Pixhawk 4 Mini', boards: ['PH4-mini'] })
    expect(lookupUsb('26ac', '0030')).toMatchObject({ name: 'MindPX v2', vendor: 'AirMind' })
    expect(USB_DB.some((d) => /Radiolink|Kakute H7/.test(d.name))).toBe(false)
  })
  it('no VID mixes radios/adapters with flight-controller kinds, and no VID:PID is listed twice', () => {
    const radio = new Set(USB_DB.filter((d) => d.kind === 'radio' || d.kind === 'bridge').map((d) => d.vid))
    expect(USB_DB.filter((d) => radio.has(d.vid) && d.kind === 'fc')).toEqual([])
    const keys = USB_DB.map((d) => `${d.vid}:${d.pid}`)
    expect(new Set(keys).size).toBe(keys.length)
  })
})
