import { useEffect, useRef, useState } from 'react'
import { Gauge, Activity, Wand2 } from 'lucide-react'
import { useActiveVehicle, useV } from '../../hooks/useVehicle'
import { NeedVehicle, ParamSection, paramsPending, useParamsRev, writeParam } from '../paramUi'
import { Button, CmdButton, Section, Select } from '../../components/ui'
import { bus } from '../../state/commands'
import { toast } from '../../state/app'
import { alpha, axisToken, token } from '../../theme/themes'
import { MavTuning } from '../../tuning/MavTuning'

const COPTER = {
  rate: ['ATC_RAT_RLL_P', 'ATC_RAT_RLL_I', 'ATC_RAT_RLL_D', 'ATC_RAT_RLL_FF', 'ATC_RAT_RLL_FLTD', 'ATC_RAT_RLL_FLTT', 'ATC_RAT_PIT_P', 'ATC_RAT_PIT_I', 'ATC_RAT_PIT_D', 'ATC_RAT_PIT_FF', 'ATC_RAT_PIT_FLTD', 'ATC_RAT_PIT_FLTT', 'ATC_RAT_YAW_P', 'ATC_RAT_YAW_I', 'ATC_RAT_YAW_D', 'ATC_RAT_YAW_FF', 'ATC_RAT_YAW_FLTE'],
  angle: ['ATC_ANG_RLL_P', 'ATC_ANG_PIT_P', 'ATC_ANG_YAW_P', 'ATC_ACCEL_R_MAX', 'ATC_ACCEL_P_MAX', 'ATC_ACCEL_Y_MAX', 'ATC_INPUT_TC', 'ATC_RATE_FF_ENAB', 'ANGLE_MAX', 'ATC_ANGLE_BOOST'],
  pos: ['PSC_POSXY_P', 'PSC_VELXY_P', 'PSC_VELXY_I', 'PSC_VELXY_D', 'PSC_POSZ_P', 'PSC_VELZ_P', 'PSC_ACCZ_P', 'PSC_ACCZ_I', 'PSC_ACCZ_D', 'wpSpeed', 'wpSpeedUp', 'wpSpeedDn', 'WPNAV_ACCEL', 'LOIT_SPEED', 'LOIT_ACC_MAX', 'PILOT_SPEED_UP', 'PILOT_SPEED_DN'],
  autotune: ['AUTOTUNE_AXES', 'AUTOTUNE_AGGR', 'AUTOTUNE_MIN_D'],
}
const PLANE = {
  rate: ['RLL_RATE_P', 'RLL_RATE_I', 'RLL_RATE_D', 'RLL_RATE_FF', 'PTCH_RATE_P', 'PTCH_RATE_I', 'PTCH_RATE_D', 'PTCH_RATE_FF', 'YAW2SRV_DAMP', 'YAW2SRV_SLIP', 'RLL2SRV_TCONST', 'PTCH2SRV_TCONST', 'RLL2SRV_RMAX', 'PTCH2SRV_RMAX_UP', 'PTCH2SRV_RMAX_DN'],
  angle: ['TECS_CLMB_MAX', 'TECS_SINK_MIN', 'TECS_SINK_MAX', 'TECS_TIME_CONST', 'TECS_THR_DAMP', 'TECS_PTCH_DAMP', 'TECS_SPDWEIGHT', 'TECS_INTEG_GAIN', 'NAVL1_PERIOD', 'NAVL1_DAMPING', 'AIRSPEED_CRUISE', 'AIRSPEED_MIN', 'AIRSPEED_MAX', 'TRIM_THROTTLE', 'THR_MAX', 'LIM_ROLL_CD', 'LIM_PITCH_MAX', 'LIM_PITCH_MIN', 'ROLL_LIMIT_DEG', 'PTCH_LIM_MAX_DEG', 'PTCH_LIM_MIN_DEG'],
  pos: ['Q_A_RAT_RLL_P', 'Q_A_RAT_RLL_I', 'Q_A_RAT_RLL_D', 'Q_A_RAT_PIT_P', 'Q_A_RAT_PIT_I', 'Q_A_RAT_PIT_D', 'Q_A_RAT_YAW_P', 'Q_A_RAT_YAW_I', 'Q_P_POSXY_P', 'Q_P_VELXY_P', 'Q_M_THST_HOVER'],
  autotune: ['AUTOTUNE_LEVEL', 'AUTOTUNE_AXES', 'AUTOTUNE_OPTIONS', 'Q_AUTOTUNE_AXES', 'Q_AUTOTUNE_AGGR'],
}
const ROVER = {
  rate: ['ATC_STR_RAT_P', 'ATC_STR_RAT_I', 'ATC_STR_RAT_D', 'ATC_STR_RAT_FF', 'ATC_STR_RAT_MAX', 'ATC_STR_ACC_MAX', 'ATC_STR_ANG_P'],
  angle: ['ATC_SPEED_P', 'ATC_SPEED_I', 'ATC_SPEED_D', 'ATC_SPEED_FF', 'ATC_ACCEL_MAX', 'ATC_DECEL_MAX', 'CRUISE_SPEED', 'CRUISE_THROTTLE', 'TURN_RADIUS', 'WP_SPEED', 'WP_RADIUS', 'NAVL1_PERIOD', 'PSC_VEL_P'],
  pos: ['MOT_THR_MIN', 'MOT_THR_MAX', 'MOT_SLEWRATE', 'MOT_THST_EXPO'],
  autotune: [],
}
const PX4 = { rate: ['MC_ROLLRATE_P', 'MC_ROLLRATE_I', 'MC_ROLLRATE_D', 'MC_ROLLRATE_K', 'MC_PITCHRATE_P', 'MC_PITCHRATE_I', 'MC_PITCHRATE_D', 'MC_YAWRATE_P', 'MC_YAWRATE_I'], angle: ['MC_ROLL_P', 'MC_PITCH_P', 'MC_YAW_P', 'MPC_XY_VEL_MAX', 'MPC_Z_VEL_MAX_UP', 'MPC_TILTMAX_AIR'], pos: ['MPC_XY_P', 'MPC_Z_P', 'MPC_XY_VEL_P_ACC', 'MPC_Z_VEL_P_ACC'], autotune: ['MC_AT_EN'] }

