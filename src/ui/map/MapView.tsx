// Flight-screen map: composes the shared engine (./engine) with the flight toolbar, layer menu, tool modes (global useApp.mapAction) and context menu.
import { useEffect, useRef, useState } from 'react'
import type { Map as MlMap, MapMouseEvent } from 'maplibre-gl'
import { Crosshair, Layers, LocateFixed, Navigation, Plane, Ruler, Download, Mountain, Radar, Target, Home, MapPin, Copy, Orbit, Eye, Flag, X } from 'lucide-react'
import { claimMapRef } from './mapRef'
import { createMap, applyBaseLayer, setScaleUnits, BASE_LAYERS } from './engine/style'
import { addOverlays, attachPlanOverlays, loadNoFly, setData } from './engine/overlays'
import { attachVehicleMarkers, attachLiveOverlays, attachFirstFixJump } from './engine/live'
import { attachPlanEditing, isTextInput } from './engine/editing'
import { measureFeatures, drawFeatures, addVertex } from './engine/geojson'
import { useSettings } from '../state/settings'
import { gcs, useApp, toast, promptDialog } from '../state/app'
import { bus } from '../state/commands'
import { usePlan, plan } from '../mission/planStore'
import { useGcsPos } from '../services/gcsLocation'
import { bearing, distance, formatCoord, type LatLon } from '../../core/util/geo'
import { fmt } from '../../core/units'
import { Button, cls } from '../components/ui'
import { hasOpenDialog } from '../components/dialogStack'
import { OfflineMapDialog } from './OfflineMapDialog'

