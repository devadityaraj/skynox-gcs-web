import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Zap, Plug, Unplug, AlertTriangle, Terminal, Fan, Radio, Activity, HardDrive, Save, RotateCcw, Cpu, Gauge } from 'lucide-react'
import { Modal, Button, Select, Progress, Kv, Tabs, Empty, cls } from '../components/ui'
import { useApp, toast, confirmDialog } from '../state/app'
import { useMsp, openMsp, closeMsp, rebootFc, BF_ARMING_DISABLE_FLAGS } from './mspSession'
import { listPorts, portLabel, requestPort, type PortInfo } from '../services/connection'
import { isWebSerialSupported } from '../platform/webSerial'
import { saveAs } from '../platform/bridge'
import { fmtBytes } from '../../core/units'
import { parseCliGet, CliTimeoutError } from '../../core/msp/msp'
import { readDataflash } from './blackbox'
import { axisVar } from '../theme/themes'
import { BfTuning } from '../tuning/BfTuning'

const VehicleModel3D = lazy(() => import('../three/VehicleModel'))
type Tab = 'status' | 'receiver' | 'motors' | 'tuning' | 'config' | 'cli' | 'blackbox'

function Status() {
  const live = useMsp((s) => s.live)
  const info = useMsp((s) => s.info)!
  const client = useMsp((s) => s.client)!
  const flags = live ? BF_ARMING_DISABLE_FLAGS.filter((_, i) => live.armingDisable & (1 << i)) : []
  return (
    <div className="row" style={{ alignItems: 'flex-start', gap: 14 }}>
      <div style={{ width: 320, height: 260, borderRadius: 14, border: '1px solid var(--border)', overflow: 'hidden', flex: 'none' }}>
        <Suspense fallback={<div className="skeleton" style={{ height: '100%' }} />}>
          <VehicleModel3D vclass="fpv" withYaw attitude={() => { const l = useMsp.getState().live; return { roll: ((l?.roll ?? 0) * Math.PI) / 180, pitch: ((l?.pitch ?? 0) * Math.PI) / 180, yaw: ((l?.yaw ?? 0) * Math.PI) / 180 } }} camera={[0, 2.2, 4.2]} />
        </Suspense>
      </div>
      <div className="col grow">
        <Kv k="Firmware" v={`${info.variant} ${info.version} (API ${info.api})`} /><Kv k="Board / target" v={`${info.board} / ${info.target || '—'}`} /><Kv k="Craft name" v={info.name || '—'} /><Kv k="MCU UID" v={info.uid || '—'} />
        <Kv k="Attitude" v={live ? `roll ${live.roll.toFixed(1)}° pitch ${live.pitch.toFixed(1)}° yaw ${live.yaw}°` : '—'} />
        <Kv k="Battery" v={live ? `${live.vbat.toFixed(2)} V · ${live.amps.toFixed(1)} A · ${live.mah} mAh` : '—'} />
        <Kv k="Loop / CPU" v={live ? `${live.cycleTime} µs · ${live.load}%` : '—'} />
        <div className="card col" style={{ borderColor: flags.length ? 'var(--warn)' : 'var(--ok)' }}>
          <b className="small">{flags.length ? 'Arming blocked by:' : 'Ready to arm (no arming-disable flags)'}</b>
          <div className="row wrap" style={{ gap: 4 }}>{flags.map((f) => <span key={f} className="badge warn">{f}</span>)}</div>
        </div>
        <div className="row"><Button size="sm" onClick={() => client.calibrateAcc().then(() => toast('ok', 'Accelerometer calibrated', 'Keep the craft level and still.')).catch((e) => toast('crit', 'Calibrate', e.message))}>Calibrate accelerometer</Button><Button size="sm" onClick={() => client.calibrateMag().then(() => toast('info', 'Rotate the craft for 30 s')).catch((e) => toast('crit', 'Calibrate', e.message))}>Calibrate compass</Button></div>
      </div>
    </div>
  )
}

