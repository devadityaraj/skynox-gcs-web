// M5 regression checks for the shared map engine, plan store dirty flags and GCS location, on a fake MapLibre map (no DOM).
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'

const h = vi.hoisted(() => ({ release: [] as (() => void)[], markers: [] as any[] }))
vi.mock('maplibre-gl', () => {
  class Marker {
    el: any; ll: any; removed = false; draggable = false; h: Record<string, () => void> = {}
    constructor(o?: { element?: any; draggable?: boolean }) { this.el = o?.element; this.draggable = !!o?.draggable; h.markers.push(this) }
    setDraggable(d: boolean) { this.draggable = d; return this }
    setLngLat(x: any) { this.ll = Array.isArray(x) ? { lng: x[0], lat: x[1] } : x; return this }
    getLngLat() { return this.ll }
    addTo() { return this }
    remove() { this.removed = true; return this }
    on(t: string, f: () => void) { this.h[t] = f; return this }
    getElement() { return this.el }
  }
  return { Marker, setWorkerUrl: () => {} }
})
vi.mock('maplibre-gl/dist/maplibre-gl-worker.mjs?url', () => ({ default: '' }))
vi.mock('../src/ui/platform/bridge', async (orig) => ({
  ...(await orig<any>()),
  files: { readText: () => new Promise<string>((r) => h.release.push(() => r('{"type":"FeatureCollection","features":[{"type":"Feature","properties":{},"geometry":{"type":"Point","coordinates":[1,2]}}]}'))) },
}))

import { usePlan, uploadPlan, markDirty, type DirtyKinds } from '../src/ui/mission/planStore'
import { attachPlanEditing, isTextInput } from '../src/ui/map/engine/editing'
import { attachPlanOverlays, highlightFence, loadNoFly } from '../src/ui/map/engine/overlays'
import { attachLiveOverlays } from '../src/ui/map/engine/live'
import { tileUrl } from '../src/ui/map/mapRef'
import { startGcsLocation, stopGcsLocation, useGcsPos } from '../src/ui/services/gcsLocation'
import { useSettings } from '../src/ui/state/settings'
import { gcs, useApp } from '../src/ui/state/app'
import { bus } from '../src/ui/state/commands'
import { CMD, makeItem, type Plan } from '../src/core/missionPlan'

class FakeMap {
  h = new Map<string, Set<(e: any) => void>>()
  data: Record<string, any> = {}
  dragPanOn = true
  moving = false
  eased: any[] = []
  hit: any[] = []
  dragPan = { enable: () => { this.dragPanOn = true }, disable: () => { this.dragPanOn = false } }
  on(t: string, f: (e: any) => void) { if (!this.h.has(t)) this.h.set(t, new Set()); this.h.get(t)!.add(f); return this }
  off(t: string, f: (e: any) => void) { this.h.get(t)?.delete(f); return this }
  fire(t: string, e: any = {}) { for (const f of [...(this.h.get(t) ?? [])]) f(e) }
  remove() { this.fire('remove') }
  getCanvas() { return { style: {} } }
  filters: Record<string, any> = {}
  getLayer() { return {} }
  setFilter(id: string, f: any) { this.filters[id] = f }
  queryRenderedFeatures(_p: any, o?: { layers?: string[] }) { return this.hit.filter((f) => !o?.layers || o.layers.includes(f.layer.id)) }
  getSource(id: string) { return { setData: (d: any) => { this.data[id] = d } } }
  isMoving() { return this.moving }
  easeTo(o: any) { this.eased.push(o) }
}
const asMap = (m: FakeMap) => m as any
const mouse = (x: number, y: number, lat = 0, lng = 0, detail = 1) => ({ originalEvent: { button: 0, shiftKey: false, detail }, point: { x, y }, lngLat: { lat, lng }, preventDefault() {} })
const clean: DirtyKinds = { mission: false, fence: false, rally: false }
const reset = (p: Partial<Plan> = {}) => usePlan.setState({ home: null, items: [], fence: [], fenceReturn: null, rally: [], selected: [], past: [], future: [], dirty: false, dirtyKinds: clean, ...p })
const flush = () => new Promise((r) => setTimeout(r, 0))

