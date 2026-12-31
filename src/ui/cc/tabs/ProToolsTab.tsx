import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ClipboardCheck, Fingerprint, Stethoscope, History, FileText, FileArchive, Siren, BatteryCharging, Wrench, AudioWaveform, Users, Terminal, Webhook, CloudUpload, ShieldCheck, GraduationCap, Video, Puzzle, ListChecks, Cpu, MapPinned, Camera, Map as MapIcon, ArrowLeft, Plus, Trash2, Play } from 'lucide-react'
import { useActiveVehicle } from '../../hooks/useVehicle'
import { Button, NumberInput, Section, Select, Kv, Empty, Field, cls } from '../../components/ui'
import { useApp, toast, confirmDialog, promptDialog, gcs, type Panel } from '../../state/app'
import { bus } from '../../state/commands'
import { useSettings } from '../../state/settings'
import { db, ipc, isDesktop, saveAs, openFile, paths, files } from '../../platform/bridge'
import { runParamDoctor, type DoctorIssue } from '../../../core/health/paramDoctor'
import { useLogs, exportLoaded, flightDataPackage } from '../../logs/logService'
import { strToU8, zipSync } from 'fflate'
import { fmtDuration } from '../../../core/units'
import { ApiAccess } from '../../settings/ApiAccess'
import { BACKUP_NAMESPACES, readBackup, settingsForBackup, settingsFromBackup, sshProblem, ipcMessage, type SshProblem } from '../../settings/settingsLogic'
import { openConnect } from '../../connect/openConnect'

interface Tool { id: string; title: string; desc: string; icon: any; panel?: Panel; cc?: string; cmd?: string; inline?: () => ReactNode; needsVehicle?: boolean; desktop?: boolean }

// ---------- inline tools ----------
function ParamDoctor() {
  const v = useActiveVehicle()
  const [issues, setIssues] = useState<DoctorIssue[] | null>(null)
  useEffect(() => { if (v) setIssues(runParamDoctor(v)) }, [v])
  if (!v) return <Empty icon={<Stethoscope size={28} />} title="No vehicle connected">Connect a vehicle to check its parameters.</Empty>
  return (
    <div className="col">
      <div className="row"><Button size="sm" onClick={() => setIssues(runParamDoctor(v))}>Re-check</Button><span className="dim small">{issues?.length ?? 0} finding(s)</span></div>
      {issues?.map((i) => (
        <div key={i.id} className="card row" style={{ alignItems: 'flex-start', marginTop: 0, borderColor: i.severity === 'critical' ? 'var(--crit)' : i.severity === 'warning' ? 'var(--warn)' : undefined }}>
          <span className={cls('badge', i.severity === 'critical' ? 'crit' : i.severity === 'warning' ? 'warn' : 'info')}>{i.severity}</span>
          <div className="grow"><b className="small">{i.title}</b><div className="tiny dim">{i.detail}</div></div>
          {i.fix && <Button size="sm" variant="primary" onClick={() => bus.run('params.setMany', { values: i.fix }).then(() => setIssues(runParamDoctor(v))).catch((e) => !/cancelled/.test(e.message) && toast('crit', 'Fix', e.message))}>{i.fixLabel ?? 'Fix'}</Button>}
        </div>
      ))}
      {issues && !issues.length && <div className="ok">No parameter problems found.</div>}
    </div>
  )
}

