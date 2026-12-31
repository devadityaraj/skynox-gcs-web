// Automatic entry into the STM32/AT32 ROM DFU bootloader before flashing.
// Escalates step by step and stops as soon as a DFU device enumerates:
//   1. MSP_SET_REBOOT(1)  — Betaflight / INAV / EmuFlight / Rotorflight "reboot to bootloader"
//   2. raw 'R' byte       — firmware reboots to the bootloader when it sees 'R' outside an MSP frame
//   3. CLI "bl"           — enter CLI with '#', then the bootloader command
// ArduPilot/PX4 boards cannot be commanded into the ROM DFU bootloader; they use their own serial
// bootloader (handled by the serial flasher), so for them the BOOT button is the only DFU route.
// Commands go only to the MSP session's port or the port the user picked, and only over the flight controller's own USB (D7).
import { DfuDevice, DfuError } from '../../core/firmware/dfu'
import type { LinkConfig } from '../../core/link/Connection'
import { useMsp, closeMsp } from '../fpv/mspSession'
import { listPorts } from '../services/connection'
import { makeTransport } from '../platform/transports'
import { gcs, confirmDialog } from '../state/app'
import { ARMED_BLOCK, anyArmed, bootloaderLink, bootButtonOnly, ipcMessage } from './safety'

const STEP_WAIT = 6000

export interface DfuEntryResult { device?: USBDevice; how: string }

/** Decision D7: reboot into a bootloader only over the flight controller's own USB port, unless the user types the override. */
export async function mayRebootToBootloader(cfg: LinkConfig, opts?: { msp?: boolean }) {
  const l = bootloaderLink(cfg, await listPorts().catch(() => []), opts)
  return l.usb || confirmDialog({ title: 'Not connected by USB', message: `This vehicle is connected over ${l.kind}. Rebooting it into the bootloader will leave it unreachable until it is power-cycled. Connect the flight controller by USB instead.`, risk: 'critical', actor: 'user', typed: 'override', confirmLabel: 'Reboot anyway' })
}

export async function enterDfu(log: (m: string) => void, signal: { aborted: boolean } = { aborted: false }, port?: string): Promise<DfuEntryResult> {
  if (anyArmed(gcs.vehicles.values())) throw new Error(ARMED_BLOCK)
  // a failing USB listing is reported (it explains a later "No DFU device appeared"), then the entry steps go on
  const already = await DfuDevice.find().catch((e) => { log(`Could not list USB devices: ${(e as Error).message}`); return undefined })
  if (already) { log('Board is already in DFU mode.'); return { device: already, how: 'already in DFU' } }

  const v = gcs.active
  if (bootButtonOnly(v, !!useMsp.getState().client)) {
    log('This board runs ArduPilot/PX4, which cannot be commanded into the STM32 DFU bootloader. Hold the BOOT button while plugging in USB…')
    const d = await DfuDevice.waitFor(30000, signal)
    return d ? { device: d, how: 'BOOT button' } : { how: 'not in DFU' }
  }

  const msp = useMsp.getState()
  const path = msp.client ? msp.port : port
  // a cancel during download / cloud build, or while the D7 question is open, must not push the board into DFU
  const allowed = !!path && !signal.aborted && (await mayRebootToBootloader({ type: 'serial', path, baud: msp.baud }, { msp: !!msp.client })) && !signal.aborted
  if (allowed && msp.client) {
    log('Step 1/3: MSP command "reboot to bootloader"…')
    msp.client.rebootTo(1)
    let d = await DfuDevice.waitFor(STEP_WAIT, signal)
    if (d) { await closeMsp().catch(() => {}); return { device: d, how: 'MSP reboot' } }
    const c = useMsp.getState().client
    if (c && !signal.aborted) {
      log('Step 2/3: no response — sending the bootloader request byte…')
      c.forceBootloader('R')
      d = await DfuDevice.waitFor(STEP_WAIT, signal)
      if (d) { await closeMsp().catch(() => {}); return { device: d, how: "'R' request" } }
      if (useMsp.getState().client && !signal.aborted) {
        log('Step 3/3: forcing through the CLI ("bl")…')
        useMsp.getState().client!.forceBootloader('cli')
        d = await DfuDevice.waitFor(STEP_WAIT + 2000, signal)
        await closeMsp().catch(() => {})
        if (d) return { device: d, how: 'CLI bl' }
      }
    }
    await closeMsp().catch(() => {})
  } else if (allowed) {
    // not connected over MSP: only the port the user picked (another flight controller on this PC may be a different vehicle)
    log(`Requesting DFU on ${path}…`)
    const t = makeTransport({ type: 'serial', path: path!, baud: 115200 })
    try {
      await t.open()
      if (signal.aborted) return { how: 'cancelled' }
      t.write(new TextEncoder().encode('R'))
      let d = await DfuDevice.waitFor(STEP_WAIT, signal)
      if (d) return { device: d, how: `'R' on ${path}` }
      if (signal.aborted) return { how: 'cancelled' }
      log('Forcing through the CLI ("bl")…')
      t.write(new TextEncoder().encode('#'))
      await new Promise((r) => setTimeout(r, 400))
      t.write(new TextEncoder().encode('\r\nbl\r\n'))
      d = await DfuDevice.waitFor(STEP_WAIT + 2000, signal)
      if (d) return { device: d, how: `CLI bl on ${path}` }
    } catch (e) {
      // only port errors are about the port; a DfuError (USB listing kept failing while waiting) is not, and is shown as-is
      if (e instanceof DfuError) throw e
      log(`${path}: ${ipcMessage((e as Error).message)}`)
    } finally { await t.close().catch(() => {}) }
  }
  if (signal.aborted) return { how: 'cancelled' }
  log(`${allowed ? 'The board did not enter DFU by command.' : 'Skynox did not command the board into DFU.'} Hold the BOOT button while plugging in USB — Skynox keeps watching for 30 s…`)
  const d = await DfuDevice.waitFor(30000, signal)
  return d ? { device: d, how: 'BOOT button' } : { how: 'not in DFU' }
}
