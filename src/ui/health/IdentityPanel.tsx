import { useEffect, useState } from 'react'
import { Fingerprint, FileText, FileDown, RefreshCw, Microscope, CheckCircle2, AlertTriangle, XCircle, HelpCircle, Stethoscope } from 'lucide-react'
import { Modal, Button, Kv, Section, Progress, Empty, ErrorState, Skeleton, cls } from '../components/ui'
import { useApp, toast } from '../state/app'
import { useActiveVehicle } from '../hooks/useVehicle'
import { identityReport, sampleBehavior } from './healthService'
import { identityReportHtml } from '../reports/html'
import { files, paths, saveAs } from '../platform/bridge'
import { ScoreRing } from './ScoreRing'
import type { IdentityReport } from '../../core/health/identity'

// c = icon colour, t = text colour (the darker AA shade of the same status)
const ST = { pass: { i: CheckCircle2, c: 'var(--ok)', t: 'var(--ok-text)' }, warn: { i: AlertTriangle, c: 'var(--warn)', t: 'var(--warn-text)' }, fail: { i: XCircle, c: 'var(--crit)', t: 'var(--crit-text)' }, unknown: { i: HelpCircle, c: 'var(--text-dim)', t: 'var(--text-dim)' } }
const CONF = { High: ST.pass, Medium: ST.warn, Low: ST.fail } as Record<string, typeof ST.pass | undefined>

