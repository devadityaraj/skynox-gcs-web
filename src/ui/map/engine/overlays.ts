// GeoJSON overlay sources/layers and the plan layers (mission, fence, fence return, rally, survey, home) for any map instance.
import * as maplibregl from 'maplibre-gl'
import type { AddLayerObject, GeoJSONSource, Map as MlMap } from 'maplibre-gl'
import { alpha, onThemeChange, token } from '../../theme/themes'
import { gcs } from '../../state/app'
import { usePlan, plan } from '../../mission/planStore'
import { fc, missionLine, missionFeatures, fenceFeatures, fenceVertexFeatures, fenceReturnFeature, rallyFeatures, surveyFeature, type FC } from './geojson'
import { onDispose } from './style'

export type OverlayKind = 'nofly' | 'fence' | 'fence-return' | 'survey' | 'mission' | 'trail' | 'gcs-line' | 'rally' | 'measure' | 'draw' | 'offline' | 'adsb'
const SOURCES: Record<OverlayKind, string[]> = {
  nofly: ['nofly'], fence: ['fence', 'fence-vtx'], 'fence-return': ['fence-return'], survey: ['survey'], mission: ['mission-line', 'mission-pts'], trail: ['trail', 'others-trail'],
  'gcs-line': ['gcs-line'], rally: ['rally'], measure: ['measure'], draw: ['draw'], offline: ['offline'], adsb: ['adsb'],
}
export const ALL_OVERLAYS = Object.keys(SOURCES) as OverlayKind[]

