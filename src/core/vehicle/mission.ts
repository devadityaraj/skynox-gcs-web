import { E, registry, type MavPacket } from '../mavlink'
import { Emitter, sleep } from '../util/emitter'
import type { Vehicle } from './Vehicle'

export interface MissionItem {
  command: number
  frame: number
  param1: number
  param2: number
  param3: number
  param4: number
  x: number // latitude (deg) for global frames, else param5
  y: number // longitude (deg) for global frames, else param6
  z: number // altitude / param7
  autocontinue: number
  current?: number
}

export const MissionType = { MISSION: 0, FENCE: 1, RALLY: 2 } as const
export type MissionTypeId = 0 | 1 | 2

const GLOBAL_FRAMES = new Set<number>([0, 3, 5, 6, 10, 11])
const LOCAL_FRAMES = new Set<number>([1, 7, 8, 9, 20, 21])
export const isGlobalFrame = (f: number) => GLOBAL_FRAMES.has(f)

// DO_* commands ArduPilot stores with a location (AP_Mission stored_in_location) or whose params 5-7 are a location in
// common.xml: SET_HOME, RETURN_PATH_START, LAND_START, GO_AROUND, REPOSITION, SET_ROI_LOCATION, SET_ROI
const DO_WITH_POSITION = new Set([179, 188, 189, 191, 192, 195, 201])
const NO_POSITION_HIGH = new Set([1000, 1001, 2000, 2001, 2002, 2003, 2004, 2500, 2501, 2502, 2503, 2504, 3000, 42600]) // gimbal manager, camera/video, VTOL transition, winch

/** Mission commands with no position in x/y/z (MAVLink common.xml: params 5-7 unused or not lat/lon/alt): RTL 20,
 *  ALTITUDE_WAIT 83, GUIDED_ENABLE 92, DELAY 93, CONDITION_* 112-159, DO_* 176-240 except the located ones, camera,
 *  gimbal, VTOL transition, winch. ArduPilot's AP_Mission stores these without a location and reads them back with
 *  frame 0 and x = y = z = 0 (seen with SITL: RTL sent with z 60 came back 0), so verification skips x/y/z for them
 *  on ArduPilot only. Fence/rally items (5000-5100) and every NAV command with a position stay fully compared.
 *  DO_MOUNT_CONTROL 205 can carry lat/lon in GPS-point mode, but ArduPilot drops them and forces param7 = 2, so it is
 *  skipped on purpose. Note: ArduPilot also drops param1 of RTL and DO_GO_AROUND; the planner sends 0 for RTL and never
 *  emits 191, so the param1 check is kept. */
export const noPositionCommand = (cmd: number) =>
  cmd === 20 || cmd === 83 || cmd === 92 || cmd === 93 || (cmd >= 112 && cmd <= 159) || (cmd >= 176 && cmd <= 240 && !DO_WITH_POSITION.has(cmd)) || NO_POSITION_HIGH.has(cmd)

export function toIntItem(it: MissionItem, seq: number, type: number, target: { sysid: number; compid: number }) {
  const scaleX = GLOBAL_FRAMES.has(it.frame) ? 1e7 : LOCAL_FRAMES.has(it.frame) ? 1e4 : 1
  return {
    target_system: target.sysid, target_component: target.compid, seq,
    frame: it.frame, command: it.command, current: it.current ?? 0, autocontinue: it.autocontinue ?? 1,
    param1: it.param1, param2: it.param2, param3: it.param3, param4: it.param4,
    x: Math.round(it.x * scaleX), y: Math.round(it.y * scaleX), z: it.z, mission_type: type,
  }
}

export function fromIntItem(m: Record<string, any>, isFloatMsg = false): MissionItem {
  const scaleX = isFloatMsg ? 1 : GLOBAL_FRAMES.has(m.frame) ? 1e7 : LOCAL_FRAMES.has(m.frame) ? 1e4 : 1
  return {
    command: m.command, frame: m.frame, current: m.current, autocontinue: m.autocontinue,
    param1: m.param1, param2: m.param2, param3: m.param3, param4: m.param4,
    x: m.x / scaleX, y: m.y / scaleX, z: m.z,
  }
}

