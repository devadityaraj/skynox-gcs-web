import { create } from 'zustand'
import { CMD, makeItem, newId, planToMission, missionToPlan, fenceToMission, missionToFence, rallyToMission, missionToRally, hasPosition, missionStats, type Plan, type PlanItem, type FenceZone, type RallyPoint } from '../../core/missionPlan'
import { polygonSurvey, corridorSurvey, structureScan, CAMERAS, type SurveyOptions, type SurveyResult } from '../../core/survey'
import { destination, distance, bearing, toENU, fromENU, type LatLon } from '../../core/util/geo'
import { gcs, toast, confirmDialog } from '../state/app'
import { bus } from '../state/commands'
import { CommandError } from '../../core/commandBus'
import { db } from '../platform/bridge'
import { fenceErrors, fenceUploadBlock } from './planGeometry'

export type EditLayer = 'mission' | 'fence' | 'rally'
export type DirtyKinds = Record<EditLayer, boolean>
interface PlanStore extends Plan {
  selected: string[]
  layer: EditLayer
  editing: boolean // map clicks add items
  defaultAlt: number
  defaultFrame: number // 3 rel, 0 abs, 10 terrain
  past: Plan[]
  future: Plan[]
  clipboard: PlanItem[]
  surveyPreview: SurveyResult | null
  dirty: boolean // any kind not uploaded (kept for existing readers); per kind in dirtyKinds
  dirtyKinds: DirtyKinds
  transfer: { op: string; done: number; total: number } | null
  lastSync: { mission?: number; fence?: number; rally?: number }
  set: (fn: (p: Plan) => Partial<Plan>, record?: boolean) => void
  undo: () => void
  redo: () => void
}

const snap = (s: Plan): Plan => ({ home: s.home, items: s.items, fence: s.fence, fenceReturn: s.fenceReturn, rally: s.rally })

const KIND_KEYS: Record<EditLayer, (keyof Plan)[]> = { mission: ['home', 'items'], fence: ['fence', 'fenceReturn'], rally: ['rally'] }
const dirtyState = (d: DirtyKinds) => ({ dirtyKinds: d, dirty: d.mission || d.fence || d.rally })
/** Marks the kinds whose data `next` replaces (every edit replaces the array/object, so a reference check is enough). */
export const markDirty = (d: DirtyKinds, prev: Plan, next: Partial<Plan>) => dirtyState({ ...d, ...Object.fromEntries((Object.keys(KIND_KEYS) as EditLayer[]).filter((k) => KIND_KEYS[k].some((key) => key in next && next[key] !== prev[key])).map((k) => [k, true])) })
/** After an upload/download of one kind: only that kind is in sync. */
const syncedState = (k: EditLayer) => dirtyState({ ...P().dirtyKinds, [k]: false })

export const usePlan = create<PlanStore>((set, get) => ({
  home: null, items: [], fence: [], fenceReturn: null, rally: [],
  selected: [], layer: 'mission', editing: false, defaultAlt: 30, defaultFrame: 3,
  past: [], future: [], clipboard: [], surveyPreview: null, dirty: false, dirtyKinds: { mission: false, fence: false, rally: false }, transfer: null, lastSync: {},
  set: (fn, record = true) => {
    const cur = get()
    const patch = fn(snap(cur))
    set({ ...patch, ...(record ? { past: [...cur.past.slice(-99), snap(cur)], future: [], ...markDirty(cur.dirtyKinds, cur, patch) } : {}) })
  },
  undo: () => { const s = get(); const prev = s.past[s.past.length - 1]; if (!prev) return; set({ ...prev, past: s.past.slice(0, -1), future: [snap(s), ...s.future], ...markDirty(s.dirtyKinds, s, prev) }) },
  redo: () => { const s = get(); const nx = s.future[0]; if (!nx) return; set({ ...nx, future: s.future.slice(1), past: [...s.past, snap(s)], ...markDirty(s.dirtyKinds, s, nx) }) },
}))

const P = () => usePlan.getState()

