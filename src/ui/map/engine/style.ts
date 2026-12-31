// Map creation, inline base style, base-layer switching and waypoint icons shared by every map instance.
import * as maplibregl from 'maplibre-gl'
import type { ControlPosition, Map as MlMap, RasterTileSource, StyleSpecification } from 'maplibre-gl'
import { tileUrl } from '../mapRef' // also runs mapRef's setWorkerUrl side effect, which every map needs
import { onThemeChange, themeId, token, type ThemeId } from '../../theme/themes'

export interface BaseLayer { provider: string; labels: boolean; hillshade: boolean; terrain3d: boolean }

/** Built-in base maps for layer switchers; `hybrid` = satellite + labels. Custom providers are listed by their id. */
export const BASE_LAYERS = [{ id: 'light', label: 'Light' }, { id: 'satellite', label: 'Satellite' }, { id: 'hybrid', label: 'Hybrid' }, { id: 'osm', label: 'Street' }, { id: 'topo', label: 'Terrain' }]
/** Raster paint per base map. "Light" = the OSM tiles (mapRef.tileUrl) muted like CARTO Positron so they sit on the #F7F8FA UI: almost no colour,
 *  darkest ink lifted to grey, flatter contrast; roads and labels stay readable. In the Night theme the same tiles are
 *  inverted (brightness-min > brightness-max) and fully desaturated: neutral black land, lighter grey water, light
 *  labels, matching the black UI; no other tile service. Every other base is drawn as-is in both
 *  themes. Every variant sets the same keys, so switching base or theme resets the previous one. */
export const basePaint = (provider: string, theme: ThemeId = themeId()) => (provider !== 'light'
  ? { 'raster-saturation': 0, 'raster-brightness-min': 0, 'raster-brightness-max': 1, 'raster-contrast': 0, 'raster-hue-rotate': 0, 'raster-opacity': 1 }
  : theme === 'night'
    ? { 'raster-saturation': -1, 'raster-brightness-min': 0.8, 'raster-brightness-max': 0.04, 'raster-contrast': 0.1, 'raster-hue-rotate': 0, 'raster-opacity': 1 }
    : { 'raster-saturation': -0.9, 'raster-brightness-min': 0.22, 'raster-brightness-max': 1, 'raster-contrast': -0.12, 'raster-hue-rotate': 0, 'raster-opacity': 1 })
/** Switcher id ↔ provider + labels. */
export const baseId = (b: Pick<BaseLayer, 'provider' | 'labels'>) => (b.provider === 'satellite' && b.labels ? 'hybrid' : b.provider)
export const baseOf = (id: string): Pick<BaseLayer, 'provider' | 'labels'> => (id === 'hybrid' ? { provider: 'satellite', labels: true } : { provider: id, labels: false })

const labelsOn = (b: Pick<BaseLayer, 'provider' | 'labels'>) => (b.provider === 'satellite' && b.labels ? 'visible' : 'none')

/** Inline style: raster base + labels, raster-dem for hillshade/3D terrain. Overlays are added on load (overlays.ts). */
export const baseStyle = (b: Pick<BaseLayer, 'provider' | 'labels'>): StyleSpecification => ({
  version: 8,
  sources: {
    base: { type: 'raster', tiles: [tileUrl(b.provider)], tileSize: 256, maxzoom: 19, attribution: '© OpenStreetMap contributors, Esri, OpenTopoMap' },
    labels: { type: 'raster', tiles: [tileUrl('labels')], tileSize: 256, maxzoom: 19 },
    dem: { type: 'raster-dem', tiles: [tileUrl('dem')], tileSize: 256, maxzoom: 15, encoding: 'terrarium' },
  },
  layers: [
    { id: 'bg', type: 'background', paint: { 'background-color': token('bg') } },
    { id: 'base', type: 'raster', source: 'base', paint: basePaint(b.provider) },
    { id: 'hillshade', type: 'hillshade', source: 'dem', layout: { visibility: 'none' }, paint: { 'hillshade-exaggeration': 0.35 } },
    { id: 'labels', type: 'raster', source: 'labels', layout: { visibility: labelsOn(b) } },
  ],
})

