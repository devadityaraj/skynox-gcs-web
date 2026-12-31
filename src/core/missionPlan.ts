// Mission plan model shared by the planner UI, file formats and the vehicle uploader.
import { registry } from './mavlink'
import type { MissionItem } from './vehicle/mission'
import { distance, pathLength, type LatLon } from './util/geo'

export interface PlanItem extends MissionItem { id: string }
export interface FencePolygon { id: string; kind: 'polygon'; inclusion: boolean; points: LatLon[] }
export interface FenceCircle { id: string; kind: 'circle'; inclusion: boolean; center: LatLon; radius: number }
export type FenceZone = FencePolygon | FenceCircle
export interface RallyPoint { id: string; lat: number; lon: number; alt: number }
export interface Plan {
  home: { lat: number; lon: number; alt: number } | null
  items: PlanItem[]
  fence: FenceZone[]
  fenceReturn: { lat: number; lon: number; alt: number } | null
  rally: RallyPoint[]
  vehicleClass?: string
  firmware?: string
}

let n = 0
export const newId = () => `${Date.now().toString(36)}${(n++).toString(36)}`

export const CMD = {
  WAYPOINT: 16, LOITER_UNLIM: 17, LOITER_TURNS: 18, LOITER_TIME: 19, RTL: 20, LAND: 21, TAKEOFF: 22, LOITER_TO_ALT: 31,
  SPLINE_WAYPOINT: 82, VTOL_TAKEOFF: 84, VTOL_LAND: 85, DELAY: 93, PAYLOAD_PLACE: 94,
  CONDITION_DELAY: 112, CONDITION_DISTANCE: 114, CONDITION_YAW: 115,
  DO_JUMP: 177, DO_CHANGE_SPEED: 178, DO_SET_HOME: 179, DO_SET_RELAY: 181, DO_REPEAT_RELAY: 182, DO_SET_SERVO: 183, DO_REPEAT_SERVO: 184,
  DO_LAND_START: 189, DO_SET_ROI_LOCATION: 195, DO_SET_ROI_NONE: 197, DO_SET_ROI: 201, DO_DIGICAM_CONTROL: 203, DO_MOUNT_CONTROL: 205,
  DO_SET_CAM_TRIGG_DIST: 206, DO_FENCE_ENABLE: 207, DO_PARACHUTE: 208, DO_GRIPPER: 211, DO_AUTOTUNE_ENABLE: 212, DO_VTOL_TRANSITION: 3000,
  DO_GIMBAL_MANAGER_PITCHYAW: 1000, IMAGE_START_CAPTURE: 2000, IMAGE_STOP_CAPTURE: 2001, VIDEO_START_CAPTURE: 2500, VIDEO_STOP_CAPTURE: 2501,
  DO_WINCH: 42600, FENCE_RETURN: 5000, FENCE_POLY_INC: 5001, FENCE_POLY_EXC: 5002, FENCE_CIRCLE_INC: 5003, FENCE_CIRCLE_EXC: 5004, RALLY: 5100,
} as const

/** Commands offered in the planner (all are standard MAVLink mission commands). */
export const PLANNER_COMMANDS: number[] = [
  CMD.WAYPOINT, CMD.SPLINE_WAYPOINT, CMD.TAKEOFF, CMD.LAND, CMD.RTL, CMD.LOITER_UNLIM, CMD.LOITER_TURNS, CMD.LOITER_TIME, CMD.LOITER_TO_ALT,
  CMD.VTOL_TAKEOFF, CMD.VTOL_LAND, CMD.DO_VTOL_TRANSITION, CMD.DELAY, CMD.PAYLOAD_PLACE,
  CMD.CONDITION_DELAY, CMD.CONDITION_DISTANCE, CMD.CONDITION_YAW,
  CMD.DO_JUMP, CMD.DO_CHANGE_SPEED, CMD.DO_SET_HOME, CMD.DO_SET_RELAY, CMD.DO_REPEAT_RELAY, CMD.DO_SET_SERVO, CMD.DO_REPEAT_SERVO, CMD.DO_LAND_START,
  CMD.DO_SET_ROI_LOCATION, CMD.DO_SET_ROI_NONE, CMD.DO_SET_ROI, CMD.DO_DIGICAM_CONTROL, CMD.DO_MOUNT_CONTROL, CMD.DO_GIMBAL_MANAGER_PITCHYAW, CMD.DO_SET_CAM_TRIGG_DIST,
  CMD.IMAGE_START_CAPTURE, CMD.IMAGE_STOP_CAPTURE, CMD.VIDEO_START_CAPTURE, CMD.VIDEO_STOP_CAPTURE,
  CMD.DO_FENCE_ENABLE, CMD.DO_PARACHUTE, CMD.DO_GRIPPER, CMD.DO_AUTOTUNE_ENABLE, CMD.DO_WINCH,
]