const AXES = [{ id: 1, label: 'Roll' }, { id: 2, label: 'Pitch' }, { id: 3, label: 'Yaw' }, { id: 4, label: 'Accel Z' }]

/** Live PID_TUNING plot (desired vs achieved and P/I/D terms). Enables GCS_PID_MASK for the selected axis. */
function PidScope() {
  const v = useActiveVehicle()!
  useParamsRev() // GCS_PID_MASK may arrive after mount
  const [axis, setAxis] = useState(1)
  const canvas = useRef<HTMLCanvasElement>(null)
  const buf = useRef<{ t: number; des: number; ach: number; P: number; I: number; D: number }[]>([])
  const [has, setHas] = useState(false)
  useEffect(() => {
    buf.current = []
    setHas(false)
    const off = v.onMsg('PID_TUNING', (p) => {
      if (p.msg.axis !== axis) return
      buf.current.push({ t: p.time, des: p.msg.desired, ach: p.msg.achieved, P: p.msg.P, I: p.msg.I, D: p.msg.D })
      if (buf.current.length > 600) buf.current.shift()
      if (buf.current.length === 1) setHas(true)
    })
    let raf = 0, last = 0
    const draw = (t: number) => {
      raf = requestAnimationFrame(draw)
      if (t - last < 1000 / 30) return // ~30 fps is plenty for a scope; halves the canvas work on 60 Hz screens
      last = t
      const c = canvas.current
      if (c) {
        const ctx = c.getContext('2d')!
        // resize the backing store only when the element size changes (assigning width/height reallocates it)
        const cw = Math.round(c.clientWidth * devicePixelRatio), ch = Math.round(c.clientHeight * devicePixelRatio)
        if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch }
        const w = c.width, h = c.height
        ctx.clearRect(0, 0, w, h)
        const d = buf.current
        if (d.length > 2) {
          const vals = d.flatMap((x) => [x.des, x.ach])
          const mx = Math.max(0.05, ...vals.map(Math.abs))
          const line = (k: 'des' | 'ach' | 'P' | 'I' | 'D', col: string, lw = 2, dash: number[] = []) => {
            ctx.strokeStyle = col; ctx.lineWidth = lw * devicePixelRatio; ctx.setLineDash(dash.map((x) => x * devicePixelRatio)); ctx.beginPath()
            d.forEach((x, i) => { const px = (i / (d.length - 1)) * w, py = h / 2 - (x[k] / mx) * (h / 2.2); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py) })
            ctx.stroke()
          }
          ctx.strokeStyle = token('chart-grid'); ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke()
          line('P', alpha(token('chart-4'), 0.55), 1); line('I', alpha(token('chart-5'), 0.55), 1); line('D', alpha(token('chart-6'), 0.55), 1)
          // achieved in the axis colour (roll red, pitch green, yaw blue); desired dashed grey so it doesn't rely on colour alone
          line('des', token('text-dim'), 2, [6, 4]); line('ach', token(axisToken(AXES.find((a) => a.id === axis)?.label) ?? 'chart-1'))
        }
      }
    }
    raf = requestAnimationFrame(draw)
    return () => { off(); cancelAnimationFrame(raf) }
  }, [v, axis])
  const mask = v.params.get('GCS_PID_MASK')
  const enable = () => writeParam('GCS_PID_MASK', 1 << (axis - 1)).then(() => v.requestStreams())
  return (
    <Section title={<><Activity size={16} />Live PID response</>} sub="desired (dashed grey) vs achieved (solid: roll red, pitch green, yaw blue), P/I/D terms faint"
      right={<><Select value={axis} onChange={(x) => setAxis(Number(x))} options={AXES.map((a) => ({ value: a.id, label: a.label }))} />{mask !== undefined && <Button size="sm" onClick={enable} disabled={mask === 1 << (axis - 1)}>{mask === 1 << (axis - 1) ? 'Streaming' : 'Enable streaming'}</Button>}</>}>
      <canvas ref={canvas} role="img" aria-label={`Live PID response, ${AXES.find((a) => a.id === axis)?.label} axis`} style={{ width: '100%', height: 200, background: 'var(--input-bg)', border: '1px solid var(--border)', borderRadius: 'var(--radius)' }} />
      {!has && <div className="small dim" style={{ marginTop: 8 }}>{mask === undefined ? (paramsPending(v.params.state) ? 'Waiting for the parameters to set up PID_TUNING streaming.' : 'This firmware does not stream PID_TUNING.') : 'No PID_TUNING data yet — enable streaming for the axis (the vehicle must be armed and flying to show meaningful data).'}</div>}
    </Section>
  )
}

