// Interactive plan map for the Control Center Mission / Geofence tabs, built only on ./engine. Never claims mapRef (the flight MapView owns it).
// API: `overlays` (read once at load), `tool` (keep it in state; PlanMap collects the clicks and calls onDone(pts) or onCancel() once, then the parent clears it or sets a new one),
// `editable` (draggable plan layers, read once), `editing` / `editMode` / `onMapClick` (plan editing and raw clicks), `highlightZone` (fence zone id),
// `contextMenu` (right-click entries), `toolbar` (top-left), `onReady(map)`.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { Map as MlMap, MapMouseEvent } from 'maplibre-gl'
import { AlertTriangle, Layers, LocateFixed, Maximize2, Navigation, Plane, X } from 'lucide-react'
import { createMap, applyBaseLayer, setScaleUnits, BASE_LAYERS, baseId, baseOf } from './engine/style'
import { addOverlays, attachPlanOverlays, highlightFence, setData, type OverlayKind } from './engine/overlays'
import { attachVehicleMarkers, attachLiveOverlays } from './engine/live'
import { attachPlanEditing, isTextInput, type EditableLayer } from './engine/editing'
import { addVertex, drawFeatures, planBounds } from './engine/geojson'
import { useSettings } from '../state/settings'
import { gcs, toast } from '../state/app'
import { usePlan } from '../mission/planStore'
import { useGcsPos } from '../services/gcsLocation'
import { formatCoord, type LatLon } from '../../core/util/geo'
import { Button, cls } from '../components/ui'

/** point: 1 click; circle: centre then edge click (radius = their distance); line ≥ 2 / polygon ≥ 3 clicks, finished by double-click or Enter. Esc cancels. */
export interface PlanTool { kind: 'point' | 'circle' | 'line' | 'polygon'; hint?: string; onDone: (pts: LatLon[]) => void; onCancel: () => void }
/** Right-click target: the map position and the plan feature under or within 4 px of the cursor, if any (layer: mission-pts, rally, fence-vtx, fence-line or fence-fill). */
export interface PlanMapHit { lat: number; lon: number; feature?: { layer: string; id: string; idx?: number } }
/** `disabled` items stay listed, dimmed, with `hint` as their tooltip (why they can't run). */
export interface PlanMapMenuItem { label: string; icon?: ReactNode; danger?: boolean; disabled?: boolean; hint?: string; onClick: () => void }
export interface PlanMapProps {
  overlays: OverlayKind[]
  /** Plan layers the user can drag here (read once); default waypoints, rally points and fence vertices. Fence vertex handles are hidden when not listed. */
  editable?: EditableLayer[]
  /** Fence zone id drawn with a highlighted outline. */
  highlightZone?: string | null
  tool?: PlanTool | null
  /** Cursor hint for a parent-driven mode (crosshair when truthy); `tool` sets it on its own. */
  editMode?: () => string | null
  /** Empty-map clicks add a waypoint / rally point to usePlan's current layer. */
  editing?: () => boolean
  /** Runs before plan editing when no tool is active; return true when consumed. */
  onMapClick?: (e: MapMouseEvent) => boolean
  contextMenu?: (hit: PlanMapHit) => PlanMapMenuItem[]
  toolbar?: ReactNode
  onReady?: (m: MlMap) => void
  className?: string
  style?: CSSProperties
}

const HINT = { point: 'Click on the map.', circle: 'Click the centre, then a point on the edge.', line: 'Click to add points, double-click or Enter to finish.', polygon: 'Click to add vertices, double-click or Enter to finish.' }
const MIN = { point: 1, circle: 2, line: 2, polygon: 3 }
const CTX_LAYERS = ['mission-pts', 'rally', 'fence-vtx', 'fence-line', 'fence-fill']

