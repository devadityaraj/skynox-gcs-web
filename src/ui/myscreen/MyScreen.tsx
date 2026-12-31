import { useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { LayoutDashboard, X, Pencil, Play, Plus, Copy, Trash2, Download, Upload, Search, Grid3x3, Magnet, Sparkles, ChevronDown } from 'lucide-react'
import { useMyScreens, myscreen, type WidgetInst, type WidgetCfg } from './store'
import { CATALOG, CATALOG_MAP, CATEGORIES, WIDGET_PRESETS } from './catalog'
import { SIGNALS, signalList } from './signals'
import { WidgetBody } from './widgets'
import { Button, Select, Toggle, NumberInput, Empty, cls } from '../components/ui'
import { useApp, toast, promptDialog, confirmDialog } from '../state/app'
import { registry } from '../../core/mavlink'
import { bus } from '../state/commands'
import { token } from '../theme/themes'
import './myscreen.css'

const COLS = 24

function Props({ w }: { w: WidgetInst }) {
  const c = CATALOG_MAP.get(w.type)!
  const set = (p: Partial<WidgetCfg>) => myscreen.updateWidget(w.id, (x) => ({ ...x, cfg: { ...x.cfg, ...p } }))
  const signals = useMemo(() => signalList.map((s) => ({ value: s.id, label: `${s.group} · ${s.label}` })), [])
  const binding = w.cfg.expr ? 'expr' : w.cfg.message ? 'mav' : w.cfg.param ? 'param' : 'signal'
  const msgDef = w.cfg.message ? registry.byName.get(w.cfg.message) : undefined
  const bindable = ['value', 'expression', 'mavfield', 'chart', 'histogram', 'fft', 'gauge', 'altimeter', 'asi', 'vario', 'gmeter', 'tacho'].includes(c.kind)
  return (
    <div className="col" style={{ gap: 8 }}>
      <div className="row"><span className="t-card grow">{c.name}</span><span className="t-small" style={{ textAlign: 'right' }}>{c.cat}</span></div>
      <label className="field"><span>Title</span><input className="input sm" value={w.cfg.title ?? ''} placeholder={c.name} onChange={(e) => set({ title: e.target.value })} /></label>
      {bindable && (
        <>
          <label className="field"><span>Data source</span><Select value={binding} onChange={(b) => set(b === 'signal' ? { expr: undefined, message: undefined, field: undefined, param: undefined, signal: w.cfg.signal ?? c.signal } : b === 'expr' ? { expr: w.cfg.expr || 'groundspeed * 3.6', message: undefined, param: undefined } : b === 'mav' ? { message: 'VFR_HUD', field: 'throttle', expr: undefined, param: undefined } : { param: 'BATT_CAPACITY', expr: undefined, message: undefined })} options={[{ value: 'signal', label: 'Telemetry signal' }, { value: 'mav', label: 'Any MAVLink field' }, { value: 'param', label: 'Parameter value' }, { value: 'expr', label: 'Expression' }]} /></label>
          {binding === 'signal' && c.kind !== 'chart' && <label className="field"><span>Signal</span><Select value={w.cfg.signal ?? c.signal ?? ''} onChange={(s) => set({ signal: s })} options={signals} /></label>}
          {c.kind === 'chart' && <label className="field"><span>Signals (up to 4)</span>{[0, 1, 2, 3].map((i) => <Select key={i} value={(w.cfg.signals ?? [w.cfg.signal ?? 'alt_rel'])[i] ?? ''} onChange={(s) => { const arr = [...(w.cfg.signals ?? [w.cfg.signal ?? 'alt_rel'])]; arr[i] = s; set({ signals: arr.filter(Boolean) }) }} options={[{ value: '', label: '—' }, ...signals]} />)}</label>}
          {binding === 'mav' && <><label className="field"><span>Message</span><Select value={w.cfg.message ?? ''} onChange={(m) => set({ message: m, field: registry.byName.get(m)?.fields[0]?.name })} options={[...registry.byName.keys()].sort()} /></label>
            <label className="field"><span>Field</span><Select value={w.cfg.field ?? ''} onChange={(f) => set({ field: f })} options={(msgDef?.fields ?? []).map((f) => ({ value: f.name, label: `${f.name}${f.units ? ` (${f.units})` : ''}` }))} /></label></>}
          {binding === 'param' && <label className="field"><span>Parameter</span><input className="input sm mono" value={w.cfg.param ?? ''} onChange={(e) => set({ param: e.target.value.toUpperCase() })} /></label>}
          {binding === 'expr' && <label className="field"><span>Expression</span><input className="input sm mono" value={w.cfg.expr ?? ''} onChange={(e) => set({ expr: e.target.value })} /><small className="faint">Use signal ids ({[...SIGNALS.keys()].slice(0, 6).join(', ')}…), parameters, MSG.field, + − × ÷ ^, min/max/abs/sqrt/round, a ? b : c</small></label>}
        </>
      )}
      {c.kind === 'xy' && <div className="row">{[0, 1].map((i) => <Select key={i} value={(w.cfg.signals ?? ['roll', 'pitch'])[i]} onChange={(s) => { const a = [...(w.cfg.signals ?? ['roll', 'pitch'])]; a[i] = s; set({ signals: a }) }} options={signals} />)}</div>}
      {c.kind === 'video' && <label className="field"><span>Feed</span><Select value={w.cfg.extra?.feed ?? 0} onChange={(f) => set({ extra: { ...w.cfg.extra, feed: Number(f) } })} options={[0, 1, 2, 3, 4].map((i) => ({ value: i, label: `Feed ${i + 1}` }))} /></label>}
      {c.kind === 'cmdbuttons' && <label className="field"><span>Commands (comma separated ids)</span><input className="input sm mono" defaultValue={(w.cfg.extra?.commands ?? ['vehicle.arm', 'vehicle.takeoff', 'vehicle.rtl', 'vehicle.land']).join(', ')} onBlur={(e) => { const ids = e.target.value.split(',').map((x) => x.trim()).filter((x) => bus.get(x)); set({ extra: { ...w.cfg.extra, commands: ids } }) }} /></label>}
      {['value', 'expression', 'mavfield'].includes(c.kind) && (
        <>
          <div className="row"><label className="field grow"><span>Display</span><Select value={w.cfg.display ?? 'auto'} onChange={(d) => set({ display: d })} options={['auto', 'number', 'dial', 'bar', 'sparkline']} /></label><label className="field"><span>Decimals</span><NumberInput value={w.cfg.decimals ?? 1} min={0} max={6} onCommit={(d) => set({ decimals: d })} /></label></div>
          <div className="row"><label className="field grow"><span>Units</span><Select value={w.cfg.units ?? 'auto'} onChange={(u) => set({ units: u })} options={['auto', 'metric', 'imperial', 'nautical', 'aviation']} /></label><label className="field"><span>Text size</span><NumberInput value={w.cfg.fontScale ?? 1} min={0.4} max={4} step={0.1} onCommit={(f) => set({ fontScale: f })} /></label></div>
        </>
      )}
      {['value', 'expression', 'mavfield', 'gauge', 'altimeter', 'asi', 'vario', 'gmeter', 'tacho'].includes(c.kind) && (
        <>
          <div className="row"><label className="field grow"><span>Min</span><NumberInput value={w.cfg.min ?? NaN} onCommit={(m) => set({ min: m })} /></label><label className="field grow"><span>Max</span><NumberInput value={w.cfg.max ?? NaN} onCommit={(m) => set({ max: m })} /></label></div>
          <div className="row"><label className="field grow"><span>Warn at</span><NumberInput value={w.cfg.warn ?? NaN} onCommit={(m) => set({ warn: m })} /></label><label className="field grow"><span>Critical at</span><NumberInput value={w.cfg.crit ?? NaN} onCommit={(m) => set({ crit: m })} /></label></div>
          <Toggle on={!!w.cfg.below} onChange={(b) => set({ below: b })} label="Alarm when value goes BELOW thresholds" />
        </>
      )}
      <div className="row"><label className="field grow"><span>Refresh (Hz)</span><NumberInput value={w.cfg.refreshHz ?? 15} min={0.5} max={60} onCommit={(r) => set({ refreshHz: r })} /></label><label className="field grow"><span>Stale after (s)</span><NumberInput value={w.cfg.staleSec ?? 5} min={1} max={60} onCommit={(r) => set({ staleSec: r })} /></label></div>
      <label className="field"><span>Accent colour</span><input type="color" value={w.cfg.color ?? token('accent')} onChange={(e) => set({ color: e.target.value })} /></label>
      <div className="row"><Button size="sm" icon={<Copy size={13} />} onClick={() => myscreen.duplicateWidget(w.id)}>Duplicate</Button><Button size="sm" variant="danger" icon={<Trash2 size={13} />} onClick={() => { myscreen.removeWidget(w.id); useMyScreens.setState({ selected: null }) }}>Delete</Button></div>
    </div>
  )
}

function Library({ onAdd }: { onAdd: (type: string) => void }) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(CATEGORIES[0])
  const list = CATALOG.filter((c) => !q || c.name.toLowerCase().includes(q.toLowerCase()) || c.type.includes(q.toLowerCase()))
  return (
    <div className="col" style={{ gap: 6, minHeight: 0 }}>
      <div className="cc-search" style={{ maxWidth: 'none' }}><Search size={14} className="dim" /><input placeholder={`Search ${CATALOG.length} widgets…`} value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div style={{ overflowY: 'auto' }} className="col">
        {CATEGORIES.map((cat) => {
          const items = list.filter((c) => c.cat === cat)
          if (!items.length) return null
          const isOpen = q.length > 0 || open === cat
          return (
            <div key={cat}>
              <button className="cc-nav-item" style={{ width: '100%' }} onClick={() => setOpen(isOpen && !q ? null : cat)}><ChevronDown size={13} style={{ transform: isOpen ? 'none' : 'rotate(-90deg)', transition: 'transform .2s' }} /><span className="grow small">{cat}</span><span className="tiny faint">{items.length}</span></button>
              {isOpen && <div className="col" style={{ gap: 2, paddingLeft: 8 }}>{items.map((c) => <div key={c.type} className="ms-lib-item" draggable onDragStart={(e) => { e.dataTransfer.setData('text/x-skynox-widget', c.type); e.dataTransfer.effectAllowed = 'copy' }} onDoubleClick={() => onAdd(c.type)} title="Drag onto the screen or double-click"><span className="small grow">{c.name}</span><button className="btn xs ghost icon" aria-label={`Add ${c.name}`} onClick={() => onAdd(c.type)}><Plus size={11} /></button></div>)}</div>}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function Tile({ w, cell, edit, selected }: { w: WidgetInst; cell: number; edit: boolean; selected: boolean }) {
  const c = CATALOG_MAP.get(w.type)
  const drag = useRef<{ mode: 'move' | 'resize'; sx: number; sy: number; x: number; y: number; w: number; h: number } | null>(null)
  const [live, setLive] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  const snap = myscreen.active()?.snap ?? true
  const down = (e: React.PointerEvent, mode: 'move' | 'resize') => {
    if (!edit) return
    e.stopPropagation(); e.preventDefault()
    useMyScreens.setState({ selected: w.id })
    drag.current = { mode, sx: e.clientX, sy: e.clientY, x: w.x, y: w.y, w: w.w, h: w.h }
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
  }
  const move = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    const dx = (e.clientX - d.sx) / cell, dy = (e.clientY - d.sy) / cell
    const r = (n: number) => (snap ? Math.round(n) : Math.round(n * 4) / 4)
    if (d.mode === 'move') setLive({ x: Math.max(0, Math.min(COLS - d.w, r(d.x + dx))), y: Math.max(0, r(d.y + dy)), w: d.w, h: d.h })
    else setLive({ x: d.x, y: d.y, w: Math.max(2, Math.min(COLS - d.x, r(d.w + dx))), h: Math.max(1, r(d.h + dy)) })
  }
  const up = () => { if (drag.current && live) myscreen.updateWidget(w.id, live); drag.current = null; setLive(null) }
  const g = live ?? w
  return (
    <div className={cls('ms-tile glass', edit && 'edit', selected && 'sel')} style={{ left: g.x * cell, top: g.y * cell, width: g.w * cell - 6, height: g.h * cell - 6 }}
      tabIndex={edit ? 0 : undefined} role={edit ? 'button' : undefined} aria-pressed={edit ? selected : undefined} aria-label={edit ? `${w.cfg.title || c?.name} widget` : undefined} onFocus={() => edit && !selected && useMyScreens.setState({ selected: w.id })}
      onPointerDown={(e) => edit && down(e, 'move')} onPointerMove={move} onPointerUp={up}>
      <div className="ms-title">{w.cfg.title || c?.name}</div>
      <div className="ms-content" style={{ pointerEvents: edit ? 'none' : 'auto' }}><WidgetBody w={w} edit={edit} /></div>
      {edit && <div className="ms-resize" onPointerDown={(e) => down(e, 'resize')} />}
    </div>
  )
}

export function MyScreenView({ edit }: { edit: boolean }) {
  const { screens, activeId, selected } = useMyScreens()
  const sc = screens.find((s) => s.id === activeId) ?? screens[0]
  const canvas = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(1200)
  useEffect(() => { if (!canvas.current) return; const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width)); ro.observe(canvas.current); return () => ro.disconnect() }, [edit])
  const cell = Math.max(24, Math.floor(width / COLS))
  const close = () => useApp.setState((s) => ({ panels: { ...s.panels, myScreen: false, myScreenEdit: false } }))
  const setEdit = (on: boolean) => useApp.setState((s) => ({ panels: { ...s.panels, myScreen: !on, myScreenEdit: on } }))
  useEffect(() => {
    if (!edit) return
    const k = (e: KeyboardEvent) => {
      const sel = useMyScreens.getState().selected
      if (!sel || (e.target as HTMLElement).closest('input,textarea,select')) return
      const w = myscreen.active()?.widgets.find((x) => x.id === sel)
      if (!w) return
      if (e.key === 'Delete' || e.key === 'Backspace') { myscreen.removeWidget(sel); useMyScreens.setState({ selected: null }) }
      if (e.key === 'd' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); myscreen.duplicateWidget(sel) }
      const nudge: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
      if (nudge[e.key]) { e.preventDefault(); myscreen.updateWidget(sel, { x: Math.max(0, w.x + nudge[e.key][0]), y: Math.max(0, w.y + nudge[e.key][1]) }) }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [edit])
  const add = (type: string, at?: { x: number; y: number }) => { const w = myscreen.addWidget(type, at); useMyScreens.setState({ selected: w.id }) }
  const drop = (e: React.DragEvent) => {
    const type = e.dataTransfer.getData('text/x-skynox-widget')
    if (!type) return
    e.preventDefault()
    const r = canvas.current!.getBoundingClientRect()
    add(type, { x: Math.max(0, Math.min(COLS - (CATALOG_MAP.get(type)?.w ?? 3), Math.floor((e.clientX - r.left) / cell))), y: Math.max(0, Math.floor((e.clientY - r.top + canvas.current!.scrollTop) / cell)) })
  }
  const selW = sc?.widgets.find((w) => w.id === selected)
  const rows = Math.max(12, ...(sc?.widgets.map((w) => w.y + w.h) ?? [0])) + (edit ? 4 : 0)
  return (
    <motion.div className="ms-root" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <div className="ms-bar glass">
        <LayoutDashboard size={16} color="var(--accent)" />
        <div className="tabs ms-tabs" role="tablist" aria-label="Screens">{screens.map((s) => <button key={s.id} role="tab" aria-selected={s.id === sc?.id} className={cls(s.id === sc?.id && 'on')} title={edit ? 'Double-click to rename' : undefined} onClick={() => myscreen.setActive(s.id)} onDoubleClick={async () => { if (!edit) return; const r = await promptDialog({ title: 'Rename screen', fields: [{ key: 'n', label: 'Name', type: 'text', value: s.name }] }); if (r?.n) myscreen.rename(s.id, r.n) }}>{s.name}</button>)}
          <button title="New screen" aria-label="New screen" onClick={async () => { const r = await promptDialog({ title: 'New screen', fields: [{ key: 'n', label: 'Name', type: 'text', value: `Screen ${screens.length + 1}` }] }); if (r?.n) { myscreen.create(r.n); setEdit(true) } }}><Plus size={13} /></button></div>
        <div className="grow" />
        <Select value="" onChange={(p) => p && (myscreen.applyPreset(p, true), toast('ok', `Preset "${WIDGET_PRESETS[p].name}" created`))} options={[{ value: '', label: 'Presets…' }, ...Object.entries(WIDGET_PRESETS).map(([k, p]) => ({ value: k, label: p.name }))]} />
        {edit && sc && <>
          <Toggle on={sc.snap} onChange={(x) => myscreen.update(sc.id, (s) => ({ ...s, snap: x }))} label={<span className="row tiny"><Magnet size={12} />Snap</span>} />
          <Button size="sm" iconOnly icon={<Copy size={13} />} tip="Duplicate screen" onClick={() => myscreen.duplicate(sc.id)} />
          <Button size="sm" iconOnly icon={<Download size={13} />} tip="Export .skynoxscreen" onClick={() => myscreen.exportScreen(sc.id)} />
          <Button size="sm" iconOnly icon={<Upload size={13} />} tip="Import .skynoxscreen" onClick={() => myscreen.importScreen().catch((e) => toast('crit', 'Import', e.message))} />
          <Button size="sm" iconOnly variant="ghost" icon={<Trash2 size={13} />} tip="Delete screen" onClick={async () => { if (await confirmDialog({ title: `Delete "${sc.name}"?`, message: 'The screen and its widgets are removed.', risk: 'normal', actor: 'user' })) myscreen.remove(sc.id) }} />
        </>}
        {!edit && !sc && <Button size="sm" onClick={() => { myscreen.create('My Screen'); setEdit(true) }}>Create screen</Button>}
        <Button size="sm" variant={edit ? 'primary' : undefined} icon={edit ? <Play size={13} /> : <Pencil size={13} />} onClick={() => setEdit(!edit)}>{edit ? 'Run' : 'Edit'}</Button>
        <Button size="sm" iconOnly variant="ghost" icon={<X size={15} />} aria-label="Close My Screen" tip="Close" tipPos="left" onClick={close} />
      </div>
      <div className="ms-main">
        {edit && <aside className="ms-side glass" aria-label="Widget library"><Library onAdd={(t) => add(t)} /></aside>}
        <div ref={canvas} className={cls('ms-canvas', edit && 'edit')} style={{ ['--cell' as any]: `${cell}px` }} onDragOver={(e) => { if (edit) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' } }} onDrop={drop} onPointerDown={() => edit && useMyScreens.setState({ selected: null })}>
          <div style={{ position: 'relative', height: rows * cell, minHeight: '100%' }}>
            {sc?.widgets.map((w) => <Tile key={w.id} w={w} cell={cell} edit={edit} selected={selected === w.id} />)}
            {(!sc || !sc.widgets.length) && (
              <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>
                <Empty icon={<Grid3x3 size={34} />} title={sc ? 'This screen is empty' : 'No screens yet'}
                  action={<div className="row wrap center">{Object.entries(WIDGET_PRESETS).slice(0, 3).map(([k, p]) => <Button key={k} size="sm" icon={<Sparkles size={12} />} onClick={() => myscreen.applyPreset(k, !sc)}>{p.name}</Button>)}</div>}>
                  <div className="t-small">{edit ? 'Drag widgets from the library on the left, or start from a preset.' : 'Press Edit to add widgets, pick a preset, or ask Skynox AI ("add a battery widget").'}</div>
                </Empty>
              </div>
            )}
          </div>
        </div>
        {edit && <aside className="ms-side right glass" aria-label="Widget properties">{selW ? <Props w={selW} /> : <div className="t-small">Select a widget (click it, or Tab to it) to edit its data source, units, thresholds and look. Delete/Ctrl+D/arrow keys work on the selection.</div>}</aside>}
      </div>
    </motion.div>
  )
}

export default function MyScreenPanel() { return <MyScreenView edit={false} /> }
