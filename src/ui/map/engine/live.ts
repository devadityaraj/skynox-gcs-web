// Live layers for any map instance: interpolated vehicle markers, trails, follow, GCS marker + line, ADS-B, first-fix centring.
import * as maplibregl from 'maplibre-gl'
import type { Map as MlMap } from 'maplibre-gl'
import { gcs } from '../../state/app'
import { useSettings } from '../../state/settings'
import { useGcsPos } from '../../services/gcsLocation'
import { engine, Spring, PRESETS, animConfig } from '../../anim/engine'
import { bearing, distance } from '../../../core/util/geo'
import { fmt } from '../../../core/units'
import type { Vehicle } from '../../../core/vehicle/Vehicle'
import { fc } from './geojson'
import { setData } from './overlays'
import { onDispose } from './style'

function vehicleEl(v: Vehicle) {
  const el = document.createElement('div')
  el.className = 'veh-marker'
  el.innerHTML = `<div class="veh-ring"></div><svg class="veh-arrow" viewBox="0 0 40 40" width="40" height="40"><path d="M20 3 L33 34 L20 27 L7 34 Z" fill="var(--map-vehicle)" stroke="var(--panel)" stroke-width="2" stroke-linejoin="round"/></svg><div class="veh-label"></div>`
  el.title = v.name
  return el
}

/** One spring-smoothed marker per vehicle (dead-reckoned between packets, click selects it) on the shared animation loop. Returns dispose(). */
export function attachVehicleMarkers(m: MlMap): () => void {
  const markers = new Map<number, { m: maplibregl.Marker; el: HTMLElement; lat: Spring; lon: Spring; hdg: Spring }>()
  const task = engine.add((dt) => {
    const cfg = animConfig()
    const now = Date.now()
    for (const v of gcs.vehicles.values()) {
      const s = v.state
      if (!s.pos.valid) continue
      let mk = markers.get(v.sysid)
      if (!mk) {
        const e = vehicleEl(v)
        const marker = new maplibregl.Marker({ element: e, rotationAlignment: 'map', pitchAlignment: 'map' }).setLngLat([s.pos.lon, s.pos.lat]).addTo(m)
        e.addEventListener('click', () => gcs.setActive(v))
        mk = { m: marker, el: e, lat: new Spring(s.pos.lat, PRESETS.pro.spring), lon: new Spring(s.pos.lon, PRESETS.pro.spring), hdg: new Spring(s.att.yaw * 57.3, PRESETS.pro.spring, true) }
        markers.set(v.sysid, mk)
      }
      // prediction between packets (dead reckoning on velocity), max 1 s
      const age = Math.min(1, Math.max(0, (now - s.pos.t) / 1000))
      const pLat = s.pos.lat + (s.pos.vx * age) / 111320
      const pLon = s.pos.lon + (s.pos.vy * age) / (111320 * Math.cos((s.pos.lat * Math.PI) / 180))
      mk.lat.set(pLat); mk.lon.set(pLon); mk.hdg.set((s.att.yaw * 180) / Math.PI)
      if (cfg.off || Math.abs(mk.lat.x - pLat) > 0.01) { mk.lat.snap(); mk.lon.snap(); mk.hdg.snap() }
      else { mk.lat.step(dt); mk.lon.step(dt); mk.hdg.step(dt) }
      mk.m.setLngLat([mk.lon.x, mk.lat.x])
      const arrow = mk.el.querySelector('.veh-arrow') as HTMLElement
      arrow.style.transform = `rotate(${mk.hdg.x - m.getBearing()}deg)`
      mk.el.classList.toggle('active', v === gcs.active)
      mk.el.classList.toggle('stale', !s.connected)
      mk.el.classList.toggle('armed', s.armed)
      const label = mk.el.querySelector('.veh-label') as HTMLElement
      const units = useSettings.getState().units
      const txt = `${gcs.vehicles.size > 1 ? `#${v.sysid} ` : ''}${fmt(s.pos.relAlt, 'altitude', units, 0)}`
      if (label.textContent !== txt) label.textContent = txt
    }
    for (const [id, mk] of markers) if (!gcs.vehicles.has(id)) { mk.m.remove(); markers.delete(id) }
  })
  return onDispose(m, () => { engine.remove(task); for (const mk of markers.values()) mk.m.remove(); markers.clear() })
}