export default function PlanMap(props: PlanMapProps) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<MlMap | null>(null)
  const P = useRef(props); P.current = props
  const pts = useRef<LatLon[]>([]) // tool clicks so far; drawn imperatively, no React state
  const [ready, setReady] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [layerMenu, setLayerMenu] = useState(false)
  const [ctx, setCtx] = useState<{ x: number; y: number; hit: PlanMapHit; items: PlanMapMenuItem[] } | null>(null)
  const ctxRef = useRef(ctx); ctxRef.current = ctx
  const [follow, setFollow] = useState(false)
  const followRef = useRef(follow); followRef.current = follow
  const [base, setBase] = useState(() => baseId(useSettings.getState().map))
  const appliedBase = useRef(base)
  const units = useSettings((s) => s.units)
  const custom = useSettings((s) => s.map.customProviders)
  const tool = props.tool ?? null

  const spent = useRef(false) // onDone/onCancel already called for this `tool`: ignore it until the parent sets a new one
  const active = () => (spent.current ? null : P.current.tool ?? null)
  const drawPreview = (cursor?: LatLon) => { const m = map.current; if (m) setData(m, 'draw', drawFeatures(cursor ? [...pts.current, cursor] : pts.current, P.current.tool?.kind ?? null)) }
  const endTool = (done: boolean) => {
    const t = active(), q = pts.current
    pts.current = []; drawPreview()
    if (!t) return
    spent.current = true
    if (done) t.onDone(q); else t.onCancel()
  }
  const fitAll = (quiet = false) => {
    const m = map.current
    if (!m) return
    const v = gcs.active, g = useGcsPos.getState().pos
    const b = planBounds(usePlan.getState(), [...(v?.state.pos.valid ? [v.state.pos] : []), ...(v?.state.home ? [v.state.home] : []), ...(g ? [g] : [])])
    if (b) m.fitBounds(b, { padding: 48, maxZoom: 17, duration: quiet ? 0 : 600 })
    else if (!quiet) toast('info', 'Nothing to show yet', 'Add waypoints or a fence, or connect a vehicle')
  }
  const centre = (p: LatLon | null | undefined, missing: string, detail?: string) => { const m = map.current; if (p && m) m.easeTo({ center: [p.lon, p.lat], zoom: Math.max(m.getZoom(), 16) }); else toast('info', missing, detail) }

  // ---------- map, cursor coordinates, errors, size; full disposal on unmount ----------
  useEffect(() => {
    const v = gcs.active, at = v?.state.pos.valid ? v.state.pos : useGcsPos.getState().pos
    const m = createMap(el.current!, { center: at ? [at.lon, at.lat] : [78.9629, 20.5937], zoom: at ? 16 : 4, base: baseOf(appliedBase.current), units: useSettings.getState().units, scalePos: 'bottom-left' })
    map.current = m
    const coords = document.createElement('div')
    coords.className = 'maplibregl-ctrl pm-coords mono'
    m.addControl({ onAdd: () => coords, onRemove: () => coords.remove() }, 'bottom-left')
    m.on('mousemove', (e) => { coords.textContent = formatCoord(e.lngLat.lat, e.lngLat.lng, useSettings.getState().coordFormat) })
    let tileErr = false // tile failures show one chip per map, not one per tile
    m.on('error', (e: any) => {
      const tile = !!(e.tile || e.sourceId)
      if (tile && tileErr) return
      tileErr ||= tile
      setErr(tile ? 'Some map tiles could not be loaded' : e.error?.message || 'Map error')
    })
    m.on('load', () => {
      addOverlays(m, [...new Set<OverlayKind>([...P.current.overlays, 'draw'])])
      const ed = P.current.editable
      if (ed && !ed.includes('fence-vtx') && m.getLayer('fence-vtx')) m.setLayoutProperty('fence-vtx', 'visibility', 'none') // handles only mean "drag me"
      m.resize(); fitAll(true); setReady(true); P.current.onReady?.(m)
    })
    const ro = new ResizeObserver(() => m.resize()) // first real size arrives after the Control Center's open animation
    ro.observe(el.current!)
    return () => { ro.disconnect(); m.remove(); map.current = null }
  }, [])

  useEffect(() => {
    const m = map.current
    if (!m || !ready || appliedBase.current === base) return
    appliedBase.current = base
    applyBaseLayer(m, { ...baseOf(base), hillshade: false, terrain3d: false })
  }, [ready, base])
  useEffect(() => { if (map.current) setScaleUnits(map.current, units) }, [units])
  useEffect(() => { spent.current = false; pts.current = []; drawPreview() }, [tool, ready]) // a new tool object starts fresh
  useEffect(() => { if (map.current && ready) highlightFence(map.current, props.highlightZone ?? null) }, [ready, props.highlightZone])

  // ---------- plan layers, live layers, editing, tools, context menu, keys ----------
  useEffect(() => {
    const m = map.current
    if (!m || !ready) return
    const planLayers = attachPlanOverlays(m)
    const toolClick = (e: MapMouseEvent) => {
      setCtx(null)
      if (P.current.tool && spent.current) return true // finished, waiting for the parent to clear it: no second onDone
      const t = active()
      if (!t) return P.current.onMapClick?.(e) ?? false
      pts.current = addVertex(pts.current, { lat: e.lngLat.lat, lon: e.lngLat.lng }, e.originalEvent.detail)
      if ((t.kind === 'point' || t.kind === 'circle') && pts.current.length >= MIN[t.kind]) endTool(true)
      else drawPreview()
      return true
    }
    const edit = attachPlanEditing(m, { mode: () => active()?.kind ?? P.current.editMode?.() ?? null, editing: () => !!P.current.editing?.(), onClick: toolClick, editable: P.current.editable })
    const vehicles = attachVehicleMarkers(m)
    const live = attachLiveOverlays(m, { follow: () => followRef.current && !edit.dragging(), onUserPan: () => setFollow(false) })
    const finish = () => { const t = active(); if (!t || (t.kind !== 'line' && t.kind !== 'polygon') || pts.current.length < MIN[t.kind]) return false; endTool(true); return true }
    const dbl = (e: MapMouseEvent) => { if (P.current.tool) { e.preventDefault(); finish() } } // no zoom while a tool is set
    const move = (e: MapMouseEvent) => { if (active()?.kind === 'circle' && pts.current.length === 1) drawPreview({ lat: e.lngLat.lat, lon: e.lngLat.lng }) }
    const context = (e: MapMouseEvent) => {
      e.preventDefault()
      const menu = P.current.contextMenu
      if (!menu) return
      const { x, y } = e.point // a 4 px box so thin fence edges and small handles are easy to hit; topmost layer wins
      const f = m.queryRenderedFeatures([[x - 4, y - 4], [x + 4, y + 4]], { layers: CTX_LAYERS.filter((l) => m.getLayer(l)) })[0]
      const hit: PlanMapHit = { lat: e.lngLat.lat, lon: e.lngLat.lng, feature: f && { layer: f.layer.id, id: f.properties!.id, idx: f.properties!.idx } }
      const items = menu(hit)
      setCtx(items.length ? { x: e.point.x, y: e.point.y, hit, items } : null)
    }
    const closeCtx = () => setCtx(null)
    // capture phase, before the dialog stack: Esc that cancels a tool or menu here must not also close the Control Center
    // (a spent tool doesn't take Esc, so a dialog the parent opens from onDone still closes on Esc)
    const key = (ev: KeyboardEvent) => {
      if (isTextInput(ev.target)) return
      if (ev.key === 'Escape' && (active() || ctxRef.current)) { ev.preventDefault(); setCtx(null); endTool(false) }
      else if (ev.key === 'Enter' && (ev.target as HTMLElement | null)?.tagName !== 'BUTTON' && finish()) ev.preventDefault()
    }
    m.on('dblclick', dbl); m.on('mousemove', move); m.on('contextmenu', context); m.on('movestart', closeCtx)
    window.addEventListener('keydown', key, true)
    return () => {
      planLayers(); edit.dispose(); vehicles(); live()
      m.off('dblclick', dbl); m.off('mousemove', move); m.off('contextmenu', context); m.off('movestart', closeCtx)
      window.removeEventListener('keydown', key, true)
    }
  }, [ready])

  const tb = { size: 'sm' as const, iconOnly: true, tipPos: 'left' }
  return (
    <div className={cls('plan-map', props.className)} style={props.style}>
      <div ref={el} className="map" />
      <div className="pm-ui">
        <div className="pm-side">{props.toolbar}</div>
        <div className="pm-chips">
          {!ready && <div className="pm-chip glass" role="status">Loading map…</div>}
          {err && <div className="pm-chip glass crit" role="status"><AlertTriangle size={14} /><span>{err}</span><Button size="xs" variant="ghost" iconOnly aria-label="Dismiss" onClick={() => setErr(null)}><X size={12} /></Button></div>}
          {tool && <div className="pm-chip glass" role="status"><span>{tool.hint ?? HINT[tool.kind]} Esc to cancel.</span><Button size="xs" variant="ghost" iconOnly aria-label="Cancel tool" onClick={() => endTool(false)}><X size={12} /></Button></div>}
        </div>
        <div className="pm-side pm-right">
          {layerMenu && (
            <div className="pm-layers glass" role="group" aria-label="Base map">
              <div className="label">Base map</div>
              {[...BASE_LAYERS, ...custom.map((p) => ({ id: p.id, label: p.name }))].map((l) => <button key={l.id} className={cls('btn sm', base === l.id && 'active')} aria-pressed={base === l.id} onClick={() => setBase(l.id)}>{l.label}</button>)}
            </div>
          )}
          <div className="pm-tools glass">
            <Button {...tb} tip="Map layers" aria-label="Map layers" aria-expanded={layerMenu} active={layerMenu} onClick={() => setLayerMenu(!layerMenu)}><Layers size={16} /></Button>
            <Button {...tb} tip="Follow drone" aria-label="Follow drone" aria-pressed={follow} active={follow} onClick={() => setFollow(!follow)}><Navigation size={16} /></Button>
            <Button {...tb} tip="Fit all" aria-label="Fit all" onClick={() => fitAll()}><Maximize2 size={16} /></Button>
            <Button {...tb} tip="Centre on drone" aria-label="Centre on drone" onClick={() => { const v = gcs.active; centre(v?.state.pos.valid ? v.state.pos : null, 'No vehicle position yet') }}><Plane size={16} /></Button>
            <Button {...tb} tip="Centre on GCS (you)" aria-label="Centre on GCS" onClick={() => centre(useGcsPos.getState().pos, 'GCS position unknown', useGcsPos.getState().error ?? 'Set it in Settings → GCS location')}><LocateFixed size={16} /></Button>
          </div>
        </div>
      </div>
      {ctx && (
        <div className="map-ctx glass" role="menu" style={{ left: ctx.x, top: ctx.y }} onMouseLeave={() => setCtx(null)}>
          <div className="mono tiny dim" style={{ padding: '4px 8px' }}>{formatCoord(ctx.hit.lat, ctx.hit.lon, useSettings.getState().coordFormat)}</div>
          {ctx.items.map((it, i) => <button key={i} role="menuitem" className={cls(it.danger && 'crit')} disabled={it.disabled} data-tip={it.hint} data-tip-pos="right" aria-label={it.disabled && it.hint ? `${it.label}: ${it.hint}` : undefined} onClick={() => { setCtx(null); it.onClick() }}>{it.icon}{it.label}</button>)}
        </div>
      )}
    </div>
  )
}