export default function MapView() {
  const el = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(false)
  const [layerMenu, setLayerMenu] = useState(false)
  const [ctx, setCtx] = useState<{ x: number; y: number; lat: number; lon: number } | null>(null)
  const [measure, setMeasure] = useState<LatLon[]>([])
  const [drawPts, setDrawPts] = useState<LatLon[]>([])
  const [offlineBox, setOfflineBox] = useState<[number, number, number, number] | null>(null)
  const map = useRef<MlMap | null>(null)
  const settings = useSettings((s) => s.map)
  const setPath = useSettings((s) => s.setPath)
  const mapAction = useApp((s) => s.mapAction)
  const drawRef = useRef(drawPts); drawRef.current = drawPts
  const actionRef = useRef(mapAction); actionRef.current = mapAction
  const measureRef = useRef(measure.length); measureRef.current = measure.length
  const units = useSettings((s) => s.units)
  const coordFmt = useSettings((s) => s.coordFormat)

  // ---------- init: this is the main map, so it owns mapRef ----------
  useEffect(() => {
    const s = useSettings.getState()
    const v = gcs.active
    const m = createMap(el.current!, { center: v?.state.pos.valid ? [v.state.pos.lon, v.state.pos.lat] : [78.9629, 20.5937], zoom: v?.state.pos.valid ? 16 : 4, base: s.map, units: s.units })
    m.on('load', () => { addOverlays(m); setReady(true) })
    // the canvas reaches up under the glass top bar (flight.css): keep centring and follow in the visible part
    m.setPadding({ top: -el.current!.offsetTop, bottom: 0, left: 0, right: 0 })
    map.current = m
    const release = claimMapRef(m)
    attachFirstFixJump(m) // centre on the vehicle the first time it gets a position; disposed by m.remove()
    return () => { m.remove(); release() }
  }, [])
  useEffect(() => { if (map.current) setScaleUnits(map.current, units) }, [units])

  // ---------- base layer / terrain ----------
  useEffect(() => {
    const m = map.current
    if (!m || !ready) return
    applyBaseLayer(m, settings)
  }, [ready, settings.provider, settings.labels, settings.terrain3d, settings.hillshade, settings.customProviders])

  // ---------- plan overlays + home marker ----------
  useEffect(() => {
    const m = map.current
    if (!m || !ready) return
    return attachPlanOverlays(m, { prefer: 'vehicle' }) // in flight the H marker is the vehicle's real home (RTL point)
  }, [ready])

  // ---------- no-fly overlays from user-supplied GeoJSON ----------
  useEffect(() => {
    const m = map.current
    if (!m || !ready) return
    return loadNoFly(m, settings.noFlyGeojson)
  }, [ready, settings.noFlyGeojson])

  // ---------- measure / draw overlays ----------
  useEffect(() => { const m = map.current; if (m && ready) setData(m, 'measure', measureFeatures(measure)) }, [measure, ready])
  useEffect(() => { const m = map.current; if (m && ready) setData(m, 'draw', drawFeatures(drawPts, mapAction.kind)) }, [drawPts, ready, mapAction.kind])
  useEffect(() => { setDrawPts([]) }, [mapAction.kind])

  // ---------- vehicles, live layers, interactions ----------
  useEffect(() => {
    const m = map.current
    if (!m || !ready) return
    // tool clicks (global mapAction) run before plan editing
    const toolClick = (e: MapMouseEvent) => {
      setCtx(null)
      const { lat, lng } = e.lngLat
      const act = actionRef.current
      if (act.kind === 'measure') { setMeasure((q) => [...q, { lat, lon: lng }]); return true }
      if (act.kind === 'pick-point') { act.cb?.({ lat, lon: lng }); useApp.setState({ mapAction: { kind: null } }); return true }
      if (act.kind === 'draw-offline') {
        const pts = addVertex(drawRef.current, { lat, lon: lng }, e.originalEvent.detail)
        if (pts.length === 2) {
          setOfflineBox([Math.min(pts[0].lon, pts[1].lon), Math.min(pts[0].lat, pts[1].lat), Math.max(pts[0].lon, pts[1].lon), Math.max(pts[0].lat, pts[1].lat)])
          useApp.setState({ mapAction: { kind: null } })
        }
        setDrawPts(pts)
        return true
      }
      if (act.kind === 'draw-fence' || act.kind === 'draw-survey') { setDrawPts((q) => addVertex(q, { lat, lon: lng }, e.originalEvent.detail)); return true }
      return false
    }
    const edit = attachPlanEditing(m, { mode: () => actionRef.current.kind, editing: () => usePlan.getState().editing, onClick: toolClick })
    const vehicles = attachVehicleMarkers(m)
    const live = attachLiveOverlays(m, { follow: () => useSettings.getState().map.follow && !edit.dragging(), onUserPan: () => { if (useSettings.getState().map.follow) useSettings.getState().setPath('map.follow', false) } })
    const dbl = (e: Pick<MapMouseEvent, 'preventDefault'>) => {
      const act = actionRef.current
      if ((act.kind === 'draw-fence' || act.kind === 'draw-survey') && drawRef.current.length >= 3) {
        e.preventDefault()
        act.cb?.(drawRef.current)
        setDrawPts([])
        useApp.setState({ mapAction: { kind: null } })
      }
    }
    const context = (e: MapMouseEvent) => {
      e.preventDefault()
      setCtx({ x: e.point.x, y: e.point.y, lat: e.lngLat.lat, lon: e.lngLat.lng })
    }
    m.on('dblclick', dbl); m.on('contextmenu', context)
    // capture phase, before the dialog stack. This map sits under every dialog, so its keys are off while one is open;
    // otherwise Esc that cancels a tool calls preventDefault
    const key = (ev: KeyboardEvent) => {
      if (ev.defaultPrevented || isTextInput(ev.target) || hasOpenDialog()) return
      if (ev.key === 'Escape') {
        if (actionRef.current.kind || drawRef.current.length || measureRef.current) ev.preventDefault()
        setMeasure([]); setDrawPts([]); setCtx(null); useApp.setState({ mapAction: { kind: null } })
      }
      if (ev.key === 'Enter') dbl({ preventDefault() {} })
    }
    window.addEventListener('keydown', key, true)
    return () => { edit.dispose(); vehicles(); live(); m.off('dblclick', dbl); m.off('contextmenu', context); window.removeEventListener('keydown', key, true) }
  }, [ready])

  const run = (cmd: string, args: any) => { setCtx(null); bus.run(cmd, args).then((r) => toast('ok', bus.get(cmd)!.title, typeof r === 'string' ? r : undefined, 2500)).catch((e) => { if (!/cancelled/.test(e.message)) toast('crit', bus.get(cmd)!.title, e.message) }) }
  const measureTotal = measure.reduce((a, q, i) => a + (i ? distance(measure[i - 1], q) : 0), 0)

  const toggleFollow = () => {
    const next = !settings.follow
    setPath('map.follow', next)
    if (next) {
      const v = gcs.active
      if (v?.state.pos.valid) {
        map.current?.easeTo({ center: [v.state.pos.lon, v.state.pos.lat], zoom: Math.max(map.current.getZoom(), 16), duration: 700 })
      } else {
        toast('info', 'Follow enabled', 'Map will jump to the vehicle as soon as a GPS position arrives.')
      }
    }
  }

  return (
    <div className="map-wrap">
      <div ref={el} className="map" />
      <button
        type="button"
        className={cls('map-follow-pill', settings.follow && 'on')}
        aria-pressed={settings.follow}
        onClick={toggleFollow}
        title={settings.follow ? 'Following vehicle — click to unlock' : 'Jump to vehicle and follow as it moves'}
      >
        <Navigation size={14} aria-hidden />
        <span>{settings.follow ? 'Following' : 'Follow'}</span>
        {settings.follow && <i className="map-follow-dot" aria-hidden />}
      </button>
      <div className="map-tools glass frosted flat">
        <Button size="sm" iconOnly tip="Map layers" tipPos="left" onClick={() => setLayerMenu(!layerMenu)} active={layerMenu}><Layers size={16} /></Button>
        <Button size="sm" iconOnly tip="Follow vehicle" tipPos="left" active={settings.follow} onClick={toggleFollow}><Navigation size={16} /></Button>
        <Button size="sm" iconOnly tip="Centre on vehicle" tipPos="left" onClick={() => { const v = gcs.active; if (v?.state.pos.valid) map.current?.easeTo({ center: [v.state.pos.lon, v.state.pos.lat], zoom: Math.max(map.current.getZoom(), 16) }); else toast('info', 'No vehicle position yet') }}><Plane size={16} /></Button>
        <Button size="sm" iconOnly tip="Centre on GCS (you)" tipPos="left" onClick={() => { const g = useGcsPos.getState().pos; if (g) map.current?.easeTo({ center: [g.lon, g.lat], zoom: 16 }); else toast('info', 'GCS position unknown', useGcsPos.getState().error ?? 'Set it in Settings → GCS location') }}><LocateFixed size={16} /></Button>
        <Button size="sm" iconOnly tip="Measure distance (Esc to clear)" tipPos="left" active={mapAction.kind === 'measure'} onClick={() => { setMeasure([]); useApp.setState({ mapAction: { kind: mapAction.kind === 'measure' ? null : 'measure' } }) }}><Ruler size={16} /></Button>
        <Button size="sm" iconOnly tip="Download offline maps: click two corners" tipPos="left" active={mapAction.kind === 'draw-offline'} onClick={() => useApp.setState({ mapAction: { kind: mapAction.kind === 'draw-offline' ? null : 'draw-offline', hint: 'Click two opposite corners of the area to download' } })}><Download size={16} /></Button>
        <Button size="sm" iconOnly tip="3D terrain" tipPos="left" active={settings.terrain3d} onClick={() => setPath('map.terrain3d', !settings.terrain3d)}><Mountain size={16} /></Button>
        <Button size="sm" iconOnly tip="ADS-B traffic" tipPos="left" active={settings.showAdsb} onClick={() => setPath('map.showAdsb', !settings.showAdsb)}><Radar size={16} /></Button>
      </div>
      {layerMenu && (
        <div className="map-layer-menu glass">
          <div className="label">Base map</div>
          {[...BASE_LAYERS, ...settings.customProviders.map((p) => ({ id: p.id, label: p.name }))].map((l) => {
            const on = l.id === 'hybrid' ? settings.provider === 'satellite' && settings.labels : l.id === 'satellite' ? settings.provider === 'satellite' && !settings.labels : settings.provider === l.id
            return <button key={l.id} className={cls('btn sm', on && 'active')} onClick={() => { if (l.id === 'hybrid') { setPath('map.provider', 'satellite'); setPath('map.labels', true) } else { setPath('map.provider', l.id); if (l.id === 'satellite') setPath('map.labels', false) } }}>{l.label}</button>
          })}
          <div className="sep" />
          <button className={cls('btn sm', settings.hillshade && 'active')} onClick={() => setPath('map.hillshade', !settings.hillshade)}>Hillshade</button>
          <button className={cls('btn sm', settings.offline && 'active')} onClick={() => setPath('map.offline', !settings.offline)}>Offline only</button>
        </div>
      )}
      {mapAction.kind && (
        <div className="map-hint glass">
          <span>{mapAction.hint ?? (mapAction.kind === 'measure' ? 'Click points to measure. Esc to clear.' : mapAction.kind === 'draw-fence' || mapAction.kind === 'draw-survey' ? 'Click to add vertices, double-click or Enter to finish, Esc to cancel.' : 'Click on the map')}</span>
          <Button size="xs" variant="ghost" tip="Clear the drawing / measurement" onClick={() => { setDrawPts([]); setMeasure([]); useApp.setState({ mapAction: { kind: null } }) }}><X size={12} /></Button>
        </div>
      )}
      {measure.length > 1 && (
        <div className="map-measure glass mono">
          {fmt(measureTotal, 'distance', units, 1)} · {bearing(measure[measure.length - 2], measure[measure.length - 1]).toFixed(1)}°
          <span className="dim small"> ({measure.length - 1} segments)</span>
        </div>
      )}
      {ctx && (
        <div className="map-ctx glass" style={{ left: ctx.x, top: ctx.y + (el.current?.offsetTop ?? 0) }} onMouseLeave={() => setCtx(null)}>
          <div className="mono tiny dim" style={{ padding: '4px 8px' }}>{formatCoord(ctx.lat, ctx.lon, coordFmt)}</div>
          <button onClick={() => run('vehicle.flyTo', { lat: ctx.lat, lon: ctx.lon })}><Target size={14} /> Fly here (Guided)</button>
          <button onClick={async () => { setCtx(null); const r = await promptDialog({ title: 'Fly here at altitude', fields: [{ key: 'alt', label: 'Altitude above home', type: 'number', value: Math.round(gcs.active?.state.pos.relAlt || 20), unit: 'm' }] }); if (r) run('vehicle.flyTo', { lat: ctx.lat, lon: ctx.lon, altitude: r.alt }) }}><Target size={14} /> Fly here at altitude…</button>
          <button onClick={async () => { setCtx(null); const r = await promptDialog({ title: 'Orbit here', fields: [{ key: 'radius', label: 'Radius', type: 'number', value: 30, unit: 'm' }, { key: 'speed', label: 'Speed', type: 'number', value: 3, unit: 'm/s' }] }); if (r) run('vehicle.orbit', { lat: ctx.lat, lon: ctx.lon, radius: r.radius, speed: r.speed }) }}><Orbit size={14} /> Orbit here…</button>
          <button onClick={() => { setCtx(null); plan.addWaypoint(ctx.lat, ctx.lon) }}><MapPin size={14} /> Add waypoint</button>
          <button onClick={() => { setCtx(null); plan.addRally(ctx.lat, ctx.lon) }}><Flag size={14} /> Add rally point</button>
          <button onClick={() => run('vehicle.setRoi', { lat: ctx.lat, lon: ctx.lon })}><Eye size={14} /> Set ROI (point camera)</button>
          <button onClick={() => run('vehicle.setHome', { lat: ctx.lat, lon: ctx.lon })}><Home size={14} /> Set home here</button>
          <button onClick={() => { setCtx(null); setMeasure([{ lat: ctx.lat, lon: ctx.lon }]); useApp.setState({ mapAction: { kind: 'measure' } }) }}><Ruler size={14} /> Measure from here</button>
          <button onClick={() => { setCtx(null); useSettings.getState().setPath('gcsLocation', { ...useSettings.getState().gcsLocation, source: 'manual', lat: ctx.lat, lon: ctx.lon }) }}><Crosshair size={14} /> Set GCS position here</button>
          <button onClick={() => { setCtx(null); navigator.clipboard.writeText(`${ctx.lat.toFixed(7)}, ${ctx.lon.toFixed(7)}`); toast('ok', 'Coordinates copied', undefined, 1500) }}><Copy size={14} /> Copy coordinates</button>
        </div>
      )}
      {offlineBox && <OfflineMapDialog bbox={offlineBox} onClose={() => { setOfflineBox(null); setDrawPts([]) }} />}
    </div>
  )
}
