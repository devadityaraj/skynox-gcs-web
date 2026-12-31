import { useEffect, useMemo, useRef, useState } from 'react'
import { Cpu, Plane, Car, Ship, Anchor, Radar, Wind, Zap, Rocket, FileUp, Search, ExternalLink, CheckCircle2, XCircle, Usb, ChevronLeft, Download, Gauge, ScanSearch, HardDriveDownload, AlertTriangle, Copy } from 'lucide-react'
import { Modal, Button, Select, Progress, Kv, Toggle, Empty, cls } from '../components/ui'
import { useApp, toast, confirmDialog, promptDialog, gcs } from '../state/app'
import { ipc, isDesktop, files, openFile } from '../platform/bridge'
import { useConn, disconnect, listPorts, portLabel, pauseAutoConnect, type PortInfo } from '../services/connection'
import { lookupUsb } from '../../core/data/usbIds'
import { DfuDevice, parseIntelHex, binSegments, checkDfuBoard, type Segment } from '../../core/firmware/dfu'
import { enterDfu, mayRebootToBootloader } from './dfuEntry'
import { takeProgress, dfuStep, parseLoadAddress, isNetworkLink, NETWORK_NOT_BOARD, rebootNote, flashRoute, FPV_DFU_HINT, flashReport, addLine, anyArmed, ARMED_BLOCK, searchHint, ipcMessage, catalogError } from './safety'
import { reboot } from '../../core/vehicle/actions'
import { useMsp, closeMsp } from '../fpv/mspSession'
import { fmtBytes } from '../../core/units'

interface FwItem { id: string; family: string; name: string; version: string; channel: string; date?: string; notes?: string; changelog?: string; board?: string; boardId?: number; usbIds?: string[]; manufacturer?: string; url: string; format: string; size?: number; frame?: string; vehicleType?: string; flashable: boolean; hexUrl?: string; git?: string; older?: boolean }
interface BoardRef { platform: string; boardId: number; manufacturer?: string; brand?: string; usbIds: string[]; usbShared?: number; hexOnly?: boolean }
interface BlInfo { blRev: number; boardId: number; boardRev: number; flashSize: number; path: string }

type Cat = { id: string; label: string; icon: any; desc: string; source: 'ardupilot' | 'github' | 'betaflight' | 'file'; vehicletype?: string; heli?: boolean; repo?: string; pattern?: string; method: 'serial' | 'dfu' | 'download' }
const CATS: Cat[] = [
  { id: 'copter', label: 'Multicopter', icon: Rocket, desc: 'ArduCopter — quad, hexa, octa, Y6…', source: 'ardupilot', vehicletype: 'Copter', method: 'serial' },
  { id: 'heli', label: 'Helicopter', icon: Wind, desc: 'ArduCopter Heli — traditional & dual heli', source: 'ardupilot', vehicletype: 'Copter', heli: true, method: 'serial' },
  { id: 'plane', label: 'Plane / VTOL', icon: Plane, desc: 'ArduPlane — fixed wing and QuadPlane', source: 'ardupilot', vehicletype: 'Plane', method: 'serial' },
  { id: 'rover', label: 'Rover / Boat', icon: Car, desc: 'ArduRover — ground vehicles and boats', source: 'ardupilot', vehicletype: 'Rover', method: 'serial' },
  { id: 'sub', label: 'Submarine', icon: Anchor, desc: 'ArduSub — ROVs', source: 'ardupilot', vehicletype: 'Sub', method: 'serial' },
  { id: 'tracker', label: 'Antenna tracker', icon: Radar, desc: 'AntennaTracker', source: 'ardupilot', vehicletype: 'AntennaTracker', method: 'serial' },
  { id: 'blimp', label: 'Blimp', icon: Ship, desc: 'ArduPilot Blimp', source: 'ardupilot', vehicletype: 'Blimp', method: 'serial' },
  { id: 'px4', label: 'PX4', icon: Cpu, desc: 'PX4 Autopilot releases (.px4)', source: 'github', repo: 'PX4/PX4-Autopilot', pattern: '\\.px4$', method: 'serial' },
  { id: 'betaflight', label: 'Betaflight', icon: Zap, desc: 'FPV — cloud build for your target, flashed over DFU', source: 'betaflight', method: 'dfu' },
  { id: 'inav', label: 'INAV', icon: Zap, desc: 'FPV / fixed wing navigation (.hex, DFU)', source: 'github', repo: 'iNavFlight/inav', pattern: '\\.hex$', method: 'dfu' },
  { id: 'emuflight', label: 'EmuFlight', icon: Zap, desc: 'FPV (.hex, DFU)', source: 'github', repo: 'emuflight/EmuFlight', pattern: '\\.hex$', method: 'dfu' },
  { id: 'rotorflight', label: 'Rotorflight', icon: Wind, desc: 'Flybarless helicopter (.hex, DFU)', source: 'github', repo: 'rotorflight/rotorflight-firmware', pattern: '\\.hex$', method: 'dfu' },
  { id: 'am32', label: 'AM32 ESC', icon: Gauge, desc: 'ESC firmware (download; flash with ESC passthrough tool)', source: 'github', repo: 'am32-firmware/AM32', pattern: '\\.hex$', method: 'download' },
  { id: 'bluejay', label: 'Bluejay ESC', icon: Gauge, desc: 'BLHeli_S ESC firmware (download)', source: 'github', repo: 'bird-sanctuary/bluejay', pattern: '\\.hex$', method: 'download' },
  { id: 'file', label: 'Custom file', icon: FileUp, desc: 'Flash a local .apj / .px4 (serial) or .hex / .bin (DFU)', source: 'file', method: 'serial' },
]
const AP_VEHICLES = ['Copter', 'Plane', 'Rover', 'Sub', 'AntennaTracker', 'Blimp']

interface Job { stage: string; pct: number; log: string[]; done?: boolean; error?: string; mismatch?: { board: number; image: number }; unverified?: string }

/** Progress of this dialog's own job (cur: see takeProgress); Identify and offline-library events are not ours. */
function useProgress(setJob: (f: (j: Job | null) => Job | null) => void, cur: { id?: number; skipped?: boolean }) {
  useEffect(() => ipc.on('fw:progress', (p: { stage: string; pct: number; msg: string; kind?: string; jobId?: number; skipped?: boolean }) => takeProgress(p, cur) && setJob((j) => {
    if (!j || j.done || j.error) return j
    return { ...j, stage: p.stage, pct: p.pct, log: addLine(j.log, p.msg) }
  })), [])
}

/** Firmware jobs running in this panel: the panel ignores Esc, backdrop clicks and its close button while any runs. */
let busyJobs = 0
function useBusy(on: boolean) { useEffect(() => { if (!on) return; busyJobs++; return () => { busyJobs-- } }, [on]) }