interface Pack { id: string; name: string; cells: number; capacity: number; cycles: number; resistanceMilli: number[]; bought: string; notes: string }
function BatteryAnalyzer() {
  const [packs, setPacks] = useState<Pack[]>([])
  const loaded = useLogs((s) => s.loaded)
  useEffect(() => { db.get<Pack[]>('pro', 'packs').then((p) => setPacks(p ?? [])) }, [])
  const save = (p: Pack[]) => { setPacks(p); db.set('pro', 'packs', p) }
  const add = async () => { const r = await promptDialog({ title: 'Add battery pack', fields: [{ key: 'name', label: 'Name / label', value: `Pack ${packs.length + 1}` }, { key: 'cells', label: 'Cells (S)', type: 'number', value: 4 }, { key: 'capacity', label: 'Capacity', type: 'number', value: 5000, unit: 'mAh' }] }); if (r) save([...packs, { id: Date.now().toString(36), name: r.name, cells: +r.cells, capacity: +r.capacity, cycles: 0, resistanceMilli: [], bought: new Date().toISOString().slice(0, 10), notes: '' }]) }
  const logFlight = (p: Pack) => {
    const R = loaded?.summary.internalResistance
    save(packs.map((x) => (x.id === p.id ? { ...x, cycles: x.cycles + 1, resistanceMilli: R ? [...x.resistanceMilli, Math.round(R * 1000)] : x.resistanceMilli } : x)))
    toast('ok', `${p.name}: cycle recorded`, R ? `Resistance ${Math.round(R * 1000)} mΩ from ${loaded!.name}` : 'Open a log with current sensing to also record pack resistance.')
  }
  return (
    <div className="col">
      <div className="row wrap"><Button size="sm" icon={<Plus size={13} />} onClick={add}>Add pack</Button><span className="tiny dim">Resistance is estimated from voltage sag vs current in the open log (Logs → Viewer).</span></div>
      <div className="cc-table-scroll"><table className="tbl"><thead><tr><th>Pack</th><th>Config</th><th className="num">Cycles</th><th>Resistance trend</th><th className="num">Health</th><th /></tr></thead>
        <tbody>{packs.map((p) => {
          const r = p.resistanceMilli, first = r[0], last = r[r.length - 1]
          const health = first && last ? Math.max(0, Math.min(100, 100 - ((last - first) / first) * 100)) : undefined
          return <tr key={p.id}><td>{p.name}</td><td className="mono small">{p.cells}S {p.capacity} mAh</td><td className="num">{p.cycles}</td>
            <td className="mono small">{r.length ? r.slice(-6).join(' → ') + ' mΩ' : '—'}</td>
            <td className="num">{health !== undefined ? <span className={health < 70 ? 'crit' : health < 85 ? 'warn' : 'ok'}>{health.toFixed(0)}%</span> : <span className="dim">—</span>}</td>
            <td className="nowrap"><Button size="xs" onClick={() => logFlight(p)}>Log flight</Button><Button size="xs" variant="ghost" iconOnly icon={<Trash2 size={11} />} tip="Remove pack" aria-label={`Remove ${p.name}`} onClick={() => save(packs.filter((x) => x.id !== p.id))} /></td></tr>
        })}{!packs.length && <tr><td colSpan={6} className="dim small">No packs registered.</td></tr>}</tbody></table></div>
    </div>
  )
}

interface MaintItem { id: string; name: string; intervalH: number; lastH: number }
function Maintenance() {
  const v = useActiveVehicle()
  const key = v?.state.version?.uid2 || 'default'
  const [hours, setHours] = useState(0)
  const [items, setItems] = useState<MaintItem[]>([])
  useEffect(() => {
    db.get<{ hours: number; items: MaintItem[] }>('maintenance', key).then((m) => {
      setHours(m?.hours ?? 0)
      setItems(m?.items ?? [{ id: 'props', name: 'Inspect / replace propellers', intervalH: 10, lastH: 0 }, { id: 'motors', name: 'Motor bearings check', intervalH: 50, lastH: 0 }, { id: 'frame', name: 'Frame & screws torque check', intervalH: 25, lastH: 0 }, { id: 'cal', name: 'Compass & accel recalibration', intervalH: 100, lastH: 0 }])
    })
  }, [key])
  const flightH = (v?.state.flightTime ?? 0) / 3600
  const total = hours + flightH
  const save = (h: number, it: MaintItem[]) => { setHours(h); setItems(it); db.set('maintenance', key, { hours: h, items: it }) }
  return (
    <div className="col">
      <div className="row wrap"><Kv k="Airframe hours (incl. this session)" v={total.toFixed(2)} /><Button size="sm" disabled={!flightH} onClick={() => save(total, items)}>Add this session ({fmtDuration(v?.state.flightTime ?? 0)})</Button>
        <Button size="sm" onClick={async () => { const r = await promptDialog({ title: 'Add maintenance task', fields: [{ key: 'n', label: 'Task' }, { key: 'h', label: 'Interval', type: 'number', value: 20, unit: 'h' }] }); if (r?.n) save(hours, [...items, { id: Date.now().toString(36), name: r.n, intervalH: +r.h, lastH: total }]) }}>Add task</Button></div>
      <div className="cc-table-scroll"><table className="tbl"><tbody>{items.map((i) => { const due = i.lastH + i.intervalH - total; return (
        <tr key={i.id}><td>{i.name}</td><td className="mono small">every {i.intervalH} h</td><td className={due < 0 ? 'crit' : due < i.intervalH * 0.2 ? 'warn' : 'ok'}>{due < 0 ? `overdue ${(-due).toFixed(1)} h` : `due in ${due.toFixed(1)} h`}</td>
          <td className="nowrap"><Button size="xs" onClick={() => save(hours, items.map((x) => (x.id === i.id ? { ...x, lastH: total } : x)))}>Done</Button><Button size="xs" variant="ghost" iconOnly icon={<Trash2 size={11} />} tip="Remove task" aria-label={`Remove ${i.name}`} onClick={() => save(hours, items.filter((x) => x.id !== i.id))} /></td></tr>) })}
        {!items.length && <tr><td className="dim small">No maintenance tasks.</td></tr>}</tbody></table></div>
      <div className="tiny dim">Tracked per flight controller (by MCU UID).</div>
    </div>
  )
}

