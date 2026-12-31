import { useEffect, useState } from 'react'
import { ClipboardCheck, CheckCircle2, AlertTriangle, XCircle, Stethoscope } from 'lucide-react'
import { Modal, Button, CmdButton, Empty, Skeleton, cls } from '../components/ui'
import { useApp } from '../state/app'
import { useActiveVehicle, useV } from '../hooks/useVehicle'
import { preflightNow } from './healthService'
import type { PreflightItem, Light } from '../../core/health/preflight'

const COL: Record<Light, string> = { green: 'var(--ok)', amber: 'var(--warn)', red: 'var(--crit)' }
const TONE: Record<Light, string> = { green: 'ok', amber: 'warn', red: 'crit' }
const ICON = { green: CheckCircle2, amber: AlertTriangle, red: XCircle }
const WORD: Record<Light, string> = { green: 'pass', amber: 'caution', red: 'blocking' }

export default function PreflightPanel() {
  const v = useActiveVehicle()
  const [props, setProps] = useState(false)
  const [res, setRes] = useState<{ items: PreflightItem[]; overall: Light } | null>(null)
  const armed = useV((s) => s.armed)
  useEffect(() => {
    if (!v) return
    const tick = () => { try { setRes(preflightNow(v, props)) } catch { /* vehicle gone */ } }
    tick()
    const t = setInterval(tick, 1000)
    return () => clearInterval(t)
  }, [v, props])
  const close = () => useApp.getState().open('preflight', false)
  const verdict = res?.overall === 'green' ? 'GO' : res?.overall === 'amber' ? 'GO WITH CAUTION' : 'NO-GO'
  const Verdict = ICON[res?.overall ?? 'red']
  return (
    <Modal title="Smart Preflight Check" icon={<ClipboardCheck size={18} />} width={820} glass onClose={close}
      footer={<><Button onClick={() => { close(); useApp.getState().openCC('pro') }}>Custom checklist</Button><Button icon={<Stethoscope size={14} />} onClick={() => { close(); useApp.getState().open('diagnostics') }}>Diagnose & fix</Button><div className="grow" /><Button onClick={close}>Close</Button>{v && !armed && <CmdButton cmd="vehicle.arm" variant={res?.overall === 'red' ? 'danger' : 'primary'} label={res?.overall === 'red' ? 'Arm anyway…' : 'Arm'} />}</>}>
      {!v ? <Empty icon={<ClipboardCheck size={30} />} title="No vehicle connected">Connect a vehicle to run the go / no-go check.</Empty>
        : !res ? <div className="col" aria-busy="true"><Skeleton h={72} />{[0, 1, 2, 3, 4].map((k) => <Skeleton key={k} h={36} />)}</div> : (
        <div className="col" style={{ gap: 8 }}>
          <div className="card row" style={{ borderColor: COL[res.overall], gap: 16, marginBottom: 4 }}>
            <Verdict size={30} color={COL[res.overall]} className={res.overall === 'red' ? 'pulse' : ''} aria-hidden />
            <div className="col grow" style={{ gap: 4 }}><div className={cls('t-page', TONE[res.overall])}>{verdict}</div><span className="t-small">{res.items.filter((i) => i.light === 'red').length} blocking · {res.items.filter((i) => i.light === 'amber').length} cautions · updates live every second</span></div>
          </div>
          {res.items.map((i) => { const I = ICON[i.light]; return (
            <div key={i.id} className="row" style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid var(--border)', background: i.light === 'red' ? 'var(--crit-soft)' : undefined }}>
              <I size={16} color={COL[i.light]} style={{ flex: 'none' }} aria-label={WORD[i.light]} />
              <b className="small" style={{ width: 170, flex: 'none' }}>{i.label}</b>
              <span className={cls('small grow', i.light === 'green' && 'dim')}>{i.detail}</span>
              {i.id === 'props' && <label className="row small"><input type="checkbox" checked={props} onChange={(e) => setProps(e.target.checked)} />Confirmed</label>}
            </div>
          ) })}
        </div>
      )}
    </Modal>
  )
}