/** Detect the connected board: MAVLink AUTOPILOT_VERSION board id first, then a USB VID/PID that is unique to one board. */
function detectBoard(boards: BoardRef[], ports: PortInfo[]): { board?: BoardRef; how: string; port?: PortInfo } {
  const v = gcs.active
  const id = v?.state.version?.boardVersion ? v.state.version.boardVersion >>> 16 : undefined
  const path = (v?.conn.config as any)?.path
  const port = ports.find((p) => p.path === path) ?? ports.find((p) => p.vendorId)
  if (id) {
    const b = boards.find((x) => x.boardId === id)
    if (b) return { board: b, how: `board ID ${id} reported by the connected autopilot`, port }
    return { how: `connected autopilot reports board ID ${id}, which is not in the ArduPilot catalog`, port }
  }
  if (port?.vendorId) {
    const key = `0x${port.vendorId.toLowerCase()}/0x${(port.productId ?? '').toLowerCase()}`
    const matches = boards.filter((x) => x.usbIds.some((u) => u.toLowerCase() === key))
    if (matches.length === 1) return { board: matches[0], how: `USB ID ${key} (${lookupUsb(port.vendorId, port.productId)?.name ?? port.manufacturer ?? 'USB'})`, port }
    if (matches.length > 1) return { how: `USB ID ${key} is shared by ${matches.length} boards — connect over MAVLink or press “Identify board” to read the exact board ID`, port }
  }
  return { how: 'no board detected — choose it from the list or press “Identify board”', port }
}

