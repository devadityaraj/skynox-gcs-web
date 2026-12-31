// FC tools on the Command Bus: diagnostics + one-click fixes, reboot variants and factory reset.
// Every fix runs through existing bus commands so confirmations, logging and undo all apply.
import { gcs, useApp, type Panel } from '../state/app'
import { bus } from '../state/commands'
import { CommandError } from '../../core/commandBus'
import { runDiagnostics, MSP_FLAG_HELP, type DiagIssue } from '../../core/health/diagnostics'
import { exportParamFile } from '../../core/vehicle/params'
import { reboot } from '../../core/vehicle/actions'
import { files, isDesktop, paths } from '../platform/bridge'
import { useMsp, BF_ARMING_DISABLE_FLAGS } from '../fpv/mspSession'

/** Save a parameter backup before anything destructive. Returns the file path (desktop) or ''. */
export async function backupParams(tag: string): Promise<string> {
  const v = gcs.active
  if (!v || !v.params.list.length || !isDesktop) return ''
  const d = new Date()
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`
  const file = `${(await paths()).params}/${tag}-sys${v.sysid}-${stamp}.param`
  await files.write(file, exportParamFile(v.params.list, 'param', `Skynox GCS automatic backup before ${tag}`))
  return file
}

/** Apply one diagnostic fix through the Command Bus. Returns a short result message. */
export async function applyFix(i: DiagIssue, opts: { confirmed?: boolean } = {}): Promise<string> {
  const f = i.fix
  if (!f) throw new Error('No automatic fix for this issue')
  if (f.kind === 'open') {
    if (f.cc) useApp.getState().openCC(f.cc)
    else if (f.panel) useApp.getState().open(f.panel as Panel)
    return `Opened ${f.label}`
  }
  if (f.kind === 'params') {
    await bus.run('params.setMany', { values: f.values }, { actor: 'user', confirmed: opts.confirmed })
    if (f.reboot) return `${f.label} — reboot the flight controller to apply`
    return f.label
  }
  await bus.run(f.id, f.args ?? {}, { actor: 'user', confirmed: opts.confirmed })
  return f.label
}

const FIX_NAMES = ['no GPS', 'no fix', '2D fix', '3D fix', 'DGPS', 'RTK float', 'RTK fixed', 'static', 'PPP']

bus.registerAll([
  { id: 'vehicle.read', title: 'Read telemetry value', description: 'Answer a question about live telemetry: battery, altitude, speed, gps, heading, mode, distance, link, vibration, time.', category: 'read', risk: 'safe', needsVehicle: true,
    args: { what: { type: 'string', description: 'battery | altitude | speed | gps | heading | mode | distance | link | vibration | time', required: true } },
    run: async (a, c) => {
      const s = c.vehicle!.state
      const b = s.battery[0]
      switch (String(a.what)) {
        case 'battery': return b ? `Battery is at ${b.voltage.toFixed(1)} volts${b.remaining >= 0 ? `, ${b.remaining} percent remaining` : ''}${b.current >= 0 ? `, drawing ${b.current.toFixed(1)} amps` : ''}.` : 'No battery data is being reported.'
        case 'altitude': return Number.isFinite(s.pos.relAlt) ? `Altitude is ${s.pos.relAlt.toFixed(1)} metres above home.` : 'Altitude is not available yet.'
        case 'speed': return `Ground speed is ${s.vfr.groundspeed.toFixed(1)} metres per second${s.vfr.airspeed > 0.5 ? `, airspeed ${s.vfr.airspeed.toFixed(1)}` : ''}.`
        case 'gps': return `GPS has ${FIX_NAMES[s.gps.fix] ?? 'unknown fix'} with ${s.gps.sats} satellites${s.gps.hdop < 50 ? `, HDOP ${s.gps.hdop.toFixed(1)}` : ''}.`
        case 'heading': return `Heading is ${Math.round(s.vfr.heading)} degrees.`
        case 'mode': return `The vehicle is in ${s.mode} mode and ${s.armed ? 'armed' : 'disarmed'}.`
        case 'distance': {
          if (!s.home || !s.pos.valid) return 'Home position or vehicle position is not known yet.'
          const R = 6371000, r = Math.PI / 180, dLat = (s.pos.lat - s.home.lat) * r, dLon = (s.pos.lon - s.home.lon) * r
          const h = Math.sin(dLat / 2) ** 2 + Math.cos(s.home.lat * r) * Math.cos(s.pos.lat * r) * Math.sin(dLon / 2) ** 2
          return `The vehicle is ${Math.round(2 * R * Math.asin(Math.sqrt(h)))} metres from home.`
        }
        case 'link': { const l = c.gcs.links.find((x) => x.id === s.linkId); return l ? `Link is ${l.state}, ${l.stats.pktRate.toFixed(0)} packets per second, ${l.stats.lossPct.toFixed(1)} percent loss.` : 'No link information.' }
        case 'vibration': return `Vibration is ${s.vibe.x.toFixed(0)}, ${s.vibe.y.toFixed(0)}, ${s.vibe.z.toFixed(0)} metres per second squared on X, Y and Z.`
        case 'time': return `Flight time is ${Math.floor(s.flightTime / 60)} minutes ${Math.round(s.flightTime % 60)} seconds.`
        default: throw new CommandError(`Unknown telemetry item "${a.what}"`)
      }
    } },
  { id: 'telemetry.requestStreams', title: 'Re-request telemetry streams', description: 'Ask the autopilot to send all telemetry streams again at the configured rates.', category: 'control', risk: 'safe', needsVehicle: true,
    run: async (_a, c) => { c.vehicle!.requestStreams(); return 'Telemetry streams requested' } },
  { id: 'fc.diagnose', title: 'FC diagnostics', description: 'Check the flight controller (parameters, pre-arm, sensors, power, EKF, vibration) and list issues with fixes.', category: 'read', risk: 'safe', needsVehicle: true,
    run: async (_a, c) => {
      const r = runDiagnostics(c.vehicle!)
      return r.length ? r.map((i) => `[${i.severity}] ${i.title}: ${i.detail}${i.fix ? ` → Fix: ${i.fix.label}${i.auto ? '' : ' (needs you)'}` : ''}`) : 'No issues found — the flight controller looks healthy.'
    } },
  { id: 'fc.fixAll', title: 'Fix FC issues automatically', description: 'Apply every diagnostic fix that does not need physical action (parameter corrections, gyro/baro calibration, stream requests). A parameter backup is saved first.', category: 'edit', risk: 'risky', needsVehicle: true, disarmedOnly: true,
    describe: (_a, c) => { const r = runDiagnostics(c.vehicle!).filter((i) => i.auto && i.fix); return r.length ? `Apply ${r.length} fix(es):\n${r.map((i) => `• ${i.fix!.label}`).join('\n')}` : 'Nothing to fix automatically.' },
    run: async (_a, c) => {
      const todo = runDiagnostics(c.vehicle!).filter((i) => i.auto && i.fix && i.fix.kind !== 'open')
      if (!todo.length) return 'Nothing to fix automatically.'
      const backup = await backupParams('autofix')
      const done: string[] = [], failed: string[] = []
      for (const i of todo) { try { done.push(await applyFix(i, { confirmed: true })) } catch (e) { failed.push(`${i.title}: ${(e as Error).message}`) } }
      return { fixed: done, failed, backup: backup || undefined }
    } },
  { id: 'fc.factoryReset', title: 'Factory reset flight controller', description: 'Reset ALL parameters to firmware defaults and reboot. A parameter backup is saved first. Calibration must be redone.', category: 'edit', risk: 'critical', needsVehicle: true, disarmedOnly: true,
    describe: () => 'Every parameter returns to its firmware default (calibration, frame, failsafes, tuning). A backup .param file is saved first and the FC reboots.',
    run: async (_a, c) => {
      const v = c.vehicle!
      const backup = await backupParams('factory-reset')
      const r = await v.params.resetToDefaults()
      if (r && (r as any).ok === false) throw new CommandError(`Autopilot refused the reset (${(r as any).resultName ?? 'denied'})`)
      await new Promise((res) => setTimeout(res, 800))
      await reboot(v).catch(() => {})
      return { reset: true, backup: backup || 'no backup (web)', next: 'Reconnect, then run the Setup wizard and calibrations.' }
    } },
  { id: 'fc.rebootDfu', title: 'Reboot FPV board into DFU', description: 'Command a Betaflight/INAV board (MSP) into its USB DFU bootloader for flashing.', category: 'control', risk: 'risky',
    run: async () => {
      const c = useMsp.getState().client
      if (!c) throw new CommandError('Connect the FPV board first (FPV panel). ArduPilot boards use their own bootloader: Firmware → Flash.')
      c.rebootTo(1)
      return 'Reboot to DFU requested'
    } },
  { id: 'fc.mspDiagnose', title: 'FPV board diagnostics', description: 'Explain why a Betaflight-family board refuses to arm.', category: 'read', risk: 'safe',
    run: async () => {
      const live = useMsp.getState().live
      if (!live) throw new CommandError('Connect the FPV board first')
      const flags = BF_ARMING_DISABLE_FLAGS.filter((_, i) => live.armingDisable & (1 << i))
      return flags.length ? flags.map((f) => `${f}: ${MSP_FLAG_HELP[f]?.detail ?? ''}`) : 'No arming blockers.'
    } },
])