// ---------------- editing helpers ----------------
export const plan = {
  addWaypoint(lat: number, lon: number, cmd: number = CMD.WAYPOINT, alt?: number) {
    const s = P()
    const it = makeItem(cmd, lat, lon, alt ?? s.defaultAlt, s.defaultFrame)
    const idx = s.selected.length === 1 ? s.items.findIndex((x) => x.id === s.selected[0]) + 1 : s.items.length
    s.set((p) => ({ items: [...p.items.slice(0, idx), it, ...p.items.slice(idx)], home: p.home ?? homeGuess(lat, lon) }))
    usePlan.setState({ selected: [it.id] })
    return it
  },
  insertCommand(cmd: number, afterId?: string) {
    const s = P()
    const ref = s.items.find((x) => x.id === (afterId ?? s.selected[0])) ?? s.items[s.items.length - 1]
    const it = makeItem(cmd, ref?.x ?? s.home?.lat ?? 0, ref?.y ?? s.home?.lon ?? 0, cmd === CMD.TAKEOFF ? s.defaultAlt : ref?.z ?? s.defaultAlt, s.defaultFrame)
    if (cmd === CMD.TAKEOFF) { it.x = 0; it.y = 0 }
    if (cmd === CMD.DO_CHANGE_SPEED) { it.param1 = 1; it.param2 = 5; it.param3 = -1 }
    if (cmd === CMD.LOITER_TIME) it.param1 = 10
    if (cmd === CMD.LOITER_TURNS) it.param1 = 2
    if (cmd === CMD.DO_JUMP) { it.param1 = 1; it.param2 = 1 }
    if (cmd === CMD.DELAY || cmd === CMD.CONDITION_DELAY) it.param1 = 5
    if (cmd === CMD.DO_SET_SERVO) { it.param1 = 9; it.param2 = 1500 }
    if (cmd === CMD.DO_DIGICAM_CONTROL) it.x = 1
    if (cmd === CMD.DO_VTOL_TRANSITION) it.param1 = 4
    const idx = ref ? s.items.indexOf(ref) + 1 : s.items.length
    s.set((p) => ({ items: [...p.items.slice(0, idx), it, ...p.items.slice(idx)] }))
    usePlan.setState({ selected: [it.id] })
    return it
  },
  update(id: string, patch: Partial<PlanItem>, record = true) { P().set((p) => ({ items: p.items.map((x) => (x.id === id ? { ...x, ...patch } : x)) }), record) },
  move(id: string, lat: number, lon: number) { plan.update(id, { x: lat, y: lon }, false) },
  remove(ids = P().selected) { P().set((p) => ({ items: p.items.filter((x) => !ids.includes(x.id)) })); usePlan.setState({ selected: [] }) },
  reorder(id: string, dir: -1 | 1) {
    P().set((p) => {
      const i = p.items.findIndex((x) => x.id === id), j = i + dir
      if (i < 0 || j < 0 || j >= p.items.length) return {}
      const items = [...p.items];[items[i], items[j]] = [items[j], items[i]]
      return { items }
    })
  },
  clear() { P().set(() => ({ items: [] })); usePlan.setState({ selected: [] }) },
  copy() { const s = P(); usePlan.setState({ clipboard: s.items.filter((x) => s.selected.includes(x.id)) }) },
  cut() { plan.copy(); plan.remove() },
  paste() {
    const s = P()
    if (!s.clipboard.length) return
    const clones = s.clipboard.map((x) => ({ ...x, id: newId() }))
    const idx = s.selected.length ? Math.max(...s.selected.map((id) => s.items.findIndex((x) => x.id === id))) + 1 : s.items.length
    s.set((p) => ({ items: [...p.items.slice(0, idx), ...clones, ...p.items.slice(idx)] }))
    usePlan.setState({ selected: clones.map((c) => c.id) })
  },
  reverse() {
    P().set((p) => {
      const nav = p.items.filter((x) => x.command !== CMD.TAKEOFF && x.command !== CMD.RTL && x.command !== CMD.LAND)
      const head = p.items.filter((x) => x.command === CMD.TAKEOFF)
      const tail = p.items.filter((x) => x.command === CMD.RTL || x.command === CMD.LAND)
      return { items: [...head, ...nav.reverse(), ...tail] }
    })
  },
  /** Mirror positional items across the line through the first and last waypoint (or north-south axis). */
  mirror() {
    P().set((p) => {
      const pos = p.items.filter((x) => hasPosition(x.command) && (x.x || x.y))
      if (pos.length < 2) return {}
      const o = { lat: pos[0].x, lon: pos[0].y }
      const end = toENU(o, { lat: pos[pos.length - 1].x, lon: pos[pos.length - 1].y })
      const L = Math.hypot(end.e, end.n) || 1
      const ux = end.e / L, uy = end.n / L
      return {
        items: p.items.map((x) => {
          if (!hasPosition(x.command) || (!x.x && !x.y)) return x
          const q = toENU(o, { lat: x.x, lon: x.y })
          const d = q.e * ux + q.n * uy
          const r = fromENU(o, 2 * d * ux - q.e, 2 * d * uy - q.n)
          return { ...x, x: r.lat, y: r.lon }
        }),
      }
    })
  },
  setAllAltitudes(alt: number, frame?: number) { P().set((p) => ({ items: p.items.map((x) => (hasPosition(x.command) || x.command === CMD.TAKEOFF ? { ...x, z: alt, ...(frame !== undefined && hasPosition(x.command) ? { frame } : {}) } : x)) })) },
  setHome(lat: number, lon: number, alt = 0) { P().set(() => ({ home: { lat, lon, alt } })) },
  // ---- fence / rally
  addFencePolygon(points: LatLon[], inclusion = true) { const z: FenceZone = { id: newId(), kind: 'polygon', inclusion, points }; P().set((p) => ({ fence: [...p.fence, z] })); return z },
  addFenceCircle(center: LatLon, radius: number, inclusion = true) { const z: FenceZone = { id: newId(), kind: 'circle', inclusion, center, radius }; P().set((p) => ({ fence: [...p.fence, z] })); return z },
  updateFence(id: string, patch: Partial<FenceZone>, record = true) { P().set((p) => ({ fence: p.fence.map((z) => (z.id === id ? ({ ...z, ...patch } as FenceZone) : z)) }), record) },
  removeFence(id: string) { P().set((p) => ({ fence: p.fence.filter((z) => z.id !== id) })) },
  addRally(lat: number, lon: number, alt = 30) { const r: RallyPoint = { id: newId(), lat, lon, alt }; P().set((p) => ({ rally: [...p.rally, r] })); return r },
  updateRally(id: string, patch: Partial<RallyPoint>, record = true) { P().set((p) => ({ rally: p.rally.map((r) => (r.id === id ? { ...r, ...patch } : r)) }), record) },
  removeRally(id: string) { P().set((p) => ({ rally: p.rally.filter((r) => r.id !== id) })) },
  /** Moves (or sets) the fence return point, keeping its altitude (default altitude for a new one). */
  setFenceReturn(lat: number, lon: number, record = true) { P().set((p) => ({ fenceReturn: { lat, lon, alt: p.fenceReturn?.alt ?? P().defaultAlt } }), record) },
  // ---- generators
  applySurvey(res: SurveyResult, o: SurveyOptions, roi?: LatLon) {
    const s = P()
    const items: PlanItem[] = []
    if (roi) items.push({ ...makeItem(CMD.DO_SET_ROI_LOCATION, roi.lat, roi.lon, 0, s.defaultFrame) })
    items.push({ ...makeItem(CMD.DO_CHANGE_SPEED), param1: 1, param2: o.speed, param3: -1 })
    for (const w of res.waypoints) {
      items.push(makeItem(CMD.WAYPOINT, w.lat, w.lon, w.alt, o.terrainFollow ? 10 : s.defaultFrame))
      if (w.trigger === 'start') items.push({ ...makeItem(CMD.DO_SET_CAM_TRIGG_DIST), param1: +res.triggerDistance.toFixed(2), param3: 1 })
      if (w.trigger === 'stop') items.push({ ...makeItem(CMD.DO_SET_CAM_TRIGG_DIST), param1: 0 })
    }
    if (roi) items.push(makeItem(CMD.DO_SET_ROI_NONE))
    s.set((p) => ({ items: [...p.items, ...items], home: p.home ?? homeGuess(res.waypoints[0].lat, res.waypoints[0].lon) }))
    usePlan.setState({ surveyPreview: null })
    return items.length
  },
  addLandingPattern(touchdown: LatLon, heading: number, glideAlt = 40, approachDist = 400) {
    const s = P()
    const ap = destination(touchdown, (heading + 180) % 360, approachDist)
    s.set((p) => ({
      items: [...p.items,
        makeItem(CMD.DO_LAND_START),
        makeItem(CMD.LOITER_TO_ALT, ap.lat, ap.lon, glideAlt, s.defaultFrame),
        makeItem(CMD.WAYPOINT, destination(touchdown, (heading + 180) % 360, approachDist / 2).lat, destination(touchdown, (heading + 180) % 360, approachDist / 2).lon, glideAlt / 2, s.defaultFrame),
        makeItem(CMD.LAND, touchdown.lat, touchdown.lon, 0, s.defaultFrame)],
    }))
  },
  loadPlan(p: Partial<Plan>, merge = false) {
    P().set((cur) => ({
      home: p.home ?? cur.home, items: merge ? [...cur.items, ...(p.items ?? [])] : p.items ?? cur.items,
      fence: p.fence ? (merge ? [...cur.fence, ...p.fence] : p.fence) : cur.fence, fenceReturn: p.fenceReturn ?? cur.fenceReturn,
      rally: p.rally ? (merge ? [...cur.rally, ...p.rally] : p.rally) : cur.rally,
    }))
  },
}