beforeAll(() => {
  const g = globalThis as any
  g.window = new EventTarget()
  g.document = { createElement: () => ({ style: {}, className: '', innerHTML: '', textContent: '' }), documentElement: {} }
  g.getComputedStyle = () => ({ getPropertyValue: () => '#3F5E7A' })
})
afterEach(() => { (gcs as any).active = null; vi.useRealTimers() })

describe('plan editing drags (M5.2, M5.6, M5.8)', () => {
  const wp = makeItem(CMD.WAYPOINT, 47, 8, 30)
  let m: FakeMap
  beforeEach(() => { reset({ items: [wp] }); m = new FakeMap(); m.hit = [{ layer: { id: 'mission-pts' }, properties: { id: wp.id } }] })

  it('a press without movement selects but records no undo step and leaves the plan clean', () => {
    attachPlanEditing(asMap(m), { mode: () => null, editing: () => false })
    m.fire('mousedown', mouse(100, 100)); m.fire('mousemove', mouse(101, 101, 47.5, 8.5)); m.fire('mouseup')
    const s = usePlan.getState()
    expect(s.selected).toEqual([wp.id]); expect(s.past).toHaveLength(0); expect(s.dirty).toBe(false); expect(s.items[0].x).toBe(47)
  })
  it('a real drag records one undo step, marks only the mission dirty, and ends on a mouseup outside the map', () => {
    attachPlanEditing(asMap(m), { mode: () => null, editing: () => false })
    m.fire('mousedown', mouse(100, 100)); expect(m.dragPanOn).toBe(false)
    m.fire('mousemove', mouse(120, 100, 47.1, 8.1)); m.fire('mousemove', mouse(140, 100, 47.2, 8.2))
    ;(window as EventTarget).dispatchEvent(new Event('mouseup')) // released outside the canvas: no map mouseup
    m.fire('mousemove', mouse(160, 100, 48, 9))
    const s = usePlan.getState()
    expect(m.dragPanOn).toBe(true); expect(s.items[0].x).toBe(47.2); expect(s.past).toHaveLength(1); expect(s.dirtyKinds).toEqual({ ...clean, mission: true })
    usePlan.getState().undo(); expect(usePlan.getState().items[0].x).toBe(47)
  })
  it('dispose or map removal during a drag re-enables map panning', () => {
    const ed = attachPlanEditing(asMap(m), { mode: () => null, editing: () => false })
    m.fire('mousedown', mouse(100, 100)); ed.dispose(); expect(m.dragPanOn).toBe(true)
    attachPlanEditing(asMap(m), { mode: () => null, editing: () => false })
    m.fire('mousedown', mouse(100, 100)); m.remove(); expect(m.dragPanOn).toBe(true)
  })
})

describe('per-map editable layers and the fence return point (M6.1, M6.2, M6.5)', () => {
  const drag = (m: FakeMap) => { m.fire('mousedown', mouse(100, 100)); m.fire('mousemove', mouse(120, 100, 2, 3)); m.fire('mousemove', mouse(140, 100, 2.5, 3.5)); m.fire('mouseup') }
  it('a layer not listed in `editable` does not drag (rally on the Mission tab; fence return by default, i.e. the flight map)', () => {
    reset({ rally: [{ id: 'r1', lat: 1, lon: 1, alt: 20 }], fenceReturn: { lat: 1, lon: 1, alt: 40 } })
    const a = new FakeMap(), b = new FakeMap()
    a.hit = [{ layer: { id: 'rally' }, properties: { id: 'r1' } }]
    b.hit = [{ layer: { id: 'fence-return' }, properties: { id: 'fence-return' } }]
    attachPlanEditing(asMap(a), { mode: () => null, editing: () => false, editable: ['mission-pts'] })
    attachPlanEditing(asMap(b), { mode: () => null, editing: () => false })
    drag(a); drag(b)
    const s = usePlan.getState()
    expect(s.rally[0]).toMatchObject({ lat: 1, lon: 1 }); expect(s.fenceReturn).toEqual({ lat: 1, lon: 1, alt: 40 }); expect(s.past).toHaveLength(0)
  })
  it('dragging the fence return point (Geofence tab) keeps its altitude, records one undo step and marks only the fence dirty', () => {
    reset({ fenceReturn: { lat: 1, lon: 1, alt: 40 } })
    const m = new FakeMap()
    m.hit = [{ layer: { id: 'fence-return' }, properties: { id: 'fence-return' } }]
    attachPlanEditing(asMap(m), { mode: () => null, editing: () => false, editable: ['fence-vtx', 'fence-return', 'rally'] })
    drag(m)
    const s = usePlan.getState()
    expect(s.fenceReturn).toEqual({ lat: 2.5, lon: 3.5, alt: 40 }); expect(s.past).toHaveLength(1); expect(s.dirtyKinds).toEqual({ ...clean, fence: true })
  })
  it('draws the fence return point, and highlights a zone through the fence-hl filter', () => {
    reset({ fenceReturn: { lat: 1, lon: 2, alt: 40 } })
    const m = new FakeMap()
    const dispose = attachPlanOverlays(asMap(m))
    expect(m.data['fence-return'].features.map((f: any) => f.geometry.coordinates)).toEqual([[2, 1]])
    usePlan.setState({ fenceReturn: null })
    expect(m.data['fence-return'].features).toHaveLength(0)
    highlightFence(asMap(m), 'z1'); expect(m.filters['fence-hl']).toEqual(['==', ['get', 'id'], 'z1'])
    highlightFence(asMap(m), null); expect(m.filters['fence-hl']).toEqual(['==', ['get', 'id'], ''])
    dispose()
  })
})