function NotchWizard() {
  const loaded = useLogs((s) => s.loaded)
  const v = useActiveVehicle()
  const peak = loaded?.summary.noisePeakHz
  const hover = v?.params.get('MOT_THST_HOVER')
  if (!loaded) return <Empty icon={<AudioWaveform size={28} />} title="No log open" action={<div className="row wrap" style={{ justifyContent: 'center' }}><Button size="sm" variant="primary" onClick={() => useApp.getState().openCC('logs')}>Open Logs</Button>{v?.params.has('INS_LOG_BAT_MASK') && <Button size="sm" onClick={() => bus.run('params.setMany', { values: { INS_LOG_BAT_MASK: 1, INS_LOG_BAT_OPT: 4 } }).catch(() => {})}>Enable batch logging</Button>}</div>}><div className="small">Open a hover flight log first (Logs → Library or Vehicle logs). For best results log raw IMU: INS_LOG_BAT_MASK=1, INS_LOG_BAT_OPT=4 (post-filter), then fly 1 min hover.</div></Empty>
  if (!peak) return <Empty icon={<AudioWaveform size={28} />} title="No noise peak found"><div className="small">Not enough fast IMU data in {loaded.name} to find a noise peak.</div></Empty>
  const values: Record<string, number> = { INS_HNTCH_ENABLE: 1, INS_HNTCH_MODE: 1, INS_HNTCH_FREQ: Math.round(peak * 0.8), INS_HNTCH_BW: Math.round(peak * 0.4), INS_HNTCH_ATT: 40, ...(hover ? { INS_HNTCH_REF: +hover.toFixed(3) } : {}) }
  return (
    <div className="col">
      <Kv k="Noise peak" v={`${peak.toFixed(0)} Hz (from ${loaded.name})`} />
      <div className="small">Suggested throttle-based harmonic notch:</div>
      <div className="code">{Object.entries(values).map(([k, x]) => `${k} = ${x}`).join('\n')}</div>
      <div className="row"><Button size="sm" variant="primary" disabled={!v} onClick={() => bus.run('params.setMany', { values }).then(() => toast('ok', 'Notch configured', 'Reboot (INS_HNTCH_ENABLE) and fly again to verify.')).catch((e) => !/cancelled/.test(e.message) && toast('crit', 'Notch', e.message))}>Write notch settings</Button></div>
      <div className="tiny dim">Always verify with a second log; a wrong notch can make noise worse.</div>
    </div>
  )
}