const domMarker = (m: MlMap, className: string, at: [number, number], html = '') => {
  const e = document.createElement('div')
  e.className = className
  e.innerHTML = html
  return new maplibregl.Marker({ element: e }).setLngLat(at).addTo(m)
}

/**
 * Every 400 ms: active + other vehicles' trails, follow (when `follow()` is true), GCS marker and distance/bearing line, ADS-B traffic;
 * each layer is cleared when its data goes away. Follow waits while the map moves (user drag/zoom or the previous ease);
 * a user drag calls `onUserPan` (to turn follow off). Returns dispose().
 */
export function attachLiveOverlays(m: MlMap, o: { follow: () => boolean; onUserPan?: () => void }): () => void {
  let gcsMarker: maplibregl.Marker | null = null, gcsLabel: maplibregl.Marker | null = null
  const userPan = () => o.onUserPan?.()
  m.on('dragstart', userPan)
  const slow = setInterval(() => {
    const v = gcs.active
    const s = useSettings.getState().map
    if (v?.state.trail.length) {
      const tr = v.state.trail.slice(-s.trailLength)
      setData(m, 'trail', fc(tr.length > 1 ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: tr.map((p) => [p[0], p[1]]) } }] : []))
    } else setData(m, 'trail', fc())
    const others = [...gcs.vehicles.values()].filter((x) => x !== v && x.state.trail.length > 1)
    setData(m, 'others-trail', fc(others.map((x) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: x.state.trail.slice(-1000).map((p) => [p[0], p[1]]) } }))))
    // 380 ms ease < the 400 ms tick, and isMoving() skips a tick while the user drags/zooms: eases never overlap or fight the user
    if (v?.state.pos.valid && o.follow() && !m.isMoving()) m.easeTo({ center: [v.state.pos.lon, v.state.pos.lat], duration: 380, easing: (t) => t })
    // GCS marker + distance/bearing line (removed when the GCS position is lost)
    const g = useGcsPos.getState().pos
    const vp = v?.state.pos.valid ? v.state.pos : null
    if (g) (gcsMarker ??= domMarker(m, 'gcs-marker', [g.lon, g.lat], '<div class="gcs-acc"></div><div class="gcs-dot"></div>')).setLngLat([g.lon, g.lat])
    else { gcsMarker?.remove(); gcsMarker = null }
    if (g && vp) {
      setData(m, 'gcs-line', fc([{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[g.lon, g.lat], [vp.lon, vp.lat]] } }]))
      const mid: [number, number] = [(g.lon + vp.lon) / 2, (g.lat + vp.lat) / 2]
      ;(gcsLabel ??= domMarker(m, 'gcs-line-label', mid)).setLngLat(mid)
      gcsLabel.getElement().textContent = `${fmt(distance(g, vp), 'distance', useSettings.getState().units, 0)} · ${bearing(g, vp).toFixed(0)}°`
    } else { setData(m, 'gcs-line', fc()); gcsLabel?.remove(); gcsLabel = null }
    // ADS-B traffic (cleared when turned off or no vehicle)
    const traffic = v && s.showAdsb ? Object.values(v.state.adsb) : []
    setData(m, 'adsb', fc(traffic.map((t) => ({ type: 'Feature', properties: { callsign: t.callsign, dist: v!.state.pos.valid ? distance(v!.state.pos, t) : 1e9 }, geometry: { type: 'Point', coordinates: [t.lon, t.lat] } }))))
  }, 400)
  return onDispose(m, () => { clearInterval(slow); m.off('dragstart', userPan); gcsMarker?.remove(); gcsLabel?.remove() })
}

/** Jump to the active vehicle (zoom 17) the first time it reports a position; re-arms when no vehicle is active. Returns dispose(). */
export function attachFirstFixJump(m: MlMap): () => void {
  let done = false
  const t = setInterval(() => {
    const v = gcs.active
    if (!done && v?.state.pos.valid) { done = true; m.jumpTo({ center: [v.state.pos.lon, v.state.pos.lat], zoom: 17 }) }
    if (!v) done = false
  }, 500)
  return onDispose(m, () => clearInterval(t))
}
