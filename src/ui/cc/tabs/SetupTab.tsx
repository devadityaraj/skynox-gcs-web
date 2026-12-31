import { useState, type ReactNode } from 'react'
import { CheckCircle2, AlertTriangle, ChevronRight, ChevronLeft, Wand2, PartyPopper } from 'lucide-react'
import { useActiveVehicle, useV } from '../../hooks/useVehicle'
import { NeedVehicle, ParamSection, useParamsRev } from '../paramUi'
import { Button, CmdButton, Progress, cls } from '../../components/ui'
import { useApp } from '../../state/app'
import type { Vehicle } from '../../../core/vehicle/Vehicle'
import ModesTab from './ModesTab'

interface Step { id: string; title: string; desc: string; done: (v: Vehicle) => boolean | undefined; body: (v: Vehicle) => ReactNode; when?: (v: Vehicle) => boolean }

const nz = (v: Vehicle, ...n: string[]) => n.some((x) => (v.params.get(x) ?? 0) !== 0)
const isMulti = (v: Vehicle) => ['copter', 'heli', 'vtol'].includes(v.vclass)

const STEPS: Step[] = [
  { id: 'frame', title: 'Frame type', desc: 'Tell the autopilot what it is flying: frame class and motor layout.', when: (v) => v.params.has('FRAME_CLASS') || v.params.has('Q_FRAME_CLASS') || v.params.has('SYS_AUTOSTART'),
    done: (v) => nz(v, 'FRAME_CLASS', 'Q_FRAME_CLASS', 'SYS_AUTOSTART'),
    body: () => <ParamSection title="Frame" params={['frameClass', 'frameType', 'Q_ENABLE', 'SYS_AUTOSTART']} sub="a reboot is required after changing the frame" /> },
  { id: 'accel', title: 'Accelerometer', desc: 'Six-position calibration so the autopilot knows which way is level.',
    done: (v) => nz(v, 'INS_ACCOFFS_X', 'INS_ACCOFFS_Y', 'INS_ACCOFFS_Z', 'INS_ACCSCAL_X', 'CAL_ACC0_ID') && (v.params.get('INS_ACCSCAL_X') ?? 0) !== 1 || nz(v, 'CAL_ACC0_ID'),
    body: () => <CalLink kinds={['accel', 'level']} text="Place the vehicle in six orientations. The 3D model shows each position." /> },
  { id: 'compass', title: 'Compass', desc: 'Rotate the vehicle in all directions to calibrate the magnetometers.', when: (v) => v.params.has('COMPASS_USE') || v.params.has('CAL_MAG0_ID'),
    done: (v) => nz(v, 'COMPASS_OFS_X', 'COMPASS_OFS_Y', 'COMPASS_OFS_Z', 'CAL_MAG0_XOFF'),
    body: () => <><CalLink kinds={['compass', 'compass-large']} text="Rotate the vehicle around all axes until every bar fills." /><ParamSection title="Compass usage" params={['COMPASS_USE', 'COMPASS_USE2', 'COMPASS_USE3', 'COMPASS_ORIENT', 'COMPASS_EXTERNAL', 'COMPASS_AUTODEC']} /></> },
  { id: 'radio', title: 'Radio calibration', desc: 'Move every stick and switch to its limits so the autopilot learns your transmitter.',
    done: (v) => (v.params.get('RC1_MIN') ?? 1100) !== 1100 || (v.params.get('RC1_MAX') ?? 1900) !== 1900,
    body: () => <><CalLink kinds={['radio']} text="Move all sticks and switches through their full range, then centre the sticks." /><ParamSection title="Channel mapping" params={['RCMAP_ROLL', 'RCMAP_PITCH', 'RCMAP_THROTTLE', 'RCMAP_YAW', 'RC_PROTOCOLS']} /></> },
  { id: 'modes', title: 'Flight modes', desc: 'Assign flight modes to your transmitter\'s mode switch.', done: (v) => nz(v, 'FLTMODE1', 'FLTMODE2', 'MODE1', 'COM_FLTMODE1'), body: () => <ModesTab /> },
  { id: 'esc', title: 'ESC & motors', desc: 'Choose the ESC protocol, calibrate PWM ESCs and verify each motor spins the right way.', when: isMulti,
    done: () => undefined,
    body: () => <><ParamSection title="ESC" params={['motPwmType', 'MOT_SPIN_ARM', 'MOT_SPIN_MIN', 'MOT_SPIN_MAX', 'MOT_THST_EXPO', 'MOT_BAT_VOLT_MAX', 'MOT_BAT_VOLT_MIN']} />
      <div className="row wrap"><Button onClick={() => useApp.getState().openCC('motors')}>Open Motors & ESC (motor test, direction check)</Button><CalLink kinds={['esc']} text="" inline /></div></> },
  { id: 'battery', title: 'Battery monitor', desc: 'Enable voltage/current sensing and enter the battery capacity.', done: (v) => nz(v, 'BATT_MONITOR', 'BAT1_SOURCE') && nz(v, 'BATT_CAPACITY', 'BAT1_CAPACITY'),
    body: () => <><ParamSection title="Battery" params={['battMonitor', 'battCapacity', 'battVoltMult', 'battAmpPerVolt', 'BATT_AMP_OFFSET', 'BAT1_N_CELLS']} /><Button onClick={() => useApp.getState().openCC('power')}>Voltage / current calibration helper</Button></> },
  { id: 'failsafe', title: 'Failsafes', desc: 'Decide what happens when the battery is low, RC or telemetry is lost.', done: (v) => nz(v, 'BATT_FS_LOW_ACT', 'COM_LOW_BAT_ACT') && nz(v, 'FS_THR_ENABLE', 'THR_FAILSAFE', 'NAV_RCL_ACT', 'FS_ACTION'),
    body: () => <><ParamSection title="Essential failsafes" params={['battLowAct', 'battLowVolt', 'battCritAct', 'battCritVolt', 'rcFsAction', 'rcFsValue', 'gcsFsAction', 'rtlAlt']} /><Button onClick={() => useApp.getState().openCC('failsafe')}>All failsafe options & simulator</Button></> },
  { id: 'gps', title: 'GPS & arming checks', desc: 'Confirm GPS is detected and keep arming checks enabled.', done: (v) => v.state.gps.fix >= 3,
    body: (v) => <><div className="card small">GPS fix: <b>{['No GPS', 'No fix', '2D', '3D', 'DGPS', 'RTK float', 'RTK fixed', 'Static', 'PPP'][v.state.gps.fix] ?? v.state.gps.fix}</b> · satellites {v.state.gps.sats} · HDOP {v.state.gps.hdop.toFixed(2)}</div><ParamSection title="GPS & arming" params={['GPS_TYPE', 'GPS1_TYPE', 'GPS_AUTO_CONFIG', 'armingCheck', 'ARMING_REQUIRE']} /></> },
]