function homeGuess(lat: number, lon: number) {
  const v = gcs.active
  if (v?.state.home) return v.state.home
  if (v?.state.pos.valid) return { lat: v.state.pos.lat, lon: v.state.pos.lon, alt: v.state.pos.alt - v.state.pos.relAlt }
  return { lat, lon, alt: 0 }
}

// ---------------- statistics ----------------
// core model (0 for a plan with no mission item, so an empty plan shows no 20 s takeoff/landing allowance)
export const planStats = missionStats

// ---------------- vehicle sync ----------------
const veh = () => { const v = gcs.active; if (!v) throw new CommandError('No vehicle connected'); return v }

/** The fence is refused while validateFence reports errors, unless `force` (the caller asked the user first). */
export async function uploadPlan(kind: EditLayer = 'mission', signal?: AbortSignal, o: { force?: boolean } = {}) {
  const v = veh()
  const s = P()
  const blocked = kind === 'fence' && fenceUploadBlock(fenceErrors(s, s.home ?? v.state.home), !!o.force)
  if (blocked) throw new CommandError(blocked)
  const items = kind === 'mission' ? planToMission(s, v.isArdupilot) : kind === 'fence' ? fenceToMission(s) : rallyToMission(s)
  const type = kind === 'mission' ? 0 : kind === 'fence' ? 1 : 2
  const off = v.mission.on('progress', (pr) => usePlan.setState({ transfer: { op: `Uploading ${kind}`, done: pr.done, total: pr.total } }))
  try {
    const r = await v.mission.uploadAndVerify(type, items, signal)
    if (!r.ok) throw new CommandError(`Verification failed at item(s) ${r.mismatches.join(', ')}`)
    usePlan.setState({ ...syncedState(kind), lastSync: { ...P().lastSync, [kind]: Date.now() } })
    return `${kind === 'mission' ? s.items.length + ' mission items' : kind === 'fence' ? items.length + ' fence items' : items.length + ' rally points'} uploaded and verified`
  } finally { off(); usePlan.setState({ transfer: null }) }
}