function Companion() {
  const [cfg, setCfg] = useState({ host: '', port: 22, username: '', password: '' })
  const [id] = useState(() => `ssh${Date.now()}`)
  const [connected, setConnected] = useState(false)
  const [problem, setProblem] = useState<(SshProblem & { host: string; port: number }) | null>(null)
  const [out, setOut] = useState('')
  const [cmd, setCmd] = useState('')
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const a = ipc.on('ssh:data', (sid: string, d: string) => { if (sid === id) setOut((o) => (o + d.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')).slice(-30000)) })
    const b = ipc.on('ssh:closed', (sid: string, why: string) => { if (sid === id) { setConnected(false); setOut((o) => o + `\n[${why}]\n`) } })
    return () => { a(); b(); ipc.invoke('ssh:disconnect', id).catch(() => {}) }
  }, [id])
  useEffect(() => { box.current?.scrollTo(0, box.current.scrollHeight) }, [out])
  const connect = async () => {
    setProblem(null)
    const { host, port } = cfg // the host that refused, even if the form is edited before "Forget host key"
    try { await ipc.invoke('ssh:connect', id, cfg); await ipc.invoke('ssh:shell', id); setConnected(true) } catch (e) {
      const p = sshProblem((e as Error).message)
      if (p.kind === 'other') toast('crit', 'SSH', p.text); else setProblem({ ...p, host, port: port ?? 22 })
    }
  }
  const forget = (h: string, port: number) => ipc.invoke('ssh:forgetHost', h, port).then(() => { setProblem(null); toast('ok', 'Host key forgotten', `The next connection to ${h}:${port} trusts the key it presents.`) }, (e) => toast('crit', 'Forget host key', (e as Error).message))
  return (
    <div className="col">
      {!connected ? <div className="cc-grid" style={{ '--min': '160px', alignItems: 'end' } as React.CSSProperties}>
        <Field label="Host"><input className="input sm" value={cfg.host} onChange={(e) => setCfg({ ...cfg, host: e.target.value })} placeholder="host or IP, e.g. 192.168.1.10" /></Field>
        <Field label="Port"><NumberInput value={cfg.port} onChange={(p) => setCfg({ ...cfg, port: p })} /></Field>
        <Field label="User"><input className="input sm" value={cfg.username} onChange={(e) => setCfg({ ...cfg, username: e.target.value })} placeholder="user, e.g. pi" /></Field>
        <Field label="Password"><input className="input sm" type="password" value={cfg.password} onChange={(e) => setCfg({ ...cfg, password: e.target.value })} placeholder="password" /></Field>
        <div><Button size="sm" variant="primary" disabled={!cfg.host.trim() || !cfg.username.trim()} onClick={connect}>Connect</Button></div></div>
        : <div className="row wrap"><span className="badge ok">connected {cfg.username}@{cfg.host}</span><Button size="sm" onClick={() => ipc.invoke('ssh:disconnect', id)}>Disconnect</Button>{['uptime', 'df -h', 'systemctl status mavlink-router --no-pager', 'ip -br a'].map((c) => <Button key={c} size="xs" onClick={() => ipc.send('ssh:input', id, c + '\n')}>{c.split(' ')[0]}</Button>)}</div>}
      {problem && !connected && <div className="card row" role="alert" style={{ alignItems: 'flex-start', borderColor: 'var(--crit)' }}>
        <span className="badge crit">{problem.kind === 'hostKeyChanged' ? 'Host key changed' : 'Known-hosts file damaged'}</span>
        <div className="grow small" style={{ wordBreak: 'break-all' }}>{problem.text}</div>
        {problem.kind === 'hostKeyChanged' && <Button size="sm" variant="danger" onClick={() => forget(problem.host, problem.port)}>Forget host key</Button>}
      </div>}
      <div ref={box} className="code" style={{ height: 260 }}>{out || 'Companion computer shell (Raspberry Pi, Jetson, …) over SSH.'}</div>
      <form className="row" onSubmit={(e) => { e.preventDefault(); ipc.send('ssh:input', id, cmd + '\n'); setCmd('') }}><input className="input mono grow" aria-label="Shell command" disabled={!connected} value={cmd} onChange={(e) => setCmd(e.target.value)} /><Button type="submit" disabled={!connected}>Send</Button></form>
    </div>
  )
}

function ApiTool() {
  const port = useSettings((s) => s.api.port)
  return (
    <div className="col">
      <ApiAccess />
      <div className="code">{`Every request: Authorization: Bearer <token>       base http://127.0.0.1:${port}
GET  /api                      this list of endpoints
GET  /api/vehicles             every connected vehicle
GET  /api/vehicle              active vehicle status
GET  /api/vehicle/state        full live state of the active vehicle
GET  /api/commands             every Command Bus command (with availability)
POST /api/commands/{id}        run one; JSON body = its args, e.g. POST /api/commands/vehicle.rtl {}
GET  /api/params               all parameters of the active vehicle
GET  /api/params/{name}        one parameter
PUT  /api/params/{name}        {"value": 1}
GET  /api/mission              planned mission, fence and rally points
WS   ws://127.0.0.1:${port}/?token=<token>
     receives {"type":"telemetry",…} at 5 Hz; send {"id":1,"method":"GET","path":"/api/vehicles"} for a reply`}</div>
      <div className="tiny dim">Commands from the API are logged with actor "api", ask for the same on-screen confirmation as the buttons for risky actions, and are locked in the Observer role. Bodies over 1 MB are refused.</div>
    </div>
  )
}

function Backup() {
  const exportAll = async () => {
    const z: Record<string, Uint8Array> = {}
    for (const ns of BACKUP_NAMESPACES) {
      const rows = (await db.list(ns).catch(() => [])).map((r) => (ns === 'settings' && r.key === 'app' ? { ...r, value: settingsForBackup(r.value) } : r)) // no secrets in a backup
      if (rows.length) z[`${ns}.json`] = strToU8(JSON.stringify(rows))
    }
    z['manifest.json'] = strToU8(JSON.stringify({ app: 'Skynox GCS', time: new Date().toISOString(), namespaces: Object.keys(z) }))
    const p = await saveAs(`skynox-backup-${new Date().toISOString().slice(0, 10)}.skynoxbackup`, zipSync(z, { level: 6 }), [{ name: 'Skynox backup', extensions: ['skynoxbackup', 'zip'] }])
    if (p) toast('ok', 'Backup saved', p)
  }
  const restore = async () => {
    const f = await openFile([{ name: 'Skynox backup', extensions: ['skynoxbackup', 'zip'] }])
    if (!f) return
    const b = readBackup(f.data)
    if ('error' in b) { toast('crit', 'Restore backup', b.error); return }
    const skipped = b.skipped.length ? `\n\nSkipped: ${b.skipped.join(', ')}` : ''
    if (!b.entries.length) { toast('crit', 'Restore backup', `Nothing to restore in ${f.name}.${skipped}`); return }
    if (!(await confirmDialog({ title: 'Restore backup?', message: `Settings, screens, templates and reports from the backup (${b.entries.map((e) => e.ns).join(', ')}) are merged into this installation. Skynox GCS restarts automatically when the restore is done.\n\nThe local REST/WebSocket API is switched off by the restore; enable it again in Settings → Local API if you need it. Tokens and keys are never taken from a backup: this installation keeps its own.${skipped}`, risk: 'risky', actor: 'user', confirmLabel: 'Restore and restart' }))) return
    // restart right after the writes: the settings still in memory would otherwise be saved over the restored ones
    // (and the API server would keep running). Nothing here saves settings between the writes and the restart.
    const relaunch = () => (isDesktop ? ipc.invoke('app:relaunch') : Promise.resolve(location.reload()))
    // the main process can refuse (e.g. "Wait for the firmware flash to finish…"): show why and keep offering the restart
    const restart = async (): Promise<void> => {
      try { await relaunch() } catch (e) {
        const why = ipcMessage((e as Error).message)
        toast('crit', 'Restart', why)
        if (await confirmDialog({ title: 'Restart now?', message: `The restore is written but Skynox GCS did not restart: ${why}\n\nRestart as soon as you can and don't change settings before then, or the current settings are saved over the restored ones.`, risk: 'risky', actor: 'user', confirmLabel: 'Restart now' })) return restart()
      }
    }
    let n = 0
    try {
      const current = await db.get('settings', 'app').catch(() => undefined)
      for (const e of b.entries) for (const row of e.rows) { await db.set(e.ns, row.key, e.ns === 'settings' && row.key === 'app' ? settingsFromBackup(row.value, current) : row.value); n++ }
    } catch (e) {
      toast('crit', 'Restore backup', `Stopped after ${n} items: ${(e as Error).message}`)
      if (n && await confirmDialog({ title: 'Restart now?', message: `${n} items were restored before the error. Restart now so the current settings are not saved over them; if you continue without restarting, the restore may be partly undone.`, risk: 'risky', actor: 'user', confirmLabel: 'Restart now' })) await restart()
      return
    }
    toast(b.skipped.length ? 'warn' : 'ok', `Restored ${n} items`, `Restarting Skynox GCS…${skipped}`)
    await restart()
  }
  return (
    <div className="col">
      <div className="small">Everything Skynox stores (settings, My Screens, parameter snapshots, mission templates, calibration reports, battery packs, maintenance, AI memory) in one file — move it to another PC or keep it in your own cloud folder.</div>
      <div className="row wrap"><Button variant="primary" icon={<CloudUpload size={14} />} onClick={exportAll}>Export backup</Button><Button onClick={restore}>Restore backup…</Button></div>
    </div>
  )
}

function Roles() {
  const role = useSettings((s) => s.role)
  const ROLES = [
    { id: 'admin', label: 'Admin', desc: 'Full access.' },
    { id: 'pilot', label: 'Pilot', desc: 'Full access, the same as Admin: no Pilot restrictions are enforced yet.' },
    { id: 'observer', label: 'Observer', desc: 'Vehicle and configuration commands sent through the Command Bus are refused; telemetry, map, video, logs and display options (units, map layer) stay available.' },
  ] as const
  return (
    <div className="col">
      {ROLES.map((r) => <label key={r.id} className={cls('card row', role === r.id && 'active')} style={{ cursor: 'pointer', marginTop: 0, borderColor: role === r.id ? 'var(--accent)' : undefined }}><input type="radio" checked={role === r.id} onChange={() => useSettings.getState().set({ role: r.id })} /><div><b>{r.label}</b><div className="tiny dim">{r.desc}</div></div></label>)}
      <div className="tiny dim">Only Observer is enforced, and only for commands that go through the Command Bus (most buttons, Skynox AI and the API). Some screens talk to the vehicle directly and are not locked by any role: Full Parameters write/undo/copy, the Radio tab's joystick/RC override, Fleet RTL/Land/Hold, firmware flashing and the Advanced tools (raw MAVLink, MAVFTP, consoles). Anyone can change the role in Settings, so it guards against mistakes; it is not access control.</div>
    </div>
  )
}

function ScreenRecorder() {
  const [rec, setRec] = useState<MediaRecorder | null>(null)
  const [t0, setT0] = useState(0)
  const [, tick] = useState(0)
  useEffect(() => { if (!rec) return; const i = setInterval(() => tick((x) => x + 1), 500); return () => clearInterval(i) }, [rec])
  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: false })
      const chunks: Blob[] = []
      const mr = new MediaRecorder(stream, { mimeType: MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm' })
      mr.ondataavailable = (e) => e.data.size && chunks.push(e.data)
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop())
        const data = new Uint8Array(await new Blob(chunks).arrayBuffer())
        const name = `skynox-screen-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.webm`
        if (isDesktop) { const p = `${(await paths()).recordings}/${name}`; await files.write(p, data); toast('ok', 'Screen recording saved', p); files.show(p) } else saveAs(name, data)
      }
      mr.start(1000); setRec(mr); setT0(Date.now())
    } catch (e) { toast('crit', 'Screen recording', (e as Error).message) }
  }
  return <div className="row wrap">{rec ? <><span className="badge crit pulse"><span className="dot" />REC {fmtDuration((Date.now() - t0) / 1000)}</span><Button variant="danger" onClick={() => { rec.stop(); setRec(null) }}>Stop & save</Button></> : <Button variant="primary" icon={<Video size={14} />} onClick={start}>Start recording the GCS window</Button>}<span className="tiny dim">Downloaded as WebM when stopped.</span></div>
}