function Receiver() {
  const rc = useMsp((s) => s.live?.rc) ?? []
  const names = ['Roll', 'Pitch', 'Yaw', 'Throttle']
  return (
    <div className="col" style={{ gap: 4 }}>
      {rc.slice(0, 18).map((v, i) => <div key={i} className="bar-row" style={{ gridTemplateColumns: '110px 1fr 54px' }}><span>CH{i + 1} <span className="tiny dim">{names[i] ?? `AUX${i - 3}`}</span></span><div className="chbar"><div className="fill" style={{ width: `${Math.max(0, Math.min(100, ((v - 900) / 1200) * 100))}%`, background: axisVar(names[i]) }} /></div><span className="mono">{v}</span></div>)}
      {!rc.length && <div className="dim small">No receiver data.</div>}
    </div>
  )
}

function Motors() {
  const client = useMsp((s) => s.client)!
  const motors = useMsp((s) => s.live?.motors) ?? []
  const [armed, setArmed] = useState(false)
  const [vals, setVals] = useState<number[]>([1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000])
  const [master, setMaster] = useState(1000)
  useEffect(() => () => { client.setMotors([1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000]).catch(() => {}) }, [])
  // a later Stop cancels queued / in-flight motor commands on purpose: not an error
  const motorErr = (title: string) => (e: Error) => { if (!/cancelled by Stop/.test(e.message)) toast('crit', title, e.message) }
  const send = (v: number[]) => { setVals(v); if (armed) client.setMotors(v).catch(motorErr('Motors')) }
  const enable = async (on: boolean) => {
    if (on && !(await confirmDialog({ title: 'Enable motor test', message: 'REMOVE ALL PROPELLERS. Motors will spin at the values you set. Battery must be connected.', risk: 'critical', actor: 'user', confirmLabel: 'Props removed — enable' }))) return
    setArmed(on)
    // all 1000 = MspClient's priority stop: it jumps the queue and cancels pending motor commands
    if (!on) { const z = vals.map(() => 1000); setVals(z); setMaster(1000); client.setMotors(z).catch(motorErr('Stop motors')) }
  }
  const n = Math.max(4, motors.filter((m) => m > 0).length)
  return (
    <div className="col">
      <label className={cls('card row', armed && 'warn')} style={{ cursor: 'pointer', borderColor: armed ? 'var(--crit)' : 'var(--warn)' }}><input type="checkbox" checked={armed} onChange={(e) => enable(e.target.checked)} /><AlertTriangle size={16} color="var(--warn)" /><b>{armed ? 'Motor test ACTIVE' : 'I removed the propellers — enable motor test'}</b></label>
      <div className="row"><span style={{ width: 80 }} className="dim">Master</span><input type="range" min={1000} max={1500} value={master} disabled={!armed} onChange={(e) => { const m = +e.target.value; setMaster(m); send(vals.map((_, i) => (i < n ? m : 1000))) }} className="grow" /><span className="mono">{master}</span></div>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="row"><span style={{ width: 80 }} className="dim">Motor {i + 1}</span><input type="range" min={1000} max={1500} value={vals[i]} disabled={!armed} onChange={(e) => send(vals.map((x, j) => (j === i ? +e.target.value : x)))} className="grow" /><span className="mono" style={{ width: 90 }}>{vals[i]} / {motors[i] ?? '—'}</span></div>
      ))}
      <Button variant="danger" className="solid" disabled={!armed} onClick={() => enable(false)}>Stop all motors</Button>
    </div>
  )
}

const CONFIG_KEYS = ['craft_name', 'motor_pwm_protocol', 'dshot_bidir', 'motor_poles', 'serialrx_provider', 'min_check', 'max_check', 'vbat_min_cell_voltage', 'vbat_warning_cell_voltage', 'vbat_max_cell_voltage', 'small_angle', 'gyro_lpf1_static_hz', 'dterm_lpf1_static_hz', 'rpm_filter_harmonics', 'p_pitch', 'i_pitch', 'd_pitch', 'p_roll', 'i_roll', 'd_roll', 'p_yaw', 'i_yaw', 'roll_rc_rate', 'pitch_rc_rate', 'yaw_rc_rate', 'roll_srate', 'pitch_srate', 'yaw_srate', 'failsafe_procedure', 'osd_displayport_device', 'vtx_band', 'vtx_channel', 'vtx_power']

