import type { Map as MlMap } from 'maplibre-gl'
import type { LatLon } from '../../core/util/geo'
import { useSettings } from '../state/settings'
import { setWorkerUrl } from 'maplibre-gl'
// MapLibre v6 needs an explicit worker URL; Vite emits the self-contained worker as an asset
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
setWorkerUrl(workerUrl)

/** The flight-screen map ("current view" for surveys, flyToPoint). Set only through claimMapRef by the flight MapView; tab maps never touch it. */
export const mapRef: { map: MlMap | null } = { map: null }

/** Make `m` the main map. The current owner keeps it until it releases (a second claimant is ignored); release() only clears its own claim. */
export function claimMapRef(m: MlMap): () => void {
  if (mapRef.map && mapRef.map !== m) return () => {}
  mapRef.map = m
  return () => { if (mapRef.map === m) mapRef.map = null }
}

export function currentViewPolygon(shrink = 1): LatLon[] {
  const m = mapRef.map
  if (!m) throw new Error('Map not ready')
  const b = m.getBounds()
  // the map's own centre (respects its padding: the canvas runs under the glass top bar), not the canvas bounds' centre
  const c = m.getCenter()
  const dLat = ((b.getNorth() - b.getSouth()) / 2) * shrink, dLon = ((b.getEast() - b.getWest()) / 2) * shrink
  return [
    { lat: c.lat - dLat, lon: c.lng - dLon }, { lat: c.lat - dLat, lon: c.lng + dLon },
    { lat: c.lat + dLat, lon: c.lng + dLon }, { lat: c.lat + dLat, lon: c.lng - dLon },
  ]
}

export function flyToPoint(lat: number, lon: number, zoom?: number) {
  mapRef.map?.easeTo({ center: [lon, lat], zoom: zoom ?? Math.max(mapRef.map.getZoom(), 15), duration: 900 })
}

const DIRECT: Record<string, string> = {
  osm: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  satellite: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  labels: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
  topo: 'https://tile.opentopomap.org/{z}/{x}/{y}.png',
  dem: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
}
/** A custom provider's template for MapLibre; `{s}` subdomains aren't supported there, so use `a`. */
const customUrl = (provider: string) => useSettings.getState().map.customProviders.find((p) => p.id === provider)?.url.replace('{s}', 'a')
/** Tile URL template: direct HTTPS tile servers or user-configured custom providers. */
export const tileUrl = (provider: string) => {
  const p = provider === 'light' ? 'osm' : provider // "Light" is the OSM tiles with a muted raster paint (engine/style basePaint), not another tile service
  return DIRECT[p] ?? customUrl(p) ?? DIRECT.osm
}
