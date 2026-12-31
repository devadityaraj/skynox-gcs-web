import { useEffect, useMemo, useState } from 'react'
import { Upload, Download, Trash2, Undo2, Redo2, ArrowUp, ArrowDown, Copy, Scissors, ClipboardPaste, FlipHorizontal, Repeat, MapPin, Grid3x3, Waypoints, Building2, PlaneLanding, FolderOpen, Mountain, BookTemplate, Plus, Crosshair, Home } from 'lucide-react'
import { usePlan, plan, planStats, uploadPlan, downloadPlan, saveTemplate, listTemplates } from '../../mission/planStore'
import { legStats, type Leg } from '../../mission/planGeometry'
import { CMD, makeItem, PLANNER_COMMANDS, commandName, commandParams, hasPosition, flightPath, type PlanItem } from '../../../core/missionPlan'
import { polygonSurvey, corridorSurvey, structureScan, CAMERAS, altitudeForGsd, type SurveyOptions, type SurveyResult } from '../../../core/survey'
import { exportPlan, importPlan, formatExt, type MissionFormat } from '../../../core/formats/mission'
import { Button, Modal, NumberInput, Select, Section, Toggle, Progress, Kv, Empty, ErrorState, clickOnKey, cls } from '../../components/ui'
import { useActiveVehicle, useV } from '../../hooks/useVehicle'
import { toast, confirmDialog, promptDialog } from '../../state/app'
import { useSettings } from '../../state/settings'
import { saveAs, openFile } from '../../platform/bridge'
import { fmt, fmtDuration } from '../../../core/units'
import { profile } from '../../services/terrain'
import { registry } from '../../../core/mavlink'
import { bearing, destination, distance, type LatLon } from '../../../core/util/geo'
import PlanMap, { type PlanTool, type PlanMapHit, type PlanMapMenuItem } from '../../map/PlanMap'
import type { OverlayKind } from '../../map/engine/overlays'
import type { EditableLayer } from '../../map/engine/editing'

const FRAMES = [{ value: 3, label: 'Relative' }, { value: 0, label: 'Absolute (AMSL)' }, { value: 10, label: 'Terrain' }]

function useUnits() { return useSettings((s) => s.units) }

function ItemEditor({ it, leg }: { it: PlanItem; leg?: Leg }) {
  const units = useUnits()
  const params = useMemo(() => commandParams(it.command), [it.command])
  const pos = hasPosition(it.command)
  const set = (p: Partial<PlanItem>) => plan.update(it.id, p)
  const enumOpts = (name?: string) => (name ? (registry.enums.get(name)?.entries ?? []).map((e) => ({ value: e.value, label: e.name })) : null)
  return (
    <div className="card col" style={{ gap: 6 }}>
      <div className="row"><b className="grow">#{usePlan.getState().items.indexOf(it) + 1} {commandName(it.command)}</b><span className="tiny dim mono">MAV_CMD {it.command}</span></div>
      {leg && <div className="row wrap small" style={{ gap: 16 }}><Kv k="Leg" v={fmt(leg.dist, 'distance', units)} /><Kv k="Bearing" v={Number.isFinite(leg.bearing) ? `${leg.bearing.toFixed(0)}°` : '–'} /><Kv k="Climb" v={fmt(leg.climb, 'altitude', units)} /><Kv k="Leg time" v={fmtDuration(leg.time)} /></div>}
      <div className="small dim">{registry.command(it.command)?.desc?.slice(0, 220)}</div>
      <div className="row wrap" style={{ gap: 10 }}>
        <Select value={it.command} onChange={(c) => set({ command: Number(c), frame: hasPosition(Number(c)) ? it.frame === 2 ? 3 : it.frame : 2 })} options={PLANNER_COMMANDS.map((c) => ({ value: c, label: commandName(c) }))} />
        {(pos || it.command === CMD.TAKEOFF) && <><span className="dim small">Alt</span><NumberInput value={it.z} onCommit={(z) => set({ z })} unit={units === 'metric' ? 'm' : 'm*'} /></>}
        {pos && <Select value={it.frame} onChange={(f) => set({ frame: Number(f) })} options={FRAMES} />}
      </div>
      {pos && <div className="row wrap"><span className="dim small">Lat</span><NumberInput value={it.x} onCommit={(x) => set({ x })} /><span className="dim small">Lon</span><NumberInput value={it.y} onCommit={(y) => set({ y })} /></div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 8 }}>
        {params.filter((p) => p.index <= 4 || !pos).map((p) => {
          const key = (p.index <= 4 ? `param${p.index}` : p.index === 5 ? 'x' : p.index === 6 ? 'y' : 'z') as keyof PlanItem
          const opts = enumOpts(p.enum)
          const val = it[key] as number
          // NaN = "unchanged" (MAVLink: the vehicle keeps its current value); only param1-4 are floats that can carry it
          const unset = Number.isNaN(val), clearable = p.index <= 4
          return (
            <label key={p.index} className="field" data-tip={p.desc?.slice(0, 300)}>
              <span>{p.label}{p.units ? ` (${p.units})` : ''}</span>
              {opts?.length ? <Select value={val} onChange={(x) => set({ [key]: Number(x) } as any)} options={[...(unset || clearable ? [{ value: NaN, label: '— unchanged —' }] : []), ...(!unset && !opts.some((o) => o.value === val) ? [{ value: val, label: `${val} (unknown)` }] : []), ...opts]} />
                : <div className="row" style={{ gap: 4 }}><NumberInput value={val} onCommit={(x) => set({ [key]: x } as any)} />{clearable && !unset && <Button size="xs" variant="ghost" tip="Leave unchanged: the vehicle keeps its current value" onClick={() => set({ [key]: NaN } as any)}>Clear</Button>}</div>}
              {unset && !opts?.length && <small className="dim">unchanged: the vehicle keeps its current value</small>}
            </label>
          )
        })}
      </div>
    </div>
  )
}