function FlashDialog({ item, method, file, boardHint, boardName, buildReq, targetMcu, onClose, onSwitchBoard }: { item?: FwItem; method: 'serial' | 'dfu'; file?: { path?: string; name: string; data?: Uint8Array }; boardHint?: number; boardName?: string; buildReq?: { target: string; release: string; options?: string[] }; targetMcu?: string; onClose: () => void; onSwitchBoard?: (boardId: number) => void }) {
  const [job, setJob] = useState<Job | null>(null)
  const [path, setPath] = useState<string | undefined>(file?.path)
  const [hex, setHex] = useState<Uint8Array | undefined>(file?.data)
  const [fullErase, setFullErase] = useState(false)
  const [ports, setPorts] = useState<PortInfo[]>([])
  const [dfuPort, setDfuPort] = useState('')
  const abort = useRef({ aborted: false })
  const jid = useRef<{ id?: number; skipped?: boolean }>({})
  const segsRef = useRef<Segment[]>([])
  // the MCU the FPV session reported (Betaflight's "target" on unified targets), read before entering DFU closes the session
  const mspMcu = useRef(useMsp.getState().info?.target)
  const mspPort = useMsp((s) => s.client && s.port)
  const netLink = isNetworkLink(gcs.active?.conn.config)
  useProgress(setJob, jid.current)
  useEffect(() => { if (method === 'dfu') listPorts().then(setPorts).catch(() => {}) }, [])
  const log = (m: string) => setJob((j) => (j ? { ...j, log: [...j.log, m] } : j))
  const fail = (e: unknown) => {
    const msg = ipcMessage((e as Error).message)
    const mm = msg.match(/BOARD_MISMATCH:(\d+):(\d+)/)
    if (mm) setJob((j) => ({ ...(j ?? { stage: 'bootloader', pct: 0, log: [] }), error: `The connected board reports board ID ${mm[1]}, but this firmware is for board ID ${mm[2]}. Nothing was erased.`, mismatch: { board: +mm[1], image: +mm[2] } }))
    else setJob((j) => ({ ...(j ?? { stage: 'error', pct: 0, log: [] }), error: msg }))
  }
  const running = !!job && !job.done && !job.error
  const stop = (why = 'Cancelled') => { if (abort.current.aborted) throw new Error(why) }

  const startSerial = async (force = false) => {
    abort.current = { aborted: false }
    jid.current.skipped = false
    setJob({ stage: 'download', pct: 0, log: [] })
    pauseAutoConnect(true)
    try {
      if (anyArmed(gcs.vehicles.values())) throw new Error(ARMED_BLOCK)
      let p = path
      if (!p && item) { jid.current.id = undefined; const r = await ipc.invoke<{ path: string; sha256: string; size: number }>('fw:download', item.url, item.git); p = r.path; setPath(p); log(`Downloaded ${fmtBytes(r.size)} · sha256 ${r.sha256.slice(0, 16)}…`) }
      stop()
      if (!p) throw new Error('No firmware file')
      const info = await ipc.invoke<{ boardId: number; imageSize: number; version?: string; git?: string; summary?: string }>('fw:inspect', p)
      log(`Firmware for board ${info.boardId}${info.summary ? ` (${info.summary})` : ''}${info.git ? `, git ${info.git}` : ''}`)
      stop()
      if (!force && boardHint && info.boardId !== boardHint) {
        force = await confirmDialog({ title: 'Board mismatch', message: `This firmware is built for board ID ${info.boardId}, but the selected board${boardName ? ` (${boardName})` : ''} is ${boardHint}. Flashing the wrong firmware can leave the board unbootable (recoverable via DFU).`, risk: 'critical', actor: 'user', typed: 'override', confirmLabel: 'Flash anyway' })
        if (!force) throw new Error('Cancelled — board mismatch')
      }
      stop()
      if (anyArmed(gcs.vehicles.values())) throw new Error(ARMED_BLOCK) // armed while the file was downloading
      // a port held by Skynox's own FPV/MSP session cannot be opened by the bootloader search (enterDfu does the same)
      if (useMsp.getState().client) { log('Closing the FPV configurator connection so the bootloader search can use its port…'); await closeMsp().catch(() => {}) }
      // free the port: ask the autopilot to reboot into its bootloader, then close our link. A network link (the
      // simulator, telemetry over TCP/UDP) is not this board's USB: leave it alone and search for the bootloader, with
      // the last port as a hint only if it is a flight controller's own USB
      const active = gcs.active, net = !!active && isNetworkLink(active.conn.config)
      if (net) log(NETWORK_NOT_BOARD)
      const v = net ? undefined : active
      const last = useConn.getState().lastPort?.path
      const hint = v ? (v.conn.config as any)?.path ?? last : net ? searchHint(last, await listPorts().catch(() => [])) : last
      if (v) {
        if (v.state.armed) throw new Error('Disarm the vehicle before flashing')
        if (!(await mayRebootToBootloader(v.conn.config))) throw new Error('Cancelled — the vehicle is not connected by USB. Nothing was changed.')
        stop()
        log('Rebooting autopilot into bootloader…')
        await reboot(v, true).catch((e) => log(rebootNote(e)))
        await new Promise((r) => setTimeout(r, 300))
        await disconnect(v.conn).catch(() => {})
        stop('Cancelled. The autopilot was already rebooted into its bootloader: power-cycle it to return to its firmware.')
      }
      log(v ? 'Waiting for the bootloader…' : 'Plug in the board now (within 30 s)…')
      jid.current.id = undefined
      const r = await ipc.invoke<{ boardId: number; blRev: number; path: string }>('fw:flash', { file: p, portHint: hint, force, timeoutMs: 30000 })
      // the backend reads the CRC back only from bootloader rev 3 on (its verify event carries `skipped` otherwise)
      const unverified = jid.current.skipped || r.blRev < 3 ? 'Not verified (old bootloader)' : undefined
      setJob((j) => ({ ...(j as Job), done: true, stage: 'done', pct: 100, unverified, log: [...(j as Job).log, `Done — board ${r.boardId} on ${r.path}`] }))
      toast(unverified ? 'warn' : 'ok', 'Firmware flashed', `${unverified ? `${unverified}. ` : ''}The board is restarting. Skynox reconnects automatically.`)
    } catch (e) { fail(e) } finally { pauseAutoConnect(false) }
  }

  /** .hex → its segments; .bin → binSegments, asking for the load address while it cannot be proven (or the typed one is wrong). */
  const segsOf = async (data: Uint8Array) => {
    if (!/\.bin$/i.test(file?.name ?? '')) return parseIntelHex(new TextDecoder().decode(data))
    for (let addr: string | undefined; ;) {
      try { return binSegments(data, addr === undefined ? undefined : parseLoadAddress(addr)) } catch (e) {
        const why = (e as Error).message
        if (!/address/i.test(why)) throw e
        const r = await promptDialog({ title: 'Load address of the .bin', message: why, fields: [{ key: 'a', label: 'Load address (hex)', value: addr ?? '0x08000000' }] })
        if (!r) throw new Error('Cancelled — the .bin needs a load address')
        addr = String(r.a)
      }
    }
  }
  const flashDevice = async (dev: DfuDevice, segs: Segment[]) => {
    log(`DFU device: ${dev.name}, transfer ${dev.transferSize} B, ${dev.layout.length} sectors`)
    // D7: the DFU device must match the firmware's MCU; a known mismatch needs the typed override, an unconfirmed board a confirm
    const chk = checkDfuBoard({ ...dev.identity, mcu: mspMcu.current }, { mcu: targetMcu, boardId: item?.boardId })
    log(chk.reason)
    const step = dfuStep(chk)
    if (step !== 'flash' && !(await confirmDialog(step === 'override'
      ? { title: 'Board mismatch', message: `${chk.reason} Flashing the wrong firmware can leave the board unbootable (recoverable via DFU).`, risk: 'critical', actor: 'user', typed: 'override', confirmLabel: 'Flash anyway' }
      : { title: 'Cannot confirm the board', message: chk.reason, risk: 'risky', actor: 'user', confirmLabel: 'Flash anyway' }))) throw new Error('Cancelled — board not confirmed. Nothing was erased; the board stays in DFU until it is unplugged.')
    stop('Cancelled. Nothing was erased; the board stays in DFU until it is unplugged.')
    const r = await dev.flash(segs, { fullErase, onProgress: (stage, pct, msg) => setJob((j) => (j ? { ...j, stage, pct, log: addLine(j.log, msg) } : j)) })
    setJob((j) => ({ ...(j as Job), done: true, stage: 'done', pct: 100, unverified: r.verified ? undefined : r.note }))
    toast(r.verified ? 'ok' : 'warn', 'Firmware flashed over DFU', `${r.verified ? 'Verified' : r.note}. The board restarts with the new firmware.`)
  }
  /** Build (Betaflight cloud) → download → command the board into DFU → flash, all automatic. */
  const runDfu = async () => {
    abort.current = { aborted: false }
    setJob({ stage: 'download', pct: 0, log: [] })
    pauseAutoConnect(true)
    try {
      if (anyArmed(gcs.vehicles.values())) throw new Error(ARMED_BLOCK) // enterDfu checks again after the download
      let data = hex
      let url = item?.hexUrl ?? item?.url
      if (!data && buildReq) { jid.current.id = undefined; const r = await ipc.invoke<{ url: string; file?: string }>('fw:betaflightBuild', buildReq); url = r.url; log(`Cloud build ready${r.file ? `: ${r.file}` : ''}`) }
      stop()
      if (!data && url) { jid.current.id = undefined; const r = await ipc.invoke<{ path: string; size: number }>('fw:download', url, item?.git); data = await files.read(r.path); setHex(data); log(`Downloaded ${fmtBytes(r.size)}`) }
      stop()
      if (!data) throw new Error('No firmware file')
      const segs = (segsRef.current = await segsOf(data))
      log(`Image: ${segs.length} segment(s), ${fmtBytes(segs.reduce((a, x) => a + x.data.length, 0))} starting at 0x${segs[0].address.toString(16)}`)
      setJob((j) => ({ ...(j as Job), stage: 'dfu', pct: 0 }))
      const entry = await enterDfu(log, abort.current, dfuPort || undefined)
      stop()
      if (!entry.device) {
        setJob((j) => ({ ...(j as Job), stage: 'ready', pct: 0, log: [...(j as Job).log, 'Put the board in DFU (hold BOOT while plugging in USB), then press “Select DFU device & flash”.'] }))
        return
      }
      log(`Board is in DFU mode (${entry.how}).`)
      await flashDevice(await DfuDevice.connect(entry.device), segs)
    } catch (e) { fail(e) } finally { pauseAutoConnect(false) }
  }
  const flashDfuManual = async () => {
    abort.current = { aborted: false }
    try {
      if (anyArmed(gcs.vehicles.values())) throw new Error(ARMED_BLOCK)
      await flashDevice(await DfuDevice.connect(), segsRef.current)
    } catch (e) { fail(e) }
  }
  const cancel = async () => {
    if (!running) return onClose()
    abort.current.aborted = true
    if ((await ipc.invoke<boolean>('fw:cancel', 'flash').catch(() => true)) === false) toast('warn', 'Cannot cancel now', 'The board is being erased/programmed — wait for it to finish.')
    else log('Cancelling…')
  }
  const stages = method === 'serial' ? ['download', 'verify-file', 'bootloader', 'erase', 'program', 'verify', 'reboot'] : ['download', 'dfu', 'erase', 'program', 'verify', 'reboot']
  const si = job ? stages.indexOf(job.stage === 'ready' ? 'dfu' : job.stage) : -1
  const canCancel = running && (method === 'serial' ? ['download', 'verify-file', 'bootloader'].includes(job!.stage) : ['download', 'dfu', 'ready'].includes(job!.stage))
  const waitingManual = method === 'dfu' && job?.stage === 'ready' && !job.error
  useBusy(running && !waitingManual)
  /** Everything needed to diagnose a failed flash, for pasting into a support message (flashReport: no serial numbers, no home paths). */
  const copyLog = async () => {
    const [app, list] = await Promise.all([ipc.invoke<any>('app:info').catch(() => undefined), listPorts().catch(() => [] as PortInfo[])])
    const a = gcs.active, cfg = a?.conn.config
    const text = flashReport({
      app, ports: list, method: method === 'serial' ? 'serial bootloader' : 'DFU',
      firmware: item ? `${item.family} ${item.name} ${item.version}${item.board ? ` for ${item.board}` : ''}` : undefined,
      file: file?.name ?? path ?? item?.url,
      board: boardName || boardHint ? `${boardName ?? ''}${boardHint ? ` (ID ${boardHint})` : ''}`.trim() : item?.board, mcu: targetMcu ?? mspMcu.current,
      link: cfg ? (cfg.type === 'serial' ? `serial ${cfg.path}` : cfg.type) : mspPort ? `FPV/MSP ${mspPort}` : undefined,
      log: job?.log ?? [], error: job?.error, done: job?.done,
    })
    navigator.clipboard.writeText(text).then(() => toast('ok', 'Flash log copied', 'Paste it into your support message.', 2500), (e) => toast('crit', 'Could not copy the log', (e as Error).message))
  }
  return (
    <Modal title={`Flash ${item ? `${item.family} ${item.name} ${item.version}${item.board ? ` · ${item.board}` : ''}` : file?.name ?? 'firmware'}`} icon={<Cpu size={18} />} width={720} onClose={() => { if (!running) onClose() }}
      footer={<>{job?.mismatch && onSwitchBoard && <Button onClick={() => { onSwitchBoard(job.mismatch!.board); onClose() }}>Show firmware for board {job.mismatch.board}</Button>}
        {job?.mismatch && <Button variant="danger" onClick={async () => { if (await confirmDialog({ title: 'Flash firmware for a different board?', message: `The board reports ID ${job.mismatch!.board}; the image is for ${job.mismatch!.image}. Only do this if you are sure the hardware is compatible.`, risk: 'critical', actor: 'user', typed: 'override', confirmLabel: 'Flash anyway' })) startSerial(true) }}>Override…</Button>}
        {job && <Button icon={<Copy size={14} />} onClick={copyLog} tip="Copy the full log, the error, app version, OS, ports and USB IDs, board and file name">Copy log</Button>}
        {job?.error && !job.mismatch && <Button onClick={() => (method === 'serial' ? startSerial() : runDfu())}>Retry</Button>}
        <Button onClick={waitingManual ? onClose : cancel} disabled={running && !canCancel && !waitingManual}>{job?.done ? 'Close' : running && !waitingManual ? 'Cancel' : 'Close'}</Button>
        {!job && <Button variant="primary" onClick={() => (method === 'serial' ? startSerial() : runDfu())}>{method === 'serial' ? 'Flash firmware' : buildReq ? 'Build & flash' : 'Flash firmware'}</Button>}
        {waitingManual && <Button variant="primary" icon={<Usb size={14} />} onClick={flashDfuManual}>Select DFU device & flash</Button>}</>}>
      <div className="col" style={{ gap: 10 }}>
        {!job && (
          <div className="col small">
            {item && <><Kv k="Firmware" v={`${item.family} ${item.name} ${item.version} (${item.channel}${item.older ? ', older release' : ''})`} /><Kv k="Board" v={`${item.board ?? '—'}${item.boardId ? ` (ID ${item.boardId})` : ''}`} /><Kv k="Size" v={item.size ? fmtBytes(item.size) : '—'} /></>}
            <div className="card col" style={{ borderColor: 'var(--warn)' }}>
              <b>Before you flash</b>
              <div>• Remove propellers and keep the USB cable connected until it finishes.</div>
              <div>• Close Mission Planner / QGroundControl or any other program using the board's COM port.</div>
              <div>• Parameters are normally kept; take a parameter backup first (Control Center → Parameters → Save).</div>
              {method === 'serial' ? <div>• If the board is connected by USB, Skynox reboots it into the bootloader automatically (over a telemetry radio it warns first; a network link such as the simulator is left alone); otherwise plug it in when asked. The bootloader confirms the board ID before anything is erased.</div>
                : <div>• Skynox commands the board into DFU (MSP reboot → bootloader request → CLI “bl”) over the FPV configurator's connection{mspPort ? ` (${mspPort})` : ''} or the USB port you pick below. Otherwise hold BOOT while plugging in USB.</div>}
            </div>
            {netLink && <div className="card row" style={{ borderColor: 'var(--info)', alignItems: 'flex-start' }}><Usb size={16} style={{ flex: 'none' }} /><span>{NETWORK_NOT_BOARD}</span></div>}
            {method === 'dfu' && !mspPort && <div className="row"><span className="dim">Command into DFU via</span><Select value={dfuPort} onChange={setDfuPort} className="grow" options={[{ value: '', label: 'No port — I will hold BOOT while plugging in USB' }, ...ports.map((p) => ({ value: p.path, label: portLabel(p) }))]} /></div>}
          </div>
        )}
        {job && (
          <>
            <div className="row wrap" style={{ gap: 4 }}>{stages.map((s, i) => {
              const passed = i < si || job.done, unverified = passed && s === 'verify' && job.unverified
              return <span key={s} className={cls('badge', unverified ? 'warn' : passed ? 'ok' : i === si ? (job.error ? 'crit' : 'info') : '')}>{unverified ? 'not verified' : s}</span>
            })}</div>
            <Progress value={job.pct} indet={!job.done && !job.error && job.pct === 0} color={job.error ? 'var(--crit)' : job.done ? (job.unverified ? 'var(--warn)' : 'var(--ok)') : undefined} />
            {job.error && <div className="card row crit" style={{ borderColor: 'var(--crit)', alignItems: 'flex-start' }}><XCircle size={18} style={{ flex: 'none' }} /><span>{job.error}</span></div>}
            {job.done && (job.unverified
              ? <div className="card row warn" style={{ borderColor: 'var(--warn)', alignItems: 'flex-start' }}><AlertTriangle size={18} style={{ flex: 'none' }} /><span>Firmware flashed. {job.unverified}.</span></div>
              : <div className="card row ok" style={{ borderColor: 'var(--ok)' }}><CheckCircle2 size={18} />Firmware flashed and verified.</div>)}
            <div className="code" style={{ maxHeight: 220 }}>{job.log.join('\n') || '…'}</div>
          </>
        )}
      </div>
    </Modal>
  )
}

/** Read the exact board ID from the bootloader (the board is re-plugged or rebooted by Skynox). */
function IdentifyButton({ onFound }: { onFound: (info: BlInfo) => void }) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const cancelled = useRef(false)
  useBusy(busy)
  useEffect(() => (busy ? ipc.on('fw:progress', (p: { msg: string; kind?: string }) => { if (p.kind === 'identify') setMsg(p.msg) }) : undefined), [busy])
  const cancel = () => { cancelled.current = true; ipc.invoke('fw:cancel', 'identify').catch(() => {}) }
  const go = async () => {
    setBusy(true); setMsg('')
    cancelled.current = false
    pauseAutoConnect(true)
    try {
      if (anyArmed(gcs.vehicles.values())) throw new Error(ARMED_BLOCK)
      if (useMsp.getState().client) await closeMsp().catch(() => {}) // frees the port for the bootloader search
      // a network link (simulator, telemetry) is not this board's USB: never reboot it, just search for the bootloader
      // (the last port as a hint only if it is a flight controller's own USB)
      const active = gcs.active, net = !!active && isNetworkLink(active.conn.config)
      const v = net ? undefined : active
      const last = useConn.getState().lastPort?.path
      const hint = v ? (v.conn.config as any)?.path ?? last : net ? searchHint(last, await listPorts().catch(() => [])) : last
      if (v) {
        if (v.state.armed) throw new Error('Disarm first')
        if (!(await mayRebootToBootloader(v.conn.config))) throw new Error('Cancelled — the vehicle is not connected by USB.')
        if (cancelled.current) throw new Error('Cancelled')
        setMsg('Rebooting the autopilot into its bootloader…')
        await reboot(v, true).catch((e) => toast('warn', 'Reboot not confirmed', rebootNote(e)))
        await new Promise((r) => setTimeout(r, 300)); await disconnect(v.conn).catch(() => {})
      } else toast('info', 'Identify board', `${net ? `${NETWORK_NOT_BOARD} ` : ''}Unplug the board and plug it back in now.`)
      if (cancelled.current) throw new Error(v ? 'Cancelled. The autopilot was already rebooted into its bootloader: power-cycle it to return to its firmware.' : 'Cancelled')
      const r = await ipc.invoke<BlInfo>('fw:identify', { portHint: hint, timeoutMs: 30000 })
      setMsg(`Board ID ${r.boardId} rev ${r.boardRev}, bootloader v${r.blRev}, flash ${fmtBytes(r.flashSize)} on ${r.path}`)
      onFound(r)
    } catch (e) { setMsg(ipcMessage((e as Error).message)) } finally { setBusy(false); pauseAutoConnect(false) }
  }
  return (
    <span className="row" style={{ gap: 6 }}>
      <Button size="sm" icon={<ScanSearch size={13} />} onClick={busy ? cancel : go} tip="Reads the board ID from the bootloader — the reliable way to pick the right firmware">{busy ? 'Cancel' : 'Identify board'}</Button>
      {msg && <span className="tiny dim">{msg}</span>}
    </span>
  )
}

