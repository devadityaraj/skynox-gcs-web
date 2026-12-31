import { lazy, Suspense, useEffect, useState } from 'react'
import { Wand2, Play, Square, CheckCircle2, XCircle, Loader2, AlertTriangle, FileDown, FileText, RotateCcw, MinusCircle } from 'lucide-react'
import { useActiveVehicle, useV } from '../../hooks/useVehicle'
import { Button, Progress, NumberInput, cls } from '../../components/ui'
import { NeedVehicle } from '../paramUi'
import { autoCalibrate, cancelAuto, useAutoCal, type CalReport } from '../autoCalibrate'
import { confirmDialog, toast } from '../../state/app'
import { db, saveAs, files, paths } from '../../platform/bridge'
import { ACCEL_POSITIONS, type CalDef } from '../../../core/data/calibrations'
import type { CalState } from '../../../core/vehicle/calibration'
import { calReportHtml } from '../../reports/html'

const VehicleModel3D = lazy(() => import('../../three/VehicleModel'))

function useCalState(): CalState | null {
  const v = useActiveVehicle()
  const [st, setSt] = useState<CalState | null>(v?.cal.state ?? null)
  useEffect(() => { if (!v) return; setSt(v.cal.state); return v.cal.on('state', (s) => setSt({ ...s })) }, [v])
  return st
}

function LivePanel({ st }: { st: CalState }) {
  const v = useActiveVehicle()!
  const [input, setInput] = useState<number>(st.prompt?.input?.value ?? 0)
  useEffect(() => setInput(st.prompt?.input?.value ?? 0), [st.prompt])
  const magCal = useV((s) => s.magCal.slice(), { hz: 5 }) ?? []
  const rc = useV((s) => s.rc.channels, { hz: 15 }) ?? []
  const pos = st.prompt?.accelPos
  const target = pos ? ACCEL_POSITIONS[pos]?.rot : undefined
  return (
    <div className="card" style={{ borderColor: st.status === 'failed' ? 'var(--crit)' : st.status === 'success' ? 'var(--ok)' : 'var(--accent)' }}>
      <div className="section-title">
        {st.status === 'running' || st.status === 'waiting' ? <Loader2 size={16} className="pulse" /> : st.status === 'success' ? <CheckCircle2 size={16} color="var(--ok)" /> : <XCircle size={16} color="var(--crit)" />}
        {st.kind ? v.cal.available().find((d) => d.kind === st.kind)?.title ?? st.kind : 'Calibration'}
        <span className="badge">{st.status}</span><div className="grow" />
        {(st.status === 'running' || st.status === 'waiting') && <Button size="sm" variant="danger" icon={<Square size={13} />} onClick={() => v.cal.cancel()}>Cancel</Button>}
      </div>
      <div className="cc-split" style={{ '--side': '260px', '--fill': '360px' } as React.CSSProperties}>
        {(target || st.kind === 'compass' || st.kind === 'level') && (
          <div className="cc-side" style={{ height: 220, borderRadius: 10, border: '1px solid var(--border)', overflow: 'hidden' }}>
            <Suspense fallback={<div className="skeleton" style={{ height: '100%' }} />}>
              <VehicleModel3D vclass={v.vclass} target={target ? [target[0], target[1], target[2]] : undefined} withYaw spin={false}
                attitude={st.kind === 'compass' ? (() => { const t = performance.now() / 1000; return { roll: Math.sin(t * 0.7) * 1.5, pitch: Math.cos(t * 0.5) * 1.2, yaw: t } }) : undefined} camera={[0, 2.2, 4.2]} />
            </Suspense>
          </div>
        )}
        <div className="col cc-fill">
          <div className="big bold" aria-live="polite">{st.prompt?.text ?? st.message}</div>
          {st.status !== 'idle' && <Progress value={st.progress} indet={st.status === 'running' && st.progress === 0} />}
          {st.kind === 'compass' && magCal.map((m) => (
            <div key={m.compass} className="bar-row"><span>Compass {m.compass + 1}</span><div className="chbar"><div className="fill" style={{ width: `${m.pct}%` }} /></div><span className="mono">{m.pct}%</span></div>
          ))}
          {st.kind === 'radio' && st.result && (
            <div className="col" style={{ gap: 3 }}>
              {rc.slice(0, 12).map((c, i) => {
                const mn = st.result!.min?.[i], mx = st.result!.max?.[i]
                const pct = (x: number) => Math.max(0, Math.min(100, ((x - 800) / 1400) * 100))
                return <div key={i} className="bar-row"><span>CH {i + 1}</span><div className="chbar">{mn < 3000 && <div className="range" style={{ left: `${pct(mn)}%`, width: `${pct(mx) - pct(mn)}%` }} />}<div className="mark" style={{ left: `${pct(c)}%` }} /></div><span className="mono">{c}</span></div>
              })}
            </div>
          )}
          {st.prompt?.input && <div className="row"><span className="dim">{st.prompt.input.label}</span><NumberInput value={input} unit={st.prompt.input.unit} onChange={setInput} /></div>}
          {st.prompt && <div className="row wrap">{st.prompt.actions.map((a) => <Button key={a} variant={a === 'Cancel' ? undefined : a === 'Failed' || a === 'No' ? 'danger' : 'primary'} onClick={() => v.cal.respond(a, input)}>{a}</Button>)}</div>}
          {st.log.length > 0 && <div className="code" style={{ maxHeight: 110 }}>{st.log.slice(-8).join('\n')}</div>}
        </div>
      </div>
    </div>
  )
}