export class MissionError extends Error {}

/** Mission microservice (mission, geofence and rally point plans). */
export class MissionManager extends Emitter<{ progress: { type: number; dir: 'up' | 'down'; done: number; total: number } }> {
  busy = false
  constructor(private v: Vehicle) { super() }

  /** from our autopilot, for this mission type, addressed to us (or broadcast), on the primary link: redundant links deliver
   *  every packet once per link, and the transfer talks on the primary (it follows a failover, as sends go there too) */
  private mine(p: MavPacket, type: number) {
    const t = p.msg.target_system
    return this.v.rxLink === this.v.conn && p.compid === this.v.compid && (p.msg.mission_type ?? 0) === type && (!t || t === this.v.conn.encoder.sysid)
  }

  private wait(names: string[], pred: (p: MavPacket) => boolean, ms: number, signal?: AbortSignal) {
    return new Promise<MavPacket>((resolve, reject) => {
      const offs = names.map((n) => this.v.msg.on(n, (p) => { if (p.compid === this.v.compid && pred(p)) { cleanup(); resolve(p) } }))
      const t = setTimeout(() => { cleanup(); reject(new MissionError('timeout')) }, ms)
      const onAbort = () => { cleanup(); reject(new MissionError('Cancelled')) }
      signal?.addEventListener('abort', onAbort)
      const cleanup = () => { clearTimeout(t); offs.forEach((o) => o()); signal?.removeEventListener('abort', onAbort) }
    })
  }

  private guard() {
    if (this.busy) throw new MissionError('Another mission transfer is in progress')
    this.busy = true
  }

  async download(type: MissionTypeId = 0, signal?: AbortSignal): Promise<MissionItem[]> {
    this.guard()
    try {
      const v = this.v
      let count = -1
      for (let i = 0; i < 5 && count < 0; i++) {
        v.send('MISSION_REQUEST_LIST', { mission_type: type })
        try {
          const p = await this.wait(['MISSION_COUNT'], (p) => this.mine(p, type), 2000, signal)
          count = p.msg.count
        } catch (e) { if (signal?.aborted) throw e }
      }
      if (count < 0) throw new MissionError('No response to mission request')
      const items: MissionItem[] = []
      for (let seq = 0; seq < count; seq++) {
        let got: MissionItem | null = null
        for (let tries = 0; tries < 6 && !got; tries++) {
          v.send('MISSION_REQUEST_INT', { seq, mission_type: type })
          try {
            const p = await this.wait(['MISSION_ITEM_INT', 'MISSION_ITEM'], (p) => p.msg.seq === seq && this.mine(p, type), 1500, signal)
            got = fromIntItem(p.msg, p.name === 'MISSION_ITEM')
          } catch (e) { if (signal?.aborted) throw e }
        }
        if (!got) throw new MissionError(`Timeout downloading item ${seq}`)
        items.push(got)
        this.emit('progress', { type, dir: 'down', done: seq + 1, total: count })
      }
      v.send('MISSION_ACK', { type: E.MAV_MISSION_RESULT.MAV_MISSION_ACCEPTED, mission_type: type })
      if (type === 0) v.state.mission.total = count
      return items
    } finally { this.busy = false }
  }

  async upload(type: MissionTypeId, items: MissionItem[], signal?: AbortSignal): Promise<void> {
    // The autopilot answers MAVLink while still booting; mission storage may not be ready yet.
    const t0 = Date.now()
    while (this.v.state.systemStatus < E.MAV_STATE.STANDBY && Date.now() - t0 < 15000) await sleep(200, signal)
    for (let attempt = 0; ; attempt++) {
      try { return await this.uploadOnce(type, items, signal) } catch (e) {
        const early = /NO_SPACE|DENIED/.test((e as Error).message) && Date.now() - this.v.state.lastHeartbeat < 2000 && attempt < 3
        if (!early || signal?.aborted) throw e
        await sleep(2000, signal)
      }
    }
  }