function Config() {
  const client = useMsp((s) => s.client)!
  const [vals, setVals] = useState<Record<string, { value: string; allowed?: string }>>({})
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState('')
  const load = async () => {
    setBusy('Reading settings over CLI…')
    const out: Record<string, { value: string; allowed?: string }> = {}
    try {
      await client.enterCli()
      for (const k of CONFIG_KEYS) { const r = parseCliGet(await client.cli(`get ${k}`, 1500)); Object.assign(out, Object.fromEntries(Object.entries(r).filter(([n]) => n === k))) }
      setVals(out)
      await client.exitCli(false)
    } catch (e) {
      // a CLI timeout keeps what was read before it
      const n = Object.keys(out).length
      if (n) setVals(out)
      toast('crit', 'Read settings', `${(e as Error).message}${e instanceof CliTimeoutError && n ? ` — read ${n} of ${CONFIG_KEYS.length} settings.` : ''}`)
      if (client.cliMode) await client.exitCli(false).catch(() => {})
    } finally { setBusy('') }
  }
  const save = async () => {
    if (!(await confirmDialog({ title: `Save ${Object.keys(edits).length} setting(s)?`, message: Object.entries(edits).map(([k, v]) => `set ${k} = ${v}`).join('\n') + '\n\nThe board reboots after saving.', risk: 'risky', actor: 'user' }))) return
    setBusy('Writing…')
    try {
      await client.enterCli()
      for (const [k, v] of Object.entries(edits)) { const r = await client.cli(`set ${k} = ${v}`, 1500); if (/invalid|error/i.test(r)) throw new Error(`${k}: ${r.trim().split('\n').pop()}`) }
      await client.exitCli(true)
      setEdits({}); toast('ok', 'Settings saved', 'The flight controller is rebooting.')
      setTimeout(() => closeMsp(), 300)
    } catch (e) {
      // a CLI timeout or a rejected value: never "save"; leaving the CLI after a "set" reboots without saving
      const inCli = client.cliMode
      if (inCli) await client.exitCli(false).catch(() => {})
      toast('crit', 'Settings not saved', `${(e as Error).message}. Nothing was saved${inCli ? '; the flight controller reboots to discard the changes made so far' : ''}.`)
    } finally { setBusy('') }
  }
  return (
    <div className="col">
      <div className="row"><Button size="sm" onClick={load} busy={!!busy}>Read settings</Button><Button size="sm" variant="primary" icon={<Save size={13} />} disabled={!Object.keys(edits).length || !!busy} onClick={save}>Save {Object.keys(edits).length} & reboot</Button>{busy && <span className="tiny dim">{busy}</span>}</div>
      {!Object.keys(vals).length && !busy && <div className="dim small">Read the common settings (motor protocol, receiver, battery, PIDs, rates, filters, VTX) from the board. Everything else is available in the CLI tab.</div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(330px, 1fr))', gap: 6 }}>
        {Object.entries(vals).map(([k, v]) => {
          const opts = v.allowed?.split(',').map((s) => s.trim()).filter(Boolean)
          const cur = edits[k] ?? v.value
          return <div key={k} className="row" style={{ padding: '4px 0', borderBottom: '1px solid var(--border)' }}><span className={cls('mono small grow', edits[k] !== undefined && 'warn')}>{k}</span>{opts && opts.length > 1 && !/\d+\s*-\s*\d+/.test(v.allowed!) ? <Select value={cur} onChange={(x) => setEdits({ ...edits, [k]: x })} options={opts} /> : <input className="input sm mono" style={{ width: 130 }} value={cur} onChange={(e) => setEdits({ ...edits, [k]: e.target.value })} />}</div>
        })}
      </div>
    </div>
  )
}