interface Macro { id: string; name: string; steps: { command: string; args: Record<string, any>; delay: number }[] }
function Macros() {
  const [list, setList] = useState<Macro[]>([])
  useEffect(() => { db.get<Macro[]>('macros', 'all').then((m) => setList(m ?? [])) }, [])
  const save = (m: Macro[]) => { setList(m); db.set('macros', 'all', m) }
  const cmds = bus.list().map((c) => c.id).sort()
  const run = async (m: Macro) => {
    for (const s of m.steps) {
      try { await bus.run(s.command, s.args, { actor: 'plugin' }) } catch (e) { toast('crit', `${m.name}: ${s.command}`, (e as Error).message); return }
      if (s.delay) await new Promise((r) => setTimeout(r, s.delay * 1000))
    }
    toast('ok', `Macro "${m.name}" finished`)
  }
  return (
    <div className="col">
      <div className="small">Macros chain Command Bus commands (the same ones buttons, Skynox AI and the REST API use). Safety confirmations still apply to every step.</div>
      <div className="row"><Button size="sm" icon={<Plus size={13} />} onClick={async () => { const r = await promptDialog({ title: 'New macro', fields: [{ key: 'n', label: 'Name', value: 'My macro' }] }); if (r?.n) save([...list, { id: Date.now().toString(36), name: r.n, steps: [] }]) }}>New macro</Button></div>
      {!list.length && <div className="dim small">No macros yet.</div>}
      {list.map((m) => (
        <div key={m.id} className="card col" style={{ marginTop: 0 }}>
          <div className="row"><b className="t-card grow">{m.name}</b><Button size="sm" variant="primary" icon={<Play size={13} />} disabled={!m.steps.length} onClick={() => run(m)}>Run</Button><Button size="xs" variant="ghost" iconOnly icon={<Trash2 size={11} />} tip="Delete macro" aria-label={`Delete macro ${m.name}`} onClick={() => save(list.filter((x) => x.id !== m.id))} /></div>
          {m.steps.map((s, i) => <div key={i} className="row small"><span className="mono">{i + 1}.</span><Select value={s.command} onChange={(c) => save(list.map((x) => (x.id === m.id ? { ...x, steps: x.steps.map((y, j) => (j === i ? { ...y, command: c } : y)) } : x)))} options={cmds} /><input className="input sm mono grow" aria-label={`Step ${i + 1} arguments (JSON)`} defaultValue={JSON.stringify(s.args)} onBlur={(e) => { try { const a = JSON.parse(e.target.value || '{}'); save(list.map((x) => (x.id === m.id ? { ...x, steps: x.steps.map((y, j) => (j === i ? { ...y, args: a } : y)) } : x))) } catch { toast('warn', 'Args must be JSON') } }} /><span className="dim">then wait</span><NumberInput value={s.delay} onCommit={(d) => save(list.map((x) => (x.id === m.id ? { ...x, steps: x.steps.map((y, j) => (j === i ? { ...y, delay: d } : y)) } : x)))} unit="s" /></div>)}
          <div className="row"><Button size="xs" icon={<Plus size={11} />} onClick={() => save(list.map((x) => (x.id === m.id ? { ...x, steps: [...x.steps, { command: 'vehicle.status', args: {}, delay: 0 }] } : x)))}>Step</Button></div>
        </div>
      ))}
    </div>
  )
}

