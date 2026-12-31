import { useEffect, useMemo, useState } from 'react'
import { Stethoscope, Wrench, CheckCircle2, XCircle, AlertTriangle, Info, RefreshCw, RotateCcw, Cpu, Usb, Eraser, Sparkles } from 'lucide-react'
import { Modal, Button, CmdButton, Empty, Section, Skeleton, cls } from '../components/ui'
import { useApp, toast, gcs } from '../state/app'
import { bus } from '../state/commands'
import { useActiveVehicle } from '../hooks/useVehicle'
import { runDiagnostics, diagScore, MSP_FLAG_HELP, type DiagIssue } from '../../core/health/diagnostics'
import { applyFix } from './fcTools'
import { ScoreRing } from './ScoreRing'
import { useMsp, BF_ARMING_DISABLE_FLAGS } from '../fpv/mspSession'

type FixState = { state: 'running' | 'done' | 'error'; msg?: string }
const SEV = { critical: { icon: XCircle, col: 'var(--crit)', cls: 'crit', label: 'Critical' }, warning: { icon: AlertTriangle, col: 'var(--warn)', cls: 'warn', label: 'Warning' }, info: { icon: Info, col: 'var(--info)', cls: 'info', label: 'Info' } }

/** MAVLink (ArduPilot / PX4) diagnostics with fixes. */
function MavDiagnostics() {
  const v = useActiveVehicle()
  const [issues, setIssues] = useState<DiagIssue[]>([])
  const [fix, setFix] = useState<Record<string, FixState>>({})
  const [scanning, setScanning] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [fixingAll, setFixingAll] = useState(false)
  const scan = async () => {
    if (!gcs.active) return
    setScanning(true)
    await new Promise((r) => setTimeout(r, 350)) // let the latest telemetry land
    if (gcs.active) setIssues(runDiagnostics(gcs.active))
    setScanning(false); setLoaded(true)
  }
  useEffect(() => { setLoaded(false); scan() }, [v?.sysid])
  // keep the list current while open (pre-arm messages and sensor health change live)
  useEffect(() => { const t = setInterval(() => { if (gcs.active && !fixingAll) setIssues(runDiagnostics(gcs.active)) }, 3000); return () => clearInterval(t) }, [fixingAll])
  const auto = issues.filter((i) => i.auto && i.fix && i.fix.kind !== 'open')
  const doFix = async (i: DiagIssue) => {
    setFix((f) => ({ ...f, [i.id]: { state: 'running' } }))
    try { const msg = await applyFix(i); setFix((f) => ({ ...f, [i.id]: { state: 'done', msg } })); if (i.fix?.kind === 'open') useApp.getState().open('diagnostics', false); else setTimeout(scan, 1500) }
    catch (e) { setFix((f) => ({ ...f, [i.id]: { state: 'error', msg: (e as Error).message } })) }
  }
  const fixAll = async () => {
    setFixingAll(true)
    try {
      const r = await bus.run<any>('fc.fixAll', {}, { actor: 'user' })
      if (typeof r === 'string') toast('info', 'FC fix', r)
      else toast(r.failed?.length ? 'warn' : 'ok', `Fixed ${r.fixed.length} issue(s)`, `${r.failed?.length ? `${r.failed.length} failed. ` : ''}${r.backup ? `Backup: ${r.backup}` : ''}`)
    } catch (e) { if (!/cancel/i.test((e as Error).message)) toast('crit', 'FC fix', (e as Error).message) } finally { setFixingAll(false); setTimeout(scan, 1500) }
  }
  if (!v) return <Empty icon={<Stethoscope size={30} />} title="No flight controller connected">Connect over USB or telemetry to run diagnostics — or connect an FPV board in the FPV panel.</Empty>
  if (!loaded) return <div className="col" aria-busy="true"><Skeleton h={118} /><Skeleton h={64} /><Skeleton h={64} /></div>
  const score = diagScore(issues)
  const counts = { critical: issues.filter((i) => i.severity === 'critical').length, warning: issues.filter((i) => i.severity === 'warning').length }
  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="card row wrap" style={{ gap: 16 }}>
        <ScoreRing score={score} good={85} />
        <div className="col grow" style={{ gap: 4, minWidth: 220 }}>
          <div className="t-section">{issues.length ? `${issues.length} issue${issues.length > 1 ? 's' : ''} found` : 'No issues found'}</div>
          <span className="t-small">{counts.critical} critical · {counts.warning} warnings · {auto.length} can be fixed automatically · re-checks every 3 s</span>
        </div>
        <Button icon={<RefreshCw size={14} className={scanning ? "pulse" : undefined} />} onClick={scan}>Re-scan</Button>
        <Button variant="primary" icon={<Sparkles size={14} />} disabled={!auto.length || fixingAll || v.state.armed} busy={fixingAll} onClick={fixAll} tip={v.state.armed ? 'Disarm first' : 'Applies every fix that needs no physical action; a parameter backup is saved first'}>Fix all ({auto.length})</Button>
      </div>
      {!issues.length && <div className="card row ok" style={{ borderColor: 'var(--ok)' }}><CheckCircle2 size={18} />Parameters, pre-arm checks, sensors, power, EKF and vibration all look good.</div>}
      <div className="col" style={{ gap: 8 }}>
        {issues.map((i) => {
          const S = SEV[i.severity], st = fix[i.id]
          return (
            <div key={i.id} className="card row" style={{ gap: 12, alignItems: 'flex-start', borderLeft: `3px solid ${S.col}` }}>
              <S.icon size={18} color={S.col} style={{ flex: 'none', marginTop: 2 }} aria-hidden />
              <div className="col grow" style={{ gap: 4, minWidth: 0 }}>
                <div className="row wrap" style={{ gap: 6 }}><b>{i.title}</b><span className={cls('badge', S.cls)}>{S.label}</span><span className="badge">{i.area}</span>{i.fix && !i.auto && <span className="badge warn">needs you</span>}</div>
                <div className="t-small">{i.detail}</div>
                {st?.msg && <div className={cls('tiny', st.state === 'error' ? 'crit' : 'ok')}>{st.msg}</div>}
              </div>
              {i.fix && <Button size="sm" variant={i.auto ? 'primary' : undefined} icon={st?.state === 'done' ? <CheckCircle2 size={13} /> : <Wrench size={13} />} busy={st?.state === 'running'} disabled={st?.state === 'running' || (v.state.armed && i.fix.kind !== 'open')} onClick={() => doFix(i)} style={{ flex: 'none' }}>{i.fix.label}</Button>}
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** Betaflight / INAV (MSP) arming blockers with fixes. */
function MspDiagnostics() {
  const live = useMsp((s) => s.live)
  const client = useMsp((s) => s.client)
  const info = useMsp((s) => s.info)
  const flags = useMemo(() => BF_ARMING_DISABLE_FLAGS.filter((_, i) => (live?.armingDisable ?? 0) & (1 << i)), [live?.armingDisable])
  if (!client) return null
  const run = async (f: string) => {
    const fix = MSP_FLAG_HELP[f]?.fix
    try {
      if (fix === 'reboot') await client.reboot()
      else if (fix === 'calibrateAcc') { await client.calibrateAcc(); toast('info', 'Accelerometer calibration', 'Keep the craft level and still for 2 s') }
      else if (fix === 'exitCli') await client.exitCli(false)
      else if (fix === 'save') await client.save()
    } catch (e) { toast('crit', 'FPV fix', (e as Error).message) }
  }
  return (
    <div className="col" style={{ gap: 8 }}>
      <div className="t-section">FPV board <span className="t-small">{info?.boardName || info?.target} · {info?.variant} {info?.version}</span></div>
      {!flags.length ? <div className="card row ok" style={{ borderColor: 'var(--ok)' }}><CheckCircle2 size={18} />No arming blockers.</div>
        : flags.map((f) => { const h = MSP_FLAG_HELP[f]; return (
          <div key={f} className="card row" style={{ gap: 12, borderLeft: '3px solid var(--warn)' }}>
            <AlertTriangle size={18} color="var(--warn)" style={{ flex: 'none' }} aria-hidden />
            <div className="col grow" style={{ gap: 4 }}><div className="row wrap" style={{ gap: 6 }}><b>{h?.title ?? f}</b><span className="badge warn">Blocks arming</span><span className="tiny faint mono">{f}</span></div><span className="t-small">{h?.detail}</span></div>
            {h?.fix && <Button size="sm" variant="primary" icon={<Wrench size={13} />} onClick={() => run(f)}>{h.fix === 'reboot' ? 'Reboot board' : h.fix === 'calibrateAcc' ? 'Calibrate accelerometer' : h.fix === 'exitCli' ? 'Exit CLI' : 'Save'}</Button>}
          </div>) })}
    </div>
  )
}

/** Reboot / bootloader / DFU / factory reset. */
function ResetTools() {
  const v = useActiveVehicle()
  const msp = useMsp((s) => s.client)
  return (
    <Section title={<><RotateCcw size={16} className="accent" />FC reset</>} sub="disarmed only · confirmations apply">
      <div className="row wrap" style={{ gap: 8 }}>
        {v && <>
          <CmdButton cmd="vehicle.reboot" icon={<RotateCcw size={14} />} label="Reboot FC" tip="Restart the flight controller (keeps all settings)" />
          <CmdButton cmd="vehicle.rebootBootloader" icon={<Cpu size={14} />} label="Reboot to bootloader" tip="Restart into the ArduPilot/PX4 bootloader (for serial flashing)" />
          <CmdButton cmd="fc.factoryReset" icon={<Eraser size={14} />} variant="danger" label="Factory reset…" tip="All parameters back to defaults — a backup .param file is saved first" />
        </>}
        {msp && <>
          <Button icon={<RotateCcw size={14} />} onClick={() => msp.reboot()}>Reboot FPV board</Button>
          <CmdButton cmd="fc.rebootDfu" icon={<Usb size={14} />} label="Reboot to DFU" tip="Put the board into USB DFU mode for flashing" />
        </>}
        {!v && !msp && <span className="t-small">Connect a flight controller to use these.</span>}
      </div>
    </Section>
  )
}

export default function DiagnosticsPanel() {
  const close = () => useApp.getState().open('diagnostics', false)
  return (
    <Modal title="FC diagnostics & fix" icon={<Stethoscope size={18} />} width={860} glass onClose={close}
      footer={<><Button onClick={() => { close(); useApp.getState().open('preflight') }}>Preflight checklist</Button><Button onClick={() => { close(); useApp.getState().open('identity') }}>Health report</Button><div className="grow" /><Button onClick={close}>Close</Button></>}>
      <div className="col" style={{ gap: 14 }}>
        <MavDiagnostics />
        <MspDiagnostics />
        <ResetTools />
      </div>
    </Modal>
  )
}
