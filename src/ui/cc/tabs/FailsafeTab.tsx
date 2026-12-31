import { useState } from 'react'
import { ShieldAlert, PlayCircle, Battery, Radio, Wifi, Activity, Fence, Waves, CheckCircle2, XCircle } from 'lucide-react'
import { useActiveVehicle, useV } from '../../hooks/useVehicle'
import { NeedVehicle, ParamSection, paramsPending, useMeta, useParamsRev } from '../paramUi'
import { Section, Kv, Tabs } from '../../components/ui'
import { TRIGGER_KEYS } from '../../state/configCommands'

const SIMS: { id: string; label: string; icon: any; trigger: keyof typeof TRIGGER_KEYS | null; when: string }[] = [
  { id: 'rc', label: 'RC signal lost', icon: Radio, trigger: 'rc', when: 'The receiver stops sending, or throttle PWM drops below the failsafe value.' },
  { id: 'gcs', label: 'Telemetry / GCS lost', icon: Wifi, trigger: 'gcs', when: 'No GCS heartbeat received for the GCS failsafe timeout.' },
  { id: 'batteryLow', label: 'Battery low', icon: Battery, trigger: 'batteryLow', when: 'Voltage stays below the low threshold for the timer, or remaining mAh below the low capacity.' },
  { id: 'batteryCritical', label: 'Battery critical', icon: Battery, trigger: 'batteryCritical', when: 'Voltage or remaining capacity below the critical threshold.' },
  { id: 'ekf', label: 'EKF / position estimate bad', icon: Activity, trigger: 'ekf', when: 'Two or more EKF variances exceed the threshold for 1 s.' },
  { id: 'fence', label: 'Geofence breach', icon: Fence, trigger: 'fence', when: 'The vehicle crosses an enabled fence boundary or altitude limit.' },
  { id: 'vibe', label: 'High vibration', icon: Waves, trigger: null, when: 'Accelerometer clipping and EKF vertical innovation indicate vibration compensation is needed.' },
]

function Simulator() {
  const v = useActiveVehicle()!
  const meta = useMeta()
  useParamsRev()
  const [sel, setSel] = useState('rc')
  const s = SIMS.find((x) => x.id === sel)!
  const name = s.trigger ? TRIGGER_KEYS[s.trigger].find((n) => v.params.has(n)) : v.params.has('FS_VIBE_ENABLE') ? 'FS_VIBE_ENABLE' : undefined
  const val = name ? v.params.get(name) : undefined
  const label = name && val !== undefined ? meta.get(name)?.Values?.[String(val)] ?? String(val) : undefined
  const disabled = val === 0 && name !== 'FS_VIBE_ENABLE'
  const rtlAlt = v.params.getAlias('rtlAlt')
  const mode = useV((x) => x.mode)
  const armed = useV((x) => x.armed)
  return (
    <Section title={<><PlayCircle size={16} />Failsafe simulator</>} sub="see exactly what this vehicle will do — nothing is sent">
      <div className="cc-tabs" style={{ marginBottom: 12 }}><Tabs value={sel} onChange={setSel} tabs={SIMS.map((x) => ({ id: x.id, label: <><x.icon size={13} />{x.label}</> }))} /></div>
      <div className="cc-split" style={{ '--side': '280px', '--fill': '420px', alignItems: 'stretch' } as React.CSSProperties}>
        <div className="col cc-fill">
          <Kv k="Trigger" v={s.when} mono={false} />
          <Kv k="Parameter" v={name ?? (paramsPending(v.params.state) ? 'waiting for parameters' : 'not available on this firmware')} />
          <Kv k="Configured action" v={name ? <b className={disabled ? 'crit' : 'ok'}>{disabled ? <XCircle size={14} style={{ verticalAlign: '-.15em', marginRight: 4 }} /> : <CheckCircle2 size={14} style={{ verticalAlign: '-.15em', marginRight: 4 }} />}{disabled ? 'DISABLED — no action' : label}</b> : '—'} mono={false} />
          {s.id.startsWith('battery') && <Kv k="Thresholds" v={`${v.params.get(s.id === 'batteryLow' ? 'BATT_LOW_VOLT' : 'BATT_CRT_VOLT') ?? '—'} V / ${v.params.get(s.id === 'batteryLow' ? 'BATT_LOW_MAH' : 'BATT_CRT_MAH') ?? '—'} mAh`} />}
          {s.id === 'rc' && <Kv k="Throttle PWM threshold" v={v.params.get('FS_THR_VALUE') ?? v.params.get('THR_FS_VALUE') ?? '—'} />}
          {s.id === 'gcs' && <Kv k="Timeout" v={`${v.params.get('FS_GCS_TIMEOUT') ?? v.params.get('COM_DL_LOSS_T') ?? '—'} s`} />}
          {s.id === 'ekf' && <Kv k="Variance threshold" v={v.params.get('FS_EKF_THRESH') ?? '—'} />}
        </div>
        <div className="card col cc-side" style={{ background: 'var(--panel-sunk)' }} aria-live="polite">
          <div className="bold">If this happens now…</div>
          <div className="small">
            {!armed ? 'The vehicle is disarmed: most failsafes only act when armed (they would prevent arming instead).' :
              disabled ? <span className="crit">Nothing happens. The vehicle keeps flying in {mode}.</span> :
                label ? <>The vehicle switches from <b>{mode}</b> to <b>{label}</b>{/rtl/i.test(label ?? '') && rtlAlt !== undefined ? `, climbs to at least ${rtlAlt} m and returns home.` : '.'}</> : 'Unknown.'}
          </div>
          {disabled && <div className="tiny warn">Recommendation: enable this failsafe below.</div>}
        </div>
      </div>
    </Section>
  )
}

