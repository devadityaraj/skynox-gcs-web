import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, Star, RefreshCw, Save, FolderOpen, GitCompare, Undo2, Redo2, RotateCcw, Copy, History, Sparkles, Upload, X } from 'lucide-react'
import { useActiveVehicle, useV } from '../../hooks/useVehicle'
import { Button, Empty, Modal, Progress, Select, Skeleton, Tabs, Toggle, cls } from '../../components/ui'
import { NeedVehicle, ParamEditor, useMeta, useParamsRev } from '../paramUi'
import { bus } from '../../state/commands'
import { gcs, toast, confirmDialog, useApp } from '../../state/app'
import { db, saveAs, openFile } from '../../platform/bridge'
import { exportParamFile, parseParamFile, diffParams, type ParamDiff } from '../../../core/vehicle/params'
import { validate } from '../../services/paramMeta'

type View = 'all' | 'modified' | 'favorites' | 'recent' | 'pending'
let copyTarget: NonNullable<typeof gcs.active> | null = null

export default function ParametersTab() {
  const v = useActiveVehicle()
  const meta = useMeta()
  const rev = useParamsRev()
  const highlight = useApp((s) => s.ccHighlight)
  const state = useV((_s, x) => ({ st: x.params.state, pct: x.params.progress, count: x.params.count }), { hz: 4 })
  const [q, setQ] = useState(highlight ?? '')
  const [group, setGroup] = useState('ALL')
  const [view, setView] = useState<View>('all')
  const [pending, setPending] = useState<Record<string, number>>({})
  const [favs, setFavs] = useState<string[]>([])
  const [recent, setRecent] = useState<string[]>([])
  const [undo, setUndo] = useState<{ name: string; old: number; nv: number }[]>([])
  const [redo, setRedo] = useState<{ name: string; old: number; nv: number }[]>([])
  const [diff, setDiff] = useState<{ title: string; rows: ParamDiff[]; labelA: string; labelB: string; apply?: Record<string, number> } | null>(null)
  const [snapshots, setSnapshots] = useState(false)
  const [writing, setWriting] = useState<{ done: number; total: number } | null>(null)
  const [advanced, setAdvanced] = useState(true)
  const listRef = useRef<HTMLDivElement>(null)
  useEffect(() => { db.get<string[]>('params', 'favorites').then((f) => setFavs(f ?? [])); db.get<string[]>('params', 'recent').then((r) => setRecent(r ?? [])) }, [])
  useEffect(() => { if (highlight) setQ(highlight) }, [highlight])

  const all = useMemo(() => v?.params.list ?? [], [v, rev])
  const groups = useMemo(() => ['ALL', ...[...new Set(all.map((p) => p.name.split('_')[0]))].sort()], [all])
  const rows = useMemo(() => {
    const s = q.trim().toUpperCase()
    const sl = q.trim().toLowerCase()
    return all.filter((p) => {
      if (group !== 'ALL' && !p.name.startsWith(group + '_') && p.name !== group) return false
      if (view === 'modified' && v?.params.initial.get(p.name) === p.value) return false
      if (view === 'favorites' && !favs.includes(p.name)) return false
      if (view === 'recent' && !recent.includes(p.name)) return false
      if (view === 'pending' && pending[p.name] === undefined) return false
      if (!advanced && meta.get(p.name)?.User === 'Advanced') return false
      if (!s) return true
      const m = meta.get(p.name)
      return p.name.includes(s) || (m?.DisplayName ?? '').toLowerCase().includes(sl) || (m?.Description ?? '').toLowerCase().includes(sl)
    })
  }, [all, q, group, view, favs, recent, pending, meta, advanced])

  const VISIBLE = 300
  const [limit, setLimit] = useState(VISIBLE)
  useEffect(() => setLimit(VISIBLE), [q, group, view])

  const nPending = Object.keys(pending).length
  const stage = (name: string, value: number) => setPending((p) => { const cur = v?.params.get(name); const n = { ...p }; if (cur === value) delete n[name]; else n[name] = value; return n })
  const writeChanged = async (values = pending) => {
    if (!v) return
    const entries = Object.entries(values)
    const errs = entries.map(([k, val]) => [k, validate(meta.get(k), val)]).filter(([, e]) => e)
    if (errs.length && !(await confirmDialog({ title: 'Values outside documented range', message: errs.map(([k, e]) => `${k}: ${e}`).join('\n') + '\n\nWrite anyway?', risk: 'risky', actor: 'user' }))) return
    if (!(await confirmDialog({ title: `Write ${entries.length} parameter(s)?`, message: entries.slice(0, 30).map(([k, val]) => `${k}: ${v.params.get(k)} → ${val}`).join('\n') + (entries.length > 30 ? `\n… and ${entries.length - 30} more` : ''), risk: 'risky', actor: 'user', confirmLabel: 'Write to vehicle' }))) return
    setWriting({ done: 0, total: entries.length })
    const old = Object.fromEntries(entries.map(([k]) => [k, v.params.get(k)!]))
    const failed = await v.params.setMany(values, (done, total) => setWriting({ done, total }))
    setWriting(null)
    const ok = entries.filter(([k]) => !failed.some((f) => f.name === k))
    setUndo((u) => [...u, ...ok.map(([k, nv]) => ({ name: k, old: old[k], nv }))].slice(-200))
    setRedo([])
    const rec = [...new Set([...ok.map(([k]) => k), ...recent])].slice(0, 100)
    setRecent(rec); db.set('params', 'recent', rec)
    setPending((p) => { const n = { ...p }; ok.forEach(([k]) => delete n[k]); return n })
    if (failed.length) toast('crit', `${failed.length} parameter(s) failed`, failed.map((f) => `${f.name}: ${f.error}`).join('\n'))
    else toast('ok', `${ok.length} parameter(s) written`)
    const reboot = ok.filter(([k]) => meta.get(k)?.RebootRequired === 'True')
    if (reboot.length) toast('warn', 'Reboot required', `${reboot.map(([k]) => k).join(', ')} take effect after a reboot.`)
  }
  const doUndo = async () => { const last = undo[undo.length - 1]; if (!last || !v) return; await v.params.set(last.name, last.old).then(() => { setUndo(undo.slice(0, -1)); setRedo([...redo, last]); toast('info', `Undo ${last.name} → ${last.old}`) }).catch((e) => toast('crit', 'Undo failed', e.message)) }
  const doRedo = async () => { const last = redo[redo.length - 1]; if (!last || !v) return; await v.params.set(last.name, last.nv).then(() => { setRedo(redo.slice(0, -1)); setUndo([...undo, last]) }).catch((e) => toast('crit', 'Redo failed', e.message)) }
  const toggleFav = (n: string) => { const f = favs.includes(n) ? favs.filter((x) => x !== n) : [...favs, n]; setFavs(f); db.set('params', 'favorites', f) }
  const current = () => Object.fromEntries((v?.params.list ?? []).map((p) => [p.name, p.value]))

  const saveFile = async (fmt: 'param' | 'json') => {
    if (!v) return
    const name = `${v.vclass}-${v.state.version?.versionString ?? ''}-${new Date().toISOString().slice(0, 10)}.${fmt === 'json' ? 'json' : 'param'}`
    const p = await saveAs(name, exportParamFile(v.params.list, fmt, `Skynox GCS parameter file\n${v.state.firmware} ${v.vclass} ${v.state.version?.versionString ?? ''}\n${new Date().toISOString()}`), [{ name: 'Parameters', extensions: [fmt === 'json' ? 'json' : 'param', 'parm'] }])
    if (p) toast('ok', 'Parameters saved', p)
  }
  const loadFile = async (mode: 'compare' | 'load') => {
    const f = await openFile([{ name: 'Parameters', extensions: ['param', 'parm', 'params', 'txt', 'json'] }])
    if (!f) return
    const file = parseParamFile(new TextDecoder().decode(f.data))
    const rows2 = diffParams(current(), file).filter((d) => d.b !== undefined)
    if (mode === 'compare') setDiff({ title: `Vehicle vs ${f.name}`, rows: diffParams(current(), file), labelA: 'Vehicle', labelB: f.name })
    else setDiff({ title: `Load ${f.name}`, rows: rows2, labelA: 'Vehicle', labelB: 'File', apply: Object.fromEntries(rows2.filter((d) => d.a !== undefined).map((d) => [d.name, d.b!])) })
  }
  const compareDefaults = () => {
    const defs: Record<string, number> = {}
    // defaults: from the first value seen this session isn't a default; use the metadata (ArduPilot does not publish defaults) or a reset snapshot
    db.list<any>('paramDefaults').then((rows2) => {
      const key = `${v?.state.firmware}:${v?.vclass}:${v?.state.version?.versionString}`
      const d = rows2.find((r) => r.key === key)?.value
      if (!d) { toast('info', 'No defaults captured yet', 'Defaults are read from the vehicle via MAVFTP (@PARAM/param.pck?withdefaults=1). Click "Fetch defaults" first.'); return }
      Object.assign(defs, d)
      setDiff({ title: 'Vehicle vs firmware defaults', rows: diffParams(current(), defs).filter((x) => x.a !== undefined && x.b !== undefined), labelA: 'Vehicle', labelB: 'Default' })
    })
  }
  const fetchDefaults = async () => {
    if (!v) return
    try {
      const data = await v.ftp.read("@PARAM/param.pck?withdefaults=1")
      const { parseParamPck } = await import('../../../core/formats/parampck')
      const parsed = parseParamPck(data)
      const defaults = Object.fromEntries(parsed.filter((p) => p.default !== undefined).map((p) => [p.name, p.default!]))
      await db.set('paramDefaults', `${v.state.firmware}:${v.vclass}:${v.state.version?.versionString}`, defaults)
      toast('ok', 'Defaults fetched', `${Object.keys(defaults).length} defaults via MAVFTP`)
      compareDefaults()
    } catch (e) { toast('crit', 'Could not fetch defaults', `${(e as Error).message} (needs ArduPilot 4.1+ with MAVFTP)`) }
  }
  const copyToVehicle = async () => {
    const others = [...gcs.vehicles.values()].filter((x) => x !== v)
    if (!others.length) { toast('info', 'Only one vehicle connected', 'Connect another vehicle to copy parameters between them.'); return }
    const target = others[0]
    const src = current()
    const rows2 = diffParams(Object.fromEntries(target.params.list.map((p) => [p.name, p.value])), src).filter((d) => d.a !== undefined && d.b !== undefined && !/^(SYSID|MAV_SYSID|STAT_|INS_ACC|INS_GYR|COMPASS_OFS|COMPASS_DIA|COMPASS_ODI|COMPASS_DEV|INS_.*ID|BARO.*ID)/.test(d.name))
    setDiff({ title: `Copy to vehicle #${target.sysid} (calibration & IDs excluded)`, rows: rows2, labelA: `#${target.sysid}`, labelB: `#${v?.sysid}`, apply: Object.fromEntries(rows2.map((d) => [d.name, d.b!])) })
    copyTarget = target
  }

  return (
    <NeedVehicle what="the parameter editor">
      {v && (
        <div className="col" style={{ gap: 10 }}>
          <div className="row wrap">
            <div className="cc-search" style={{ maxWidth: 380 }}><Search size={14} className="dim" /><input aria-label="Search parameters" placeholder="Search name or description…" value={q} onChange={(e) => setQ(e.target.value)} />{q && <button className="btn xs ghost" aria-label="Clear search" onClick={() => setQ('')}><X size={12} /></button>}</div>
            <div style={{ width: 160 }}><Select value={group} onChange={setGroup} options={groups.map((g) => ({ value: g, label: g === 'ALL' ? 'All groups' : g }))} /></div>
            <div className="cc-tabs"><Tabs value={view} onChange={setView} tabs={(['all', 'modified', 'favorites', 'recent', 'pending'] as View[]).map((x) => ({ id: x, label: `${x[0].toUpperCase()}${x.slice(1)}${x === 'pending' && nPending ? ` (${nPending})` : ''}` }))} /></div>
            <Toggle on={advanced} onChange={setAdvanced} label="Advanced" />
            <div className="grow" />
            <span className="dim small">{rows.length} / {state?.count ?? 0}</span>
          </div>
          <div className="row wrap" style={{ gap: 6 }}>
            <Button size="sm" variant="primary" icon={<Upload size={13} />} disabled={!nPending} onClick={() => writeChanged()}>Write changed ({nPending})</Button>
            <Button size="sm" icon={<RotateCcw size={13} />} disabled={!nPending} onClick={() => setPending({})}>Discard</Button>
            <Button size="sm" icon={<Undo2 size={13} />} disabled={!undo.length} onClick={doUndo} tip="Undo last write">Undo</Button>
            <Button size="sm" icon={<Redo2 size={13} />} disabled={!redo.length} onClick={doRedo}>Redo</Button>
            <Button size="sm" icon={<RefreshCw size={13} />} onClick={() => v.params.fetchAll().then(() => toast('ok', 'Parameters refreshed'))}>Refresh</Button>
            <Button size="sm" icon={<Save size={13} />} onClick={() => saveFile('param')}>Save .param</Button>
            <Button size="sm" icon={<Save size={13} />} onClick={() => saveFile('json')}>Save JSON</Button>
            <Button size="sm" icon={<FolderOpen size={13} />} onClick={() => loadFile('load')}>Load file…</Button>
            <Button size="sm" icon={<GitCompare size={13} />} onClick={() => loadFile('compare')}>Compare file…</Button>
            <Button size="sm" icon={<GitCompare size={13} />} onClick={fetchDefaults}>Compare to defaults</Button>
            <Button size="sm" icon={<Copy size={13} />} onClick={copyToVehicle}>Copy to other vehicle</Button>
            <Button size="sm" icon={<History size={13} />} onClick={() => setSnapshots(true)}>Snapshots</Button>
            <Button size="sm" variant="danger" icon={<RotateCcw size={13} />} onClick={() => bus.run('params.resetDefaults').then(() => toast('warn', 'Parameters reset', 'Reboot the vehicle to apply defaults.')).catch((e) => !/cancelled/.test(e.message) && toast('crit', 'Reset failed', e.message))}>Reset to defaults</Button>
          </div>
          {state?.st === 'loading' && <div className="col"><Progress value={(state.pct ?? 0) * 100} /><span className="small dim">Downloading parameters… {Math.round((state.pct ?? 0) * 100)}%</span></div>}
          {writing && <div className="col"><Progress value={(100 * writing.done) / writing.total} /><span className="small dim">Writing {writing.done}/{writing.total}</span></div>}
          <div className="card param-scroll" style={{ padding: 0 }} ref={listRef}>
            <table className="tbl param-tbl">
              <thead><tr><th style={{ width: '4%' }} aria-label="Favourite" /><th style={{ width: '21%' }}>Name</th><th style={{ width: '26%' }}>Value</th><th style={{ width: '7%' }}>Units</th><th style={{ width: '11%' }}>Range</th><th>Description</th></tr></thead>
              <tbody>
                {rows.slice(0, limit).map((p) => {
                  const m = meta.get(p.name)
                  const val = pending[p.name] ?? p.value
                  const modified = v.params.initial.get(p.name) !== p.value
                  return (
                    <tr key={p.name} data-param={p.name} className={cls(pending[p.name] !== undefined && 'sel', modified && 'mod')}>
                      <td><button className="btn xs ghost" aria-label={`Favourite ${p.name}`} aria-pressed={favs.includes(p.name)} onClick={() => toggleFav(p.name)}><Star size={12} fill={favs.includes(p.name) ? 'var(--warn)' : 'none'} color={favs.includes(p.name) ? 'var(--warn)' : 'currentColor'} /></button></td>
                      <td className="mono small">{p.name}{m?.RebootRequired === 'True' && <span className="badge warn" style={{ marginLeft: 4 }}>reboot</span>}</td>
                      <td><ParamEditor name={p.name} meta={m} value={val} onChange={(nv) => stage(p.name, nv)} compact /></td>
                      <td className="dim small">{m?.Units ?? ''}</td>
                      <td className="dim small mono">{m?.Range ? `${m.Range.low} … ${m.Range.high}` : ''}</td>
                      <td className="small"><span className="bold">{m?.DisplayName}</span> <span className="dim">{(m?.Description ?? '').slice(0, 180)}</span>
                        <button className="btn xs ghost" data-tip="Explain with Skynox AI" aria-label={`Explain ${p.name} with Skynox AI`} onClick={() => { useApp.getState().open('ai'); import('../../ai/assistant').then((a) => a.ask(`Explain parameter ${p.name}`)) }}><Sparkles size={11} /></button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {!rows.length && (state?.st === 'loading' ? <div className="col" style={{ gap: 6, padding: 12 }} aria-busy="true"><Skeleton h={28} /><Skeleton h={28} /><Skeleton h={28} /></div>
              : <Empty icon={<Search size={24} />} title={all.length ? 'No parameters match' : 'No parameters received'}>{all.length ? <div className="small">Clear the search or pick another group or view.</div> : <Button size="sm" icon={<RefreshCw size={13} />} onClick={() => v.params.fetchAll().then(() => toast('ok', 'Parameters refreshed')).catch((e) => toast('crit', 'Parameter download failed', e.message))}>Download parameters</Button>}</Empty>)}
            {rows.length > limit && <div className="row center" style={{ padding: 10 }}><Button size="sm" onClick={() => setLimit(limit + 500)}>Show more ({rows.length - limit} remaining)</Button></div>}
          </div>
          {diff && (
            <Modal title={diff.title} onClose={() => { copyTarget = null; setDiff(null) }} width={900} footer={<><Button onClick={() => { copyTarget = null; setDiff(null) }}>Close</Button>{diff.apply && <Button variant="primary" disabled={!Object.keys(diff.apply).length} onClick={async () => {
              const target = copyTarget
              if (target) { const failed = await target.params.setMany(diff.apply!); toast(failed.length ? 'warn' : 'ok', `Copied to #${target.sysid}`, failed.length ? `${failed.length} failed` : `${Object.keys(diff.apply!).length} parameters`); copyTarget = null; setDiff(null); return }
              setPending({ ...pending, ...diff.apply }); setDiff(null); setView('pending'); toast('info', `${Object.keys(diff.apply!).length} changes staged`, 'Review and press "Write changed".')
            }}>{copyTarget ? 'Write to vehicle' : 'Stage changes'}</Button>}</>}>
              <div className="small dim" style={{ marginBottom: 6 }}>{diff.rows.length} difference(s)</div>
              <table className="tbl"><thead><tr><th>Parameter</th><th>{diff.labelA}</th><th>{diff.labelB}</th></tr></thead>
                <tbody>{diff.rows.slice(0, 2000).map((d) => <tr key={d.name}><td className="mono small">{d.name}</td><td className={cls('mono small', d.a === undefined && 'faint')}>{d.a ?? '—'}</td><td className={cls('mono small', d.b === undefined ? 'faint' : 'warn')}>{d.b ?? '—'}</td></tr>)}</tbody></table>
            </Modal>
          )}
          {snapshots && <SnapshotDialog onClose={() => setSnapshots(false)} onCompare={(name, params) => { setSnapshots(false); setDiff({ title: `Vehicle vs snapshot ${name}`, rows: diffParams(current(), params), labelA: 'Vehicle', labelB: 'Snapshot', apply: Object.fromEntries(diffParams(current(), params).filter((d) => d.a !== undefined && d.b !== undefined).map((d) => [d.name, d.b!])) }) }} />}
        </div>
      )}
    </NeedVehicle>
  )
}

function SnapshotDialog({ onClose, onCompare }: { onClose: () => void; onCompare: (name: string, p: Record<string, number>) => void }) {
  const [list, setList] = useState<{ key: string; value: any }[]>([])
  useEffect(() => { db.list('paramSnapshots').then((l) => setList(l.sort((a, b) => b.value.time - a.value.time))) }, [])
  return (
    <Modal title="Automatic parameter snapshots" onClose={onClose} width={700}>
      <div className="small dim" style={{ marginBottom: 8 }}>A snapshot is saved automatically every time a vehicle connects. Compare or restore any of them.</div>
      {!list.length && <div className="dim">No snapshots yet.</div>}
      {list.slice(0, 50).map((s) => (
        <div key={s.key} className="row" style={{ padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
          <span className="grow">{new Date(s.value.time).toLocaleString()} · {s.value.vehicle} · {s.value.firmware ?? ''} <span className="dim">({Object.keys(s.value.params).length} params)</span></span>
          <Button size="sm" onClick={() => onCompare(new Date(s.value.time).toLocaleString(), s.value.params)}>Compare / restore</Button>
          <Button size="sm" onClick={() => saveAs(`snapshot-${s.value.time}.param`, Object.entries(s.value.params).map(([k, v]) => `${k},${v}`).join('\n'))}>Export</Button>
        </div>
      ))}
    </Modal>
  )
}
