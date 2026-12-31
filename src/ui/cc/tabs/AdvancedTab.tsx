import { useEffect, useMemo, useRef, useState } from 'react'
import { Activity, Send, FolderTree, FileCode2, Terminal, BookOpen, History, RefreshCw, Download, Upload, Trash2, FolderPlus, ChevronRight, Pause, Play, Undo2, Folder, File } from 'lucide-react'
import { useActiveVehicle, useV } from '../../hooks/useVehicle'
import { NeedVehicle, ParamSection, ParamsStatus, paramsPending, useParamsRev } from '../paramUi'
import { Button, NumberInput, Section, Select, Toggle, Progress, Tabs, Empty, cls } from '../../components/ui'
import { toast, confirmDialog, promptDialog } from '../../state/app'
import { bus } from '../../state/commands'
import { registry, compileDialect, E } from '../../../core/mavlink'
import { saveAs, openFile, db } from '../../platform/bridge'
import { fmtBytes } from '../../../core/units'
import type { FtpEntry } from '../../../core/vehicle/ftp'

const SUB = [
  { id: 'inspector', label: 'MAVLink inspector', icon: Activity },
  { id: 'command', label: 'Send command / message', icon: Send },
  { id: 'ftp', label: 'File browser (MAVFTP)', icon: FolderTree },
  { id: 'lua', label: 'Lua scripts', icon: FileCode2 },
  { id: 'console', label: 'Serial / NSH console', icon: Terminal },
  { id: 'dialect', label: 'Dialects', icon: BookOpen },
  { id: 'history', label: 'Command log', icon: History },
] as const

function Inspector() {
  const v = useActiveVehicle()!
  const [filter, setFilter] = useState('')
  const [sel, setSel] = useState<string | null>(null)
  const [paused, setPaused] = useState(false)
  const rows = useV((_s, x) => paused ? null : [...x.messages.entries()].map(([k, r]) => ({ k, hz: r.hz, count: r.count, compid: r.compid, msg: r.msg })), { hz: 4 })
  const last = useRef(rows)
  if (rows) last.current = rows
  const list = (last.current ?? []).filter((r) => r.k.toLowerCase().includes(filter.toLowerCase())).sort((a, b) => a.k.localeCompare(b.k))
  const cur = list.find((r) => r.k === sel)
  const fmtVal = (x: any): string => typeof x === 'bigint' ? x.toString() : Array.isArray(x) || ArrayBuffer.isView(x) ? `[${Array.from(x as any).slice(0, 32).map(fmtVal).join(', ')}${(x as any).length > 32 ? ', …' : ''}]` : typeof x === 'number' ? String(+x.toPrecision(8)) : String(x)
  return (
    // side list ≥ 300 px, fields fill the rest; the list stays inside the 768 px window (CC head + sub-nav ≈ 230 px)
    <div className="cc-split" style={{ '--side': '300px', '--fill': '420px' } as React.CSSProperties}>
      <div className="card col cc-side" style={{ maxHeight: 'min(560px, max(320px, calc(100vh - 230px)))', overflow: 'auto' }}>
        <div className="row"><input className="input sm grow" aria-label="Filter messages" placeholder="Filter messages…" value={filter} onChange={(e) => setFilter(e.target.value)} /><Button size="sm" iconOnly icon={paused ? <Play size={13} /> : <Pause size={13} />} onClick={() => setPaused(!paused)} tip={paused ? 'Resume' : 'Pause'} aria-label={paused ? 'Resume' : 'Pause'} /></div>
        {list.map((r) => (
          <button key={r.k} className={cls('cc-nav-item', sel === r.k && 'on')} style={{ padding: '5px 8px' }} onClick={() => setSel(r.k)}>
            <span className="grow mono small">{r.k}</span><span className="tiny dim mono">{r.hz.toFixed(1)} Hz</span>
          </button>
        ))}
        {!list.length && <div className="small dim" style={{ padding: '4px 8px' }}>{filter ? 'No message type matches the filter.' : 'Waiting for messages…'}</div>}
      </div>
      <div className="card cc-fill">
        {!cur ? <Empty icon={<Activity size={28} />} title={`${list.length} message types received`}><div className="small">Select one to see live fields.</div></Empty> : (
          <>
            <div className="row wrap"><b className="mono grow">{cur.k}</b><span className="dim small">id {registry.byName.get(cur.k.split(':')[0])?.id} · comp {cur.compid} · {cur.count} msgs · {cur.hz.toFixed(1)} Hz</span>
              <Button size="sm" onClick={() => navigator.clipboard.writeText(JSON.stringify(cur.msg, (_k, x) => (typeof x === 'bigint' ? x.toString() : x), 2))}>Copy JSON</Button></div>
            <div className="cc-table-scroll"><table className="tbl mi-table"><tbody>
              {Object.entries(cur.msg).map(([k, x]) => {
                const f = registry.byName.get(cur.k.split(':')[0])?.fields.find((ff) => ff.name === k)
                const en = f?.enum && typeof x === 'number' ? registry.enumName(f.enum, x) : ''
                return <tr key={k}><td className="mono small">{k}</td><td className="mono small" style={{ overflowWrap: 'anywhere' }}>{fmtVal(x)}{en && <span className="dim"> {en}</span>}</td><td className="dim tiny">{f?.units ?? ''} {f?.type ?? ''}</td></tr>
              })}
            </tbody></table></div>
          </>
        )}
      </div>
    </div>
  )
}