export default function FailsafeTab() {
  const v = useActiveVehicle()
  const vclass = useV((s) => s.vclass)
  return (
    <NeedVehicle what="failsafe settings">
      {v && (
        <div className="col" style={{ gap: 12 }}>
          <div className="card row small" style={{ gap: 10 }}><ShieldAlert size={18} color="var(--warn)" />Failsafes protect the vehicle when something goes wrong. Every value is validated against the official parameter metadata and shown as a diff before it's written.</div>
          <Simulator />
          <div className="cc-grid" style={{ '--min': '440px' } as React.CSSProperties}>
            <ParamSection title="Battery failsafe" params={['BATT_FS_LOW_ACT', 'BATT_LOW_VOLT', 'BATT_LOW_MAH', 'BATT_FS_CRT_ACT', 'BATT_CRT_VOLT', 'BATT_CRT_MAH', 'BATT_LOW_TIMER', 'BATT_FS_VOLTSRC', 'COM_LOW_BAT_ACT', 'BAT_LOW_THR', 'BAT_CRIT_THR', 'BAT_EMERGEN_THR']} />
            <ParamSection title="RC / radio failsafe" params={['FS_THR_ENABLE', 'FS_THR_VALUE', 'THR_FAILSAFE', 'THR_FS_VALUE', 'FS_SHORT_ACTN', 'FS_SHORT_TIMEOUT', 'FS_LONG_ACTN', 'FS_LONG_TIMEOUT', 'FS_ACTION', 'FS_TIMEOUT', 'NAV_RCL_ACT', 'COM_RC_LOSS_T', 'RC_FS_TIMEOUT', 'FS_OPTIONS']} />
            <ParamSection title="GCS / telemetry failsafe" params={['FS_GCS_ENABLE', 'FS_GCS_ENABL', 'FS_GCS_TIMEOUT', 'NAV_DLL_ACT', 'COM_DL_LOSS_T']} />
            <ParamSection title="EKF, vibration & crash" params={['FS_EKF_ACTION', 'FS_EKF_THRESH', 'FS_VIBE_ENABLE', 'FS_CRASH_CHECK', 'FS_DR_ENABLE', 'FS_DR_TIMEOUT', 'COM_POS_FS_DELAY']} />
            <ParamSection title="Return behaviour" params={['rtlAlt', 'rtlAltFinal', 'RTL_SPEED_MS', 'RTL_SPEED', 'RTL_LOIT_TIME', 'RTL_CLIMB_MIN', 'RTL_CONE_SLOPE', 'RTL_OPTIONS', 'RTL_AUTOLAND', 'SRTL_POINTS', 'SRTL_ACCURACY', 'landSpeed', 'LAND_ALT_LOW', 'RTL_RETURN_ALT', 'RTL_DESCEND_ALT']} />
            {['plane', 'vtol'].includes(vclass ?? '') && <ParamSection title="Plane specific" params={['FS_SHORT_ACTN', 'FS_LONG_ACTN', 'AFS_ENABLE', 'Q_OPTIONS', 'Q_RTL_MODE']} />}
            {vclass === 'sub' && <ParamSection title="Sub specific" params={['FS_LEAK_ENABLE', 'FS_PRESS_ENABLE', 'FS_PRESS_MAX', 'FS_TEMP_ENABLE', 'FS_TEMP_MAX', 'FS_PILOT_INPUT', 'FS_PILOT_TIMEOUT', 'FS_TERRAIN_ENAB']} />}
            {['rover', 'boat'].includes(vclass ?? '') && <ParamSection title="Rover specific" params={['FS_ACTION', 'FS_TIMEOUT', 'FS_CRASH_CHECK', 'FS_EKF_ACTION']} />}
            <ParamSection title="Terrain & other" params={['FS_TERRAIN_ENAB', 'TERRAIN_ENABLE', 'TERRAIN_FOLLOW', 'ADSB_ENABLE', 'AVD_ENABLE', 'AVD_F_ACTION']} />
          </div>
        </div>
      )}
    </NeedVehicle>
  )
}