function SurveyDialog({ kind, poly, onClose }: { kind: 'survey' | 'corridor' | 'structure'; poly: LatLon[]; onClose: () => void }) {
  const [camI, setCamI] = useState(0)
  const [alt, setAlt] = useState(60)
  const [front, setFront] = useState(75)
  const [side, setSide] = useState(65)
  const [angle, setAngle] = useState(0)
  const [speed, setSpeed] = useState(8)
  const [cross, setCross] = useState(false)
  const [terrain, setTerrain] = useState(false)
  const [width, setWidth] = useState(60)
  const [standoff, setStandoff] = useState(20)
  const [bottom, setBottom] = useState(10)
  const [top, setTop] = useState(40)
  const [takeoff, setTakeoff] = useState(!usePlan.getState().items.some((i) => i.command === CMD.TAKEOFF))
  const [rtl, setRtl] = useState(true)
  const units = useUnits()
  const o: SurveyOptions = { camera: CAMERAS[camI], altitude: alt, frontOverlap: front, sideOverlap: side, angle, speed, turnaround: 10, crosshatch: cross, landscape: true, terrainFollow: terrain }
  const { res, err }: { res: (SurveyResult & { roi?: LatLon }) | null; err?: string } = useMemo(() => {
    try {
      if (kind === 'survey') return { res: polygonSurvey(poly, o) }
      if (kind === 'corridor') return { res: corridorSurvey(poly, width, o) }
      return { res: structureScan(poly, { ...o, standoff, bottomAlt: bottom, topAlt: top }) }
    } catch (e) { return { res: null, err: (e as Error).message } }
  }, [kind, poly, camI, alt, front, side, angle, speed, cross, terrain, width, standoff, bottom, top])
  useEffect(() => { usePlan.setState({ surveyPreview: res }); return () => usePlan.setState({ surveyPreview: null }) }, [res])
  const add = () => {
    if (!res) return
    if (takeoff) usePlan.getState().set((p) => ({ items: [{ ...makeItem(CMD.TAKEOFF, 0, 0, Math.min(alt, 30)), x: 0, y: 0 }, ...p.items] }))
    const n = plan.applySurvey(res, o, res.roi)
    if (rtl) plan.insertCommand(CMD.RTL, usePlan.getState().items[usePlan.getState().items.length - 1]?.id)
    toast('ok', `${kind === 'survey' ? 'Survey' : kind === 'corridor' ? 'Corridor scan' : 'Structure scan'} added`, `${n} items · ${res.photos} photos`)
    onClose()
  }
  return (
    <Modal title={kind === 'survey' ? 'Area survey (grid)' : kind === 'corridor' ? 'Corridor scan' : 'Structure scan'} onClose={onClose} width={760}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!res} onClick={add}>Add to mission</Button></>}>
      <div className="row" style={{ alignItems: 'flex-start', gap: 18 }}>
        <div className="col grow">
          <label className="field"><span>Camera</span><Select value={camI} onChange={(x) => setCamI(Number(x))} options={CAMERAS.map((c, i) => ({ value: i, label: c.name }))} /></label>
          <div className="row"><label className="field grow"><span>Altitude (m)</span><NumberInput value={alt} min={2} max={1000} onChange={setAlt} /></label>
            <label className="field grow"><span>Target GSD (cm/px)</span><NumberInput value={res ? +res.gsd.toFixed(2) : 0} onCommit={(g) => setAlt(Math.round(altitudeForGsd(CAMERAS[camI], g)))} /></label></div>
          <div className="row"><label className="field grow"><span>Front overlap %</span><NumberInput value={front} min={10} max={95} onChange={setFront} /></label><label className="field grow"><span>Side overlap %</span><NumberInput value={side} min={10} max={95} onChange={setSide} /></label></div>
          {kind !== 'structure' && <div className="row"><label className="field grow"><span>Line angle °</span><NumberInput value={angle} onChange={setAngle} /></label><label className="field grow"><span>Speed (m/s)</span><NumberInput value={speed} min={1} max={40} onChange={setSpeed} /></label></div>}
          {kind === 'corridor' && <label className="field"><span>Corridor width (m)</span><NumberInput value={width} min={5} max={2000} onChange={setWidth} /></label>}
          {kind === 'structure' && <div className="row"><label className="field grow"><span>Standoff (m)</span><NumberInput value={standoff} onChange={setStandoff} /></label><label className="field grow"><span>Bottom (m)</span><NumberInput value={bottom} onChange={setBottom} /></label><label className="field grow"><span>Top (m)</span><NumberInput value={top} onChange={setTop} /></label></div>}
          <div className="row wrap">{kind === 'survey' && <Toggle on={cross} onChange={setCross} label="Crosshatch" />}<Toggle on={terrain} onChange={setTerrain} label="Terrain follow" /><Toggle on={takeoff} onChange={setTakeoff} label="Add takeoff" /><Toggle on={rtl} onChange={setRtl} label="Add RTL" /></div>
          {err && <ErrorState title="Cannot generate with these settings">{err}</ErrorState>}
        </div>
        <div className="card col" style={{ width: 250, flex: 'none' }}>
          <b>Result</b>
          {!res ? <div className="crit small">Cannot generate with these settings.</div> : <>
            <Kv k="GSD" v={`${res.gsd.toFixed(2)} cm/px`} /><Kv k="Footprint" v={`${res.footprint.w.toFixed(0)}×${res.footprint.h.toFixed(0)} m`} />
            <Kv k="Line spacing" v={`${res.lineSpacing.toFixed(1)} m`} /><Kv k="Trigger every" v={`${res.triggerDistance.toFixed(1)} m`} />
            <Kv k="Lines" v={res.lines} /><Kv k="Photos" v={res.photos} /><Kv k="Area" v={fmt(res.area, 'area', units)} />
            <Kv k="Distance" v={fmt(res.distance, 'distance', units)} /><Kv k="Time" v={fmtDuration(res.time)} />
          </>}
          <div className="tiny dim">Preview is drawn on the map.</div>
        </div>
      </div>
    </Modal>
  )
}

