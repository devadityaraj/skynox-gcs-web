// Active MSP connection (Betaflight-family flight controller) used by the FPV configurator.
import { create } from 'zustand'
import { MspClient } from '../../core/msp/msp'
import { makeTransport } from '../platform/transports'
import type { Transport } from '../../core/link/Connection'
import { toast } from '../state/app'

export interface FcInfo { api: string; variant: string; version: string; board: string; target: string; uid: string; name: string; boardName?: string; manufacturer?: string }
export interface MspLive { roll: number; pitch: number; yaw: number; rc: number[]; motors: number[]; vbat: number; amps: number; mah: number; rssi: number; cycleTime: number; load: number; armingDisable: number; flags: number; gyro: number[]; acc: number[]; mag: number[] }

interface Store { client: MspClient | null; transport: Transport | null; port: string; baud: number; info: FcInfo | null; live: MspLive | null; connecting: boolean; polling: boolean }
export const useMsp = create<Store>(() => ({ client: null, transport: null, port: '', baud: 115200, info: null, live: null, connecting: false, polling: true }))

let pollTimer: ReturnType<typeof setInterval> | null = null

export async function openMsp(port: string, baud = 115200) {
  await closeMsp()
  useMsp.setState({ connecting: true, port, baud })
  const t = makeTransport({ type: 'serial', path: port, baud })
  const client = new MspClient({ write: (d) => t.write(d) })
  t.onData = (d) => client.t.onData?.(d)
  // An unplug (not our own close, which drops the transport first): the port is gone, so drop the transport (closeMsp
  // must not write `exit` into it), close it to detach the link listeners, and toast once.
  t.onClose = () => {
    if (useMsp.getState().transport !== t) return
    useMsp.setState({ transport: null })
    t.close().catch(() => {})
    toast('warn', 'FPV board disconnected', port)
    closeMsp()
  }
  try {
    await t.open()
    await new Promise((r) => setTimeout(r, 300))
    const info = await client.identify()
    useMsp.setState({ client, transport: t, info, connecting: false })
    startPolling()
    toast('ok', `${info.variant === 'BTFL' ? 'Betaflight' : info.variant === 'INAV' ? 'iNav' : info.variant === 'EMUF' ? 'EmuFlight' : info.variant === 'RTFL' ? 'Rotorflight' : info.variant} ${info.version}`, `${info.boardName || info.target || info.board} on ${port}`)
    return info
  } catch (e) {
    await t.close().catch(() => {})
    useMsp.setState({ connecting: false })
    throw e
  }
}

export function startPolling() {
  if (pollTimer) clearInterval(pollTimer)
  let busy = false
  pollTimer = setInterval(async () => {
    const { client, polling } = useMsp.getState()
    if (!client || busy || client.cliMode || !polling) return
    busy = true
    try {
      const [att, rc, motors, an, st, imu] = await Promise.all([client.attitude(), client.rc(), client.motors(), client.analog(), client.status(), client.rawImu().catch(() => ({ acc: [0, 0, 0], gyro: [0, 0, 0], mag: [0, 0, 0] }))])
      useMsp.setState({ live: { ...att, rc, motors, vbat: an.vbatPrecise || an.vbat, amps: an.amps, mah: an.mah, rssi: an.rssi, cycleTime: st.cycleTime, load: st.load, armingDisable: st.armingDisable, flags: st.flags, gyro: imu.gyro, acc: imu.acc, mag: imu.mag } })
    } catch { /* transient */ } finally { busy = false }
  }, 100)
}

/** Time for the CLI `exit` bytes to reach the board before the port is closed or another command follows. */
const EXIT_DRAIN_MS = 150
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function closeMsp() {
  if (pollTimer) clearInterval(pollTimer)
  pollTimer = null
  const { client: c, transport: t } = useMsp.getState()
  // Leave the CLI while the link still exists: a Betaflight board left in its CLI refuses MSP (a reconnect fails until
  // a power cycle). Done before the store drops the client, so an unmounting page does not send a second exit.
  if (c?.cliMode && t) { await c.exitCli(false).catch(() => {}); await sleep(EXIT_DRAIN_MS) }
  useMsp.setState({ client: null, transport: null, info: null, live: null })
  await t?.close().catch(() => {})
}

/** Footer "Reboot FC". The board refuses MSP while in its CLI, so from the CLI: leave it (a session with changes
 *  leaves with `exit`, which reboots and discards them; a clean one leaves with `exit noreboot`, then the MSP reboot
 *  follows). The reboot drops the USB link, so the session is closed afterwards. */
export async function rebootFc() {
  const c = useMsp.getState().client
  if (!c) return
  const viaCli = c.cliMode && c.cliDirty // a session with changes leaves with `exit`, which reboots
  if (c.cliMode) { await c.exitCli(false); await sleep(EXIT_DRAIN_MS) }
  if (!viaCli) await c.reboot()
  setTimeout(() => { closeMsp() }, 300)
}

// Window close / app quit while a page holds the CLI: best effort, never blocks. exitCli writes synchronously, so the
// `exit` (or `exit noreboot`) is queued to the main process before the page goes away.
if (typeof window !== 'undefined') window.addEventListener('beforeunload', () => {
  const c = useMsp.getState().client
  if (c?.cliMode) c.exitCli(false).catch(() => {})
})

export const BF_ARMING_DISABLE_FLAGS = ['NO_GYRO', 'FAILSAFE', 'RX_FAILSAFE', 'BAD_RX_RECOVERY', 'BOXFAILSAFE', 'RUNAWAY_TAKEOFF', 'CRASH_DETECTED', 'THROTTLE', 'ANGLE', 'BOOT_GRACE_TIME', 'NOPREARM', 'LOAD', 'CALIBRATING', 'CLI', 'CMS_MENU', 'BST', 'MSP', 'PARALYZE', 'GPS', 'RESC', 'RPMFILTER', 'REBOOT_REQUIRED', 'DSHOT_BITBANG', 'ACC_CALIBRATION', 'MOTOR_PROTOCOL', 'ARM_SWITCH']