function AutoPanel() {
  const { running, steps, report } = useAutoCal()
  const v = useActiveVehicle()!
  const armed = useV((s) => s.armed)
  const defs = v.cal.available().filter((d) => d.auto)
  return (
    <div className="card">
      <div className="section-title"><Wand2 size={16} />Auto Calibrate<span className="sub">{defs.length} steps for this {v.vclass}</span><div className="grow" />
        {running ? <Button variant="danger" icon={<Square size={14} />} onClick={cancelAuto}>Stop</Button>
          : <Button variant="primary" size="lg" icon={<Play size={16} />} disabled={armed} onClick={() => autoCalibrate().catch((e) => toast('crit', 'Auto Calibrate', e.message))}>Auto Calibrate</Button>}
      </div>
      <div className="small dim" style={{ marginBottom: 8 }}>Runs every calibration this vehicle needs, in order. It pauses when you need to place or rotate the vehicle (an animated 3D model shows how), shows a safety gate before anything that spins motors, and saves a report at the end.{armed && ' Disarm first — calibrations are blocked while armed.'}</div>
      <div className="row wrap" style={{ gap: 6 }}>
        {(steps.length ? steps : defs.map((d) => ({ kind: d.kind, title: d.title, status: 'pending' as const, message: '' }))).map((s, i) => (
          <div key={i} className={cls('badge', s.status === 'ok' ? 'ok' : s.status === 'failed' ? 'crit' : s.status === 'running' ? 'info' : '')} title={s.message} style={{ padding: '5px 10px' }}>
            {s.status === 'ok' ? <CheckCircle2 size={12} /> : s.status === 'failed' ? <XCircle size={12} /> : s.status === 'running' ? <Loader2 size={12} className="pulse" /> : s.status === 'skipped' ? <MinusCircle size={12} /> : <span className="faint">{i + 1}</span>}{s.title}
          </div>
        ))}
      </div>
      {report && <ReportView report={report} />}
    </div>
  )
}

