// USB VID/PID database for flight controllers, bootloaders, radios and bridges.
// Used for auto-detect (friendly names, baud strategy) and FC authenticity checks.
export type UsbKind = 'fc' | 'bootloader' | 'dfu' | 'radio' | 'bridge' | 'vcp'
export interface UsbDevice { vid: string; pid: string; name: string; vendor: string; kind: UsbKind; boards?: string[]; firmware?: string[] }

export const USB_DB: UsbDevice[] = [
  { vid: '1209', pid: '5740', name: 'ArduPilot flight controller', vendor: 'ArduPilot (pid.codes)', kind: 'fc', firmware: ['ardupilot'] },
  { vid: '1209', pid: '5741', name: 'ArduPilot bootloader', vendor: 'ArduPilot (pid.codes)', kind: 'bootloader' },
  { vid: '2dae', pid: '1011', name: 'Cube Black', vendor: 'CubePilot (Hex/ProfiCNC)', kind: 'fc', boards: ['CubeBlack', 'fmuv3'] },
  { vid: '2dae', pid: '1001', name: 'Cube Black bootloader', vendor: 'CubePilot', kind: 'bootloader', boards: ['CubeBlack'] },
  { vid: '2dae', pid: '1101', name: 'Cube Black+', vendor: 'CubePilot', kind: 'fc', boards: ['CubeBlack+'] },
  { vid: '2dae', pid: '1012', name: 'Cube Yellow', vendor: 'CubePilot', kind: 'fc', boards: ['CubeYellow'] },
  { vid: '2dae', pid: '1002', name: 'Cube Yellow bootloader', vendor: 'CubePilot', kind: 'bootloader', boards: ['CubeYellow'] },
  { vid: '2dae', pid: '1015', name: 'Cube Purple', vendor: 'CubePilot', kind: 'fc', boards: ['CubePurple'] },
  { vid: '2dae', pid: '1005', name: 'Cube Purple', vendor: 'CubePilot', kind: 'fc', boards: ['CubePurple'] }, // older CubePurple builds (ArduPilot manifest)
  { vid: '2dae', pid: '1016', name: 'Cube Orange', vendor: 'CubePilot', kind: 'fc', boards: ['CubeOrange'] },
  { vid: '2dae', pid: '1017', name: 'Cube Orange bootloader', vendor: 'CubePilot', kind: 'bootloader', boards: ['CubeOrange'] },
  { vid: '2dae', pid: '1058', name: 'Cube Orange+', vendor: 'CubePilot', kind: 'fc', boards: ['CubeOrangePlus'] },
  { vid: '2dae', pid: '1059', name: 'Cube Orange+ bootloader', vendor: 'CubePilot', kind: 'bootloader', boards: ['CubeOrangePlus'] },
  { vid: '26ac', pid: '0010', name: 'PX4 FMU bootloader', vendor: '3D Robotics / PX4', kind: 'bootloader' },
  { vid: '26ac', pid: '0011', name: 'Pixhawk 1 (FMUv2/v3)', vendor: '3D Robotics / PX4', kind: 'fc', boards: ['Pixhawk1', 'fmuv2', 'fmuv3'] },
  { vid: '26ac', pid: '0012', name: 'PX4 FMUv4 (Pixracer)', vendor: 'PX4', kind: 'fc', boards: ['Pixracer', 'fmuv4'] },
  { vid: '26ac', pid: '0013', name: 'PX4 FMUv4-Pro', vendor: 'PX4', kind: 'fc', boards: ['fmuv4pro'] },
  { vid: '26ac', pid: '0032', name: 'PX4 FMUv5 (Pixhawk 4)', vendor: 'PX4 / Holybro', kind: 'fc', boards: ['Pixhawk4', 'fmuv5'] },
  { vid: '26ac', pid: '0033', name: 'PX4 FMUv5X', vendor: 'PX4 / Holybro', kind: 'fc', boards: ['Pixhawk5X', 'fmuv5x'] },
  { vid: '26ac', pid: '0035', name: 'PX4 FMUv6X', vendor: 'PX4 / Holybro', kind: 'fc', boards: ['Pixhawk6X', 'fmuv6x'] },
  { vid: '26ac', pid: '0036', name: 'PX4 FMUv6C', vendor: 'PX4 / Holybro', kind: 'fc', boards: ['Pixhawk6C', 'fmuv6c'] },
  { vid: '3162', pid: '004b', name: 'Holybro Durandal', vendor: 'Holybro', kind: 'fc', boards: ['Durandal'] },
  { vid: '3162', pid: '0047', name: 'Holybro Pixhawk 4', vendor: 'Holybro', kind: 'fc', boards: ['Pixhawk4'] },
  { vid: '3162', pid: '0050', name: 'Holybro Pixhawk 6X', vendor: 'Holybro', kind: 'fc', boards: ['Pixhawk6X'] },
  { vid: '3162', pid: '0053', name: 'Holybro Pixhawk 6C', vendor: 'Holybro', kind: 'fc', boards: ['Pixhawk6C'] },
  { vid: '3162', pid: '0056', name: 'Holybro Pixhawk 6C Mini', vendor: 'Holybro', kind: 'fc', boards: ['Pixhawk6C'] },
  { vid: '3162', pid: '0049', name: 'Holybro Pixhawk 4 Mini', vendor: 'Holybro', kind: 'fc', boards: ['PH4-mini'] }, // ArduPilot manifest: 0x3162/0x0049 = PH4-mini (was mislabelled Kakute H7)
  { vid: '3162', pid: '004e', name: 'Holybro Pix32 v5', vendor: 'Holybro', kind: 'fc', boards: ['Pix32v5'] },
  { vid: '3162', pid: '0051', name: 'Holybro Pixhawk 5X', vendor: 'Holybro', kind: 'fc', boards: ['Pixhawk5X'] },
  // CUAV under PX4: one ID for all boards (cuav/nora, x7pro, 7-nano: 0x3163/0x004c). ArduPilot CUAV builds use 1209.
  { vid: '3163', pid: '004c', name: 'CUAV flight controller (PX4: Nora, X7, 7-Nano, …)', vendor: 'CUAV', kind: 'fc', boards: ['CUAV-Nora', 'CUAV-X7', 'CUAVv5Nano'] },
  { vid: '3185', pid: '0039', name: 'ARK FMU v6X', vendor: 'ARK Electronics', kind: 'fc', boards: ['ARKV6X'] }, // boards/ark/fmu-v6x 0x3185/0x0039
  // ArduPilot manifest USBIDs: the ArduPilot Pixhawk6X / Pixhawk6C builds enumerate under VID 3185
  { vid: '3185', pid: '0035', name: 'Pixhawk 6X (ArduPilot)', vendor: 'USB VID 3185', kind: 'fc', boards: ['Pixhawk6X'], firmware: ['ardupilot'] },
  { vid: '3185', pid: '0038', name: 'Pixhawk 6C (ArduPilot)', vendor: 'USB VID 3185', kind: 'fc', boards: ['Pixhawk6C'], firmware: ['ardupilot'] },
  { vid: '1fc9', pid: '001c', name: 'NXP FMUK66', vendor: 'NXP', kind: 'fc', boards: ['fmuk66'] },
  { vid: '35a7', pid: '0001', name: 'ThePeach K1', vendor: 'ThePeach', kind: 'fc', boards: ['thepeach-k1'] }, // ArduPilot manifest USBID
  { vid: '35a7', pid: '0002', name: 'ThePeach R1', vendor: 'ThePeach', kind: 'fc', boards: ['thepeach-r1'] },
  // VID 27ac in the ArduPilot manifest: VRBrain / VRCore / F4BY boards (1151 was mislabelled Radiolink PIX6)
  { vid: '27ac', pid: '1151', name: 'VRBrain v5.1', vendor: 'VRBrain / F4BY', kind: 'fc', boards: ['VRBrain-v51'] },
  { vid: '27ac', pid: '1152', name: 'VRBrain v5.2', vendor: 'VRBrain / F4BY', kind: 'fc', boards: ['VRBrain-v52'] },
  { vid: '27ac', pid: '1154', name: 'VRBrain v5.4', vendor: 'VRBrain / F4BY', kind: 'fc', boards: ['VRBrain-v54'] },
  { vid: '27ac', pid: '1351', name: 'VRuBrain v5.1', vendor: 'VRBrain / F4BY', kind: 'fc', boards: ['VRUBrain-v51'] },
  { vid: '27ac', pid: '1910', name: 'VRCore v1.0', vendor: 'VRBrain / F4BY', kind: 'fc', boards: ['VRCore-v10'] },
  { vid: '27ac', pid: '0201', name: 'F4BY', vendor: 'VRBrain / F4BY', kind: 'fc', boards: ['F4BY', 'F4BY_F427'] },
  { vid: '26ac', pid: '0030', name: 'MindPX v2', vendor: 'AirMind', kind: 'fc', boards: ['mindpx-v2'] },
  { vid: '26ac', pid: '1124', name: '3DR Control Zero G', vendor: '3D Robotics / PX4', kind: 'fc', boards: ['3DRControlZeroG'] },  { vid: '0483', pid: '5740', name: 'STM32 Virtual COM (Betaflight / iNav / Matek / SpeedyBee)', vendor: 'STMicroelectronics', kind: 'vcp', firmware: ['betaflight', 'inav', 'ardupilot'] },
  { vid: '0483', pid: 'df11', name: 'STM32 DFU bootloader', vendor: 'STMicroelectronics', kind: 'dfu' },
  { vid: '2e3c', pid: '5740', name: 'AT32 Virtual COM (Betaflight)', vendor: 'Artery', kind: 'vcp', firmware: ['betaflight', 'inav'] },
  { vid: '2e3c', pid: 'df11', name: 'AT32 DFU bootloader', vendor: 'Artery', kind: 'dfu' },  { vid: '0403', pid: '6015', name: 'FTDI FT231X (SiK / 3DR telemetry radio)', vendor: 'FTDI', kind: 'radio' },
  { vid: '0403', pid: '6001', name: 'FTDI FT232R (telemetry radio / USB-UART)', vendor: 'FTDI', kind: 'radio' },
  { vid: '0403', pid: '6010', name: 'FTDI FT2232', vendor: 'FTDI', kind: 'bridge' },
  { vid: '10c4', pid: 'ea60', name: 'CP210x USB-UART (RFD900 / Holybro radio)', vendor: 'Silicon Labs', kind: 'radio' },
  { vid: '1a86', pid: '7523', name: 'CH340 USB-UART', vendor: 'WCH', kind: 'bridge' },
  { vid: '1a86', pid: '55d4', name: 'CH9102 USB-UART', vendor: 'WCH', kind: 'bridge' },
  { vid: '303a', pid: '1001', name: 'ESP32-S3/C3 USB serial (MAVLink bridge)', vendor: 'Espressif', kind: 'bridge' },
  { vid: '303a', pid: '4001', name: 'ESP32 USB serial', vendor: 'Espressif', kind: 'bridge' },
  { vid: '067b', pid: '2303', name: 'Prolific PL2303 USB-UART', vendor: 'Prolific', kind: 'bridge' },
]

export function lookupUsb(vid?: string, pid?: string): UsbDevice | undefined {
  if (!vid) return undefined
  const v = vid.toLowerCase().replace(/^0x/, '').padStart(4, '0')
  const p = (pid ?? '').toLowerCase().replace(/^0x/, '').padStart(4, '0')
  const same = USB_DB.filter((d) => d.vid === v)
  if (!same.length) return undefined
  // unknown PID of a known vendor: an FC only if the vendor makes no radios or USB-serial adapters
  return same.find((d) => d.pid === p) ?? { vid: v, pid: p, name: `${same[0].vendor} device`, vendor: same[0].vendor, kind: same.some((d) => d.kind === 'radio' || d.kind === 'bridge') ? 'bridge' : 'fc' }
}

export const BAUD_CANDIDATES = [115200, 57600, 921600, 1500000, 460800, 230400, 38400, 19200, 9600]