function Checklists() {
  const [items, setItems] = useState<{ text: string; done: boolean }[]>([])
  useEffect(() => { db.get<string[]>('checklists', 'preflight').then((l) => setItems((l ?? ['Propellers secure and undamaged', 'Battery charged and strapped', 'Payload secured', 'Airspace / authorisation checked', 'Weather & wind within limits', 'Area clear of people', 'Failsafes verified', 'Home position correct']).map((t) => ({ text: t, done: false })))) }, [])
  const persist = (l: { text: string; done: boolean }[]) => { setItems(l); db.set('checklists', 'preflight', l.map((x) => x.text)) }
  const all = items.length > 0 && items.every((i) => i.done)
  return (
    <div className="col">
      {items.map((it, i) => <label key={i} className="row" style={{ cursor: 'pointer' }}><input type="checkbox" checked={it.done} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, done: e.target.checked } : x)))} /><span className={cls('grow', it.done && 'dim')}>{it.text}</span><Button size="xs" variant="ghost" iconOnly icon={<Trash2 size={11} />} tip="Remove item" aria-label={`Remove ${it.text}`} onClick={() => persist(items.filter((_, j) => j !== i))} /></label>)}
      {!items.length && <div className="dim small">No checklist items.</div>}
      <div className="row wrap"><Button size="sm" onClick={async () => { const r = await promptDialog({ title: 'Add checklist item', fields: [{ key: 't', label: 'Item' }] }); if (r?.t) persist([...items, { text: r.t, done: false }]) }}>Add item</Button><Button size="sm" onClick={() => setItems(items.map((x) => ({ ...x, done: false })))}>Reset</Button>{all && <span className="badge ok">Checklist complete</span>}<Button size="sm" variant="primary" onClick={() => useApp.getState().open('preflight')}>Automatic preflight check</Button></div>
    </div>
  )
}