function Cli() {
  const client = useMsp((s) => s.client)!
  const [out, setOut] = useState('')
  const [cmd, setCmd] = useState('')
  const [inCli, setInCli] = useState(client.cliMode)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => client.on('cli', (s: string) => setOut((o) => (o + s).slice(-60000))), [client])
  useEffect(() => { box.current?.scrollTo(0, box.current.scrollHeight) }, [out])
  // the output received before a timeout (CliTimeoutError.partial) has already streamed into the box below
  const enter = async () => {
    try { const b = await client.enterCli(); setOut((o) => o + b); setInCli(true) } catch (e) {
      toast('crit', 'CLI', `${(e as Error).message}${e instanceof CliTimeoutError && e.partial.trim() ? '. What the board sent is shown in the output.' : ''}`)
    }
  }
  return (
    <div className="col">
      <div className="row">{!inCli ? <Button size="sm" variant="primary" icon={<Terminal size={13} />} onClick={enter}>Enter CLI</Button> : <><Button size="sm" onClick={() => client.exitCli(false).then(() => setInCli(false))}>Exit (no save)</Button><Button size="sm" variant="primary" onClick={async () => { await client.exitCli(true); setInCli(false); toast('ok', 'Saved — rebooting'); setTimeout(() => closeMsp(), 300) }}>Save & exit</Button><Button size="sm" onClick={() => { client.sendRawCli('diff all\n') }}>diff all</Button><Button size="sm" onClick={() => saveAs('cli-dump.txt', out)}>Save output</Button></>}</div>
      <div ref={box} className="code" style={{ height: 360 }}>{out || 'The CLI gives full access to every setting (status, diff, dump, get, set, resource…).'}</div>
      <form className="row" onSubmit={(e) => { e.preventDefault(); client.sendRawCli(cmd + '\n'); setCmd('') }}><input className="input mono grow" disabled={!inCli} value={cmd} onChange={(e) => setCmd(e.target.value)} placeholder="# command" /><Button type="submit" disabled={!inCli}>Send</Button></form>
    </div>
  )
}

function Blackbox() {
  const client = useMsp((s) => s.client)!
  const [sum, setSum] = useState<{ ready: boolean; total: number; used: number } | null>(null)
  const [pct, setPct] = useState<number | null>(null)
  useEffect(() => { client.dataflashSummary().then(setSum).catch(() => setSum(null)) }, [])
  const download = async () => {
    if (!sum) return
    useMsp.setState({ polling: false })
    try {
      const r = await readDataflash(async (a) => (await client.dataflashRead(a, 4096)).data, sum.used, (a) => setPct((100 * a) / sum.used))
      if (!r.complete && !(await confirmDialog({ title: 'Blackbox download incomplete', message: `The flight controller stopped sending data after ${fmtBytes(r.data.length)} of ${fmtBytes(sum.used)}. Keep the partial log? It is saved with “-partial” in its name.`, risk: 'normal', actor: 'user', confirmLabel: 'Keep partial log' }))) { toast('info', 'Partial blackbox log discarded'); return }
      await saveAs(`blackbox-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}${r.complete ? '' : '-partial'}.bbl`, r.data, [{ name: 'Blackbox log', extensions: ['bbl', 'bfl'] }])
    } catch (e) { toast('crit', 'Blackbox', (e as Error).message) } finally { setPct(null); useMsp.setState({ polling: true }) }
  }
  return (
    <div className="col">
      {!sum ? <div className="dim small">This board has no onboard dataflash (or it uses an SD card — read it with a card reader).</div> : <>
        <Kv k="Flash" v={`${fmtBytes(sum.used)} used of ${fmtBytes(sum.total)}`} /><Progress value={(100 * sum.used) / Math.max(1, sum.total)} />
        <div className="row"><Button variant="primary" disabled={!sum.used || pct !== null} onClick={download}>Download blackbox</Button><Button variant="danger" disabled={pct !== null} onClick={async () => { if (await confirmDialog({ title: 'Erase blackbox flash?', message: 'All logs on the onboard flash are deleted.', risk: 'risky', actor: 'user' })) client.dataflashErase().then(() => { toast('ok', 'Erase started'); return client.dataflashSummary().then(setSum) }).catch((e) => toast('crit', 'Blackbox erase', e.message)) }}>Erase</Button></div>
        {pct !== null && <Progress value={pct} />}
        <div className="tiny dim">Open .bbl files in Betaflight Blackbox Explorer or PIDtoolbox.</div>
      </>}
    </div>
  )
}