const NAV_WITH_POS = new Set<number>([16, 17, 18, 19, 21, 22, 31, 82, 84, 85, 94, 195, 201])
export const hasPosition = (cmd: number) => NAV_WITH_POS.has(cmd)
export const isNav = (cmd: number) => cmd < 100 && cmd !== 93

export function commandName(cmd: number): string {
  const n = registry.enumName('MAV_CMD', cmd)
  return n.replace(/^NAV_|^DO_|^CONDITION_/, (m) => (m === 'DO_' ? 'Do ' : m === 'CONDITION_' ? 'Cond ' : '')).replace(/_/g, ' ').toLowerCase().replace(/(^|\s)\S/g, (s) => s.toUpperCase())
}

/** Parameter labels for a mission command from the official MAVLink definitions. */
export function commandParams(cmd: number): { index: number; label: string; units?: string; desc?: string; enum?: string }[] {
  const e = registry.command(cmd)
  return (e?.params ?? []).filter((p) => p.label || p.desc).map((p) => ({ index: p.index, label: p.label ?? `Param ${p.index}`, units: p.units, desc: p.desc, enum: p.enum }))
}

export function makeItem(cmd: number, lat = 0, lon = 0, alt = 0, frame = 3): PlanItem {
  const pos = hasPosition(cmd)
  return { id: newId(), command: cmd, frame: pos ? frame : 2, param1: 0, param2: 0, param3: 0, param4: cmd === CMD.WAYPOINT || cmd === CMD.SPLINE_WAYPOINT ? 0 : 0, x: pos ? lat : 0, y: pos ? lon : 0, z: alt, autocontinue: 1 }
}

/** Convert the plan into vehicle mission items (ArduPilot expects home at seq 0). */
export function planToMission(p: Plan, ardupilot: boolean): MissionItem[] {
  const items: MissionItem[] = p.items.map(({ id: _id, ...m }) => ({ ...m, current: 0 }))
  if (ardupilot) {
    const h = p.home ?? { lat: 0, lon: 0, alt: 0 }
    items.unshift({ command: CMD.WAYPOINT, frame: 0, param1: 0, param2: 0, param3: 0, param4: 0, x: h.lat, y: h.lon, z: h.alt, autocontinue: 1, current: 0 })
  }
  return items
}
export function missionToPlan(items: MissionItem[], ardupilot: boolean): Pick<Plan, 'home' | 'items'> {
  let home: Plan['home'] = null
  let list = items
  if (ardupilot && items.length) {
    home = { lat: items[0].x, lon: items[0].y, alt: items[0].z }
    list = items.slice(1)
  }
  return { home, items: list.map((m) => ({ ...m, id: newId() })) }
}

export function fenceToMission(p: Plan): MissionItem[] {
  const out: MissionItem[] = []
  const base = { param2: 0, param3: 0, param4: 0, z: 0, autocontinue: 1, frame: 0 }
  if (p.fenceReturn) out.push({ ...base, command: CMD.FENCE_RETURN, param1: 0, x: p.fenceReturn.lat, y: p.fenceReturn.lon, z: p.fenceReturn.alt })
  for (const z of p.fence) {
    if (z.kind === 'polygon') for (const pt of z.points) out.push({ ...base, command: z.inclusion ? CMD.FENCE_POLY_INC : CMD.FENCE_POLY_EXC, param1: z.points.length, x: pt.lat, y: pt.lon })
    else out.push({ ...base, command: z.inclusion ? CMD.FENCE_CIRCLE_INC : CMD.FENCE_CIRCLE_EXC, param1: z.radius, x: z.center.lat, y: z.center.lon })
  }
  return out
}
/**
 * A polygon is a run of consecutive vertices with the same command and declared count (param1), capped at that count, so a
 * wrong count can neither merge two zones nor pull in the next one. Mismatched or < 3-vertex runs are still loaded as zones
 * (the vehicle really holds them; validateFence flags them before any upload) and described in `warnings`.
 */