function Catalog({ cat, onBack }: { cat: Cat; onBack: () => void }) {
  const [boards, setBoards] = useState<BoardRef[]>([])
  const [ports, setPorts] = useState<PortInfo[]>([])
  const [board, setBoard] = useState('')
  const [boardQ, setBoardQ] = useState('')
  const [q, setQ] = useState('')
  const [channel, setChannel] = useState('Stable')
  const [showOlder, setShowOlder] = useState(false)
  const [items, setItems] = useState<FwItem[] | null>(null)
  const [err, setErr] = useState('')
  const [flash, setFlash] = useState<{ item?: FwItem; file?: { path?: string; name: string; data?: Uint8Array }; method: 'serial' | 'dfu' } | null>(null)
  const [bf, setBf] = useState<{ targets: any[]; releases: any[] } | null>(null)
  const [detect, setDetect] = useState<{ board?: BoardRef; how: string } | null>(null)
  const [saving, setSaving] = useState<string>('')
  const [bfReleases, setBfReleases] = useState<any[] | null>(null)
  const [bfOpts, setBfOpts] = useState<Record<string, any[]> | null>(null)
  const [bfRadio, setBfRadio] = useState('')
  const [bfBuildReq, setBfBuildReq] = useState<{ target: string; release: string; options?: string[] } | null>(null)
  const msp = useMsp((s) => s.info)
  const [blSeen, setBlSeen] = useState(false)
  useBusy(!!saving)
  useEffect(() => {
    (async () => {
      try {
        setPorts(await listPorts().catch(() => []))
        if (cat.source === 'ardupilot') {
          const b = await ipc.invoke<BoardRef[]>('fw:ardupilotBoards'); setBoards(b)
          const d = detectBoard(b, await listPorts().catch(() => []))
          setDetect(d); if (d.board) setBoard(d.board.platform)
        } else if (cat.source === 'github') {
          setItems(await ipc.invoke<FwItem[]>('fw:github', cat.repo, cat.pattern, cat.label, cat.label))
        } else if (cat.source === 'betaflight') {
          const r = await ipc.invoke<{ targets: any[]; releases: any[] }>('fw:betaflight'); setBf(r)
          // match the connected board by its board name (e.g. SPEEDYBEEF7V3); the "target" field is only the MCU
          const names = [msp?.boardName, msp?.target].filter(Boolean).map((x) => String(x).toUpperCase())
          const hit = r.targets.find((t: any) => names.includes(String(t.target).toUpperCase()))
          if (hit) setBoard(hit.target)
        }
      } catch (e) { setErr(catalogError(e)) }
    })()
  }, [cat.id])
  useEffect(() => {
    if (cat.source !== 'betaflight' || !board) { setBfReleases(null); return }
    ipc.invoke<any>('fw:betaflightTarget', board).then((t) => setBfReleases((t.releases ?? []).filter((r: any) => r.cloudBuild !== false && !r.withdrawn))).catch(() => setBfReleases(null))
  }, [board, cat.id])
  useEffect(() => {
    const rel = (bfReleases ?? bf?.releases ?? []).find((r: any) => /stable/i.test(r.type ?? ''))?.release
    if (cat.source !== 'betaflight' || !rel) return
    ipc.invoke<Record<string, any[]>>('fw:betaflightOptions', rel).then((o) => { setBfOpts(o); setBfRadio((o.radioProtocols ?? []).find((x: any) => x.default)?.value ?? '') }).catch(() => setBfOpts(null))
  }, [bfReleases, bf, cat.id])
  useEffect(() => {
    if (cat.source !== 'ardupilot' || !board) return
    setItems(null)
    ipc.invoke<FwItem[]>('fw:ardupilotQuery', { vehicletype: cat.vehicletype, platform: board }).then((r) => setItems(r.filter((i) => (cat.heli ? i.frame === 'HELICOPTER' : i.frame !== 'HELICOPTER')))).catch((e) => setErr(catalogError(e)))
  }, [board, cat.id])
  const byChannel = useMemo(() => {
    const c: Record<string, number> = {}
    for (const i of items ?? []) c[i.channel] = (c[i.channel] ?? 0) + 1
    return c
  }, [items])
  const shown = useMemo(() => {
    const list = (items ?? []).filter((i) => (i.channel === channel || channel === 'All') && (showOlder || !i.older || channel === 'All'))
    const f = q.toLowerCase()
    return list.filter((i) => !f || `${i.board} ${i.name} ${i.version}`.toLowerCase().includes(f)).sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true }) || Number(!!a.older) - Number(!!b.older)).slice(0, 300)
  }, [items, channel, q, showOlder])
  const boardOpts = useMemo(() => {
    const f = boardQ.trim().toLowerCase()
    const list = boards.filter((b) => !f || `${b.platform} ${b.manufacturer ?? ''} ${b.brand ?? ''} ${b.boardId}`.toLowerCase().includes(f) || b.platform === board)
    return [{ value: '', label: boards.length ? `Choose your board… (${list.length} of ${boards.length})` : 'Loading boards…' }, ...list.map((b) => ({ value: b.platform, label: `${b.platform}${b.brand && b.brand !== b.platform ? ` — ${b.brand}` : b.manufacturer ? ` — ${b.manufacturer}` : ''} (id ${b.boardId ?? '?'})` }))]
  }, [boards, boardQ, board])
  const pickById = (id: number) => {
    const m = boards.filter((b) => b.boardId === id)
    if (m.length) { setBoard(m[0].platform); setBoardQ(''); setDetect({ board: m[0], how: `board ID ${id} read from the bootloader${m.length > 1 ? ` (${m.length} variants share it: ${m.map((x) => x.platform).join(', ')})` : ''}` }) }
    else setDetect({ how: `board ID ${id} is not in the ArduPilot catalog` })
  }
  const saveOffline = async () => {
    if (!board) return
    setSaving('Preparing…')
    const off = ipc.on('fw:prefetchProgress', (p: { done: number; total: number; bytes: number }) => setSaving(`${p.done}/${p.total} · ${fmtBytes(p.bytes)}`))
    try {
      const r = await ipc.invoke<{ done: number; failed: number; bytes: number; cancelled?: boolean }>('fw:prefetch', { platforms: [board], vehicletypes: AP_VEHICLES })
      toast(r.failed || r.cancelled ? 'warn' : 'ok', r.cancelled ? 'Offline download cancelled' : 'Offline firmware saved', `${r.done - r.failed} latest stable builds for ${board} (${fmtBytes(r.bytes)})${r.failed ? `, ${r.failed} failed` : ''}`)
    } catch (e) { toast('crit', 'Offline download failed', catalogError(e)) } finally { off(); setSaving('') }
  }
  const bfBuild = (release: string) => {
    if (!board) { toast('warn', 'Choose your Betaflight board target'); return }
    // defaults from the cloud for this release, with the chosen receiver protocol instead of the default one
    const options = bfOpts ? Object.entries(bfOpts).flatMap(([k, list]) => (Array.isArray(list) ? (k === 'radioProtocols' ? list.filter((x: any) => x.value === bfRadio) : list.filter((x: any) => x.default)).map((x: any) => x.value) : [])) : undefined
    setBfBuildReq({ target: board, release, options })
    setFlash({ item: { id: `${board}-${release}`, family: 'Betaflight', name: board, version: release, channel: 'Stable', url: '', format: 'hex', flashable: true }, method: 'dfu' })
  }
  const bfTargetOpts = useMemo(() => {
    if (!bf) return []
    const f = boardQ.trim().toLowerCase()
    const mcu = (msp?.target ?? '').toUpperCase()
    return bf.targets.filter((t: any) => !f || `${t.target} ${t.manufacturer ?? ''} ${t.mcu ?? ''}`.toLowerCase().includes(f) || t.target === board)
      .sort((a: any, b: any) => Number(String(b.mcu).toUpperCase() === mcu) - Number(String(a.mcu).toUpperCase() === mcu) || String(a.target).localeCompare(String(b.target)))
      .map((t: any) => ({ value: t.target, label: `${t.target}${t.manufacturer ? ` · ${t.manufacturer}` : ''}${t.mcu ? ` · ${t.mcu}` : ''}` }))
  }, [bf, boardQ, board, msp])
  const sel = boards.find((b) => b.platform === board)
  const av = gcs.active
  // which install leads for ArduPilot images that have both: DFU (_with_bl.hex) on a Betaflight/INAV board, serial on an ArduPilot one
  const route = flashRoute({ msp: !!msp, hexOnly: sel?.hexOnly, bootloaderSeen: blSeen, autopilotOverSerial: !!av && (av.isArdupilot || av.isPx4) && !isNetworkLink(av.conn.config) })
  const dualRoute = cat.source === 'ardupilot' && route !== 'serial' && shown.some((i) => (i.format === 'apj' || i.format === 'px4') && i.hexUrl)
  return (
    <div className="col" style={{ gap: 10 }}>
      <div className="row"><Button size="sm" icon={<ChevronLeft size={13} />} onClick={onBack}>All firmware</Button><cat.icon size={18} color="var(--accent)" /><b>{cat.label}</b><span className="dim small">{cat.desc}</span></div>
      {err && <div className="card crit small">{err}</div>}
      {cat.source === 'ardupilot' && (
        <div className="card col" style={{ gap: 8 }}>
          <div className="row wrap" style={{ gap: 8 }}>
            <span className="small dim">Board</span>
            <div className="cc-search" style={{ width: 220 }}><Search size={14} className="dim" /><input placeholder="Search boards…" value={boardQ} onChange={(e) => setBoardQ(e.target.value)} /></div>
            <Select value={board} onChange={setBoard} options={boardOpts} className="grow" />
            <IdentifyButton onFound={(r) => { setBlSeen(true); pickById(r.boardId) }} />
            {board && <Button size="sm" icon={<HardDriveDownload size={13} />} disabled={!!saving} onClick={saveOffline} tip="Download the latest stable firmware of every vehicle type for this board, so it can be flashed offline">{saving || 'Save for offline'}</Button>}
            {saving && <Button size="sm" onClick={() => ipc.invoke('fw:cancel', 'prefetch').catch(() => {})}>Cancel</Button>}
          </div>
          {detect && <span className={cls('tiny', detect.board ? 'ok' : 'dim')}>{detect.board ? `Auto-detected: ${detect.how}` : detect.how}</span>}
          {sel?.hexOnly && <span className="tiny warn">This board only publishes .hex images — flash it over DFU.</span>}
          {dualRoute && <div className="row small" style={{ alignItems: 'flex-start', gap: 6 }}><Usb size={14} style={{ flex: 'none', marginTop: 2 }} color="var(--accent)" />
            <span>{route === 'dfu' ? <><b>{msp ? `This board runs ${({ BTFL: 'Betaflight', INAV: 'INAV', EMUF: 'EmuFlight' } as Record<string, string>)[msp.variant] ?? msp.variant ?? 'Betaflight/INAV'}: install over DFU.` : 'Install over DFU.'}</b> </> : <b>Board type not known yet. </b>}
              {FPV_DFU_HINT} {route === 'dfu' ? '“Install (DFU)” writes ArduPilot with its bootloader; after that, updates use “Flash”.' : 'A board that already runs ArduPilot: use “Flash” (or press “Identify board”).'}</span></div>}
        </div>
      )}
      {cat.source === 'betaflight' && bf && (
        <div className="card col" style={{ gap: 8 }}>
          <div className="row wrap" style={{ gap: 8 }}>
            <span className="small dim">Board target</span>
            <div className="cc-search" style={{ width: 220 }}><Search size={14} className="dim" /><input placeholder="Search targets…" value={boardQ} onChange={(e) => setBoardQ(e.target.value)} /></div>
            <Select value={board} onChange={setBoard} options={[{ value: '', label: `Choose your board… (${bfTargetOpts.length})` }, ...bfTargetOpts]} className="grow" />
            {bfOpts?.radioProtocols && <><span className="small dim">Receiver</span><Select value={bfRadio} onChange={setBfRadio} options={bfOpts.radioProtocols.map((x: any) => ({ value: x.value, label: x.name }))} /></>}
          </div>
          {msp && <span className={cls('tiny', board ? 'ok' : 'warn')}>Connected: {msp.boardName || '—'} ({msp.target || msp.board}){!board && msp.target ? ` — “${msp.target}” is the processor; boards using it are listed first, pick your exact board.` : ''}</span>}
          <table className="tbl"><tbody>{(bfReleases ?? bf.releases).slice(0, 14).map((r: any) => <tr key={r.release ?? r}><td>Betaflight {r.release ?? r}</td><td className="tiny dim">{r.type ?? ''} {r.date ? String(r.date).slice(0, 11) : ''}</td><td><Button size="xs" variant="primary" disabled={!board} onClick={() => bfBuild(r.release ?? r)}>Build & flash</Button></td></tr>)}</tbody></table>
          <div className="tiny dim">Firmware is compiled by build.betaflight.com for your exact board with the selected receiver protocol, then flashed over DFU — Skynox puts the board into DFU automatically.</div>
        </div>
      )}
      {cat.source !== 'betaflight' && (
        <>
          <div className="row wrap"><div className="tabs">{['Stable', 'Beta', 'Latest/Dev', 'All'].map((c) => <button key={c} className={channel === c ? 'on' : ''} onClick={() => setChannel(c)}>{c}{items && c !== 'All' ? <span className="tiny dim"> {byChannel[c] ?? 0}</span> : null}</button>)}</div>
            {cat.source === 'ardupilot' && channel === 'Stable' && <Toggle on={showOlder} onChange={setShowOlder} label="Show older stable releases" />}
            {cat.source === 'github' && <div className="cc-search" style={{ maxWidth: 300 }}><Search size={14} className="dim" /><input placeholder="Filter by board / target…" value={q} onChange={(e) => setQ(e.target.value)} /></div>}</div>
          <div className="card" style={{ padding: 0, maxHeight: 420, overflow: 'auto' }}>
            <table className="tbl"><thead><tr><th>Firmware</th><th>Version</th><th>Board</th><th>Size</th><th /></tr></thead>
              <tbody>
                {items === null && (cat.source !== 'ardupilot' || board) && <tr><td colSpan={5}><Progress indet /></td></tr>}
                {shown.map((i) => {
                  const serial = i.format === 'apj' || i.format === 'px4'
                  return (
                    <tr key={i.id}>
                      <td className="small">{i.family} {i.name}{i.frame && !['QUADROTOR', 'Copter', 'HELICOPTER'].includes(i.frame) ? <span className="tiny dim"> · {i.frame}</span> : null}</td>
                      <td className="mono small">{i.version} <span className={cls('badge tiny', i.channel === 'Stable' ? 'ok' : 'warn')}>{i.older ? 'Older' : i.channel}</span>{i.git && <span className="tiny faint"> {i.git.slice(0, 8)}</span>}</td>
                      <td className="small">{i.board}{i.boardId ? <span className="tiny dim"> · id {i.boardId}</span> : null}</td><td className="mono tiny dim">{i.size ? fmtBytes(i.size) : ''}</td>
                      <td className="nowrap">{i.changelog && <Button size="xs" variant="ghost" icon={<ExternalLink size={11} />} onClick={() => files.external(i.changelog!)} tip="Release notes" />}
                        {cat.method === 'download' || !i.flashable ? <Button size="xs" icon={<Download size={11} />} onClick={() => ipc.invoke('fw:download', i.url, i.git).then((r: any) => { toast('ok', 'Downloaded', r.path); files.show(r.path) }).catch((e: Error) => toast('crit', 'Download failed', catalogError(e)))}>Download</Button>
                          : serial && i.hexUrl && route === 'dfu'
                            // Betaflight/INAV board (or .hex-only): the DFU install with the ArduPilot bootloader leads, the serial flash stays as the second option
                            ? <>
                              <Button size="xs" variant="primary" icon={<Usb size={11} />} onClick={() => setFlash({ item: { ...i, url: i.hexUrl! }, method: 'dfu' })} tip={`Install ArduPilot with its bootloader (_with_bl.hex) over STM32 DFU. ${FPV_DFU_HINT}`}>Install (DFU)</Button>
                              <Button size="xs" variant="ghost" onClick={() => setFlash({ item: i, method: 'serial' })} tip="Only for a board that already runs ArduPilot: flash over USB with the ArduPilot bootloader">Flash</Button>
                            </>
                            : <>
                              <Button size="xs" variant="primary" onClick={() => setFlash({ item: i, method: serial ? 'serial' : 'dfu' })} tip={serial ? 'Flash over USB with the autopilot bootloader' : 'Flash over USB DFU'}>Flash{serial ? '' : ' (DFU)'}</Button>
                              {serial && i.hexUrl && <Button size="xs" variant={route === 'unknown' ? undefined : 'ghost'} onClick={() => setFlash({ item: { ...i, url: i.hexUrl! }, method: 'dfu' })} tip={`First install or recovery: firmware + ArduPilot bootloader over STM32 DFU (hold BOOT while plugging in). ${FPV_DFU_HINT}`}>DFU</Button>}
                            </>}</td>
                    </tr>
                  )
                })}
                {items && !shown.length && <tr><td colSpan={5} className="dim small" style={{ padding: 16 }}>
                  No {channel} firmware{board ? ` for ${board}` : ''}{cat.heli ? ' (helicopter)' : ''}.
                  {Object.entries(byChannel).filter(([c]) => c !== channel).map(([c, n]) => <Button key={c} size="xs" style={{ marginLeft: 8 }} onClick={() => setChannel(c)}>Show {n} {c}</Button>)}
                </td></tr>}
                {cat.source === 'ardupilot' && !board && <tr><td colSpan={5} className="dim small" style={{ padding: 16 }}>Choose a board (or press “Identify board”) to see firmware.</td></tr>}
              </tbody></table>
          </div>
        </>
      )}
      {flash && <FlashDialog item={flash.item} file={flash.file} method={flash.method} boardHint={cat.source === 'ardupilot' ? sel?.boardId : undefined} boardName={sel?.platform} buildReq={cat.source === 'betaflight' ? bfBuildReq ?? undefined : undefined}
        targetMcu={cat.source === 'betaflight' ? bf?.targets.find((t: any) => t.target === bfBuildReq?.target)?.mcu : undefined} onSwitchBoard={cat.source === 'ardupilot' ? pickById : undefined} onClose={() => setFlash(null)} />}
      {ports.length === 0 && isDesktop && <div className="tiny dim">No serial ports detected right now — that is fine for DFU or if you plug the board in during flashing.</div>}
    </div>
  )
}