function TerrainProfile() {
  const items = usePlan((s) => s.items)
  const home = usePlan((s) => s.home)
  const [data, setData] = useState<{ d: number; elev: number }[] | null>(null)
  const [busy, setBusy] = useState(false)
  const path = useMemo(() => flightPath(usePlan.getState()), [items, home])
  const run = async () => { setBusy(true); try { setData(await profile(path, 150)) } catch (e) { toast('crit', 'Terrain profile', (e as Error).message) } finally { setBusy(false) } }
  if (path.length < 2) return null
  const W = 900, H = 160
  let flight: { d: number; alt: number }[] = []
  if (data && home) {
    let acc = 0
    flight = path.map((p, i) => { if (i) acc += Math.hypot((p.lat - path[i - 1].lat) * 111320, (p.lon - path[i - 1].lon) * 111320 * Math.cos((p.lat * Math.PI) / 180)); const it = items[p.idx]; return { d: acc, alt: it && it.frame === 0 ? p.alt : it && it.frame === 10 ? NaN : home.alt + p.alt } })
  }
  const maxD = data ? data[data.length - 1].d || 1 : 1
  const elevs = data ? [...data.map((x) => x.elev), ...flight.map((f) => f.alt).filter(Number.isFinite)] : [0]
  const mn = Math.min(...elevs) - 5, mx = Math.max(...elevs) + 10
  const X = (d: number) => (d / maxD) * W, Y = (e: number) => H - ((e - mn) / (mx - mn || 1)) * H
  const minClear = data && flight.length ? Math.min(...data.map((t) => { const f = flight.reduce((a, b) => (Math.abs(b.d - t.d) < Math.abs(a.d - t.d) ? b : a)); return Number.isFinite(f.alt) ? f.alt - t.elev : Infinity })) : undefined
  return (
    <Section title={<><Mountain size={16} />Terrain profile</>} sub={minClear !== undefined && Number.isFinite(minClear) ? `minimum clearance ≈ ${minClear.toFixed(0)} m` : 'uses the elevation (DEM) tiles'} right={<Button size="sm" busy={busy} onClick={run}>{data ? 'Refresh' : 'Compute'}</Button>}>
      {data && (
        <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: H, background: 'var(--input-bg)', borderRadius: 10 }} preserveAspectRatio="none">
          <path d={`M 0 ${H} ${data.map((t) => `L ${X(t.d)} ${Y(t.elev)}`).join(' ')} L ${W} ${H} Z`} fill="color-mix(in srgb, var(--warn) 25%, transparent)" stroke="var(--warn)" />
          <polyline points={flight.filter((f) => Number.isFinite(f.alt)).map((f) => `${X(f.d)},${Y(f.alt)}`).join(' ')} fill="none" stroke="var(--accent)" strokeWidth={2} />
        </svg>
      )}
      {minClear !== undefined && minClear < 15 && <div className="crit small">Warning: the planned path comes within {minClear.toFixed(0)} m of terrain.</div>}
    </Section>
  )
}

