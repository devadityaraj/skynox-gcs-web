// Pure decisions behind the firmware panel's safety steps (tests/ui-firmware-safety.test.ts).
import type { LinkConfig } from '../../core/link/Connection'
import { USB_DB, type UsbKind } from '../../core/data/usbIds'
import { ipcMessage } from '../settings/settingsLogic'

const LOCAL: UsbKind[] = ['fc', 'vcp', 'bootloader', 'dfu']
const NET: Record<string, string> = { udp: 'UDP (network)', tcp: 'TCP (network)', websocket: 'WebSocket (network)', ble: 'Bluetooth LE', replay: 'a log replay' }
const hex4 = (s?: string) => (s ?? '').toLowerCase().replace(/^0x/, '').padStart(4, '0')
/** MCU / generic vendors whose other PIDs are common USB-UART bridges (ST-LINK, MCU-Link…): only an exact VID:PID counts. */
// 16d0 = MCS Electronics (sub-licensed to many unrelated products), 28e9 = GigaDevice (an MCU vendor): their PIDs say
// nothing about whose product it is, so an unknown PID under them never counts as the flight controller's own USB
const SHARED_VIDS = ['0483', '2e3c', '1209', '1fc9', '16d0', '28e9']

/** Decision D7: may Skynox reboot the vehicle on this link into its bootloader? Only over the flight controller's own USB port, told
 *  by the port's USB VID/PID (a VID used only by flight controllers counts too, except SHARED_VIDS). The generic STM32/AT32 VCP
 *  (also radio handsets, other STM32 devices) counts only when the device just answered MSP identify (`opts.msp`). A telemetry radio,
 *  a USB-serial adapter (it may be a radio), an unidentified port or any network link is not: `kind` then names it for the warning. */
export function bootloaderLink(cfg: LinkConfig, ports: { path: string; vendorId?: string; productId?: string }[], opts: { msp?: boolean } = {}): { usb: boolean; kind: string } {
  if (cfg.type !== 'serial') return { usb: false, kind: NET[cfg.type] }
  const p = ports.find((x) => x.path === cfg.path)
  if (!p?.vendorId) return { usb: false, kind: `serial port ${cfg.path}, which Skynox cannot identify as the flight controller's own USB port` }
  const vid = hex4(p.vendorId), pid = hex4(p.productId)
  const exact = USB_DB.find((d) => d.vid === vid && d.pid === pid), same = USB_DB.filter((d) => d.vid === vid)
  if (exact?.kind === 'vcp' && !opts.msp) return { usb: false, kind: `serial port ${cfg.path} (${exact.name}), which may be a radio handset or another STM32 device` }
  if (exact ? LOCAL.includes(exact.kind) : !SHARED_VIDS.includes(vid) && same.length > 0 && same.every((d) => LOCAL.includes(d.kind))) return { usb: true, kind: 'USB' }
  if (exact?.kind === 'radio') return { usb: false, kind: `a telemetry radio (${exact.name} on ${cfg.path})` }
  return { usb: false, kind: `serial port ${cfg.path} (${exact?.name ?? `USB ${vid}:${pid}`}), which may be a telemetry radio` }
}

export { ipcMessage }
const OFFLINE = /offline|ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED|ERR_CONNECTION_(?:REFUSED|TIMED_OUT|RESET)|ENOTFOUND|EAI_AGAIN/i
export const CATALOG_OFFLINE = 'The firmware catalog can\'t be loaded offline. Check your internet connection, or pick a local .apj/.hex file.'
/** A catalog / download error as the user should read it: no Electron IPC prefix; a network failure as a plain sentence. */
export const catalogError = (e: unknown) => { const m = ipcMessage(String((e as Error)?.message ?? e)); return OFFLINE.test(m) ? CATALOG_OFFLINE : m }

/** The active vehicle's link is not a serial port (simulator / telemetry over TCP, UDP, WebSocket, BLE, a replay): it is
 *  not the board on this PC's USB, so the flash and Identify steps never reboot it and go straight to the bootloader search. */
export const isNetworkLink = (cfg?: LinkConfig) => !!cfg && cfg.type !== 'serial'

/** Flashing, Identify and DFU entry are blocked while any connected vehicle is armed (on any link). */
export const ARMED_BLOCK = 'A connected vehicle is armed. Disarm and land it before flashing a board.'
export const anyArmed = (vehicles: Iterable<{ state: { armed: boolean } }>) => [...vehicles].some((v) => v.state.armed)

/** ArduPilot / PX4 boards cannot be commanded into the ROM DFU bootloader, so the DFU entry only waits for the BOOT
 *  button for them: but only for a vehicle on this PC's serial port with no MSP session open. A network vehicle (the
 *  simulator, telemetry) is not the board, so the port-command entry ('R' / CLI "bl" on the picked port) still runs. */
export const bootButtonOnly = (v: { isArdupilot: boolean; isPx4: boolean; conn: { config: LinkConfig } } | null | undefined, mspOpen: boolean) =>
  !!v && (v.isArdupilot || v.isPx4) && !isNetworkLink(v.conn.config) && !mspOpen

/** Bootloader-search hint when the active link is not used (network mode): the last port only if it is the FC's own USB,
 *  never a port that may be a telemetry radio (it would get DTR toggles and sync bytes). */
export const searchHint = (lastPath: string | undefined, ports: { path: string; vendorId?: string; productId?: string }[]) =>
  lastPath && bootloaderLink({ type: 'serial', path: lastPath, baud: 115200 }, ports).usb ? lastPath : undefined
export const NETWORK_NOT_BOARD = 'Connected over network (simulator or telemetry): not the board\'s USB. To flash a board over USB, plug it in and use Flash/DFU with the board in bootloader mode.'