/** Offline firmware library: latest stable builds for every board, cached so flashing works without internet. */
function OfflineLibrary() {
  const [cache, setCache] = useState<{ files: number; bytes: number } | null>(null)
  const [est, setEst] = useState<{ files: number; bytes: number } | null>(null)
  const [prog, setProg] = useState<{ done: number; total: number; bytes: number; failed: number; current?: string } | null>(null)
  useBusy(!!prog)
  const refresh = () => ipc.invoke<{ size: number }[]>('fw:cacheList').then((l) => setCache({ files: l.length, bytes: l.reduce((a, f) => a + f.size, 0) })).catch(() => {})
  useEffect(() => { refresh(); ipc.invoke<{ files: number; bytes: number }>('fw:prefetchEstimate', {}).then(setEst).catch(() => {}) }, [])
  const all = async () => {
    if (!est) return
    if (!(await confirmDialog({ title: 'Download the full firmware library?', message: `This downloads the latest stable ArduPilot firmware for every supported flight controller and vehicle type: about ${est.files} files, roughly ${fmtBytes(est.bytes)}. Files already downloaded are skipped. You can cancel at any time.`, risk: 'normal', actor: 'user', confirmLabel: 'Download' }))) return
    setProg({ done: 0, total: est.files, bytes: 0, failed: 0 })
    const off = ipc.on('fw:prefetchProgress', (p: any) => setProg(p))
    try {
      const r = await ipc.invoke<{ done: number; total: number; failed: number; bytes: number; cancelled: boolean }>('fw:prefetch', { vehicletypes: AP_VEHICLES })
      toast(r.cancelled || r.failed ? 'warn' : 'ok', r.cancelled ? 'Offline download cancelled' : 'Firmware library ready', `${r.done - r.failed} of ${r.total} builds available offline${r.failed ? `, ${r.failed} failed (retry later)` : ''}`)
    } catch (e) { toast('crit', 'Offline download failed', catalogError(e)) } finally { off(); setProg(null); refresh() }
  }
  return (
    <div className="card col" style={{ gap: 6 }}>
      <div className="row"><HardDriveDownload size={16} color="var(--accent)" /><b className="grow">Offline firmware library</b>
        {prog ? <Button size="sm" onClick={() => ipc.invoke('fw:cancel', 'prefetch').catch(() => {})}>Cancel</Button> : <Button size="sm" variant="primary" disabled={!est} onClick={all}>Download all boards{est ? ` (~${fmtBytes(est.bytes)})` : ''}</Button>}</div>
      <div className="tiny dim">The board catalog (all {est ? 'ArduPilot' : ''} flight controllers) is cached after the first load. Downloaded firmware: {cache ? `${cache.files} files, ${fmtBytes(cache.bytes)}` : '…'}. Use “Save for offline” on a board to fetch just that board.</div>
      {prog && <><Progress value={prog.total ? (100 * prog.done) / prog.total : 0} /><div className="tiny dim">{prog.done} / {prog.total} · {fmtBytes(prog.bytes)}{prog.failed ? ` · ${prog.failed} failed` : ''}{prog.current ? ` · ${prog.current}` : ''}</div></>}
    </div>
  )
}