type Gen = 'survey' | 'corridor' | 'structure'
const GEN_TOOL: Record<Gen, { kind: 'polygon' | 'line'; hint: string }> = {
  survey: { kind: 'polygon', hint: 'Click the survey area corners, double-click or Enter to finish.' },
  corridor: { kind: 'line', hint: 'Click along the corridor centre line, double-click or Enter to finish.' },
  structure: { kind: 'polygon', hint: 'Click around the structure footprint, double-click or Enter to finish.' },
}
// fence, its return point and rally are read-only context here; their editing lives in the Geofence tab
const OVERLAYS: OverlayKind[] = ['fence', 'fence-return', 'rally', 'survey', 'mission', 'trail', 'gcs-line']
const EDITABLE: EditableLayer[] = ['mission-pts']
const TB = { size: 'sm' as const, iconOnly: true, tipPos: 'right' }

const posOf = (it?: PlanItem): LatLon | undefined => (it && hasPosition(it.command) && (it.x || it.y) ? { lat: it.x, lon: it.y } : undefined)
/** New waypoint halfway to the neighbouring positioned item (or home), 20 m aside when there is none; altitude and frame from the clicked item. */
function insertNear(id: string, after: boolean) {
  const s = usePlan.getState(), i = s.items.findIndex((x) => x.id === id), ref = s.items[i], me = posOf(ref)
  if (!me) return
  const nb = (after ? s.items.slice(i + 1) : s.items.slice(0, i).reverse()).map(posOf).find(Boolean) ?? (after ? undefined : s.home ?? undefined)
  const at = nb ? destination(me, bearing(me, nb), distance(me, nb) / 2) : destination(me, after ? 90 : 270, 20)
  const it = makeItem(CMD.WAYPOINT, at.lat, at.lon, ref.z, ref.frame)
  const k = after ? i + 1 : i
  s.set((p) => ({ items: [...p.items.slice(0, k), it, ...p.items.slice(k)] }))
  usePlan.setState({ selected: [it.id] })
}