function CommandSender() {
  const v = useActiveVehicle()!
  const cmds = useMemo(() => (registry.enums.get('MAV_CMD')?.entries ?? []).filter((e) => !e.deprecated).sort((a, b) => a.name.localeCompare(b.name)), [])
  const [cmd, setCmd] = useState<number>(E.MAV_CMD.REQUEST_MESSAGE)
  const [p, setP] = useState<number[]>([0, 0, 0, 0, 0, 0, 0])
  const [useInt, setUseInt] = useState(false)
  const [comp, setComp] = useState(v.state.compid)
  const [out, setOut] = useState<string[]>([])
  const def = registry.command(cmd)
  const send = async () => {
    if (!(await confirmDialog({ title: `Send ${def?.name ?? cmd}?`, message: `Raw MAVLink command to system ${v.sysid} component ${comp}:\n${p.map((x, i) => `param${i + 1} = ${x}`).join('\n')}`, risk: 'risky', actor: 'user', confirmLabel: 'Send' }))) return
    const r = await v.cmd.send(cmd, p, { int: useInt, targetComp: comp }).catch((e) => ({ ok: false, resultName: (e as Error).message }))
    setOut((o) => [`${new Date().toLocaleTimeString()} ${def?.name ?? cmd} → ${r.resultName}`, ...o].slice(0, 50))
  }
  const [msgName, setMsgName] = useState('STATUSTEXT')
  const [msgJson, setMsgJson] = useState('{ "severity": 6, "text": "Hello from Skynox" }')
  const msgDef = registry.byName.get(msgName)
  const sendMsg = async () => {
    try {
      const fields = JSON.parse(msgJson)
      if (!(await confirmDialog({ title: `Send ${msgName}?`, message: JSON.stringify(fields, null, 2), risk: 'risky', actor: 'user', confirmLabel: 'Send' }))) return
      v.send(msgName as any, fields)
      setOut((o) => [`${new Date().toLocaleTimeString()} sent ${msgName}`, ...o])
    } catch (e) { toast('crit', 'Invalid JSON', (e as Error).message) }
  }
  return (
    <div className="col" style={{ gap: 12 }}>
      <Section title="Send MAV_CMD" sub="COMMAND_LONG / COMMAND_INT with ACK">
        <div className="row wrap"><Select value={cmd} onChange={(x) => { setCmd(Number(x)); setP([0, 0, 0, 0, 0, 0, 0]) }} options={cmds.map((c) => ({ value: c.value, label: `${c.name} (${c.value})` }))} />
          <span className="dim small">component</span><NumberInput value={comp} min={0} max={255} onChange={setComp} /><Toggle on={useInt} onChange={setUseInt} label="COMMAND_INT" /></div>
        <div className="small dim" style={{ margin: '8px 0' }}>{def?.desc?.slice(0, 300)}</div>
        <div className="cc-grid" style={{ '--min': '200px', gap: 8 } as React.CSSProperties}>
          {p.map((x, i) => { const pd = def?.params?.find((q) => q.index === i + 1); return <label key={i} className="field" data-tip={pd?.desc}><span>{i + 1}: {pd?.label ?? (pd?.desc?.slice(0, 30) || 'param')}{pd?.units ? ` (${pd.units})` : ''}</span><NumberInput value={x} onChange={(n) => setP(p.map((y, j) => (j === i ? n : y)))} /></label> })}
        </div>
        <div className="row" style={{ marginTop: 8 }}><Button variant="primary" icon={<Send size={14} />} onClick={send}>Send command</Button></div>
      </Section>
      <Section title="Send any message" sub="fields as JSON; target system/component are filled automatically">
        <div className="row"><Select value={msgName} onChange={setMsgName} options={[...registry.byName.keys()].sort().map((n) => ({ value: n, label: n }))} /><Button size="sm" onClick={() => setMsgJson(JSON.stringify(Object.fromEntries((msgDef?.fields ?? []).filter((f) => !/^target_/.test(f.name)).map((f) => [f.name, f.type === 'char' ? '' : f.arrayLength ? Array(f.arrayLength).fill(0) : 0])), null, 1))}>Template</Button></div>
        <textarea className="input mono" aria-label="Message fields (JSON)" rows={6} value={msgJson} onChange={(e) => setMsgJson(e.target.value)} style={{ width: '100%', marginTop: 8 }} />
        <div className="row" style={{ marginTop: 8 }}><Button variant="primary" icon={<Send size={14} />} onClick={sendMsg}>Send message</Button></div>
      </Section>
      {out.length > 0 && <div className="code">{out.join('\n')}</div>}
    </div>
  )
}

