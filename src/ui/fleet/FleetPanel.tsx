import { useEffect, useState } from 'react'
import { Users, Home, PlaneLanding, Pause, Crosshair, Battery, Satellite, AlertTriangle } from 'lucide-react'
import { Modal, Button, CmdButton, Empty, cls } from '../components/ui'
import { useApp, gcs, toast } from '../state/app'
import { bus } from '../state/commands'
import { useSettings } from '../state/settings'
import { fmt } from '../../core/units'
import { distance } from '../../core/util/geo'
import * as A from '../../core/vehicle/actions'

export default function FleetPanel() {
  const vehicles = useApp((s) => s.vehicles)
  const activeId = useApp((s) => s.activeId)
  const units = useSettings((s) => s.units)
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 500); return () => clearInterval(t) }, [])
  const close = () => useApp.getState().open('fleet', false)
  const one = (fn: () => Promise<unknown>, what: string) => fn().then(() => toast('ok', what)).catch((e) => toast('crit', what, (e as Error).message))
  return (
    <Modal title={`Fleet — ${vehicles.length} vehicle(s)`} icon={<Users size={18} />} wide onClose={close}
      footer={<><CmdButton cmd="fleet.pauseAll" icon={<Pause size={14} />} /><CmdButton cmd="fleet.landAll" icon={<PlaneLanding size={14} />} /><CmdButton cmd="fleet.rtlAll" variant="primary" icon={<Home size={14} />} /></>}>
      {!vehicles.length ? <Empty icon={<Users size={30} />} title="No vehicles connected">Every vehicle on every link (different system IDs) appears here. Start several SITL instances from Connect → Simulator to try multi-vehicle control.</Empty> : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(300px, 100%), 1fr))', gap: 12 }}>
          {vehicles.map((v) => {
            const s = v.state, b = s.battery[0]
            const dHome = s.home && s.pos.valid ? distance(s.home, s.pos) : NaN
            return (
              <div key={v.sysid} className={cls('card col', v.sysid === activeId && 'active')} style={{ borderColor: v.sysid === activeId ? 'var(--accent)' : !s.connected ? 'var(--crit)' : undefined, gap: 8 }}>
                <div className="row"><span className="t-card grow ellipsis">#{v.sysid} {v.name}</span><span className={cls('badge', s.armed ? 'warn' : '')}>{s.armed ? 'ARMED' : 'disarmed'}</span>{!s.connected && <span className="badge crit">LINK LOST</span>}</div>
                <div className="t-small">{s.firmware} {s.vclass} · {s.mode} · link {v.conn.label}</div>
                <div className="row wrap small mono" style={{ gap: 12 }}>
                  <span className="row" style={{ gap: 4 }}><Battery size={13} aria-label="Battery" />{b ? `${b.voltage.toFixed(1)} V${b.remaining >= 0 ? ` ${b.remaining}%` : ''}` : '—'}</span>
                  <span className="row" style={{ gap: 4 }}><Satellite size={13} aria-hidden />{s.gps.sats} sats</span>
                  <span>Alt {Number.isFinite(s.pos.relAlt) ? fmt(s.pos.relAlt, 'altitude', units) : '—'}</span>
                  <span>Home {Number.isFinite(dHome) ? fmt(dHome, 'distance', units) : '—'}</span>
                </div>
                {s.prearm.messages[0] && !s.armed && <div className="row small warn" title={s.prearm.messages[0]}><AlertTriangle size={13} style={{ flex: 'none' }} aria-hidden /><span className="ellipsis">{s.prearm.messages[0]}</span></div>}
                <div className="row wrap" style={{ gap: 4 }}>
                  <Button size="xs" variant={v.sysid === activeId ? 'primary' : undefined} icon={<Crosshair size={11} />} onClick={() => bus.run('vehicle.select', { sysid: v.sysid })}>{v.sysid === activeId ? 'Active' : 'Select'}</Button>
                  <Button size="xs" onClick={() => one(() => A.rtl(v), `#${v.sysid} RTL`)}>RTL</Button>
                  <Button size="xs" onClick={() => one(() => A.land(v), `#${v.sysid} Land`)}>Land</Button>
                  <Button size="xs" onClick={() => one(() => A.pause(v), `#${v.sysid} Hold`)}>Hold</Button>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </Modal>
  )
}
void gcs