export default function IdentityPanel() {
  const v = useActiveVehicle()
  const [r, setR] = useState<IdentityReport | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [deep, setDeep] = useState<number | null>(null)
  const close = () => useApp.getState().open('identity', false)
  const run = async (withSample = false) => {
    if (!v) return
    setBusy(true); setErr('')
    try {
      const b = withSample ? await sampleBehavior(v, 6000, setDeep) : undefined
      setR(await identityReport(v, b))
    } catch (e) { setErr((e as Error).message); toast('crit', 'Identity report', (e as Error).message) } finally { setBusy(false); setDeep(null) }
  }
  useEffect(() => { run() }, [v])
  const pdf = async () => { if (!r) return; const out = `${(await paths()).reports}/fc-report-${new Date(r.time).toISOString().slice(0, 19).replace(/[:T]/g, '-')}.pdf`; await files.pdf(identityReportHtml(r), out); toast('ok', 'Report saved', out); files.show(out) }
  const conf = (r && CONF[r.authenticity.confidence]) ?? ST.unknown
  return (
    <Modal title="Flight Controller Identity & Health" icon={<Fingerprint size={18} />} wide glass onClose={close}
      footer={<><Button icon={<Stethoscope size={14} />} disabled={!v} onClick={() => { useApp.getState().open('identity', false); useApp.getState().open('diagnostics') }} tip="Diagnose problems and apply fixes">Diagnose & fix</Button><Button icon={<RefreshCw size={14} />} busy={busy} disabled={!v} onClick={() => run()}>Refresh</Button><Button icon={<Microscope size={14} />} disabled={!v || busy} onClick={() => run(true)} tip="Samples live sensor behaviour for 6 s (keep the vehicle still)">Deep check</Button><Button icon={<FileDown size={14} />} disabled={!r} onClick={() => saveAs('fc-report.json', JSON.stringify(r, null, 2))}>JSON</Button><Button variant="primary" icon={<FileText size={14} />} disabled={!r} onClick={pdf}>PDF report</Button></>}>
      {!v ? <Empty icon={<Fingerprint size={30} />} title="No vehicle connected">Connect a flight controller to identify it.</Empty>
        : !r && err ? <ErrorState title="Could not build the identity report" onRetry={() => run()}>{err}</ErrorState>
        : !r ? <div className="col" aria-busy="true"><span className="t-small">Gathering identity…</span><Skeleton h={150} /><div className="grid2"><Skeleton h={180} /><Skeleton h={180} /></div></div> : (
        <div className="col" style={{ gap: 12 }}>
          {deep !== null && <div className="col"><Progress value={deep * 100} /><span className="t-small">Sampling sensor behaviour — keep the vehicle still…</span></div>}
          <div className="row" style={{ gap: 12, alignItems: 'stretch', flexWrap: 'wrap' }}>
            <div className="card row" style={{ gap: 16 }}>
              <ScoreRing score={r.health.score} size={130} />
              <div className="col" style={{ minWidth: 200, gap: 4 }}>{Object.entries(r.health.sub).map(([k, x]) => <div key={k} className="bar-row" style={{ gridTemplateColumns: '100px 1fr 34px' }}><span className="small">{k}</span><div className="chbar"><div className="fill" style={{ width: `${x}%`, background: x >= 80 ? 'var(--ok)' : x >= 60 ? 'var(--warn)' : 'var(--crit)' }} /></div><span className="mono small">{x}</span></div>)}</div>
            </div>
            <div className="card col grow" style={{ minWidth: 300 }}>
              <div className="label">Authenticity confidence</div>
              <div className="row"><conf.i size={20} color={conf.c} aria-hidden /><span className="t-section" style={{ color: conf.t }}>{r.authenticity.confidence}</span><span className="mono dim">{r.authenticity.score}/100</span></div>
              <div className="small">{r.authenticity.summary}</div>
              <div className="t-small">Software can only collect evidence. This is a confidence estimate, never proof that a board is genuine or counterfeit.</div>
            </div>
            <div className="card col" style={{ minWidth: 280 }}>
              <div className="t-card">{r.board.name}</div><span className="t-small">{r.board.manufacturer}</span>
              <Kv k="Firmware" v={`${r.firmware.vehicle} ${r.firmware.version}`} /><Kv k="Git" v={r.firmware.git || '—'} /><Kv k="Updates" v={r.firmware.behind ?? '—'} mono={false} />
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(420px, 100%), 1fr))', gap: 12 }}>
            <Section title="Board & MCU">
              <Kv k="Board ID" v={r.board.boardId ?? '—'} /><Kv k="Hardware revision" v={r.board.hwRev ?? '—'} /><Kv k="Bootloader" v={r.board.bootloader ?? '—'} /><Kv k="MCU" v={r.board.mcu ?? '—'} />
              <Kv k="USB VID:PID" v={r.board.usb?.vid ? `${r.board.usb.vid}:${r.board.usb.pid}` : 'not USB'} /><Kv k="USB name" v={r.board.usbName ?? r.board.usb?.product ?? '—'} /><Kv k="USB serial" v={r.board.usb?.serial ?? '—'} /><Kv k="MCU UID" v={r.ids.uid2 || r.ids.uid || r.ids.bannerUid || '—'} />
            </Section>
            <Section title="Firmware">
              <Kv k="Family" v={r.firmware.family} /><Kv k="Vehicle / MAV type" v={`${r.firmware.vehicle} / ${r.firmware.mavType}`} /><Kv k="Build" v={r.firmware.build || '—'} /><Kv k="Release type" v={r.firmware.releaseType} />
              <div className="row wrap" style={{ gap: 4, marginTop: 8 }}>{r.firmware.capabilities.map((c) => <span key={c} className="badge">{c}</span>)}</div>
            </Section>
            <Section title="Sensors">
              {r.sensors.length ? <div style={{ overflowX: 'auto' }}><table className="tbl"><thead><tr><th>Sensor</th><th>Device</th><th>Bus</th><th>Calibration</th></tr></thead><tbody>{r.sensors.map((s, i) => <tr key={i}><td>{s.kind} {s.instance}</td><td>{s.device?.name ?? '—'}</td><td className="mono dim">{s.device ? `${s.device.bus}${s.device.busNum} @0x${s.device.address.toString(16)}` : ''}</td><td>{s.calibrated === undefined ? '' : s.calibrated ? <span className="badge ok">calibrated</span> : <span className="badge crit">not calibrated</span>}</td></tr>)}</tbody></table></div>
                : <div className="t-small">No sensors reported.</div>}
              <div className="row wrap" style={{ gap: 4, marginTop: 8 }}>{r.sensorFlags.filter((f) => f.enabled).map((f) => <span key={f.name} className={cls('badge', f.healthy ? 'ok' : 'crit')} title={f.healthy ? 'healthy' : 'unhealthy'}>{f.healthy ? <CheckCircle2 size={11} aria-hidden /> : <XCircle size={11} aria-label="unhealthy" />}{f.name}</span>)}</div>
            </Section>
            <Section title="Resources & power">
              <Kv k="CPU load" v={`${r.resources.cpuLoad}%`} /><Kv k="Free memory" v={r.resources.freeMem || '—'} /><Kv k="Loop rate" v={r.resources.loopRate ?? '—'} /><Kv k="Logging / SD" v={r.resources.logging === undefined ? 'n/a' : r.resources.logging ? 'healthy' : 'UNHEALTHY'} />
              <Kv k="Board voltage" v={Number.isFinite(r.power.vcc) ? `${r.power.vcc.toFixed(2)} V` : '—'} /><Kv k="Servo rail" v={Number.isFinite(r.power.vservo) ? `${r.power.vservo.toFixed(2)} V` : '—'} /><Kv k="Power flags" v={r.power.flags.join(', ') || '—'} /><Kv k="Battery" v={r.power.battery ?? '—'} />
            </Section>
            <Section title="Peripherals">
              {r.peripherals.serial.map((s) => <Kv key={s.port} k={`SERIAL${s.port}`} v={`${s.protocol}${s.baud ? ` @ ${s.baud}` : ''}`} />)}
              {r.peripherals.can.map((c, i) => <Kv key={i} k="CAN" v={c} />)}{r.peripherals.i2c.map((c, i) => <Kv key={i} k="I2C" v={c} />)}
              {!r.peripherals.serial.length && !r.peripherals.can.length && !r.peripherals.i2c.length && <div className="t-small">No peripherals reported.</div>}
            </Section>
            <Section title="Parameters">
              <Kv k="Count" v={r.params.count} /><Kv k="Modified this session" v={r.params.modified} /><Kv k="Doctor findings" v={r.params.warnings} />
              <Button size="sm" onClick={() => { close(); useApp.getState().openCC('pro') }}>Open Parameter Doctor</Button>
            </Section>
          </div>
          <Section title="Issues & recommended actions" sub={`${r.health.issues.length}`}>
            {!r.health.issues.length && <div className="row ok small"><CheckCircle2 size={14} aria-hidden />No issues found.</div>}
            {r.health.issues.map((i, k) => <div key={k} className="row" style={{ alignItems: 'flex-start', padding: '6px 0', borderBottom: '1px solid var(--border)' }}><span className={cls('badge', i.severity === 'critical' ? 'crit' : i.severity === 'warning' ? 'warn' : 'info')}>{i.severity}</span><span className="small dim" style={{ width: 110, flex: 'none' }}>{i.area}</span><div className="grow small">{i.text}<div className="small accent">→ {i.action}</div></div></div>)}
          </Section>
          <Section title="Authenticity evidence" sub="10 independent checks">
            {r.authenticity.checks.map((c) => { const S = ST[c.status]; return <div key={c.id} className="row" style={{ alignItems: 'flex-start', padding: '6px 0', borderBottom: '1px solid var(--border)' }}><S.i size={16} color={S.c} style={{ flex: 'none', marginTop: 2 }} aria-label={c.status} /><div className="grow"><b className="small">{c.id}. {c.name}</b><div className="t-small">{c.detail}</div></div><span className="tiny faint nowrap">weight {c.weight}</span></div> })}
          </Section>
        </div>
      )}
    </Modal>
  )
}