export async function downloadPlan(kind: EditLayer = 'mission', signal?: AbortSignal) {
  const v = veh()
  const type = kind === 'mission' ? 0 : kind === 'fence' ? 1 : 2
  const off = v.mission.on('progress', (pr) => usePlan.setState({ transfer: { op: `Downloading ${kind}`, done: pr.done, total: pr.total } }))
  try {
    const items = await v.mission.download(type, signal)
    if (kind === 'mission') { const m = missionToPlan(items, v.isArdupilot); P().set(() => ({ items: m.items, home: m.home && (m.home.lat || m.home.lon) ? m.home : v.state.home })) }
    else if (kind === 'fence') {
      const warnings: string[] = []
      P().set(() => missionToFence(items, warnings))
      if (warnings.length) toast('warn', 'Fence downloaded with problems', warnings.join('\n'))
    }
    else P().set(() => ({ rally: missionToRally(items) }))
    usePlan.setState({ ...syncedState(kind), lastSync: { ...P().lastSync, [kind]: Date.now() } })
    return `${items.length} ${kind} items downloaded`
  } finally { off(); usePlan.setState({ transfer: null }) }
}

// ---------------- templates ----------------
export async function saveTemplate(name: string) { await db.set('missionTemplates', name, snap(P())) }
export async function listTemplates() { return db.list<Plan>('missionTemplates') }