  private async uploadOnce(type: MissionTypeId, items: MissionItem[], signal?: AbortSignal): Promise<void> {
    this.guard()
    try {
      const v = this.v
      const total = items.length
      let lastSent = -1
      let sentLast = total === 0
      let finished = false
      let error: string | null = null
      const sendItem = (seq: number) => {
        lastSent = seq
        if (seq === total - 1) sentLast = true
        v.send('MISSION_ITEM_INT', toIntItem(items[seq], seq, type, v))
        this.emit('progress', { type, dir: 'up', done: seq + 1, total })
      }
      const offReq = [
        v.msg.on('MISSION_REQUEST_INT', (p) => { if (this.mine(p, type) && p.msg.seq < total) { sendItem(p.msg.seq); touched = Date.now() } }),
        v.msg.on('MISSION_REQUEST', (p) => { if (this.mine(p, type) && p.msg.seq < total) { sendItem(p.msg.seq); touched = Date.now() } }),
        v.msg.on('MISSION_ACK', (p) => {
          if (!this.mine(p, type)) return
          if (p.msg.type === E.MAV_MISSION_RESULT.MAV_MISSION_ACCEPTED && !sentLast) return // stale: cannot be done before the last item went out
          finished = true
          if (p.msg.type !== E.MAV_MISSION_RESULT.MAV_MISSION_ACCEPTED) error = registry.enumName('MAV_MISSION_RESULT', p.msg.type).replace('MAV_MISSION_', '')
        }),
      ]
      let touched = Date.now()
      try {
        v.send('MISSION_COUNT', { count: total, mission_type: type })
        let resends = 0
        while (!finished) {
          await sleep(25, signal)
          if (Date.now() - touched > 2000) {
            if (++resends > 6) throw new MissionError('Vehicle stopped responding during upload')
            if (lastSent < 0) v.send('MISSION_COUNT', { count: total, mission_type: type })
            else sendItem(lastSent)
            touched = Date.now()
          }
        }
        if (error) throw new MissionError(`Vehicle rejected plan: ${error}`)
        if (type === 0) v.state.mission.total = total
      } finally { offReq.forEach((o) => o()) }
    } finally { this.busy = false }
  }

  async clear(type: MissionTypeId = 0, signal?: AbortSignal) {
    this.guard()
    try {
      this.v.send('MISSION_CLEAR_ALL', { mission_type: type })
      const p = await this.wait(['MISSION_ACK'], (p) => this.mine(p, type), 3000, signal)
      if (p.msg.type !== E.MAV_MISSION_RESULT.MAV_MISSION_ACCEPTED) throw new MissionError(`Vehicle rejected clear: ${registry.enumName('MAV_MISSION_RESULT', p.msg.type).replace('MAV_MISSION_', '')}`)
    } finally { this.busy = false }
  }

  /** Upload then read back and compare command, param1 and x/y/z (x/y/z skipped on ArduPilot for noPositionCommand).
   *  PX4 is compared strictly: it is not known to drop params 5-7 of these commands. */
  async uploadAndVerify(type: MissionTypeId, items: MissionItem[], signal?: AbortSignal): Promise<{ ok: boolean; mismatches: number[] }> {
    await this.upload(type, items, signal)
    const back = await this.download(type, signal)
    const mismatches: number[] = []
    const close = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol
    const start = this.v.isArdupilot && type === 0 ? 1 : 0 // ArduPilot rewrites home at seq 0
    if (back.length !== items.length) return { ok: false, mismatches: [-1] }
    for (let i = start; i < items.length; i++) {
      const a = items[i], b = back[i]
      const pos = (this.v.isArdupilot && noPositionCommand(a.command)) || (close(a.x, b.x, 1e-6) && close(a.y, b.y, 1e-6) && close(a.z, b.z, 0.01))
      if (a.command !== b.command || !pos || !(Number.isNaN(a.param1) || close(a.param1, b.param1, 0.01))) mismatches.push(i) // a sent NaN ("unchanged") may come back as anything
    }
    return { ok: mismatches.length === 0, mismatches }
  }

  setCurrent(seq: number) {
    return this.v.cmd.run(E.MAV_CMD.DO_SET_MISSION_CURRENT, [seq]).catch(() => {
      this.v.send('MISSION_SET_CURRENT', { seq })
    })
  }
}