/** Scale a group of gains together (e.g. "all roll/pitch rate gains × 1.1") */
function GainScaler({ names }: { names: string[] }) {
  const v = useActiveVehicle()!
  const [k, setK] = useState(1)
  const avail = names.filter((n) => v.params.has(n) && /_(P|I|D)$/.test(n))
  if (!avail.length) return null
  const apply = () => bus.run('params.setMany', { values: Object.fromEntries(avail.map((n) => [n, +(v.params.get(n)! * k).toPrecision(5)])) }).then(() => { setK(1); toast('ok', `Scaled ${avail.length} gains ×${k}`) }).catch((e) => !/cancelled/.test(e.message) && toast('crit', 'Scale gains', e.message))
  return (
    <div className="row wrap card" style={{ gap: 12 }}>
      <b className="small">Scale P/I/D together</b>
      <input type="range" min={0.5} max={1.5} step={0.05} value={k} onChange={(e) => setK(+e.target.value)} className="grow" aria-label="Gain scale factor" />
      <span className="mono" style={{ width: 52 }}>×{k.toFixed(2)}</span>
      <Button size="sm" variant="primary" disabled={k === 1} onClick={apply}>Apply to {avail.length} gains</Button>
    </div>
  )
}

export default function TuningTab() {
  const v = useActiveVehicle()
  useParamsRev()
  const vclass = useV((s) => s.vclass)
  if (!v) return <NeedVehicle what="tuning">{null}</NeedVehicle>
  const set = v.isPx4 ? PX4 : vclass === 'plane' || vclass === 'vtol' ? PLANE : vclass === 'rover' || vclass === 'boat' ? ROVER : COPTER
  const autotuneMode = v.isPx4 ? null : vclass === 'plane' ? 'AUTOTUNE' : vclass === 'vtol' ? 'QAUTOTUNE' : vclass === 'copter' || vclass === 'heli' ? 'AUTOTUNE' : null
  // Betaflight Configurator layout: PID / Rateprofile / Filter sub-tabs; the controller sections, the gain scaler and
  // AutoTune that used to follow the rate table are under "Controllers & AutoTune"
  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="card row small"><Gauge size={18} />Saved tuning changes take effect immediately. Make small changes (10–20 %) and test-fly between them. Save a parameter file or note the old values before you change them.</div>
      {/* MavTuning owns the PID / Rateprofile / Filter sub-tabs (the old "Filters (gyro, notch)" section is merged into
          its Filter tab); key: edits, sliders and baseline never carry over to another vehicle */}
      <MavTuning key={v.sysid} extra={<PidScope />} more={<>
          <GainScaler names={set.rate} />
          <ParamSection title={v.isPx4 ? 'Rate controller (all parameters)' : vclass === 'rover' || vclass === 'boat' ? 'Steering rate' : 'Rate controller (inner loop, all parameters)'} params={set.rate} />
          <ParamSection title={vclass === 'plane' || vclass === 'vtol' ? 'TECS, navigation & limits' : vclass === 'rover' || vclass === 'boat' ? 'Speed & navigation' : 'Angle controller & limits'} params={set.angle} />
          <ParamSection title={vclass === 'plane' || vclass === 'vtol' ? 'QuadPlane VTOL controller' : 'Position & navigation'} params={set.pos} />
          {set.autotune.length > 0 && (
            <ParamSection title="AutoTune" params={set.autotune} right={autotuneMode && <CmdButton cmd="vehicle.setMode" args={{ mode: autotuneMode }} size="sm" icon={<Wand2 size={13} />} label={`Switch to ${autotuneMode}`} tip="Start AutoTune in flight (assign it to a switch for safety)" />}>
              <div className="tiny dim" style={{ marginBottom: 6 }}>AutoTune runs in flight: take off in AltHold/FBWA, switch to AutoTune in open space, let it finish, land and disarm in AutoTune to save the gains.</div>
            </ParamSection>
          )}
        </>} />
    </div>
  )
}