describe('fence upload refuses fence errors on the command paths (M6.6)', () => {
  const upload = vi.fn(async () => ({ ok: true, mismatches: [] }))
  /** Runs fence.upload, answering every confirmation with `ok`; returns the outcome and the dialogs shown. */
  const runAnswering = async (ok: boolean, args: object, actor: 'user' | 'api' | 'ai') => {
    const shown: { title: string; message: string }[] = []
    const unsub = useApp.subscribe((s) => { const c = s.confirm; if (c) { shown.push(c); useApp.setState({ confirm: null }); c.resolve(ok) } })
    try { return { result: await bus.run('fence.upload', args, { actor }).catch((e: Error) => e), shown } } finally { unsub() }
  }
  const setConfirmRisky = (on: boolean) => useSettings.setState({ safety: { ...useSettings.getState().safety, confirmRisky: on } })
  beforeEach(() => {
    upload.mockClear()
    reset({ fence: [{ id: 'z', kind: 'circle', inclusion: false, center: { lat: 1, lon: 1 }, radius: 100 }], fenceReturn: { lat: 1, lon: 1, alt: 30 } }) // return point inside a no-fly zone
    ;(gcs as any).active = { isArdupilot: true, state: { connected: true, armed: false, home: null, pos: { valid: false } }, mission: { on: () => () => {}, uploadAndVerify: upload } }
    setConfirmRisky(false)
  })
  it('without force, REST and uploadPlan are refused with the errors listed', async () => {
    await expect(bus.run('fence.upload', {}, { actor: 'api' })).rejects.toThrow(/^Geofence not uploaded: 1 error\(s\)\. The fence return point is inside no-fly zone 1\./)
    await expect(uploadPlan('fence')).rejects.toThrow(/not uploaded/)
    expect(upload).not.toHaveBeenCalled()
  })
  it('force on an erroring fence takes exactly one confirmation listing the errors, for every actor, with "confirm risky" off or on', async () => {
    for (const actor of ['user', 'api', 'ai'] as const) for (const risky of [false, true]) {
      setConfirmRisky(risky); upload.mockClear()
      const no = await runAnswering(false, { force: true }, actor)
      expect(no.shown).toHaveLength(1); expect(no.result).toBeInstanceOf(Error); expect(String(no.result)).toMatch(/cancelled/)
      const yes = await runAnswering(true, { force: true }, actor)
      expect(yes.shown, `${actor}, confirm risky ${risky}`).toHaveLength(1)
      expect(`${yes.shown[0].title} ${yes.shown[0].message}`).toMatch(/1 error/)
      expect(yes.result).toMatch(/uploaded and verified/); expect(upload).toHaveBeenCalledTimes(1)
    }
  })
  it('force on a valid fence asks no more than the bus would (user, "confirm risky" off: none)', async () => {
    reset({ fence: [{ id: 'z', kind: 'circle', inclusion: true, center: { lat: 1, lon: 1 }, radius: 100 }], fenceReturn: { lat: 1, lon: 1, alt: 30 } })
    const r = await runAnswering(true, { force: true }, 'user')
    expect(r.shown).toHaveLength(0); expect(r.result).toMatch(/uploaded and verified/)
  })
})