/** Every overlay layer in draw order (first = bottom), tagged with its kind. Colours are read from tokens when added. */
function layers(): [OverlayKind, AddLayerObject][] {
  const accent = token('accent'), panel = token('panel'), crit = token('crit')
  return [
    ['nofly', { id: 'nofly-fill', type: 'fill', source: 'nofly', paint: { 'fill-color': crit, 'fill-opacity': 0.14 } }],
    ['nofly', { id: 'nofly-line', type: 'line', source: 'nofly', paint: { 'line-color': crit, 'line-width': 1.5, 'line-dasharray': [3, 2] } }],
    ['fence', { id: 'fence-fill', type: 'fill', source: 'fence', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': ['case', ['get', 'inclusion'], 0.06, 0.18] } }],
    ['fence', { id: 'fence-line', type: 'line', source: 'fence', paint: { 'line-color': ['get', 'color'], 'line-width': 2.2, 'line-dasharray': [2, 1.5] } }],
    // highlighted zone (highlightFence): solid, thicker outline over the dashed one
    ['fence', { id: 'fence-hl', type: 'line', source: 'fence', filter: ['==', ['get', 'id'], ''], paint: { 'line-color': ['get', 'color'], 'line-width': 4.5 } }],
    ['fence', { id: 'fence-vtx', type: 'circle', source: 'fence-vtx', paint: { 'circle-radius': 5, 'circle-color': ['get', 'color'], 'circle-stroke-color': panel, 'circle-stroke-width': 1.5 } }],
    ['survey', { id: 'survey-line', type: 'line', source: 'survey', paint: { 'line-color': accent, 'line-width': 1.5, 'line-opacity': 0.8 } }],
    // panel-coloured casings under the route and the trail keep them legible on satellite imagery (dark in Night)
    ['mission', { id: 'mission-casing', type: 'line', source: 'mission-line', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': alpha(panel, 0.85), 'line-width': 6 } }],
    ['mission', { id: 'mission-line', type: 'line', source: 'mission-line', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': token('map-path'), 'line-width': 3, 'line-opacity': 0.9 } }],
    ['mission', { id: 'mission-arrows', type: 'line', source: 'mission-line', paint: { 'line-color': panel, 'line-width': 1, 'line-opacity': 0.7, 'line-dasharray': [0.5, 6] } }],
    ['trail', { id: 'others-trail', type: 'line', source: 'others-trail', paint: { 'line-color': token('text-faint'), 'line-width': 2, 'line-opacity': 0.5 } }],
    ['trail', { id: 'trail-casing', type: 'line', source: 'trail', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-width': 6, 'line-gradient': ['interpolate', ['linear'], ['line-progress'], 0, alpha(panel, 0), 0.6, alpha(panel, 0.5), 1, alpha(panel, 0.85)] } }],
    ['trail', { id: 'trail', type: 'line', source: 'trail', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-width': 3.5, 'line-gradient': ['interpolate', ['linear'], ['line-progress'], 0, alpha(accent, 0), 0.6, alpha(accent, 0.45), 1, token('map-trail')] } }],
    ['gcs-line', { id: 'gcs-line', type: 'line', source: 'gcs-line', paint: { 'line-color': token('map-gcs'), 'line-width': 1.5, 'line-dasharray': [4, 3], 'line-opacity': 0.9 } }],
    ['rally', { id: 'rally', type: 'circle', source: 'rally', paint: { 'circle-radius': 8, 'circle-color': token('map-rally'), 'circle-stroke-color': panel, 'circle-stroke-width': 2 } }],
    ['fence-return', { id: 'fence-return', type: 'symbol', source: 'fence-return', layout: { 'icon-image': ['get', 'icon'], 'icon-allow-overlap': true, 'icon-ignore-placement': true } }],
    ['mission', { id: 'mission-pts', type: 'symbol', source: 'mission-pts', layout: { 'icon-image': ['get', 'icon'], 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'symbol-sort-key': ['get', 'seq'] } }],
    ['measure', { id: 'measure-line', type: 'line', source: 'measure', paint: { 'line-color': panel, 'line-width': 2, 'line-dasharray': [2, 2] } }],
    ['measure', { id: 'measure-pts', type: 'circle', source: 'measure', filter: ['==', '$type', 'Point'], paint: { 'circle-radius': 4, 'circle-color': panel, 'circle-stroke-color': token('text'), 'circle-stroke-width': 1 } }],
    ['draw', { id: 'draw-fill', type: 'fill', source: 'draw', filter: ['==', '$type', 'Polygon'], paint: { 'fill-color': accent, 'fill-opacity': 0.12 } }],
    ['draw', { id: 'draw-line', type: 'line', source: 'draw', paint: { 'line-color': accent, 'line-width': 2 } }],
    ['draw', { id: 'draw-pts', type: 'circle', source: 'draw', filter: ['==', '$type', 'Point'], paint: { 'circle-radius': 5, 'circle-color': accent, 'circle-stroke-color': panel, 'circle-stroke-width': 1 } }],
    ['offline', { id: 'offline-fill', type: 'fill', source: 'offline', paint: { 'fill-color': token('text-dim'), 'fill-opacity': 0.15 } }],
    ['offline', { id: 'offline-line', type: 'line', source: 'offline', paint: { 'line-color': token('text-dim'), 'line-width': 2 } }],
    ['adsb', { id: 'adsb', type: 'circle', source: 'adsb', paint: { 'circle-radius': 6, 'circle-color': ['case', ['<', ['get', 'dist'], 2000], crit, token('warn')], 'circle-stroke-color': panel, 'circle-stroke-width': 1 } }],
  ]
}

/** Adds the requested overlay sources (empty) and layers; call after the style has loaded. Skips what already exists and keeps draw order across calls. */
export function addOverlays(m: MlMap, which: OverlayKind[] = ALL_OVERLAYS) {
  for (const k of which) for (const id of SOURCES[k]) if (!m.getSource(id)) m.addSource(id, { type: 'geojson', data: fc(), lineMetrics: id === 'trail' })
  const all = layers()
  all.forEach(([k, l], i) => { if (which.includes(k) && !m.getLayer(l.id)) m.addLayer(l, all.slice(i + 1).find(([, n]) => m.getLayer(n.id))?.[1].id) })
  if (!themed.has(m)) { themed.add(m); onDispose(m, onThemeChange(() => repaintOverlays(m))) }
}

const themed = new WeakSet<MlMap>()
/** Light / Night switch: re-apply every existing overlay layer's paint from the new tokens. */
function repaintOverlays(m: MlMap) {
  for (const [, l] of layers()) {
    if (!m.getLayer(l.id) || !('paint' in l) || !l.paint) continue
    for (const [k, v] of Object.entries(l.paint)) m.setPaintProperty(l.id, k as Parameters<MlMap['setPaintProperty']>[1], v)
  }
}

/** Replace a GeoJSON source's data; no-op when this map doesn't have that overlay. */
export const setData = (m: MlMap, id: string, data: FC) => { (m.getSource(id) as GeoJSONSource | undefined)?.setData(data) }

/** Highlights one fence zone's outline by id (null: none); no-op without the fence overlay. */
export const highlightFence = (m: MlMap, id: string | null) => { if (m.getLayer('fence-hl')) m.setFilter('fence-hl', ['==', ['get', 'id'], id ?? '']) }

/**
 * Keeps mission, fence, fence return point, rally, survey preview and the home marker in sync with the plan (on every change and every 3 s). Returns dispose().
 * Home: `prefer: 'plan'` (planning maps, default) shows the plan's home, else the vehicle's; `'vehicle'` (flight map) shows the vehicle's
 * real home (the RTL point; not draggable, "Set home here" changes it), else the plan's. Dragging sets the plan home.
 */
export function attachPlanOverlays(m: MlMap, o: { prefer?: 'plan' | 'vehicle' } = {}): () => void {
  let home: maplibregl.Marker | null = null, dragging = false
  const render = () => {
    const p = usePlan.getState()
    setData(m, 'mission-line', missionLine(p))
    setData(m, 'mission-pts', missionFeatures(p, p.selected, token))
    setData(m, 'fence', fenceFeatures(p.fence, token))
    setData(m, 'fence-vtx', fenceVertexFeatures(p.fence, token))
    setData(m, 'fence-return', fenceReturnFeature(p.fenceReturn, token))
    setData(m, 'rally', rallyFeatures(p.rally))
    setData(m, 'survey', surveyFeature(p.surveyPreview))
    const vh = gcs.active?.state.home
    const h = o.prefer === 'vehicle' ? vh ?? p.home : p.home ?? vh
    if (!h) { home?.remove(); home = null; return }
    if (!home) {
      const e = document.createElement('div')
      e.className = 'home-marker'
      e.textContent = 'H'
      const mk = home = new maplibregl.Marker({ element: e, draggable: true }).setLngLat([h.lon, h.lat]).addTo(m)
      mk.on('dragstart', () => { dragging = true })
      mk.on('dragend', () => { dragging = false; const ll = mk.getLngLat(); plan.setHome(ll.lat, ll.lng, (usePlan.getState().home ?? gcs.active?.state.home)?.alt ?? 0) })
    }
    if (!dragging) home.setLngLat([h.lon, h.lat])
    home.setDraggable(!(o.prefer === 'vehicle' && vh)) // a dragged vehicle home would snap back on the next render
  }
  render()
  const unsub = usePlan.subscribe(render)
  const unTheme = onThemeChange(render) // feature colours (zones, waypoint rings) come from tokens
  const t = setInterval(render, 3000)
  return onDispose(m, () => { unsub(); unTheme(); clearInterval(t); home?.remove() })
}

/** No-fly overlay from user-supplied GeoJSON files (broken files are skipped). Returns cancel(): a cancelled load, or one whose map was removed meanwhile, never touches the map. */
export function loadNoFly(m: MlMap, paths: string[]): () => void {
  let live = true
  const cancel = onDispose(m, () => { live = false })
  ;(async () => {
    const feats: GeoJSON.Feature[] = []
    const { files } = await import('../../platform/bridge')
    for (const f of paths) {
      try { const j = JSON.parse(await files.readText(f)); feats.push(...(j.features ?? [j])) } catch { /* ignore broken file */ }
    }
    if (live) { setData(m, 'nofly', fc(feats)); cancel() }
  })()
  return cancel
}