export default function FpvPanel() {
  const { client, info, connecting } = useMsp()
  const [ports, setPorts] = useState<PortInfo[]>([])
  const [port, setPort] = useState('')
  const [baud, setBaud] = useState(115200)
  const [tab, setTab] = useState<Tab>('status')
  useEffect(() => { listPorts().then((p) => { setPorts(p); if (!port && p[0]) setPort(p[0].path) }) }, [])
  const serialOk = isWebSerialSupported()
  const close = () => useApp.getState().open('fpv', false)
  const pair = async () => {
    try { const p = await requestPort(); setPorts((prev) => [...prev.filter((x) => x.path !== p.path), p]); setPort(p.path) } catch (e) { if (!/cancel|No port/i.test((e as Error).message)) toast('crit', 'Web Serial', (e as Error).message) }
  }
  return (
    <Modal title="FPV configurator (Betaflight · INAV · EmuFlight · Rotorflight)" icon={<Zap size={18} />} wide onClose={close}
      footer={client ? <><Button icon={<RotateCcw size={14} />} onClick={() => rebootFc().catch((e: Error) => toast('crit', 'Reboot FC', e.message))}>Reboot FC</Button><Button icon={<Cpu size={14} />} onClick={() => { close(); useApp.getState().open('firmware') }}>Flash firmware</Button><Button icon={<Unplug size={14} />} onClick={() => closeMsp()}>Disconnect</Button></> : undefined}>
      {!serialOk ? <Empty icon={<Zap size={30} />} title="Web Serial required">Open this site in Chrome or Edge over HTTPS (or localhost) to configure Betaflight / INAV boards over USB.</Empty> : !client || !info ? (
        <div className="col" style={{ gap: 10, maxWidth: 640 }}>
          <div className="small dim">Connect a Betaflight-family flight controller over USB via Web Serial. Skynox talks MSP (no MAVLink needed).</div>
          <div className="row wrap"><Button icon={<Plug size={14} />} onClick={pair}>Select USB device…</Button><Select value={port} onChange={setPort} options={[{ value: '', label: ports.length ? 'Choose port…' : 'No paired devices' }, ...ports.map((p) => ({ value: p.path, label: portLabel(p) }))]} /><Select value={baud} onChange={(b) => setBaud(Number(b))} options={[115200, 230400, 57600].map((b) => ({ value: b, label: String(b) }))} />
            <Button variant="primary" icon={<Plug size={14} />} busy={connecting} disabled={!port} onClick={() => openMsp(port, baud).catch((e) => toast('crit', 'MSP connect', e.message))}>Connect</Button><Button size="sm" onClick={() => listPorts().then(setPorts)}>Refresh</Button></div>
        </div>
      ) : (
        <div className="col" style={{ gap: 12 }}>
          <Tabs value={tab} onChange={setTab} tabs={[{ id: 'status', label: <><Activity size={13} /> Status</> }, { id: 'receiver', label: <><Radio size={13} /> Receiver</> }, { id: 'motors', label: <><Fan size={13} /> Motors</> }, { id: 'tuning', label: <><Gauge size={13} /> PID Tuning</> }, { id: 'config', label: 'Configuration' }, { id: 'cli', label: <><Terminal size={13} /> CLI</> }, { id: 'blackbox', label: <><HardDrive size={13} /> Blackbox</> }]} />
          {tab === 'status' && <Status />}
          {tab === 'receiver' && <Receiver />}
          {tab === 'motors' && <Motors />}
          {tab === 'tuning' && <BfTuning />}
          {tab === 'config' && <Config />}
          {tab === 'cli' && <Cli />}
          {tab === 'blackbox' && <Blackbox />}
        </div>
      )}
    </Modal>
  )
}