describe('per-kind dirty flags (M5.3)', () => {
  beforeEach(() => reset())
  it('markDirty flags only the kinds whose data was replaced', () => {
    const p = usePlan.getState()
    expect(markDirty(clean, p, { rally: [] })).toEqual({ dirtyKinds: { ...clean, rally: true }, dirty: true })
    expect(markDirty(clean, p, { fence: p.fence, items: [] })).toEqual({ dirtyKinds: { ...clean, mission: true }, dirty: true })
    expect(markDirty(clean, p, {})).toEqual({ dirtyKinds: clean, dirty: false })
  })
  it('uploading one kind clears only that kind; undo re-marks what it changes', async () => {
    const { plan } = await import('../src/ui/mission/planStore')
    plan.addWaypoint(1, 1); plan.addRally(2, 2); plan.addFenceCircle({ lat: 1, lon: 1 }, 50)
    expect(usePlan.getState().dirtyKinds).toEqual({ mission: true, fence: true, rally: true })
    ;(gcs as any).active = { isArdupilot: true, state: { home: null, pos: { valid: false } }, mission: { on: () => () => {}, uploadAndVerify: async () => ({ ok: true, mismatches: [] }) } }
    await uploadPlan('fence')
    expect(usePlan.getState().dirtyKinds).toEqual({ mission: true, fence: false, rally: true }); expect(usePlan.getState().dirty).toBe(true)
    await uploadPlan('mission'); await uploadPlan('rally')
    expect(usePlan.getState().dirty).toBe(false)
    usePlan.getState().undo() // removes the fence circle
    expect(usePlan.getState().dirtyKinds).toEqual({ ...clean, fence: true })
  })
})

describe('fence download warnings', () => {
  beforeEach(() => { reset(); useApp.setState({ toasts: [] }) })
  const download = async (items: any[]) => {
    const { downloadPlan } = await import('../src/ui/mission/planStore')
    ;(gcs as any).active = { isArdupilot: true, state: { home: null }, mission: { on: () => () => {}, download: async () => items } }
    await downloadPlan('fence')
    return useApp.getState().toasts.filter((t) => t.kind === 'warn')
  }
  const vertex = (n: number, i: number) => ({ command: CMD.FENCE_POLY_INC, frame: 0, param1: n, param2: 0, param3: 0, param4: 0, x: 1 + i * 0.001, y: 1, z: 0 })
  it('a polygon with missing vertices is still loaded and the problem is shown in a warn toast', async () => {
    const warns = await download([0, 1, 2].map((i) => vertex(4, i)))
    expect(usePlan.getState().fence).toHaveLength(1)
    expect(warns).toHaveLength(1)
    expect(warns[0].body).toMatch(/declared 4 vertices but sent 3/)
  })
  it('a clean fence download shows no warning', async () => {
    expect(await download([0, 1, 2].map((i) => vertex(3, i)))).toEqual([])
  })
})