export default function MissionTab() {
  const s = usePlan()
  const v = useActiveVehicle()
  const units = useUnits()
  const cur = useV((x) => x.mission.current) ?? 0
  const [dialog, setDialog] = useState<{ kind: Gen; poly: LatLon[] } | null>(null)
  const [tool, setTool] = useState<PlanTool | null>(null)
  const [adding, setAdding] = useState(() => usePlan.getState().editing) // the Plan button / `p` open this tab in add mode
  const [templates, setTemplates] = useState<{ key: string }[]>([])
  useEffect(() => { listTemplates().then(setTemplates) }, [])
  const speed = v?.params.getAlias('wpSpeed') ?? 5
  const st = planStats(s, speed, v?.params.get('BATT_CAPACITY') ? { capacityMah: v.params.get('BATT_CAPACITY')!, avgCurrentA: 15 } : undefined)
  const legs = useMemo(() => legStats(s, speed), [s.items, s.home, speed])
  const sel = s.items.find((x) => x.id === s.selected[0])
  const run = (fn: () => Promise<string>) => fn().then((m) => toast('ok', m)).catch((e) => toast('crit', 'Mission', e.message))
  const startTool = (kind: PlanTool['kind'], hint: string, done: (pts: LatLon[]) => void) => {
    setAdding(false)
    setTool({ kind, hint, onDone: (pts) => { setTool(null); done(pts) }, onCancel: () => setTool(null) })
  }
  const toggleAdd = () => { if (!adding) usePlan.setState({ layer: 'mission' }); setTool(null); setAdding(!adding) }
  const gen = (kind: Gen) => startTool(GEN_TOOL[kind].kind, GEN_TOOL[kind].hint, (poly) => setDialog({ kind, poly }))
  const menu = (hit: PlanMapHit): PlanMapMenuItem[] => {
    const f = hit.feature
    const it = f?.layer === 'mission-pts' ? usePlan.getState().items.find((x) => x.id === f.id) : undefined
    if (!it) return [ // empty map, or fence/rally context (not editable here)
      { label: 'Add waypoint here', icon: <MapPin size={14} />, onClick: () => plan.addWaypoint(hit.lat, hit.lon) },
      { label: 'Set home here', icon: <Home size={14} />, onClick: () => plan.setHome(hit.lat, hit.lon, usePlan.getState().home?.alt ?? 0) },
    ]
    return [
      { label: 'Insert waypoint before', icon: <ArrowUp size={14} />, onClick: () => insertNear(it.id, false) },
      { label: 'Insert waypoint after', icon: <ArrowDown size={14} />, onClick: () => insertNear(it.id, true) },
      ...(it.command !== CMD.DO_SET_ROI_LOCATION ? [{ label: 'Set as ROI', icon: <Crosshair size={14} />, onClick: () => plan.update(it.id, { command: CMD.DO_SET_ROI_LOCATION }) }] : []),
      ...(it.command !== CMD.LAND ? [{ label: 'Set as Land', icon: <PlaneLanding size={14} />, onClick: () => plan.update(it.id, { command: CMD.LAND }) }] : []),
      { label: 'Delete waypoint', icon: <Trash2 size={14} />, danger: true, onClick: () => plan.remove([it.id]) },
    ]
  }
  const exportAs = async (f: MissionFormat) => { const p = await saveAs(`mission.${formatExt[f]}`, exportPlan(usePlan.getState(), f), [{ name: f.toUpperCase(), extensions: [formatExt[f]] }]); if (p) toast('ok', 'Mission exported', p) }
  const importFile = async () => {
    const f = await openFile([{ name: 'Missions', extensions: ['waypoints', 'txt', 'plan', 'mission', 'kml', 'kmz', 'gpx', 'csv', 'geojson', 'json'] }])
    if (!f) return
    try {
      const p = importPlan(f.name, f.data, s.defaultAlt)
      const merge = s.items.length > 0 && (await confirmDialog({ title: 'Merge with current plan?', message: 'Confirm to append, cancel to replace the current plan.', risk: 'safe', actor: 'user', confirmLabel: 'Append' }))
      plan.loadPlan(p, merge)
      if (p.polygons?.length) toast('info', `${p.polygons.length} polygon(s) found`, 'Use them as survey areas or fences from the Geofence tab.')
      toast('ok', `Imported ${f.name}`, `${p.items?.length ?? 0} items`)
    } catch (e) { toast('crit', 'Import failed', (e as Error).message) }
  }
  const setAllAlt = async () => { const r = await promptDialog({ title: 'Set all altitudes', fields: [{ key: 'alt', label: 'Altitude', type: 'number', value: s.defaultAlt, unit: 'm' }, { key: 'frame', label: 'Frame', type: 'select', value: 3, options: FRAMES }] }); if (r) plan.setAllAltitudes(Number(r.alt), Number(r.frame)) }
  const landing = async () => {
    const r = await promptDialog({ title: 'Fixed-wing landing pattern', fields: [{ key: 'heading', label: 'Landing heading', type: 'number', value: 0, unit: '°' }, { key: 'alt', label: 'Approach altitude', type: 'number', value: 40, unit: 'm' }, { key: 'dist', label: 'Approach distance', type: 'number', value: 400, unit: 'm' }] })
    if (r) startTool('point', 'Click the touchdown point.', ([p]) => plan.addLandingPattern(p, Number(r.heading), Number(r.alt), Number(r.dist)))
  }
  return (
    <div className="plan-tab">
      <div className="plan-split">
        <PlanMap overlays={OVERLAYS} editable={EDITABLE} tool={tool} editing={() => adding} contextMenu={menu}
          toolbar={(
            <div className="pm-tools glass" role="toolbar" aria-label="Mission tools">
              <Button {...TB} tip={adding ? 'Stop adding waypoints' : 'Add waypoints: click the map'} aria-label="Add waypoints" aria-pressed={adding} active={adding} onClick={toggleAdd}><MapPin size={16} /></Button>
              <Button {...TB} tip="Area survey: draw the area" aria-label="Area survey" onClick={() => gen('survey')}><Grid3x3 size={16} /></Button>
              <Button {...TB} tip="Corridor scan: draw the centre line" aria-label="Corridor scan" onClick={() => gen('corridor')}><Waypoints size={16} /></Button>
              <Button {...TB} tip="Structure scan: draw the footprint" aria-label="Structure scan" onClick={() => gen('structure')}><Building2 size={16} /></Button>
              <Button {...TB} tip="Fixed-wing landing pattern" aria-label="Landing pattern" onClick={landing}><PlaneLanding size={16} /></Button>
            </div>
          )} />
        <div className="plan-side">
          <div className="card col" style={{ gap: 8 }}>
            <div className="row wrap" style={{ gap: 6 }}>
              <Button size="sm" variant="primary" icon={<Upload size={13} />} disabled={!v || !!s.transfer} onClick={() => run(() => uploadPlan('mission'))}>Upload</Button>
              <Button size="sm" icon={<Download size={13} />} disabled={!v || !!s.transfer} onClick={() => run(() => downloadPlan('mission'))}>Download</Button>
              <span className={cls('badge', s.dirtyKinds.mission ? 'warn' : 'ok')}>{s.dirtyKinds.mission ? 'not uploaded' : s.lastSync.mission ? 'in sync with vehicle' : 'saved'}</span>
              {!v && <span className="tiny dim">Connect a vehicle to upload or download.</span>}
            </div>
            {s.transfer && <div className="col"><Progress value={(100 * s.transfer.done) / Math.max(1, s.transfer.total)} /><span className="tiny dim">{s.transfer.op} {s.transfer.done}/{s.transfer.total}</span></div>}
            <div className="row wrap" style={{ gap: 6 }}>
              <Button size="sm" iconOnly tip="Undo" icon={<Undo2 size={13} />} disabled={!s.past.length} onClick={s.undo} />
              <Button size="sm" iconOnly tip="Redo" icon={<Redo2 size={13} />} disabled={!s.future.length} onClick={s.redo} />
              <Button size="sm" iconOnly tip="Copy" icon={<Copy size={13} />} disabled={!s.selected.length} onClick={plan.copy} />
              <Button size="sm" iconOnly tip="Cut" icon={<Scissors size={13} />} disabled={!s.selected.length} onClick={plan.cut} />
              <Button size="sm" iconOnly tip="Paste" icon={<ClipboardPaste size={13} />} disabled={!s.clipboard.length} onClick={plan.paste} />
              <Button size="sm" iconOnly tip="Reverse order" icon={<Repeat size={13} />} disabled={s.items.length < 2} onClick={plan.reverse} />
              <Button size="sm" iconOnly tip="Mirror path" icon={<FlipHorizontal size={13} />} disabled={s.items.length < 2} onClick={plan.mirror} />
              <Button size="sm" onClick={setAllAlt} disabled={!s.items.length}>Set all altitudes</Button>
            </div>
            <div className="row wrap" style={{ gap: 6 }}>
              <Button size="sm" icon={<FolderOpen size={13} />} onClick={importFile}>Import</Button>
              <Select value="" onChange={(f) => f && exportAs(f as MissionFormat)} options={[{ value: '', label: 'Export as…' }, ...(['waypoints', 'plan', 'kml', 'kmz', 'gpx', 'csv', 'geojson'] as MissionFormat[]).map((f) => ({ value: f, label: f.toUpperCase() }))]} />
              <Button size="sm" icon={<BookTemplate size={13} />} disabled={!s.items.length} onClick={async () => { const r = await promptDialog({ title: 'Save as template', fields: [{ key: 'name', label: 'Name', value: 'My mission' }] }); if (r?.name) { await saveTemplate(r.name); setTemplates(await listTemplates()); toast('ok', 'Template saved') } }}>Save template</Button>
              {templates.length > 0 && <Select value="" onChange={(k) => { const t = templates.find((x) => x.key === k) as any; if (t) plan.loadPlan(t.value) }} options={[{ value: '', label: 'Load template…' }, ...templates.map((t) => ({ value: t.key, label: t.key }))]} />}
              <div className="grow" />
              <Button size="sm" variant="danger" icon={<Trash2 size={13} />} disabled={!s.items.length} onClick={async () => { if (await confirmDialog({ title: 'Clear plan?', message: 'Removes all items from the planner (the vehicle is not changed).', risk: 'normal', actor: 'user' })) plan.clear() }}>Clear</Button>
            </div>
            <div className="row wrap"><span className="small dim">Defaults for new items:</span><NumberInput value={s.defaultAlt} onCommit={(a) => usePlan.setState({ defaultAlt: a })} unit="m" /><Select value={s.defaultFrame} onChange={(f) => usePlan.setState({ defaultFrame: Number(f) })} options={FRAMES} /></div>
          </div>
          <div className="card plan-list">
            <div className="row wrap plan-stats">
              <Kv k="Waypoints" v={st.waypoints} /><Kv k="Distance" v={fmt(st.distance, 'distance', units)} /><Kv k="Est. time" v={fmtDuration(st.time)} /><Kv k="Max alt" v={fmt(st.maxAlt, 'altitude', units)} /><Kv k="Max from home" v={fmt(st.maxDistHome, 'distance', units)} />
              {st.batteryPct !== undefined && <Kv k="Battery (est.)" v={<span className={st.batteryPct > 80 ? 'crit' : st.batteryPct > 60 ? 'warn' : 'ok'}>{st.batteryPct.toFixed(0)}%</span>} />}
            </div>
            {s.items.length ? (
              <table className="tbl">
                <thead><tr><th className="num">#</th><th>Command</th><th className="num">Alt</th><th className="num">Leg</th><th /></tr></thead>
                <tbody>
                  {s.home && <tr className="faint"><td className="num">H</td><td data-tip={`${s.home.lat.toFixed(6)}, ${s.home.lon.toFixed(6)}`}>Home</td><td className="num small">{s.home.alt.toFixed(0)}</td><td /><td /></tr>}
                  {s.items.map((it, i) => (
                    <tr key={it.id} className={cls(s.selected.includes(it.id) && 'sel', cur === i + 1 && 'mod')} tabIndex={0} onKeyDown={clickOnKey} aria-current={s.selected.includes(it.id) || undefined} onClick={(e) => usePlan.setState({ selected: e.ctrlKey || e.metaKey ? (s.selected.includes(it.id) ? s.selected.filter((x) => x !== it.id) : [...s.selected, it.id]) : [it.id] })} style={{ cursor: 'pointer' }}>
                      <td className="num">{i + 1}</td>
                      <td className="small">{commandName(it.command)}</td>
                      <td className="num small">{hasPosition(it.command) || it.command === CMD.TAKEOFF ? `${it.z.toFixed(0)}${it.frame === 0 ? 'A' : it.frame === 10 ? 'T' : ''}` : ''}</td>
                      <td className="num small dim">{legs.has(i) ? fmt(legs.get(i)!.dist, 'distance', units) : ''}</td>
                      <td className="nowrap" onClick={(e) => e.stopPropagation()}>
                        <Button size="xs" variant="ghost" iconOnly aria-label={`Move item ${i + 1} up`} disabled={!i} onClick={() => plan.reorder(it.id, -1)}><ArrowUp size={12} /></Button>
                        <Button size="xs" variant="ghost" iconOnly aria-label={`Move item ${i + 1} down`} disabled={i === s.items.length - 1} onClick={() => plan.reorder(it.id, 1)}><ArrowDown size={12} /></Button>
                        <Button size="xs" variant="ghost" iconOnly aria-label={`Delete item ${i + 1}`} onClick={() => plan.remove([it.id])}><Trash2 size={12} /></Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <Empty icon={<MapPin size={28} />} title="No mission items" action={!adding && <Button size="sm" variant="primary" icon={<MapPin size={13} />} onClick={toggleAdd}>Add waypoints on the map</Button>}>
                <div className="small">Click the map in add mode, draw a survey, Import a file{v ? ' or Download from the vehicle' : ''}.</div>
              </Empty>
            )}
          </div>
          <div className="row wrap" style={{ gap: 4 }}>
            <Select value="" onChange={(c) => c && plan.insertCommand(Number(c))} options={[{ value: '', label: '+ Insert command…' }, ...PLANNER_COMMANDS.map((c) => ({ value: String(c), label: commandName(c) }))]} />
            <Button size="sm" icon={<Plus size={13} />} onClick={() => plan.insertCommand(CMD.TAKEOFF)}>Takeoff</Button>
            <Button size="sm" icon={<MapPin size={13} />} onClick={() => plan.insertCommand(CMD.WAYPOINT)}>Waypoint</Button>
            <Button size="sm" onClick={() => plan.insertCommand(CMD.RTL)}>RTL</Button>
            <Button size="sm" onClick={() => plan.insertCommand(CMD.LAND)}>Land</Button>
          </div>
          {sel ? <ItemEditor it={sel} leg={legs.get(s.items.indexOf(sel))} /> : (
            <div className="card col small" style={{ gap: 6 }}>
              <span className="dim">Select an item to edit its command and parameters (labels come from the official MAVLink definitions).</span>
              {s.home ? <Kv k="Home" v={<span className="mono">{s.home.lat.toFixed(6)}, {s.home.lon.toFixed(6)} · {s.home.alt.toFixed(0)} m</span>} /> : <span className="dim">No home yet: the first waypoint sets it, or right-click the map → Set home here.</span>}
            </div>
          )}
          {v && cur > 0 && <Button size="sm" onClick={() => sel && v.mission.setCurrent(s.items.indexOf(sel) + 1).then(() => toast('ok', `Jumped to item ${s.items.indexOf(sel) + 1}`)).catch((e) => toast('crit', 'Set current', e.message))} disabled={!sel}>Fly to selected item now</Button>}
        </div>
      </div>
      <TerrainProfile />
      {dialog && <SurveyDialog kind={dialog.kind} poly={dialog.poly} onClose={() => setDialog(null)} />}
    </div>
  )
}