/** Canvas icon for a waypoint symbol. id: wp|label|ring colour|selected[|sq] — white disc with coloured ring and number; selected = filled, white number; sq = rounded square with a panel border (fence return point). */
function wpIcon(map: MlMap, id: string) {
  const [, label, color, sel, shape] = id.split('|')
  const s = 2, size = 30
  const c = document.createElement('canvas')
  c.width = c.height = size * s
  const g = c.getContext('2d')!
  g.scale(s, s)
  g.beginPath()
  if (shape === 'sq') g.roundRect(4, 4, 22, 22, 6); else g.arc(15, 15, sel === '1' ? 13 : 11, 0, Math.PI * 2)
  g.fillStyle = sel === '1' ? color : token('panel'); g.fill()
  g.lineWidth = sel === '1' ? 3 : 2; g.strokeStyle = shape === 'sq' ? token('panel') : color; g.stroke()
  g.fillStyle = sel === '1' ? token('text-inverse') : color; g.font = `600 ${label.length > 2 ? 9 : 11}px ${token('font')}`; g.textAlign = 'center'; g.textBaseline = 'middle'
  g.fillText(label, 15, 15.5)
  map.addImage(id, { width: c.width, height: c.height, data: new Uint8Array(g.getImageData(0, 0, c.width, c.height).data.buffer) }, { pixelRatio: s })
}
/** Draws `wp|…` icons (geojson.ts missionFeatures) on demand. createMap already calls it; another call adds a second, harmless listener (existing icons are skipped). */
// MapLibre 6 asks a resolver before treating an image as missing; the styleimagemissing event fires only afterwards and
// always logs "could not be loaded", so the resolver is used when the map has one (the event is the fallback).
export const registerWpIcons = (m: MlMap) => {
  const draw = (id: string) => { if (id.startsWith('wp|') && !m.hasImage(id)) wpIcon(m, id) }
  if (typeof m.setMissingStyleImageResolver === 'function') m.setMissingStyleImageResolver(draw)
  else m.on('styleimagemissing', (e: { id: string }) => draw(e.id))
}

const scaleUnit = (units: string) => (units === 'metric' ? 'metric' : units === 'imperial' ? 'imperial' : 'nautical')
const scales = new WeakMap<MlMap, maplibregl.ScaleControl>()
/** Follow a units-setting change on the map's scale bar. */
export const setScaleUnits = (m: MlMap, units: string) => scales.get(m)?.setUnit(scaleUnit(units))

/** New map with the base style, zoom/compass (bottom-right) + scale (`scalePos`, default bottom-right) controls and the waypoint icon factory. */
export function createMap(container: HTMLElement, o: { center: [number, number]; zoom: number; base: Pick<BaseLayer, 'provider' | 'labels'>; units: string; scalePos?: ControlPosition }): MlMap {
  const m = new maplibregl.Map({ container, attributionControl: { compact: true }, center: o.center, zoom: o.zoom, maxPitch: 75, fadeDuration: 150, style: baseStyle(o.base) })
  m.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right')
  const scale = new maplibregl.ScaleControl({ maxWidth: 120, unit: scaleUnit(o.units) })
  m.addControl(scale, o.scalePos ?? 'bottom-right')
  scales.set(m, scale)
  providers.set(m, o.base.provider)
  registerWpIcons(m)
  onDispose(m, onThemeChange(() => retheme(m)))
  return m
}

const providers = new WeakMap<MlMap, string>()
const setBasePaint = (m: MlMap, provider: string) => {
  const paint = basePaint(provider)
  for (const k of Object.keys(paint) as (keyof typeof paint)[]) m.setPaintProperty('base', k, paint[k])
}
/** Light / Night switch: background, base paint, and the waypoint icons (their disc colour is baked into the cached
 *  image, so they are dropped and redrawn on demand by styleimagemissing). Overlays re-theme themselves (overlays.ts). */
function retheme(m: MlMap) {
  // not isStyleLoaded(): that is false whenever a tile or setData is pending (almost always on the live map), and 'load'
  // never fires again. Only a map whose style has not been built yet waits for 'load'.
  if (!m.getLayer('bg')) { m.once('load', () => retheme(m)); return }
  m.setPaintProperty('bg', 'background-color', token('bg'))
  setBasePaint(m, providers.get(m) ?? 'light')
  for (const id of m.listImages()) if (id.startsWith('wp|')) m.removeImage(id)
}

/** Switch base tiles, labels, hillshade and 3D terrain (eases pitch in/out). Call after the style has loaded. */
export function applyBaseLayer(m: MlMap, b: BaseLayer) {
  // custom providers are served by id like the built-ins (skytile://<id>/… on desktop)
  ;(m.getSource('base') as RasterTileSource | undefined)?.setTiles([tileUrl(b.provider)])
  providers.set(m, b.provider)
  setBasePaint(m, b.provider)
  m.setLayoutProperty('labels', 'visibility', labelsOn(b))
  m.setLayoutProperty('hillshade', 'visibility', b.hillshade ? 'visible' : 'none')
  if (b.terrain3d) { m.setTerrain({ source: 'dem', exaggeration: 1.3 }); if (m.getPitch() < 20) m.easeTo({ pitch: 55, duration: 800 }) }
  else { m.setTerrain(null); if (m.getPitch() > 0) m.easeTo({ pitch: 0, duration: 600 }) }
}

/** Runs `fn` once, on the returned dispose() or on map.remove(), whichever comes first. Safe to call repeatedly. */
export function onDispose(m: MlMap, fn: () => void): () => void {
  let done = false
  const d = () => { if (done) return; done = true; m.off('remove', d); fn() }
  m.on('remove', d)
  return d
}