function FtpBrowser({ root = '/', filter }: { root?: string; filter?: RegExp }) {
  const v = useActiveVehicle()!
  const [path, setPath] = useState(root)
  const [list, setList] = useState<FtpEntry[] | null>(null)
  const [busy, setBusy] = useState('')
  const [pct, setPct] = useState(0)
  const join = (a: string, b: string) => (a.endsWith('/') ? a + b : `${a}/${b}`)
  const load = async (p = path) => { setBusy('Listing…'); try { setList(await v.ftp.list(p)); setPath(p) } catch (e) { toast('crit', 'MAVFTP', (e as Error).message); setList([]) } finally { setBusy('') } }
  useEffect(() => { load(root) }, [v, root])
  const download = async (e: FtpEntry) => { setBusy(`Downloading ${e.name}`); try { const d = await v.ftp.read(join(path, e.name), (a, b) => setPct(b ? (100 * a) / b : 0)); await saveAs(e.name, d) } catch (er) { toast('crit', 'Download', (er as Error).message) } finally { setBusy(''); setPct(0) } }
  const upload = async () => { const f = await openFile(); if (!f) return; setBusy(`Uploading ${f.name}`); try { await v.ftp.write(join(path, f.name), f.data, (a, b) => setPct(b ? (100 * a) / b : 0)); toast('ok', 'Uploaded', f.name); load() } catch (er) { toast('crit', 'Upload', (er as Error).message) } finally { setBusy(''); setPct(0) } }
  const remove = async (e: FtpEntry) => { if (!(await confirmDialog({ title: `Delete ${e.name}?`, message: join(path, e.name), risk: 'risky', actor: 'user' }))) return; try { await (e.type === 'dir' ? v.ftp.rmdir(join(path, e.name)) : v.ftp.remove(join(path, e.name))); load() } catch (er) { toast('crit', 'Delete', (er as Error).message) } }
  const mkdir = async () => { const r = await promptDialog({ title: 'New folder', fields: [{ key: 'n', label: 'Name', value: 'new' }] }); if (r?.n) { await v.ftp.mkdir(join(path, r.n)).catch((er) => toast('crit', 'mkdir', er.message)); load() } }
  const parts = path.split('/').filter(Boolean)
  const shown = (list ?? []).filter((e) => e.type === 'dir' || !filter || filter.test(e.name))
  return (
    <div className="card col">
      <div className="row wrap">
        <button className="btn xs ghost" onClick={() => load('/')}>/</button>
        {parts.map((p, i) => <span key={i} className="row" style={{ gap: 2 }}><ChevronRight size={12} className="dim" /><button className="btn xs ghost" onClick={() => load('/' + parts.slice(0, i + 1).join('/'))}>{p}</button></span>)}
        <div className="grow" />
        <Button size="sm" icon={<RefreshCw size={13} />} onClick={() => load()}>Refresh</Button>
        <Button size="sm" icon={<FolderPlus size={13} />} onClick={mkdir}>Folder</Button>
        <Button size="sm" variant="primary" icon={<Upload size={13} />} onClick={upload}>Upload</Button>
      </div>
      {busy && <div className="col"><Progress value={pct} indet={!pct} /><span className="tiny dim">{busy}</span></div>}
      <div className="cc-table-scroll"><table className="tbl"><tbody>
        {/* the folder buttons give keyboard access; their clicks bubble to the row/cell handler */}
        {path !== '/' && <tr onClick={() => load('/' + parts.slice(0, -1).join('/'))} style={{ cursor: 'pointer' }}><td><button type="button" className="btn xs ghost" aria-label="Parent folder"><Folder size={13} />..</button></td><td /><td /></tr>}
        {shown.map((e) => (
          <tr key={e.name}>
            <td style={{ cursor: e.type === 'dir' ? 'pointer' : undefined }} onClick={() => e.type === 'dir' && load(join(path, e.name))}>{e.type === 'dir'
              ? <button type="button" className="btn xs ghost" style={{ color: 'var(--text)' }}><Folder size={13} className="accent" />{e.name}</button>
              : <span className="row" style={{ gap: 6, paddingLeft: 8 }}><File size={13} className="dim" />{e.name}</span>}</td>
            <td className="num dim small">{e.type === 'file' ? fmtBytes(e.size) : ''}</td>
            <td className="nowrap" style={{ width: 1 }}>{e.type === 'file' && <Button size="xs" variant="ghost" iconOnly icon={<Download size={12} />} tip="Download" aria-label={`Download ${e.name}`} onClick={() => download(e)} />}<Button size="xs" variant="ghost" iconOnly icon={<Trash2 size={12} />} tip="Delete" aria-label={`Delete ${e.name}`} onClick={() => remove(e)} /></td>
          </tr>
        ))}
        {list && !shown.length && <tr><td colSpan={3} className="dim small">Empty folder</td></tr>}
      </tbody></table></div>
    </div>
  )
}