export default function FirmwarePanel() {
  const [cat, setCat] = useState<Cat | null>(null)
  const [custom, setCustom] = useState<{ file: { path?: string; name: string; data?: Uint8Array }; method: 'serial' | 'dfu' } | null>(null)
  // Esc, the backdrop and the close button all land here: never drop a running download / flash / DFU job out of view
  const close = () => (busyJobs ? toast('warn', 'Firmware job running', 'Wait for it to finish, or cancel it first.') : useApp.getState().open('firmware', false))
  const v = gcs.active
  const pickFile = async () => {
    const f = await openFile([{ name: 'Firmware', extensions: ['apj', 'px4', 'hex', 'bin'] }])
    if (f) setCustom({ file: { path: f.path, name: f.name, data: f.data }, method: /\.(hex|bin)$/i.test(f.name) ? 'dfu' : 'serial' })
  }
  return (
    <Modal title="Firmware" icon={<Cpu size={18} />} wide onClose={close}>
      {!isDesktop ? (
        <div className="col" style={{ gap: 12 }}>
          <div className="card col" style={{ gap: 8 }}>
            <div className="row wrap"><Cpu size={18} color="var(--accent)" /><b className="grow">USB DFU Firmware Flashing (WebUSB)</b><span className="badge ok">USB Available Now</span></div>
            <div className="small dim">
              In Chrome or Edge (over HTTPS or localhost), you can flash local STM32 DFU firmware files (<b>.hex</b> / <b>.bin</b>) directly over USB from this website. Put your flight controller into DFU bootloader mode and pick the firmware file below.
            </div>
            <div className="row wrap">
              <Button variant="primary" icon={<FileUp size={14} />} onClick={pickFile}>Open .hex / .bin firmware…</Button>
              <Button icon={<ExternalLink size={14} />} onClick={() => files.external('https://firmware.ardupilot.org/')}>ArduPilot Firmware</Button>
              <Button icon={<ExternalLink size={14} />} onClick={() => files.external('https://github.com/betaflight/betaflight/releases')}>Betaflight Releases</Button>
            </div>
          </div>
          <div className="card col" style={{ gap: 6, borderColor: 'color-mix(in srgb, var(--warn) 45%, var(--border))', background: 'color-mix(in srgb, var(--warn) 6%, var(--panel))' }}>
            <div className="row wrap"><b className="small grow">Serial bootloader flashing (.apj / .px4) & offline firmware library</b><span className="badge warn">Available on Desktop App</span></div>
            <div className="tiny dim">Automatic catalog downloads, Betaflight cloud builds, and ArduPilot/PX4 serial bootloader flashing (.apj / .px4) run on the physical Skynox GCS Desktop App.</div>
          </div>
        </div>
      ) : cat ? <Catalog cat={cat} onBack={() => setCat(null)} /> : (
        <div className="col" style={{ gap: 12 }}>
          {v && <div className="card row small"><CheckCircle2 size={16} color="var(--ok)" />Connected: {v.state.firmware} {v.vclass} {v.state.version?.versionString ?? ''} — board ID {v.state.version?.boardVersion ? v.state.version.boardVersion >>> 16 : '?'}. Choose a vehicle type to update or change firmware.</div>}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 10 }}>
            {CATS.map((c) => (
              <button key={c.id} className="card tilt col" style={{ textAlign: 'left', cursor: 'pointer', gap: 6, color: 'var(--text)' }} onClick={() => (c.source === 'file' ? pickFile() : setCat(c))}>
                <div className="row"><c.icon size={22} color="var(--accent)" /><b className="grow">{c.label}</b>{c.method === 'dfu' && <span className="badge tiny">DFU</span>}{c.method === 'download' && <span className="badge tiny">download</span>}</div>
                <div className="small dim">{c.desc}</div>
              </button>
            ))}
          </div>
          <OfflineLibrary />
          <div className="tiny dim">Catalogs: firmware.ardupilot.org manifest, GitHub releases, build.betaflight.com — cached for offline use after the first load. Downloads must reach their announced size; the SHA-256 is shown for reference, not checked against a published hash.
            Serial (.apj/.px4): the image size in the file is checked, the bootloader's board ID must match before anything is erased, and the CRC is read back after programming (bootloaders older than rev 3 cannot: “not verified”).
            DFU (.hex/.bin): HEX checksums, the image must fit the device's flash, the MCU is compared when the firmware and the board report it, and the flash is read back when the DFU device allows it.</div>
        </div>
      )}
      {custom && <FlashDialog file={custom.file} method={custom.method} onClose={() => setCustom(null)} />}
    </Modal>
  )
}