function Geotag() {
  const loaded = useLogs((s) => s.loaded)
  const cam = loaded ? loaded.data.types.get('CAM') ?? loaded.data.types.get('TRIG') ?? loaded.data.types.get('CAMERA_FEEDBACK') ?? loaded.data.types.get('camera_capture') : undefined
  const exportCsv = () => {
    if (!cam) return
    const lat = cam.num.Lat ?? cam.num.lat, lon = cam.num.Lng ?? cam.num.lng ?? cam.num.lon, alt = cam.num.Alt ?? cam.num.alt_msl ?? cam.num.alt, rel = cam.num.RelAlt ?? cam.num.alt_rel
    const k = cam.name === 'CAMERA_FEEDBACK' ? 1e-7 : 1
    const rows = ['photo,time_s,lat,lon,alt_msl,alt_rel,roll,pitch,yaw']
    for (let i = 0; i < cam.length; i++) rows.push([i + 1, cam.time[i].toFixed(3), (lat[i] * k).toFixed(8), (lon[i] * k).toFixed(8), alt?.[i]?.toFixed(2) ?? '', rel?.[i]?.toFixed(2) ?? '', cam.num.Roll?.[i]?.toFixed(2) ?? '', cam.num.Pitch?.[i]?.toFixed(2) ?? '', cam.num.Yaw?.[i]?.toFixed(2) ?? ''].join(','))
    saveAs(`${loaded!.name.replace(/\.\w+$/, '')}_geotags.csv`, rows.join('\n'), [{ name: 'CSV', extensions: ['csv'] }])
  }
  return (
    <div className="col">
      {!loaded ? <Empty icon={<Camera size={28} />} title="No log open"><div className="small">Open a survey log in Logs → Library first.</div></Empty> : !cam ? <Empty icon={<Camera size={28} />} title="No camera events"><div className="small">No camera trigger messages (CAM/TRIG/CAMERA_FEEDBACK) in {loaded.name}.</div></Empty> : <><Kv k="Camera events" v={cam.length} /><div className="row"><Button variant="primary" onClick={exportCsv}>Export photo positions (CSV)</Button></div><div className="tiny dim">The CSV is accepted by Pix4D, Agisoft Metashape, WebODM and DroneDeploy for geotagging.</div></>}
    </div>
  )
}