function LuaScripts() {
  const v = useActiveVehicle()!
  useParamsRev() // SCR_ENABLE may arrive after mount
  const enabled = v.params.get('SCR_ENABLE')
  const restart = () => v.cmd.run(42701, [3]).then(() => toast('ok', 'Scripting restarted')).catch((e) => toast('crit', 'Restart scripting', e.message))
  if (enabled === undefined) return <div className="card">{paramsPending(v.params.state) ? <ParamsStatus /> : <Empty icon={<FileCode2 size={28} />} title="No Lua scripting"><div className="small">This firmware has no Lua scripting support (SCR_ENABLE not found).</div></Empty>}</div>
  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="row wrap"><span className={cls('badge', enabled ? 'ok' : 'warn')}>{enabled ? 'Scripting enabled' : 'Scripting disabled'}</span><Button size="sm" onClick={restart}>Restart scripts</Button><span className="tiny dim">Upload .lua files into APM/scripts, then restart scripting (or reboot).</span></div>
      <FtpBrowser root="/APM/scripts" filter={/\.lua$/i} />
      <ParamSection title="Scripting" params={['SCR_ENABLE', 'SCR_HEAP_SIZE', 'SCR_VM_I_COUNT', 'SCR_DEBUG_OPTS', 'SCR_DIR_DISABLE', 'SCR_USER1', 'SCR_USER2', 'SCR_USER3', 'SCR_USER4']} />
    </div>
  )
}