export function missionToFence(items: MissionItem[], warnings: string[] = []): Pick<Plan, 'fence' | 'fenceReturn'> {
  const fence: FenceZone[] = []
  let fenceReturn: Plan['fenceReturn'] = null
  const count = (it: MissionItem) => Math.round(it.param1) || 0
  for (let i = 0; i < items.length; i++) {
    const it = items[i]
    if (it.command === CMD.FENCE_RETURN) fenceReturn = { lat: it.x, lon: it.y, alt: it.z }
    else if (it.command === CMD.FENCE_POLY_INC || it.command === CMD.FENCE_POLY_EXC) {
      const n = count(it), cap = n >= 3 ? n : Infinity
      let j = i + 1
      while (j < items.length && j - i < cap && items[j].command === it.command && count(items[j]) === n) j++
      const pts = items.slice(i, j).map((x) => ({ lat: x.x, lon: x.y }))
      if (pts.length !== n || n < 3) warnings.push(`Fence polygon ${fence.length + 1} (item ${i + 1}): the vehicle declared ${n} vertices but sent ${pts.length}${pts.length < 3 ? ', a polygon needs at least 3' : ''}`)
      fence.push({ id: newId(), kind: 'polygon', inclusion: it.command === CMD.FENCE_POLY_INC, points: pts })
      i = j - 1
    } else if (it.command === CMD.FENCE_CIRCLE_INC || it.command === CMD.FENCE_CIRCLE_EXC) {
      fence.push({ id: newId(), kind: 'circle', inclusion: it.command === CMD.FENCE_CIRCLE_INC, center: { lat: it.x, lon: it.y }, radius: it.param1 })
    }
  }
  return { fence, fenceReturn }
}
export const rallyToMission = (p: Plan): MissionItem[] => p.rally.map((r) => ({ command: CMD.RALLY, frame: 3, param1: 0, param2: 0, param3: 0, param4: 0, x: r.lat, y: r.lon, z: r.alt, autocontinue: 1 }))
export const missionToRally = (items: MissionItem[]): RallyPoint[] => items.filter((i) => i.command === CMD.RALLY).map((i) => ({ id: newId(), lat: i.x, lon: i.y, alt: i.z }))

/** Positions along the flight path (for drawing and simulation). */
export function flightPath(p: Plan): (LatLon & { alt: number; idx: number })[] {
  const pts: (LatLon & { alt: number; idx: number })[] = []
  if (p.home) pts.push({ lat: p.home.lat, lon: p.home.lon, alt: 0, idx: -1 })
  p.items.forEach((it, idx) => {
    if (hasPosition(it.command) && isNav(it.command) && !(it.x === 0 && it.y === 0)) pts.push({ lat: it.x, lon: it.y, alt: it.z, idx })
    else if (it.command === CMD.TAKEOFF && p.home) pts.push({ lat: pts[pts.length - 1]?.lat ?? p.home.lat, lon: pts[pts.length - 1]?.lon ?? p.home.lon, alt: it.z, idx })
    else if (it.command === CMD.RTL && p.home) pts.push({ lat: p.home.lat, lon: p.home.lon, alt: 0, idx })
  })
  return pts
}

/** Plan statistics. time (s) = horizontal distance / speed + climb / 2.5 m/s + loiter/delay seconds (LOITER_TURNS ~20 s
 *  per turn) + a fixed 20 s takeoff/landing allowance. A plan whose flight path has no mission item (empty, or only
 *  non-navigation items) does not fly: time, distance and battery are 0. */
export function missionStats(p: Plan, speed = 5, battery?: { capacityMah: number; avgCurrentA: number }) {
  const path = flightPath(p)
  const waypoints = p.items.filter((i) => hasPosition(i.command)).length
  if (!path.some((q) => q.idx >= 0)) return { distance: 0, time: 0, maxDistHome: 0, maxAlt: 0, waypoints, batteryPct: battery ? 0 : undefined }
  const dist = pathLength(path)
  let loiter = 0
  for (const it of p.items) {
    if (it.command === CMD.LOITER_TIME || it.command === CMD.DELAY || it.command === CMD.CONDITION_DELAY) loiter += it.param1
    if (it.command === CMD.LOITER_TURNS) loiter += it.param1 * 20
  }
  const climb = path.reduce((a, q, i) => a + (i ? Math.max(0, q.alt - path[i - 1].alt) : 0), 0)
  const time = dist / Math.max(0.5, speed) + loiter + climb / 2.5 + 20
  const maxDistHome = p.home ? Math.max(0, ...path.map((q) => distance(p.home!, q))) : 0
  const batteryPct = battery ? ((time / 3600) * battery.avgCurrentA * 1000 / battery.capacityMah) * 100 : undefined
  return { distance: dist, time, maxDistHome, maxAlt: Math.max(0, ...path.map((q) => q.alt)), waypoints, batteryPct }
}