const TOOLS: Tool[] = [
  { id: 'preflight', title: 'Preflight Doctor', desc: 'Go/no-go check of every system with traffic lights.', icon: ClipboardCheck, panel: 'preflight' },
  { id: 'identity', title: 'FC Identity & Health', desc: 'Board, firmware, sensors, health score and authenticity confidence.', icon: Fingerprint, panel: 'identity' },
  { id: 'doctor', title: 'Parameter Doctor', desc: 'Finds risky or inconsistent settings with one-click fixes.', icon: Stethoscope, inline: () => <ParamDoctor />, needsVehicle: true },
  { id: 'replay', title: 'Flight replay', desc: 'Replay a .tlog with map, PFD and widgets at any speed.', icon: History, panel: 'replay' },
  { id: 'report', title: 'Flight report (PDF)', desc: 'Printable one-page report from the open log.', icon: FileText, cmd: 'logs.flightReport' },
  { id: 'package', title: 'Flight Data Package', desc: 'Log, analysis, report, track, params, mission and telemetry in one zip.', icon: FileArchive, cmd: 'logs.package' },
  { id: 'crash', title: 'Crash analyzer', desc: 'Attitude divergence, thrust loss, errors and failsafes from the log.', icon: Siren, cc: 'logs' },
  { id: 'battery', title: 'Battery analyzer', desc: 'Pack registry with cycles and resistance trend.', icon: BatteryCharging, inline: () => <BatteryAnalyzer /> },
  { id: 'maintenance', title: 'Maintenance tracker', desc: 'Airframe hours and service intervals per flight controller.', icon: Wrench, inline: () => <Maintenance /> },
  { id: 'notch', title: 'Notch filter wizard', desc: 'Finds the gyro noise peak and configures the harmonic notch.', icon: AudioWaveform, inline: () => <NotchWizard /> },
  { id: 'fleet', title: 'Fleet dashboard', desc: 'All connected vehicles with fleet-wide RTL/Land/Hold.', icon: Users, panel: 'fleet' },
  { id: 'companion', title: 'Companion computer', desc: 'SSH terminal to a Raspberry Pi / Jetson on board (Desktop App only).', icon: Terminal, inline: () => <Companion />, desktop: true },
  { id: 'api', title: 'REST / WebSocket API', desc: 'Local REST & WebSocket server for scripts and dashboards (Desktop App only).', icon: Webhook, inline: () => <ApiTool />, desktop: true },
  { id: 'backup', title: 'Backup & sync', desc: 'Export/restore everything Skynox stores.', icon: CloudUpload, inline: () => <Backup /> },
  { id: 'roles', title: 'Team roles', desc: 'Admin, pilot or observer permissions.', icon: ShieldCheck, inline: () => <Roles /> },
  { id: 'training', title: 'Training mode', desc: 'Guided tours of the interface and safe practice with the simulator.', icon: GraduationCap, panel: 'training' },
  { id: 'record', title: 'Screen recording', desc: 'Record the GCS window for briefings and bug reports.', icon: Video, inline: () => <ScreenRecorder /> },
  { id: 'macros', title: 'Command macros', desc: 'Chain commands into one-click automations.', icon: Puzzle, inline: () => <Macros /> },
  { id: 'checklist', title: 'Custom checklists', desc: 'Your own preflight checklist, saved locally.', icon: ListChecks, inline: () => <Checklists /> },
  { id: 'sitl', title: 'Simulator (SITL)', desc: 'Run ArduPilot / PX4 SITL simulator locally (Desktop App only).', icon: Cpu, panel: 'connect', desktop: true },
  { id: 'geotag', title: 'Photo geotagging', desc: 'Export camera trigger positions from a survey log.', icon: Camera, inline: () => <Geotag /> },
  { id: 'offline', title: 'Offline maps', desc: 'Cache map tiles inside browser storage for flying offline.', icon: MapIcon, cc: '__offline' },
  { id: 'mission', title: 'Survey & mapping', desc: 'Grid, corridor and structure scans with GSD and terrain profile.', icon: MapPinned, cc: 'mission' },
  { id: 'fpv', title: 'FPV configurator', desc: 'Betaflight/INAV setup over Web Serial (MSP).', icon: Cpu, panel: 'fpv' },
]

export default function ProToolsTab() {
  const [open, setOpen] = useState<string | null>(null)
  const v = useActiveVehicle()
  const tool = TOOLS.find((t) => t.id === open)
  const launch = (t: Tool) => {
    if (t.inline) return setOpen(t.id)
    if (t.cc === '__offline') { useApp.getState().open('controlCenter', false); useApp.setState({ mapAction: { kind: 'draw-offline', hint: 'Click two opposite corners of the area to download' } }); return }
    if (t.cc) return useApp.getState().openCC(t.cc)
    if (t.cmd) return bus.run(t.cmd).then((r) => toast('ok', t.title, typeof r === 'string' ? r : undefined)).catch((e) => !/cancelled/.test(e.message) && toast('crit', t.title, e.message))
    if (t.id === 'sitl') return openConnect('sitl')
    if (t.panel) { if (t.panel !== 'connect') useApp.getState().open('controlCenter', false); useApp.getState().open(t.panel) }
  }
  if (tool) return (
    <div className="col" style={{ gap: 12 }}>
      <div className="row"><Button size="sm" icon={<ArrowLeft size={13} />} onClick={() => setOpen(null)}>All tools</Button></div>
      <Section title={<><tool.icon size={16} className="accent" />{tool.title}</>} sub={tool.desc}>{tool.inline!()}</Section>
    </div>
  )
  return (
    <div className="cc-grid" style={{ '--min': '250px' } as React.CSSProperties}>
      {TOOLS.map((t) => {
        const off = (t.desktop && !isDesktop) ? 'Available on Desktop App' : t.needsVehicle && !v ? 'Connect a vehicle' : null
        return (
          <button key={t.id} className="card tilt col" disabled={!!off} data-tip={off ?? undefined} onClick={() => launch(t)} style={{ textAlign: 'left', justifyContent: 'flex-start', cursor: off ? 'not-allowed' : 'pointer', opacity: off ? 0.5 : 1, gap: 6, color: 'var(--text)' }}>
            <div className="row"><t.icon size={18} className="accent" /><span className="t-card grow">{t.title}</span></div>
            <div className="small dim">{t.desc}</div>
            {off && <span className="badge" style={{ alignSelf: 'flex-start' }}>{off}</span>}
          </button>
        )
      })}
    </div>
  )
}
void gcs; void exportLoaded; void flightDataPackage