/** SERIAL_CONTROL passthrough: PX4 NSH shell (device 10) or ArduPilot serial ports. */
function SerialConsole() {
  const v = useActiveVehicle()!
  const [dev, setDev] = useState(v.isPx4 ? 10 : 0)
  const [baud, setBaud] = useState(0)
  const [lines, setLines] = useState('')
  const [input, setInput] = useState('')
  const [active, setActive] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const FLAG = { REPLY: 1, RESPOND: 2, EXCLUSIVE: 4, BLOCKING: 8, MULTI: 16 }
  useEffect(() => {
    if (!active) return
    const off = v.onMsg('SERIAL_CONTROL', (p) => {
      const m = p.msg
      if (!(m.flags & FLAG.REPLY) || m.device !== dev) return
      const bytes = Array.from(m.data as Uint8Array).slice(0, m.count)
      setLines((l) => (l + new TextDecoder().decode(new Uint8Array(bytes))).slice(-20000))
    })
    // poll so the vehicle can return output
    const t = setInterval(() => v.send('SERIAL_CONTROL', { device: dev, flags: FLAG.RESPOND | FLAG.EXCLUSIVE | FLAG.MULTI, timeout: 0, baudrate: baud, count: 0, data: new Uint8Array(70) }), 100)
    return () => { off(); clearInterval(t); v.send('SERIAL_CONTROL', { device: dev, flags: 0, timeout: 0, baudrate: 0, count: 0, data: new Uint8Array(70) }) }
  }, [active, dev, baud, v])
  useEffect(() => { box.current?.scrollTo(0, box.current.scrollHeight) }, [lines])
  const write = (s: string) => {
    const b = new TextEncoder().encode(s)
    for (let i = 0; i < b.length; i += 70) {
      const chunk = b.subarray(i, i + 70), data = new Uint8Array(70); data.set(chunk)
      v.send('SERIAL_CONTROL', { device: dev, flags: FLAG.RESPOND | FLAG.EXCLUSIVE | FLAG.MULTI, timeout: 0, baudrate: baud, count: chunk.length, data })
    }
  }
  return (
    <div className="card col">
      <div className="row wrap">
        <Select value={dev} onChange={(x) => setDev(Number(x))} options={[{ value: 10, label: 'Shell (PX4 NSH / MAVLink shell)' }, { value: 0, label: 'TELEM1' }, { value: 1, label: 'TELEM2' }, { value: 2, label: 'GPS1' }, { value: 3, label: 'GPS2' }, ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => ({ value: 100 + i, label: `SERIAL${i}` }))]} />
        <span className="dim small">baud (0 = keep)</span><NumberInput value={baud} onChange={setBaud} />
        <Toggle on={active} onChange={setActive} label={active ? 'Connected' : 'Connect'} />
        <Button size="sm" onClick={() => setLines('')}>Clear</Button>
      </div>
      <div ref={box} className="code" style={{ height: 340 }}>{lines || (active ? 'Waiting for output… (press Enter)' : 'Not connected')}</div>
      <form className="row" onSubmit={(e) => { e.preventDefault(); write(input + '\n'); setInput('') }}>
        <input className="input mono grow" aria-label="Console input" disabled={!active} value={input} onChange={(e) => setInput(e.target.value)} placeholder={dev === 10 ? 'nsh> command' : 'text to send'} />
        <Button type="submit" disabled={!active}>Send</Button>
      </form>
      <div className="tiny dim">hardware-verified: pending for ArduPilot serial passthrough devices.</div>
    </div>
  )
}