// ---------------- commands (shared by buttons and Skynox AI) ----------------
const curFenceErrors = () => fenceErrors(P(), P().home ?? gcs.active?.state.home)
// Args of fence.upload runs whose bus confirmation already showed the errors and "uploaded anyway": the bus passes the same args object
// to describe() (only while building its confirmation, which must be accepted before run()) and to run(), so run() doesn't ask twice.
// The AI chat preview calls describe() with its own args object, never the one run() gets.
const forceShown = new WeakSet<object>()
bus.registerAll([
  { id: 'mission.upload', title: 'Upload mission', description: 'Upload the planned mission to the vehicle and verify it.', category: 'edit', risk: 'normal', needsVehicle: true, run: () => uploadPlan('mission') },
  { id: 'mission.download', title: 'Download mission', description: 'Download the mission stored on the vehicle into the planner.', category: 'read', risk: 'safe', needsVehicle: true, run: () => downloadPlan('mission') },
  { id: 'mission.clearVehicle', title: 'Clear mission on vehicle', description: 'Erase the mission stored on the vehicle.', category: 'edit', risk: 'risky', needsVehicle: true, run: async () => { await veh().mission.clear(0); return 'Vehicle mission cleared' } },
  { id: 'fence.upload', title: 'Upload geofence', description: 'Upload geofence zones and verify. Refused while the fence checks report errors, unless force is true; the user then always confirms once.', category: 'edit', risk: 'risky', needsVehicle: true,
    args: { force: { type: 'boolean', description: 'Upload even though the fence checks report errors; the user always confirms the errors first, whoever runs it' } },
    describe: (a) => {
      const e = curFenceErrors()
      if (a.force === true && e.length) forceShown.add(a)
      return `Upload ${P().fence.length} geofence zone(s) to the vehicle.${e.length ? ` The fence has ${e.length} error(s): ${e.join(' ')}${a.force === true ? ' It will be uploaded anyway.' : ' It will be refused.'}` : ''}`
    },
    run: async (a, ctx) => {
      const force = a.force === true, errs = curFenceErrors()
      // forcing past errors always takes one confirmation listing them: the bus's (forceShown) or this one
      if (force && errs.length && !forceShown.has(a) && !(await confirmDialog({ title: `Upload a geofence with ${errs.length} error(s)?`, message: `${errs.join(' ')} The vehicle may reject this fence or enforce it in unexpected ways.`, risk: 'risky', actor: ctx.actor, danger: true, confirmLabel: 'Upload anyway' }))) throw new CommandError('Upload geofence: cancelled by user')
      return uploadPlan('fence', ctx.signal, { force })
    } },
  { id: 'fence.download', title: 'Download geofence', description: 'Download geofence zones from the vehicle.', category: 'read', risk: 'safe', needsVehicle: true, run: () => downloadPlan('fence') },
  { id: 'rally.upload', title: 'Upload rally points', description: 'Upload rally points and verify.', category: 'edit', risk: 'normal', needsVehicle: true, run: () => uploadPlan('rally') },
  { id: 'rally.download', title: 'Download rally points', description: 'Download rally points from the vehicle.', category: 'read', risk: 'safe', needsVehicle: true, run: () => downloadPlan('rally') },
  { id: 'mission.addWaypoint', title: 'Add waypoint', description: 'Add a waypoint at a location to the plan.', category: 'edit', risk: 'safe',
    args: { lat: { type: 'number', description: 'Latitude', required: true }, lon: { type: 'number', description: 'Longitude', required: true }, altitude: { type: 'number', description: 'Altitude (m)' } },
    run: async (a) => { plan.addWaypoint(a.lat, a.lon, CMD.WAYPOINT, a.altitude); return `Waypoint ${P().items.length} added` } },
  { id: 'mission.addCommand', title: 'Add mission command', description: 'Add a mission command by MAV_CMD number (e.g. 22 takeoff, 20 RTL, 21 land, 178 change speed).', category: 'edit', risk: 'safe',
    args: { command: { type: 'number', description: 'MAV_CMD id', required: true } }, run: async (a) => { plan.insertCommand(a.command); return 'Command added' } },
  { id: 'mission.clear', title: 'Clear plan', description: 'Remove all items from the mission plan (not the vehicle).', category: 'edit', risk: 'normal', run: async () => plan.clear() },
  { id: 'mission.survey', title: 'Create survey mission', description: 'Create a lawnmower survey over a polygon (lat/lon points) or over the current map view if no polygon given.', category: 'edit', risk: 'safe',
    args: {
      polygon: { type: 'array', description: 'Array of {lat, lon} points (>=3). Optional.' }, altitude: { type: 'number', description: 'Altitude (m)', default: 60, min: 5, max: 500 },
      overlap: { type: 'number', description: 'Front overlap %', default: 75, min: 10, max: 95 }, sidelap: { type: 'number', description: 'Side overlap %', default: 65, min: 10, max: 95 },
      angle: { type: 'number', description: 'Line angle degrees', default: 0 }, speed: { type: 'number', description: 'Speed m/s', default: 8 }, camera: { type: 'string', description: 'Camera preset name' },
    },
    run: async (a) => {
      let poly: LatLon[] = a.polygon
      if (!poly || poly.length < 3) {
        const { currentViewPolygon } = await import('../map/mapRef')
        poly = currentViewPolygon(0.5)
      }
      const cam = CAMERAS.find((c) => a.camera && c.name.toLowerCase().includes(String(a.camera).toLowerCase())) ?? CAMERAS[0]
      const o: SurveyOptions = { camera: cam, altitude: a.altitude, frontOverlap: a.overlap, sideOverlap: a.sidelap, angle: a.angle, speed: a.speed, turnaround: 10, crosshatch: false, landscape: true }
      const res = polygonSurvey(poly, o)
      if (!P().items.some((i) => i.command === CMD.TAKEOFF)) P().set((p) => ({ items: [{ ...makeItem(CMD.TAKEOFF, 0, 0, a.altitude), x: 0, y: 0 }, ...p.items] }))
      plan.applySurvey(res, o)
      P().set((p) => ({ items: [...p.items, makeItem(CMD.RTL)] }))
      return `Survey: ${res.lines} lines, ${res.photos} photos, GSD ${res.gsd.toFixed(2)} cm/px, ${(res.distance / 1000).toFixed(2)} km, ~${Math.round(res.time / 60)} min`
    } },
  { id: 'mission.stats', title: 'Mission statistics', description: 'Distance, time and battery estimate of the current plan.', category: 'read', risk: 'safe', run: async () => planStats(P()) },
])

export { CAMERAS, polygonSurvey, corridorSurvey, structureScan, distance, bearing }
void toast