describe('home marker (M5.4)', () => {
  it('shows the plan home over the vehicle home, keeps a dragged home, falls back to the vehicle home, and goes away with no home', () => {
    const m = new FakeMap()
    ;(gcs as any).active = { state: { home: { lat: 1, lon: 1, alt: 5 } } }
    reset({ home: { lat: 2, lon: 2, alt: 0 } })
    h.markers.length = 0
    const dispose = attachPlanOverlays(asMap(m))
    const mk = h.markers[0]
    expect(mk.ll).toEqual({ lng: 2, lat: 2 })
    mk.h.dragstart()
    mk.setLngLat([3, 4])
    usePlan.setState({ selected: [] }) // a re-render mid-drag must not snap the marker back
    expect(mk.ll).toEqual({ lng: 3, lat: 4 })
    mk.h.dragend()
    expect(usePlan.getState().home).toEqual({ lat: 4, lon: 3, alt: 0 }); expect(usePlan.getState().dirtyKinds.mission).toBe(true)
    usePlan.setState({ selected: [] })
    expect(mk.ll).toEqual({ lng: 3, lat: 4 }) // no snap back to the connected vehicle's home
    usePlan.setState({ home: null })
    expect(mk.ll).toEqual({ lng: 1, lat: 1 }) // plan has none: the vehicle's home
    ;(gcs as any).active = null
    usePlan.setState({ selected: [] })
    expect(mk.removed).toBe(true)
    dispose()
  })
  it("flight map (prefer: 'vehicle') shows the vehicle's real home, not draggable; without one, the draggable plan home", () => {
    const m = new FakeMap()
    const veh = { state: { home: { lat: 1, lon: 1, alt: 5 } } }
    ;(gcs as any).active = veh
    reset({ home: { lat: 2, lon: 2, alt: 0 } })
    h.markers.length = 0
    const dispose = attachPlanOverlays(asMap(m), { prefer: 'vehicle' })
    const mk = h.markers[0]
    expect(mk.ll).toEqual({ lng: 1, lat: 1 }); expect(mk.draggable).toBe(false)
    veh.state.home = null as any
    usePlan.setState({ selected: [] })
    expect(mk.ll).toEqual({ lng: 2, lat: 2 }); expect(mk.draggable).toBe(true)
    dispose()
  })
})

describe('no-fly load (M5.9)', () => {
  it('applies a live load, ignores a cancelled one and never touches a removed map', async () => {
    const live = new FakeMap(), stale = new FakeMap(), gone = new FakeMap()
    h.release.length = 0
    // started one at a time: vitest resolves only one of several concurrent dynamic imports of a mocked module
    const started = async (n: number) => vi.waitFor(() => expect(h.release).toHaveLength(n))
    loadNoFly(asMap(live), ['a.geojson']); await started(1)
    const cancel = loadNoFly(asMap(stale), ['a.geojson']); await started(2)
    loadNoFly(asMap(gone), ['a.geojson']); await started(3)
    cancel(); gone.remove()
    h.release.forEach((r) => r()); await flush(); await flush()
    expect(live.data.nofly.features).toHaveLength(1)
    expect(stale.data.nofly).toBeUndefined(); expect(gone.data.nofly).toBeUndefined()
  })
})

describe('live overlays (M5.5, M5.7)', () => {
  it('follows without fighting the user and clears GCS, ADS-B and trail layers when their data goes away', () => {
    vi.useFakeTimers()
    const m = new FakeMap()
    let panned = 0
    h.markers.length = 0
    ;(gcs as any).active = { state: { pos: { valid: true, lat: 1, lon: 1, relAlt: 10 }, trail: [[1, 0.99, 10], [1, 1, 10]], adsb: { a: { callsign: 'X', lat: 1.01, lon: 1 } } } }
    useGcsPos.setState({ pos: { lat: 1.001, lon: 1, alt: 0, accuracy: 3, source: 'test', t: 0 } })
    useSettings.setState({ map: { ...useSettings.getState().map, showAdsb: true } })
    const dispose = attachLiveOverlays(asMap(m), { follow: () => true, onUserPan: () => panned++ })
    vi.advanceTimersByTime(400)
    expect(m.eased).toHaveLength(1); expect(m.eased[0].duration).toBeLessThan(400) // never overlaps the next tick
    expect(m.data['gcs-line'].features).toHaveLength(1); expect(m.data.adsb.features).toHaveLength(1); expect(m.data.trail.features).toHaveLength(1)
    expect(h.markers.filter((x) => !x.removed)).toHaveLength(2) // GCS dot + distance label
    m.moving = true; vi.advanceTimersByTime(400); expect(m.eased).toHaveLength(1) // user is dragging/zooming
    m.fire('dragstart'); expect(panned).toBe(1)
    useGcsPos.setState({ pos: null }); useSettings.setState({ map: { ...useSettings.getState().map, showAdsb: false } })
    vi.advanceTimersByTime(400)
    expect(m.data['gcs-line'].features).toHaveLength(0); expect(m.data.adsb.features).toHaveLength(0)
    expect(h.markers.every((x) => x.removed)).toBe(true)
    ;(gcs as any).active = null; vi.advanceTimersByTime(400)
    expect(m.data.trail.features).toHaveLength(0)
    dispose()
  })
})

