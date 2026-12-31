// Plan editing on any map instance: drag waypoints, rally points, fence vertices and the fence return point; click to add or deselect. Mode comes from the caller, not global state.
import type { Map as MlMap, MapMouseEvent } from 'maplibre-gl'
import { usePlan, plan } from '../../mission/planStore'
import { onDispose } from './style'

export interface PlanEditingOpts {
  /** This map's active tool (measure, draw…); any truthy value shows a crosshair cursor. */
  mode: () => string | null
  /** Plan edit mode: empty-map clicks add a waypoint or rally point to the current plan layer. */
  editing: () => boolean
  /** Tool click, runs first on every click; return true when the tool consumed it. */
  onClick?: (e: MapMouseEvent) => boolean
  /** Layers this map lets the user drag (read once). Default: waypoints, rally points and fence vertices; the fence return point only when listed. */
  editable?: EditableLayer[]
}

export type EditableLayer = 'mission-pts' | 'rally' | 'fence-vtx' | 'fence-return'
const HIT: EditableLayer[] = ['mission-pts', 'rally', 'fence-vtx']

/** Key events from text fields, selects and contenteditable belong to them, not to map tool shortcuts (Esc/Enter). */
export const isTextInput = (t: EventTarget | null) => { const el = t as HTMLElement | null; return !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName ?? '') || !!el.isContentEditable) }

/** Returns dispose() and dragging() (true while a plan feature is being dragged, e.g. to pause follow). */
export function attachPlanEditing(m: MlMap, o: PlanEditingOpts): { dispose: () => void; dragging: () => boolean } {
  // x/y: press point; moved: past the 3 px click tolerance (a press without movement is a click: no undo step, plan stays clean)
  let drag: { kind: string; id: string; idx?: number; x: number; y: number; moved: boolean } | null = null
  const editable = o.editable ?? HIT
  const hits = (e: MapMouseEvent) => m.queryRenderedFeatures(e.point, { layers: editable.filter((l) => m.getLayer(l)) })
  const down = (e: MapMouseEvent) => {
    if (e.originalEvent.button !== 0) return
    const f = hits(e)[0]
    if (!f) return
    e.preventDefault()
    m.dragPan.disable()
    const id = f.properties!.id as string
    drag = { kind: f.layer.id, id, idx: f.properties!.idx, x: e.point.x, y: e.point.y, moved: false }
    if (f.layer.id === 'mission-pts') usePlan.setState({ selected: e.originalEvent.shiftKey ? [...new Set([...usePlan.getState().selected, id])] : [id] })
    window.addEventListener('mouseup', up) // a release outside the map canvas must end the drag too
  }
  const move = (e: MapMouseEvent) => {
    const d = drag
    const hovering = !!hits(e).length
    m.getCanvas().style.cursor = d ? 'grabbing' : hovering ? 'grab' : o.mode() || o.editing() ? 'crosshair' : ''
    if (!d || (!d.moved && Math.hypot(e.point.x - d.x, e.point.y - d.y) < 3)) return
    const rec = !d.moved // the first real move records the undo snapshot and marks that plan kind dirty; the rest of the drag doesn't
    d.moved = true
    const { lat, lng } = e.lngLat
    if (d.kind === 'mission-pts') plan.update(d.id, { x: lat, y: lng }, rec)
    else if (d.kind === 'rally') plan.updateRally(d.id, { lat, lon: lng }, rec)
    else if (d.kind === 'fence-return') plan.setFenceReturn(lat, lng, rec)
    else if (d.kind === 'fence-vtx') {
      const z = usePlan.getState().fence.find((x) => x.id === d.id)
      if (z?.kind === 'polygon') plan.updateFence(d.id, { points: z.points.map((q, i) => (i === d.idx ? { lat, lon: lng } : q)) } as any, rec)
      if (z?.kind === 'circle') plan.updateFence(d.id, { center: { lat, lon: lng } } as any, rec)
    }
  }
  function up() { window.removeEventListener('mouseup', up); if (drag) { drag = null; m.dragPan.enable() } }
  const click = (e: MapMouseEvent) => {
    if (o.onClick?.(e)) return
    if (hits(e).length) return
    const { lat, lng } = e.lngLat
    const p = usePlan.getState()
    if (o.editing()) {
      if (p.layer === 'mission') plan.addWaypoint(lat, lng)
      else if (p.layer === 'rally') plan.addRally(lat, lng, p.defaultAlt)
    } else if (p.selected.length) usePlan.setState({ selected: [] })
  }
  m.on('mousedown', down); m.on('mousemove', move); m.on('mouseup', up); m.on('click', click)
  const dispose = onDispose(m, () => { m.off('mousedown', down); m.off('mousemove', move); m.off('mouseup', up); m.off('click', click); up() })
  return { dispose, dragging: () => !!drag }
}