function ReportView({ report }: { report: CalReport }) {
  const exportJson = () => saveAs(`calibration-${new Date(report.time).toISOString().slice(0, 19).replace(/:/g, '-')}.json`, JSON.stringify(report, null, 2), [{ name: 'JSON', extensions: ['json'] }])
  const exportPdf = async () => {
    const out = `${(await paths()).reports}/calibration-${new Date(report.time).toISOString().slice(0, 19).replace(/:/g, '-')}.pdf`
    await files.pdf(calReportHtml(report), out)
    toast('ok', 'Print preview opened', 'Choose "Save as PDF" to download.')
  }
  return (
    <div className="col" style={{ marginTop: 10 }}>
      <div className="sep" />
      <div className="row wrap"><b>Report</b><span className="dim small">{new Date(report.time).toLocaleString()} · {report.vehicle} · {report.firmware}</span><div className="grow" /><Button size="sm" icon={<FileDown size={13} />} onClick={exportJson}>JSON</Button><Button size="sm" icon={<FileText size={13} />} onClick={exportPdf}>PDF</Button></div>
      <div className="cc-table-scroll"><table className="tbl"><tbody>{report.results.map((r, i) => <tr key={i}><td>{r.ok ? <CheckCircle2 size={14} className="ok" aria-label="passed" /> : <XCircle size={14} className="crit" aria-label="failed" />}</td><td>{r.kind}</td><td className="small">{r.message}</td><td className="mono tiny dim" style={{ overflowWrap: 'anywhere' }}>{r.data ? JSON.stringify(r.data).slice(0, 160) : ''}</td></tr>)}</tbody></table></div>
    </div>
  )
}

function CalCard({ d }: { d: CalDef }) {
  const v = useActiveVehicle()!
  const armed = useV((s) => s.armed)
  const last = [...v.cal.history].reverse().find((h) => h.kind === d.kind)
  const run = async () => {
    if (d.safetyGate && !(await confirmDialog({ title: `${d.title}: safety check`, message: d.safetyGate, risk: 'critical', actor: 'user', confirmLabel: 'I confirm' }))) return
    const r = await v.cal.run(d.kind).catch((e) => ({ ok: false, message: e.message }))
    toast(r.ok ? 'ok' : r.message === 'Cancelled' ? 'info' : 'crit', d.title, r.message)
  }
  return (
    <div className="card tilt cal-card" data-anchor={`cal-${d.kind}`}>
      <div className="row"><b className="grow">{d.title}</b>{last && (last.ok ? <CheckCircle2 size={15} color="var(--ok)" /> : <XCircle size={15} color="var(--crit)" />)}</div>
      <div className="small dim grow">{d.desc}</div>
      {d.safetyGate && <div className="tiny warn row"><AlertTriangle size={12} />Safety gate</div>}
      {last && <div className="tiny faint">{new Date(last.time).toLocaleTimeString()}: {last.message}</div>}
      <Button size="sm" variant={last?.ok ? undefined : 'primary'} disabled={armed || v.cal.running} icon={last ? <RotateCcw size={13} /> : <Play size={13} />} onClick={run} tip={armed ? 'Disarm first' : undefined}>{last ? 'Run again' : 'Start'}</Button>
    </div>
  )
}

function SavedReports() {
  const [list, setList] = useState<{ key: string; value: CalReport }[]>([])
  useEffect(() => { db.list<CalReport>('calReports').then(setList) }, [])
  if (!list.length) return null
  return (
    <div className="card"><div className="section-title">Previous calibration reports</div>
      {list.slice(0, 8).map((r) => <div key={r.key} className="row small" style={{ padding: '3px 0' }}><span className="grow">{new Date(r.value.time).toLocaleString()} · {r.value.vehicle} ({r.value.vclass})</span><span className="dim">{r.value.results.filter((x) => x.ok).length}/{r.value.results.length} passed</span></div>)}
    </div>
  )
}

export default function CalibrationTab() {
  const v = useActiveVehicle()
  const st = useCalState()
  useV((s) => s.vclass)
  const armed = useV((s) => s.armed)
  return (
    <NeedVehicle what="calibration">
      {v && (
        <div className="col" style={{ gap: 12 }}>
          {armed && <div className="card row" role="alert" style={{ borderColor: 'var(--crit)' }}><AlertTriangle className="crit" />Calibrations are blocked while the vehicle is armed.</div>}
          <AutoPanel />
          {st && st.status !== 'idle' && <LivePanel st={st} />}
          <div className="cal-grid">{v.cal.available().map((d) => <CalCard key={d.kind} d={d} />)}</div>
          <SavedReports />
        </div>
      )}
    </NeedVehicle>
  )
}