function CalLink({ kinds, text, inline }: { kinds: string[]; text: string; inline?: boolean }) {
  const v = useActiveVehicle()!
  const avail = v.cal.available().filter((d) => kinds.includes(d.kind))
  return (
    <div className={inline ? 'row wrap' : 'card col'} style={{ gap: 8 }}>
      {text && <div className="small">{text}</div>}
      <div className="row wrap">{avail.map((d) => <CmdButton key={d.kind} cmd="calibration.run" args={{ kind: d.kind }} variant="primary" label={`Start ${d.title}`} quiet />)}
        <Button onClick={() => useApp.getState().openCC('calibration')}>Open Calibration</Button></div>
    </div>
  )
}

export default function SetupTab() {
  const v = useActiveVehicle()
  useParamsRev()
  useV((s) => `${s.gps.fix}`, { hz: 1 })
  const [i, setI] = useState(0)
  if (!v) return <NeedVehicle what="the setup wizard">{null}</NeedVehicle>
  const steps = STEPS.filter((s) => !s.when || s.when(v))
  const cur = steps[Math.min(i, steps.length - 1)]
  const doneCount = steps.filter((s) => s.done(v)).length
  return (
    <div className="cc-split" style={{ '--side': '240px', '--fill': '520px' } as React.CSSProperties}>
      <div className="col cc-side">
        <div className="card col" style={{ gap: 4 }}>
          <div className="row"><Wand2 size={16} /><b className="grow">First-time setup</b><span className="dim small">{doneCount}/{steps.length} done</span></div>
          <Progress value={(100 * doneCount) / steps.length} />
          <div className="tiny dim">Detected: {v.state.firmware} {v.vclass} {v.state.version?.versionString ?? ''}</div>
        </div>
        <nav className="step-list" aria-label="Setup steps">
          {steps.map((s, k) => {
            const d = s.done(v)
            return (
              <button key={s.id} className={cls('step', k === i && 'on', d && 'done')} aria-current={k === i ? 'step' : undefined} onClick={() => setI(k)}>
                <div className="num">{d ? <CheckCircle2 size={14} /> : k + 1}</div>
                <div className="grow"><div className="bold small">{s.title}</div><div className="tiny dim">{d === undefined ? 'check manually' : d ? 'looks configured' : 'needs attention'}</div></div>
                {d === false && <AlertTriangle size={14} className="warn" />}
              </button>
            )
          })}
        </nav>
      </div>
      <div className="col cc-fill" style={{ gap: 12 }}>
        <div className="card"><h3>{i + 1}. {cur.title}</h3><div className="dim">{cur.desc}</div></div>
        {cur.body(v)}
        <div className="row">
          <Button icon={<ChevronLeft size={14} />} disabled={i === 0} onClick={() => setI(i - 1)}>Back</Button>
          <div className="grow" />
          {i < steps.length - 1 ? <Button variant="primary" onClick={() => setI(i + 1)}>Next <ChevronRight size={14} /></Button>
            : <Button variant="primary" icon={<PartyPopper size={14} />} onClick={() => useApp.getState().open('preflight')}>Finish — run preflight check</Button>}
        </div>
      </div>
    </div>
  )
}
