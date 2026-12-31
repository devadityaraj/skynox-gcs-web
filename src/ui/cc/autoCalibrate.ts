// One-tap Auto Calibrate: runs every calibration relevant to the detected vehicle in order,
// pausing for physical actions and safety gates, then saves a calibration report.
import { create } from 'zustand'
import { gcs, confirmDialog, toast } from '../state/app'
import { bus } from '../state/commands'
import { db } from '../platform/bridge'
import { CommandError } from '../../core/commandBus'
import type { CalDef, CalKind } from '../../core/data/calibrations'
import type { CalResult } from '../../core/vehicle/calibration'

export interface AutoStep { kind: CalKind; title: string; status: 'pending' | 'running' | 'ok' | 'failed' | 'skipped'; message: string }
interface AutoState { running: boolean; steps: AutoStep[]; current: number; report: CalReport | null }
export interface CalReport { time: number; vehicle: string; firmware: string; vclass: string; results: CalResult[]; params: Record<string, number> }
export const useAutoCal = create<AutoState>(() => ({ running: false, steps: [], current: -1, report: null }))

let cancelled = false
export function cancelAuto() { cancelled = true; gcs.active?.cal.cancel() }

export async function autoCalibrate(opts: { skipInteractive?: boolean } = {}): Promise<CalReport> {
  const v = gcs.active
  if (!v) throw new CommandError('No vehicle connected')
  if (v.state.armed) throw new CommandError('Disarm before calibrating')
  if (useAutoCal.getState().running) throw new CommandError('Auto Calibrate is already running')
  cancelled = false
  const defs: CalDef[] = v.cal.available().filter((d) => d.auto && (!opts.skipInteractive || !d.interactive))
  const steps: AutoStep[] = defs.map((d) => ({ kind: d.kind, title: d.title, status: 'pending', message: '' }))
  useAutoCal.setState({ running: true, steps, current: 0, report: null })
  const results: CalResult[] = []
  const upd = (i: number, p: Partial<AutoStep>) => useAutoCal.setState((s) => ({ steps: s.steps.map((x, j) => (j === i ? { ...x, ...p } : x)), current: i }))
  try {
    for (let i = 0; i < defs.length; i++) {
      if (cancelled) { upd(i, { status: 'skipped', message: 'Cancelled' }); continue }
      const d = defs[i]
      if (d.safetyGate) {
        const ok = await confirmDialog({ title: `${d.title}: safety check`, message: `${d.safetyGate}\n\nConfirm to continue, or Cancel to skip this step.`, risk: 'critical', actor: 'user', confirmLabel: 'I confirm — continue' })
        if (!ok) { upd(i, { status: 'skipped', message: 'Skipped at safety gate' }); continue }
      }
      if (d.kind === 'radio' && !v.state.rc.count && !v.state.rc.channels.some((c) => c > 800 && c < 2200)) { upd(i, { status: 'skipped', message: 'No RC receiver detected' }); continue }
      let attempt = 0
      while (true) {
        upd(i, { status: 'running', message: d.desc })
        const r = await v.cal.run(d.kind)
        results.push(r)
        if (r.ok) { upd(i, { status: 'ok', message: r.message }); break }
        if (cancelled || r.message === 'Cancelled') { upd(i, { status: 'skipped', message: 'Cancelled' }); break }
        const retry = attempt++ < 2 && (await confirmDialog({ title: `${d.title} failed`, message: `${r.message}\n\nRetry this calibration? (Cancel skips it)`, risk: 'normal', actor: 'user', confirmLabel: 'Retry' }))
        if (!retry) { upd(i, { status: 'failed', message: r.message }); break }
      }
    }
    const snapshot: Record<string, number> = {}
    for (const p of v.params.list) if (/^(INS_|COMPASS_|RC\d+_|AHRS_TRIM|BARO|ARSPD_|BATT_|MOT_SPIN|ESC_)/.test(p.name)) snapshot[p.name] = p.value
    const report: CalReport = { time: Date.now(), vehicle: v.name, firmware: `${v.state.firmware} ${v.state.version?.versionString ?? ''}`, vclass: v.state.vclass, results, params: snapshot }
    await db.set('calReports', `${v.state.version?.uid2 || v.sysid}:${report.time}`, report)
    useAutoCal.setState({ report })
    const needReboot = results.some((r) => r.ok && (r.data as any)?.reboot)
    const failed = results.filter((r) => !r.ok && r.message !== 'Cancelled').length
    toast(failed ? 'warn' : 'ok', 'Auto Calibrate finished', `${results.filter((r) => r.ok).length} passed, ${failed} failed${needReboot ? ' — reboot required' : ''}`)
    if (needReboot && !v.state.armed && (await confirmDialog({ title: 'Reboot flight controller?', message: 'New calibration values (accelerometer / compass) take effect after a reboot.', risk: 'normal', actor: 'user', confirmLabel: 'Reboot now' }))) await bus.run('vehicle.reboot', {}, { confirmed: true }).catch(() => {})
    return report
  } finally { useAutoCal.setState({ running: false }) }
}

bus.register({
  id: 'calibration.auto', title: 'Auto Calibrate', description: 'Run every calibration relevant to the connected vehicle type in the right order with guidance, then save a report.',
  category: 'edit', risk: 'risky', needsVehicle: true, disarmedOnly: true,
  describe: () => `Run Auto Calibrate for this ${gcs.active?.vclass ?? 'vehicle'}: ${gcs.active?.cal.available().filter((d) => d.auto).map((d) => d.title).join(', ')}. You will be asked to place/rotate the vehicle.`,
  run: async () => {
    const { useApp } = await import('../state/app')
    useApp.getState().openCC('calibration')
    const r = await autoCalibrate()
    return `Calibration finished: ${r.results.filter((x) => x.ok).length}/${r.results.length} passed.`
  },
})
