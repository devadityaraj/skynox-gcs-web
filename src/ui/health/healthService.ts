// FC Identity / Health / Authenticity, Preflight and Parameter Doctor services + commands.
import { gcs, useApp } from '../state/app'
import { bus } from '../state/commands'
import { CommandError } from '../../core/commandBus'
import { db, ipc, isDesktop } from '../platform/bridge'
import { useConn } from '../services/connection'
import { buildIdentityReport, type BehaviorSample, type BoardRef, type IdentityContext, type IdentityReport, type SeenUid } from '../../core/health/identity'
import { preflight } from '../../core/health/preflight'
import { runParamDoctor } from '../../core/health/paramDoctor'
import { usePlan } from '../mission/planStore'
import { useSettings } from '../state/settings'
import type { Vehicle } from '../../core/vehicle/Vehicle'
import { sleep } from '../../core/util/emitter'

let boards: BoardRef[] | null = null
async function boardList(): Promise<BoardRef[]> {
  if (boards) return boards
  if (isDesktop) {
    try { boards = await ipc.invoke<BoardRef[]>('fw:ardupilotBoards'); await db.set('cache', 'apBoards', boards); return boards } catch { /* offline */ }
  }
  boards = (await db.get<BoardRef[]>('cache', 'apBoards')) ?? []
  return boards
}

const latestCache = new Map<string, string>()
async function latestStable(v: Vehicle): Promise<string | undefined> {
  if (!isDesktop || !v.isArdupilot) return undefined
  const boardId = v.state.version?.boardVersion ? v.state.version.boardVersion >>> 16 : undefined
  const vt = ({ copter: 'Copter', heli: 'Copter', plane: 'Plane', vtol: 'Plane', rover: 'Rover', boat: 'Rover', sub: 'Sub', tracker: 'AntennaTracker', blimp: 'Blimp' } as Record<string, string>)[v.vclass]
  const key = `${vt}:${boardId}`
  if (latestCache.has(key)) return latestCache.get(key)
  try {
    const items = await ipc.invoke<{ version: string }[]>('fw:ardupilotQuery', { vehicletype: vt, boardId, channels: ['Stable'] })
    const best = items.map((i) => i.version).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))[0]
    if (best) { latestCache.set(key, best); await db.set('cache', `latest:${key}`, best) }
    return best
  } catch { return db.get<string>('cache', `latest:${key}`) }
}

/** Sample live sensor behaviour for a few seconds (gyro noise, accel magnitude, baro, temperature, CPU). */
export async function sampleBehavior(v: Vehicle, ms = 6000, onProgress?: (p: number) => void): Promise<BehaviorSample> {
  const gx: number[] = [], acc: number[] = [], baro: number[] = [], temp: number[] = [], load: number[] = []
  const t0 = Date.now()
  while (Date.now() - t0 < ms) {
    const s = v.state
    gx.push(s.imu.xgyro); acc.push(Math.hypot(s.imu.xacc, s.imu.yacc, s.imu.zacc)); if (Number.isFinite(s.baro.press)) baro.push(s.baro.press); if (Number.isFinite(s.imu.temp)) temp.push(s.imu.temp); load.push(s.sys.load)
    onProgress?.((Date.now() - t0) / ms)
    await sleep(100)
  }
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length)
  const m = mean(gx)
  return { gyroNoise: Math.sqrt(mean(gx.map((x) => (x - m) ** 2))), accelMag: mean(acc), baroPress: mean(baro), imuTemp: mean(temp), clockPpm: NaN, loadMax: Math.max(0, ...load) / 10, samples: gx.length }
}

export async function identityContext(v: Vehicle, behavior?: BehaviorSample): Promise<IdentityContext> {
  const link = v.conn.config as any
  const conn = useConn.getState()
  const port = conn.ports.find((p) => p.path === link.path) ?? (conn.lastPort?.path === link.path ? conn.lastPort : undefined)
  const seen = (await db.get<SeenUid[]>('health', 'seenUids')) ?? []
  return {
    usb: port ? { vid: port.vendorId, pid: port.productId, manufacturer: port.manufacturer, serial: port.serialNumber, product: port.friendlyName, path: port.path } : undefined,
    boards: await boardList(), seenUids: seen, latestVersion: await latestStable(v), behavior,
  }
}

export async function identityReport(v = gcs.active, behavior?: BehaviorSample): Promise<IdentityReport> {
  if (!v) throw new CommandError('No vehicle connected')
  const ctx = await identityContext(v, behavior)
  const r = buildIdentityReport(v, ctx)
  const uid = r.ids.uid2 || r.ids.uid
  if (uid && uid !== '0') {
    const seen = ctx.seenUids ?? []
    if (!seen.some((s) => s.uid === uid && s.serial === ctx.usb?.serial)) await db.set('health', 'seenUids', [...seen, { uid, serial: ctx.usb?.serial, board: r.board.name, time: Date.now() }].slice(-500))
  }
  await db.set('identityReports', `${uid || v.sysid}:${r.time}`, r)
  return r
}

export function preflightNow(v = gcs.active, propsConfirmed = false) {
  if (!v) throw new CommandError('No vehicle connected')
  const p = usePlan.getState()
  return preflight(v, { fenceUploaded: !!p.lastSync.fence, missionUploaded: !!p.lastSync.mission && !p.dirtyKinds.mission, latestVersion: latestCache.values().next().value, propsConfirmed, battWarnPct: useSettings.getState().alerts.batteryWarnPct })
}

bus.registerAll([
  { id: 'health.identityReport', title: 'FC identity & health report', description: 'Identify the flight controller (board, MCU, firmware, sensors), give a 0-100 health score and an authenticity confidence (never an absolute verdict).', category: 'read', risk: 'safe', needsVehicle: true,
    run: async () => {
      const r = await identityReport()
      useApp.getState().open('identity')
      return { board: r.board.name, manufacturer: r.board.manufacturer, mcu: r.board.mcu, firmware: `${r.firmware.vehicle} ${r.firmware.version} (${r.firmware.git})`, updates: r.firmware.behind, healthScore: r.health.score, subscores: r.health.sub, authenticity: `${r.authenticity.confidence} confidence — ${r.authenticity.summary}`, issues: r.health.issues.slice(0, 8).map((i) => `[${i.severity}] ${i.text} → ${i.action}`) }
    } },
  { id: 'health.preflight', title: 'Preflight check', description: 'Run the automatic go/no-go preflight check.', category: 'read', risk: 'safe', needsVehicle: true,
    run: async () => { const r = preflightNow(); useApp.getState().open('preflight'); return { overall: r.overall === 'green' ? 'GO' : r.overall === 'amber' ? 'GO WITH CAUTION' : 'NO-GO', items: r.items.filter((i) => i.light !== 'green').map((i) => `[${i.light}] ${i.label}: ${i.detail}`) } } },
  { id: 'health.paramDoctor', title: 'Parameter Doctor', description: 'Check parameters for risky or inconsistent settings and suggest fixes.', category: 'read', risk: 'safe', needsVehicle: true,
    run: async (_a, c) => { const v = c.vehicle!; const r = runParamDoctor(v); return r.length ? r.map((i) => `[${i.severity}] ${i.title}: ${i.detail}${i.fix ? ` Fix: ${Object.entries(i.fix).map(([k, x]) => `${k}=${x}`).join(', ')}` : ''}`) : 'No parameter problems found.' } },
])
