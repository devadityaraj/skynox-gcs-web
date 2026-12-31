import { useMemo, useState } from 'react'
import type { Map as MlMap, MapMouseEvent } from 'maplibre-gl'
import { Upload, Download, Trash2, Hexagon, OctagonX, CircleDot, Ban, Flag, MapPin, Crosshair, Move, Plus, Minus, ArrowLeftRight, AlertTriangle, XCircle, CheckCircle2 } from 'lucide-react'
import { usePlan, plan, uploadPlan, downloadPlan } from '../../mission/planStore'
import { insertVertexAfter, insertVertexAt, deleteVertex, translateZone } from '../../mission/planGeometry'
import { validateFence } from '../../../core/fence'
import type { FenceZone } from '../../../core/missionPlan'
import { useActiveVehicle, useV } from '../../hooks/useVehicle'
import { NeedVehicle, ParamSection } from '../paramUi'
import { Button, NumberInput, Section, Kv, Progress, Empty, clickOnKey, cls } from '../../components/ui'
import { toast, useApp, confirmDialog } from '../../state/app'
import { polygonArea, pathLength, distance, type LatLon } from '../../../core/util/geo'
import { fmt } from '../../../core/units'
import { useSettings } from '../../state/settings'
import PlanMap, { type PlanTool, type PlanMapHit, type PlanMapMenuItem } from '../../map/PlanMap'
import { planBounds } from '../../map/engine/geojson'
import type { OverlayKind } from '../../map/engine/overlays'
import type { EditableLayer } from '../../map/engine/editing'

// the mission is faint, read-only context here (onReady); its editing lives in the Mission tab
const OVERLAYS: OverlayKind[] = ['fence', 'fence-return', 'rally', 'mission', 'trail', 'gcs-line']
const EDITABLE: EditableLayer[] = ['fence-vtx', 'fence-return', 'rally']
const TB = { size: 'sm' as const, iconOnly: true, tipPos: 'right' }
const zoneName = (z: FenceZone, i: number) => `zone ${i + 1} (${z.inclusion ? 'keep-in' : 'no-fly'} ${z.kind})`
const setReturnPoint = (p: LatLon) => plan.setFenceReturn(p.lat, p.lon)