function Dialects() {
  const [loaded, setLoaded] = useState<{ key: string; value: { name: string; messages: number; enums: number } }[]>([])
  useEffect(() => { db.list('dialects').then((l) => setLoaded(l.map((x) => ({ key: x.key, value: x.value.info })))) }, [])
  const load = async () => {
    const f = await openFile([{ name: 'MAVLink XML', extensions: ['xml'] }])
    if (!f) return
    try {
      const xml = new TextDecoder().decode(f.data)
      const d = compileDialect(f.name.replace(/\.xml$/i, ''), xml, { resolveInclude: () => '<mavlink></mavlink>' })
      registry.merge(d)
      const info = { name: d.name, messages: d.messages.length, enums: d.enums.length }
      await db.set('dialects', d.name, { xml, info })
      setLoaded((l) => [...l.filter((x) => x.key !== d.name), { key: d.name, value: info }])
      toast('ok', `Dialect ${d.name} loaded`, `${d.messages.length} messages, ${d.enums.length} enums — available in the inspector and sender now.`)
    } catch (e) { toast('crit', 'Dialect', (e as Error).message) }
  }
  return (
    <div className="card col">
      <div className="small">Built-in: <b>all.xml</b> (common, ardupilotmega, development, uAvionix, icarous, cubepilot, csAirLink, …) compiled from the official MAVLink definitions — {registry.byName.size} messages, {registry.enums.size} enums.</div>
      <div className="row wrap"><Button variant="primary" onClick={load}>Load custom dialect XML…</Button><span className="tiny dim">Custom messages are parsed with the correct CRC_EXTRA and persist across restarts. Includes already in the built-in set are skipped.</span></div>
      {loaded.map((d) => <div key={d.key} className="row small"><b className="grow">{d.value.name}</b><span className="dim">{d.value.messages} messages · {d.value.enums} enums</span><Button size="xs" variant="ghost" iconOnly icon={<Trash2 size={12} />} tip="Remove dialect" aria-label={`Remove dialect ${d.value.name}`} onClick={() => db.delete('dialects', d.key).then(() => { setLoaded(loaded.filter((x) => x.key !== d.key)); toast('info', 'Removed', 'Takes effect after restart') })} /></div>)}
    </div>
  )
}

function CommandLog() {
  const [, tick] = useState(0)
  useEffect(() => bus.on('run', () => tick((x) => x + 1)), [])
  const h = [...bus.history].reverse().slice(0, 300)
  return (
    <div className="card cc-table-scroll" style={{ padding: 0 }}>
      <table className="tbl"><thead><tr><th>Time</th><th>Actor</th><th>Command</th><th>Args</th><th>Result</th><th /></tr></thead>
        <tbody>{h.map((r) => <tr key={r.id}><td className="mono tiny">{new Date(r.time).toLocaleTimeString()}</td><td><span className={cls('badge', r.actor === 'ai' ? 'info' : '')}>{r.actor}</span></td><td className="small">{r.title}</td><td className="mono tiny dim">{JSON.stringify(r.args)?.slice(0, 80)}</td><td className={cls('small', r.ok ? 'ok' : 'crit')}>{r.ok ? 'OK' : r.error}</td>
          <td>{r.undoable && !r.undone && r.ok && <Button size="xs" icon={<Undo2 size={11} />} onClick={() => bus.undo(r.id).then(() => toast('ok', `Undid ${r.title}`)).catch((e) => toast('crit', 'Undo', e.message))}>Undo</Button>}</td></tr>)}
          {!h.length && <tr><td colSpan={6} className="dim small" style={{ padding: 16 }}>No commands yet this session.</td></tr>}</tbody></table>
    </div>
  )
}

export default function AdvancedTab() {
  const v = useActiveVehicle()
  const [sub, setSub] = useState<string>('inspector')
  const needs = ['inspector', 'command', 'ftp', 'lua', 'console'].includes(sub)
  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="cc-tabs"><Tabs value={sub} onChange={setSub} tabs={SUB.map((s) => ({ id: s.id, label: <><s.icon size={13} />{s.label}</> }))} /></div>
      {needs && !v ? <NeedVehicle what="developer tools">{null}</NeedVehicle> : (
        <>
          {sub === 'inspector' && <Inspector />}
          {sub === 'command' && <CommandSender />}
          {sub === 'ftp' && <FtpBrowser />}
          {sub === 'lua' && <LuaScripts />}
          {sub === 'console' && <SerialConsole />}
          {sub === 'dialect' && <Dialects />}
          {sub === 'history' && <CommandLog />}
        </>
      )}
    </div>
  )
}