/** A reboot-to-bootloader the autopilot rejected, does not support or never acknowledged: shown in the log, then the
 *  flow still waits for the bootloader (the board may have rebooted anyway). */
export const rebootNote = (e: unknown) => `The autopilot did not confirm the reboot into its bootloader (${(e as Error)?.message ?? String(e)}). Still waiting for the bootloader: if it does not appear, unplug the board and plug it back in.`

export const FPV_DFU_HINT = 'Boards running Betaflight/INAV have no ArduPilot bootloader: hold BOOT while plugging in USB, then use DFU.'
/** Which install route to lead with for an ArduPilot image that has both a .apj (serial bootloader) and a _with_bl.hex (DFU):
 *  'dfu' when the board runs Betaflight/INAV (an MSP session is open) or only publishes .hex; 'serial' when an ArduPilot/PX4
 *  bootloader or firmware is known on this board's USB (Identify answered, or the vehicle is connected over serial);
 *  'unknown' otherwise (both are shown, with FPV_DFU_HINT). */
export function flashRoute(o: { msp?: boolean; hexOnly?: boolean; bootloaderSeen?: boolean; autopilotOverSerial?: boolean }): 'dfu' | 'serial' | 'unknown' {
  if (o.msp || o.hexOnly) return 'dfu'
  return o.bootloaderSeen || o.autopilotOverSerial ? 'serial' : 'unknown'
}

/** Append a flash-log line; a repeating status line (download counter, the bootloader countdown with its port-by-port
 *  notes, programming progress: same text before the first digit) replaces the previous one, so the kept lines (up to
 *  400, all of them in "Copy log") are the real steps. */
export function addLine(log: string[], msg: string) {
  const last = log[log.length - 1]
  if (last === msg) return log
  const head = msg.split(/\d/)[0]
  // an error-like line is never merged away (a later countdown line must not replace it)
  const keep = (l: string) => /error|fail|refus|mismatch|timeout|denied/i.test(l)
  return last && head && head === last.split(/\d/)[0] && !keep(msg) && !keep(last) ? [...log.slice(0, -1), msg] : [...log.slice(-399), msg]
}

/** Home folders in paths (a user name) are replaced by "~" in a copied log. */
export const redactPaths = (s: string) => s
  .replace(/[A-Za-z]:[\\/](?:Users|Documents and Settings)[\\/][^\\/'"\r\n]+/gi, '~') // a user name may contain spaces
  .replace(/\/(?:home|Users)\/[^/'"\r\n]+/g, '~')

/** "Copy log" text of the flash dialog: app version, OS, the serial ports with their USB IDs (no serial numbers), the
 *  board and firmware file (name only), then the full log and the error. Paths are redacted (redactPaths). */
export function flashReport(o: { app?: { version?: string; platform?: string; arch?: string; electron?: string }; ports: { path: string; vendorId?: string; productId?: string; manufacturer?: string; friendlyName?: string }[]; method: string; firmware?: string; file?: string; board?: string; mcu?: string; link?: string; log: string[]; error?: string; done?: boolean }) {
  const a = o.app
  const lines = [
    'Skynox GCS firmware flash log',
    `App: ${a?.version ?? 'unknown'} (Electron ${a?.electron ?? '?'})`,
    `OS: ${a ? `${a.platform} ${a.arch}` : 'unknown'}`,
    `Method: ${o.method}${o.firmware ? ` · ${o.firmware}` : ''}`,
    `File: ${o.file ? o.file.split(/[\\/]/).pop() : '—'}`,
    `Board: ${o.board ?? '—'}${o.mcu ? ` · MCU ${o.mcu}` : ''}`,
    `Active link: ${o.link ?? 'none'}`,
    `Ports (${o.ports.length}):`,
    ...(o.ports.length ? o.ports.map((p) => `  ${p.path}  ${p.vendorId ? `${hex4(p.vendorId)}:${hex4(p.productId)}` : 'no USB ID'}${p.friendlyName || p.manufacturer ? `  ${p.friendlyName ?? p.manufacturer}` : ''}`) : ['  (none)']),
    'Log:',
    ...(o.log.length ? o.log.map((l) => `  ${l}`) : ['  (empty)']),
    `Result: ${o.error ? `ERROR: ${o.error}` : o.done ? 'done' : 'not finished'}`,
  ]
  return redactPaths(lines.join('\n'))
}

/** fw:progress filter for the flash dialog: only 'flash' jobs, and only the job of the current step (its id is taken from its first
 *  event; reset `cur.id` before each step). Remembers a skipped verify (old bootloader). */
export function takeProgress(p: { kind?: string; jobId?: number; skipped?: boolean }, cur: { id?: number; skipped?: boolean }) {
  if (p.kind && p.kind !== 'flash') return false
  if (p.jobId !== undefined && (cur.id ??= p.jobId) !== p.jobId) return false
  if (p.skipped) cur.skipped = true
  return true
}

/** The UI step after checkDfuBoard: flash, typed override (known mismatch) or explicit confirm (identity not confirmed). */
export const dfuStep = (r: { ok: boolean; mismatch: boolean }) => (r.ok ? 'flash' : r.mismatch ? 'override' : 'confirm')

/** A .bin load address typed by the user: hex with or without 0x, word aligned. Errors mention "address" (the dialog asks again). */
export function parseLoadAddress(s: string): number {
  const t = s.trim()
  if (!/^(0x)?[0-9a-f]{1,8}$/i.test(t)) throw new Error(`"${s}" is not a hex address (e.g. 0x08000000)`)
  const a = parseInt(t.replace(/^0x/i, ''), 16)
  if (a % 4) throw new Error(`Load address 0x${a.toString(16)} is not word aligned`)
  return a
}