describe('GCS location follows its settings (M5.10)', () => {
  const loc = { source: 'manual' as const, lat: 10, lon: 20, alt: 0, nmeaPort: '', nmeaBaud: 4800 }
  afterEach(() => stopGcsLocation())
  it('restarts on a changed gcsLocation, not on an equal clone, and drops the old fix when the source changes', async () => {
    useSettings.setState({ gcsLocation: loc })
    await startGcsLocation()
    expect(useGcsPos.getState().pos).toMatchObject({ lat: 10, lon: 20, source: 'manual' })
    useSettings.setState({ gcsLocation: { ...loc, lat: 11 } }) // e.g. "Set GCS position here"
    expect(useGcsPos.getState().pos?.lat).toBe(11)
    const before = useGcsPos.getState().pos
    useSettings.setState({ gcsLocation: { ...loc, lat: 11 }, units: 'imperial' }) // setPath clones every setting
    expect(useGcsPos.getState().pos).toBe(before)
    useSettings.setState({ gcsLocation: { ...loc, source: 'device' } }) // no geolocation in this environment
    expect(useGcsPos.getState().pos).toBeNull()
  })
})

describe('tile URLs and keys (M5.11, M5.13)', () => {
  it("uses a custom provider's own URL in a browser preview", () => {
    useSettings.setState({ map: { ...useSettings.getState().map, customProviders: [{ id: 'custom-x', name: 'X', url: 'https://{s}.tiles.example/{z}/{x}/{y}.png', ext: 'png', maxZoom: 19, attribution: 'X' }] } })
    expect(tileUrl('custom-x')).toBe('https://a.tiles.example/{z}/{x}/{y}.png')
    expect(tileUrl('nope')).toContain('openstreetmap')
  })
  it('map shortcuts skip text fields, selects and contenteditable', () => {
    for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT']) expect(isTextInput({ tagName } as any)).toBe(true)
    expect(isTextInput({ tagName: 'DIV', isContentEditable: true } as any)).toBe(true)
    expect(isTextInput({ tagName: 'DIV', isContentEditable: false } as any)).toBe(false)
    expect(isTextInput(null)).toBe(false)
  })
  it('Light is the muted OSM tiles; every launch starts on map.startProvider (satellite unless chosen otherwise)', async () => {
    const { basePaint, BASE_LAYERS } = await import('../src/ui/map/engine/style')
    expect(tileUrl('light')).toBe(tileUrl('osm'))
    expect(basePaint('light')['raster-saturation']).toBeLessThan(-0.5)
    expect(basePaint('satellite')).toEqual({ 'raster-saturation': 0, 'raster-brightness-min': 0, 'raster-brightness-max': 1, 'raster-contrast': 0, 'raster-hue-rotate': 0, 'raster-opacity': 1 })
    expect(BASE_LAYERS.map((l) => l.id)).toContain('light')
    const { db } = await import('../src/ui/platform/bridge')
    const get = vi.spyOn(db, 'get').mockResolvedValueOnce(undefined)
    await useSettings.getState().load()
    expect(useSettings.getState().map).toMatchObject({ provider: 'satellite', labels: false, startProvider: 'satellite' }) // fresh profile
    // an existing profile that last used Light or Street (no startProvider key yet) still starts on satellite
    for (const last of ['light', 'osm']) {
      get.mockResolvedValueOnce({ map: { provider: last, labels: true } })
      await useSettings.getState().load()
      expect(useSettings.getState().map).toMatchObject({ provider: 'satellite', labels: false, startProvider: 'satellite' })
    }
    // an explicit start choice is kept and applied; hybrid = satellite + labels
    get.mockResolvedValueOnce({ map: { provider: 'satellite', startProvider: 'topo' } })
    await useSettings.getState().load()
    expect(useSettings.getState().map).toMatchObject({ provider: 'topo', startProvider: 'topo' })
    get.mockResolvedValueOnce({ map: { provider: 'osm', startProvider: 'hybrid' } })
    await useSettings.getState().load()
    expect(useSettings.getState().map).toMatchObject({ provider: 'satellite', labels: true, startProvider: 'hybrid' })
    // during the session the layer switcher still changes the map
    useSettings.getState().setPath('map.provider', 'osm')
    expect(useSettings.getState().map.provider).toBe('osm')
    get.mockRestore()
  })
})