export default function GeofenceTab() {
  const s = usePlan()
  const v = useActiveVehicle()
  const units = useSettings((x) => x.units)
  const posValid = useV((x) => x.pos.valid) ?? false
  const vHome = useV((x) => x.home)
  const [tool, setTool] = useState<PlanTool | null>(null)
  const [map, setMap] = useState<MlMap | null>(null)
  const [selZone, setSelZone] = useState<string | null>(null)
  const home = s.home ?? vHome ?? null
  const issues = useMemo(() => validateFence({ fence: s.fence, home, fenceReturn: s.fenceReturn }), [s.fence, s.fenceReturn, home])
  const errors = issues.filter((x) => x.severity === 'error')
  const zoneIssue = new Map(issues.filter((x) => x.zoneId).map((x) => [x.zoneId!, x.severity]))

  const run = (fn: () => Promise<string>) => fn().then((m) => toast('ok', m)).catch((e) => toast('crit', 'Geofence', e.message))
  const uploadFence = async () => {
    if (errors.length && !(await confirmDialog({ title: 'Upload a fence with errors?', message: `${errors.length} error(s), e.g. "${errors[0].message}" The vehicle may reject this fence or enforce it in unexpected ways.`, risk: 'risky', actor: 'user', danger: true, confirmLabel: 'Upload anyway' }))) return
    run(() => uploadPlan('fence', undefined, { force: errors.length > 0 })) // force only past the errors confirmed above
  }
  const focusZone = (id: string) => {
    setSelZone(id)
    const z = usePlan.getState().fence.find((x) => x.id === id)
    const b = z && planBounds({ home: null, items: [], fence: [z], fenceReturn: null, rally: [] })
    if (b) map?.fitBounds(b, { padding: 60, maxZoom: 18, duration: 400 })
  }
  const startTool = (kind: PlanTool['kind'], hint: string, done: (pts: LatLon[]) => void) => setTool({ kind, hint, onDone: (pts) => { setTool(null); done(pts) }, onCancel: () => setTool(null) })
  const drawPoly = (incl: boolean) => startTool('polygon', `Click the ${incl ? 'keep-in' : 'no-fly'} polygon corners, double-click or Enter to finish.`, (pts) => {
    setSelZone(plan.addFencePolygon(pts, incl).id)
    toast('ok', `${incl ? 'Keep-in' : 'No-fly'} polygon added`, `${pts.length} vertices`)
  })
  // radius = distance from the centre click to the edge click; an edge click under 5 m from the centre falls back to 150 m keep-in / 50 m no-fly
  // (the 2nd click of a double-click is ignored by the tool, so it never gives a zero radius)
  const drawCircle = (incl: boolean) => startTool('circle', `Click the ${incl ? 'keep-in' : 'no-fly'} circle centre, then a point on its edge.`, ([c, e]) => {
    const r = Math.round(distance(c, e))
    setSelZone(plan.addFenceCircle(c, r >= 5 ? r : incl ? 150 : 50, incl).id)
  })
  const circleAtVehicle = () => { if (v?.state.pos.valid) setSelZone(plan.addFenceCircle({ lat: v.state.pos.lat, lon: v.state.pos.lon }, 150, true).id) }
  const pickReturn = () => startTool('point', 'Click the fence return point.', ([p]) => setReturnPoint(p))
  const pickRally = () => startTool('point', 'Click a rally point (alternative RTL destination).', ([p]) => plan.addRally(p.lat, p.lon, usePlan.getState().defaultAlt))
  // the zone is re-read on the click: it may have been edited (vertex drag, undo…) while the tool was armed
  const moveZone = (z: FenceZone, i: number) => {
    setSelZone(z.id)
    startTool('point', `Click the new centre of ${zoneName(z, i)}.`, ([p]) => { const cur = usePlan.getState().fence.find((x) => x.id === z.id); if (cur) plan.updateFence(z.id, translateZone(cur, p)) })
  }
  const deleteZone = (id: string) => { plan.removeFence(id); if (selZone === id) setSelZone(null) }

  const menu = (hit: PlanMapHit): PlanMapMenuItem[] => {
    const f = hit.feature, p = usePlan.getState(), at = { lat: hit.lat, lon: hit.lon }
    if (f?.layer === 'rally') return [{ label: 'Delete rally point', icon: <Trash2 size={14} />, danger: true, onClick: () => plan.removeRally(f.id) }]
    const i = f ? p.fence.findIndex((z) => z.id === f.id) : -1, z = p.fence[i]
    if (!f || !z) return [
      { label: 'Add rally point here', icon: <MapPin size={14} />, onClick: () => plan.addRally(at.lat, at.lon, p.defaultAlt) },
      { label: 'Set fence return point here', icon: <Flag size={14} />, onClick: () => setReturnPoint(at) },
    ]
    const vtx = z.kind === 'polygon' && f.layer === 'fence-vtx' ? f.idx : undefined
    return [
      ...(z.kind === 'polygon' && vtx !== undefined ? [
        { label: 'Insert vertex after', icon: <Plus size={14} />, onClick: () => plan.updateFence(z.id, { points: insertVertexAfter(z.points, vtx) }) },
        { label: 'Delete vertex', icon: <Minus size={14} />, disabled: z.points.length <= 3, hint: z.points.length <= 3 ? 'A polygon needs at least 3 vertices: delete the whole zone instead' : undefined, onClick: () => { const pts = deleteVertex(z.points, vtx); if (pts) plan.updateFence(z.id, { points: pts }) } },
      ] : []),
      ...(z.kind === 'polygon' && (f.layer === 'fence-line' || f.layer === 'fence-fill') ? [{ label: 'Insert vertex here', icon: <Plus size={14} />, onClick: () => plan.updateFence(z.id, { points: insertVertexAt(z.points, at) }) }] : []),
      { label: 'Move zone…', icon: <Move size={14} />, onClick: () => moveZone(z, i) },
      { label: `Make ${z.inclusion ? 'no-fly' : 'keep-in'}`, icon: <ArrowLeftRight size={14} />, onClick: () => plan.updateFence(z.id, { inclusion: !z.inclusion }) },
      { label: `Delete ${zoneName(z, i)}`, icon: <Trash2 size={14} />, danger: true, onClick: () => deleteZone(z.id) },
    ]
  }
  const onReady = (m: MlMap) => {
    for (const id of ['mission-casing', 'mission-line', 'mission-arrows']) if (m.getLayer(id)) m.setPaintProperty(id, 'line-opacity', 0.35)
    if (m.getLayer('mission-pts')) m.setPaintProperty('mission-pts', 'icon-opacity', 0.5)
    setMap(m)
  }
  // clicking a zone on the map selects it in the list
  const onMapClick = (e: MapMouseEvent) => { const f = e.target.queryRenderedFeatures(e.point, { layers: ['fence-fill'] })[0]; setSelZone(f ? String(f.properties!.id) : null); return false }

  return (
    <div className="plan-tab">
      <div className="plan-split">
        <PlanMap overlays={OVERLAYS} editable={EDITABLE} highlightZone={selZone} tool={tool} contextMenu={menu} onReady={onReady} onMapClick={onMapClick}
          toolbar={(
            <div className="pm-tools glass" role="toolbar" aria-label="Geofence tools">
              <Button {...TB} tip="Keep-in polygon" aria-label="Draw keep-in polygon" onClick={() => drawPoly(true)}><Hexagon size={16} /></Button>
              <Button {...TB} tip="No-fly polygon" aria-label="Draw no-fly polygon" onClick={() => drawPoly(false)}><OctagonX size={16} color="var(--crit)" /></Button>
              <Button {...TB} tip="Keep-in circle: centre, then edge" aria-label="Draw keep-in circle" onClick={() => drawCircle(true)}><CircleDot size={16} /></Button>
              <Button {...TB} tip="No-fly circle: centre, then edge" aria-label="Draw no-fly circle" onClick={() => drawCircle(false)}><Ban size={16} color="var(--crit)" /></Button>
              <Button {...TB} tip={posValid ? 'Keep-in circle around the drone' : 'Needs the drone GPS position'} aria-label="Keep-in circle around the drone" disabled={!posValid} onClick={circleAtVehicle}><Crosshair size={16} /></Button>
              <Button {...TB} tip="Set the fence return point" aria-label="Set fence return point" onClick={pickReturn}><Flag size={16} /></Button>
              <Button {...TB} tip="Add a rally point" aria-label="Add rally point" onClick={pickRally}><MapPin size={16} /></Button>
            </div>
          )} />
        <div className="plan-side">
          <Section title={<><Hexagon size={16} />Geofence zones</>} sub={`${s.fence.length} zone(s)${s.lastSync.fence ? ' · synced ' + new Date(s.lastSync.fence).toLocaleTimeString() : ''}`}
            right={<><Button size="sm" variant="primary" icon={<Upload size={13} />} disabled={!v || !!s.transfer || errors.length > 0} tip={errors.length ? 'Fix the errors below, or use Upload anyway' : undefined} onClick={uploadFence}>Upload</Button><Button size="sm" icon={<Download size={13} />} disabled={!v || !!s.transfer} onClick={() => run(() => downloadPlan('fence'))}>Download</Button></>}>
            <div className="row wrap" style={{ gap: 8, marginBottom: 8 }}>
              <span className={cls('badge', s.dirtyKinds.fence ? 'warn' : 'ok')}>{s.dirtyKinds.fence ? 'not uploaded' : s.lastSync.fence ? 'in sync with vehicle' : 'saved'}</span>
              {!v && <span className="tiny dim">Connect a vehicle to upload or download.</span>}
            </div>
            {s.transfer && <div className="col"><Progress value={(100 * s.transfer.done) / Math.max(1, s.transfer.total)} /><span className="tiny dim">{s.transfer.op} {s.transfer.done}/{s.transfer.total}</span></div>}
            {issues.length > 0 ? (
              <div className="plan-issues" role="status" aria-label="Fence checks">
                {issues.map((x, k) => {
                  const body = <>{x.severity === 'error' ? <XCircle size={14} /> : <AlertTriangle size={14} />}<span><b>{x.severity === 'error' ? 'Error' : 'Warning'}:</b> {x.message}</span></>
                  const c = cls('plan-issue', x.severity === 'error' ? 'crit' : 'warn', !!x.zoneId && x.zoneId === selZone && 'on')
                  return x.zoneId ? <button key={k} className={c} onClick={() => focusZone(x.zoneId!)}>{body}</button> : <div key={k} className={c}>{body}</div>
                })}
                {errors.length > 0 && <div className="row"><span className="tiny dim grow">Upload is blocked until the errors are fixed.</span><Button size="sm" variant="danger" disabled={!v || !!s.transfer} onClick={uploadFence}>Upload anyway…</Button></div>}
              </div>
            ) : s.fence.length > 0 && <div className="row small ok" style={{ gap: 6, marginBottom: 8 }}><CheckCircle2 size={14} />Fence checks passed.</div>}
            {s.fence.length ? (
              <table className="tbl">
                <tbody>{s.fence.map((z, i) => (
                  <tr key={z.id} className={cls(selZone === z.id && 'sel')} onClick={() => focusZone(z.id)} tabIndex={0} onKeyDown={clickOnKey} aria-current={selZone === z.id || undefined} style={{ cursor: 'pointer' }}>
                    <td className="num">{zoneIssue.has(z.id) && <AlertTriangle size={12} className={zoneIssue.get(z.id) === 'error' ? 'crit' : 'warn'} aria-label="Has issues" />} {i + 1}</td>
                    <td><span className={cls('badge', z.inclusion ? 'ok' : 'crit')}>{z.inclusion ? 'KEEP-IN' : 'NO-FLY'}</span></td>
                    <td className="small">
                      <div>{z.kind === 'polygon' ? `Polygon · ${z.points.length} vertices` : 'Circle'}</div>
                      <div className="tiny dim">{z.kind === 'polygon' ? `${fmt(polygonArea(z.points), 'area', units)} · perimeter ${fmt(pathLength([...z.points, z.points[0]]), 'distance', units)}` : `${z.center.lat.toFixed(6)}, ${z.center.lon.toFixed(6)}`}</div>
                    </td>
                    <td onClick={(e) => e.stopPropagation()}>{z.kind === 'circle' && <NumberInput value={z.radius} min={5} max={100000} unit="m" onCommit={(r) => plan.updateFence(z.id, { radius: r })} />}</td>
                    <td className="nowrap" onClick={(e) => e.stopPropagation()}>
                      <Button size="xs" onClick={() => plan.updateFence(z.id, { inclusion: !z.inclusion })}>Make {z.inclusion ? 'no-fly' : 'keep-in'}</Button>
                      <Button size="xs" variant="ghost" iconOnly tip="Move: click the new centre" tipPos="left" aria-label={`Move ${zoneName(z, i)}`} onClick={() => moveZone(z, i)}><Move size={12} /></Button>
                      <Button size="xs" variant="ghost" iconOnly aria-label={`Delete ${zoneName(z, i)}`} onClick={() => deleteZone(z.id)}><Trash2 size={12} /></Button>
                    </td>
                  </tr>
                ))}</tbody>
              </table>
            ) : (
              <Empty icon={<Hexagon size={28} />} title="No fence zones">
                <div className="small">Draw a keep-in or no-fly zone with the map tools{v ? ', or Download the fence stored on the vehicle' : ''}.</div>
              </Empty>
            )}
            <div className="row" style={{ marginTop: 8 }}>
              {s.fenceReturn ? <Kv k="Return point" v={`${s.fenceReturn.lat.toFixed(6)}, ${s.fenceReturn.lon.toFixed(6)}`} /> : <span className="small dim grow">No return point set.</span>}
              <Button size="xs" icon={<Flag size={12} />} onClick={pickReturn}>{s.fenceReturn ? 'Move' : 'Set on map'}</Button>
            </div>
          </Section>
          <Section title={<><MapPin size={16} />Rally points</>} sub="RTL goes to the nearest rally point instead of home"
            right={<><Button size="sm" onClick={pickRally}>Add on map</Button><Button size="sm" variant="primary" icon={<Upload size={13} />} disabled={!v || !!s.transfer} onClick={() => run(() => uploadPlan('rally'))}>Upload</Button><Button size="sm" icon={<Download size={13} />} disabled={!v || !!s.transfer} onClick={() => run(() => downloadPlan('rally'))}>Download</Button></>}>
            <span className={cls('badge', s.dirtyKinds.rally ? 'warn' : 'ok')}>{s.dirtyKinds.rally ? 'not uploaded' : s.lastSync.rally ? 'in sync with vehicle' : 'saved'}</span>
            {!s.rally.length && <div className="dim small">No rally points. Add them with the map tool or by right-clicking the map.</div>}
            {s.rally.map((r, i) => (
              <div key={r.id} className="row" style={{ padding: '4px 0', borderBottom: '1px solid var(--border)' }}>
                <b className="mono">R{i + 1}</b><span className="mono small grow">{r.lat.toFixed(6)}, {r.lon.toFixed(6)}</span>
                <NumberInput value={r.alt} unit="m" onCommit={(a) => plan.updateRally(r.id, { alt: a })} />
                <Button size="xs" variant="ghost" iconOnly aria-label={`Delete rally point ${i + 1}`} icon={<Trash2 size={12} />} onClick={() => plan.removeRally(r.id)} />
              </div>
            ))}
          </Section>
        </div>
      </div>
      {v ? <ParamSection title="Fence behaviour" params={['FENCE_ENABLE', 'FENCE_TYPE', 'FENCE_ACTION', 'FENCE_ALT_MAX', 'FENCE_ALT_MIN', 'FENCE_RADIUS', 'FENCE_MARGIN', 'FENCE_TOTAL', 'FENCE_RET_RALLY', 'FENCE_RET_ALT', 'FENCE_AUTOENABLE', 'FENCE_OPTIONS', 'RALLY_LIMIT_KM', 'RALLY_INCL_HOME', 'GF_ACTION', 'GF_MAX_HOR_DIST', 'GF_MAX_VER_DIST', 'GF_SOURCE']} right={<Button size="sm" onClick={() => useApp.getState().openCC('failsafe')}>Failsafe simulator</Button>} />
        : <NeedVehicle what="fence parameters">{null}</NeedVehicle>}
    </div>
  )
}
