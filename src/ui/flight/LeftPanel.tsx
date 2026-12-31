import { useState, type ReactNode } from 'react'
import { Power, PowerOff, PlaneTakeoff, PlaneLanding, Home, Pause, Play, OctagonX, Gauge, ArrowUpDown, MapPinned, Orbit, RotateCcw, ClipboardCheck, Hand, ToggleRight, Umbrella, Camera, Move3d, PackageOpen, Anchor, Lightbulb, Volume2, ChevronDown, Ban, Stethoscope, Plug } from 'lucide-react'
import { CmdButton, HoldButton, cls } from '../components/ui'
import { bus } from '../state/commands'
import { gcs, promptDialog, toast, useApp } from '../state/app'
import { useSettings } from '../state/settings'
import { useV, useActiveVehicle } from '../hooks/useVehicle'
import { useRail } from './rail'
import { SidePanel } from './SidePanel'
import { armBadge } from './panelState'
import { estopTip } from './nav'

const run = (cmd: string, args?: any, confirmed?: boolean) => bus.run(cmd, args ?? {}, { confirmed }).then((r) => toast('ok', bus.get(cmd)!.title, typeof r === 'string' ? r : undefined, 2500)).catch((e) => { if (!/cancelled/.test(e.message)) toast('crit', bus.get(cmd)!.title, e.message) })

const OPEN_KEY = 'skynox.left.groups'
const loadOpen = (): Record<string, boolean> => { try { return JSON.parse(localStorage.getItem(OPEN_KEY) ?? '{}') } catch { return {} } }

/** Collapsible control group; its open/closed state is remembered per operator. */
function Group({ title, children, defaultOpen = true, count, rail }: { title: string; children: ReactNode; defaultOpen?: boolean; count?: number; rail?: boolean }) {
  const [open, setOpen] = useState(() => loadOpen()[title] ?? defaultOpen)
  const toggle = () => { const n = !open; setOpen(n); try { localStorage.setItem(OPEN_KEY, JSON.stringify({ ...loadOpen(), [title]: n })) } catch { /* private mode */ } }
  return (
    <section className={cls('lp-group', open && 'open')}>
      <button className="lp-head" onClick={toggle} aria-expanded={open} data-tip={rail ? `${title}${count !== undefined ? ` (${count})` : ''}` : undefined}>
        <ChevronDown size={13} className="lp-chev" /><span className="grow">{title}</span>{count !== undefined && <span className="lp-count">{count}</span>}
      </button>
      <div className="lp-body"><div className="ctl-grid">{children}</div></div>
    </section>
  )
}

/** Compact connect prompt when no vehicle is connected. */
function NoVehicle({ rail }: { rail: boolean }) {
  return (
    <div className="lp-empty" data-tip={rail ? 'No vehicle connected' : undefined}>
      <Plug size={15} aria-hidden />
      <b className="grow">No vehicle</b>
      <button className="btn xs primary" onClick={() => useApp.getState().open('connect')}>Connect</button>
    </div>
  )
}

export default function LeftPanel() {
  const mode = useSettings((s) => s.uiMode)
  const armed = useV((s) => s.armed) ?? false
  const vclass = useV((s) => s.vclass)
  const killAvail = useV(() => bus.availability('vehicle.motorKill'), { hz: 2 })
  const forceDisarmAvail = useV(() => bus.availability('vehicle.forceDisarm'), { hz: 2 })
  const expert = mode === 'expert', beginner = mode === 'beginner'
  const v = useActiveVehicle()
  const rail = useRail()
  // the arm state lives only here since it left the top bar: a badge on the collapsed header, beside the Arm button when open
  const arm = armBadge(v ? armed : undefined)
  const armTag = <span className={cls('sp-badge', arm.tone)} role="status">{arm.text}</span>
  const estop = (compact: boolean) => <HoldButton className={cls('danger solid', compact ? 'sm lp-estop-pinned' : 'lg')} onConfirm={() => run('vehicle.motorKill', {}, true)} disabled={killAvail !== true} icon={<OctagonX size={compact ? 16 : 18} />} tip={estopTip(killAvail)}>{rail || compact ? 'E-STOP' : 'EMERGENCY STOP'}</HoldButton>
  return (
    // E-STOP is pinned under the collapsed header: emergency stop never hides behind the collapse
    <div className="side left" role="region" aria-label="Vehicle controls">
    <SidePanel id="vehicle" side="left" label="Vehicle controls" badge={armTag} pinned={estop(true)} className="lp">
        {!v && <NoVehicle rail={rail} />}
        {v && <div className="lp-armstate">{armTag}</div>}
        {!armed ? <CmdButton cmd="vehicle.arm" icon={<Power size={16} />} variant="primary" className="lp-arm" label="Arm motors" /> : <CmdButton cmd="vehicle.disarm" icon={<PowerOff size={16} />} className="lp-arm disarm" label="Disarm" />}
        <div className="ctl-grid">
          <CmdButton cmd="vehicle.takeoff" icon={<PlaneTakeoff size={15} />} label="Takeoff" args={async () => {
            const r = await promptDialog({ title: 'Takeoff', message: 'The vehicle will arm (if needed) and climb to this altitude above home.', fields: [{ key: 'altitude', label: 'Altitude', type: 'number', value: 10, unit: 'm' }] })
            return r ? { altitude: r.altitude } : null
          }} />
          <CmdButton cmd="vehicle.land" icon={<PlaneLanding size={15} />} label="Land" />
          <CmdButton cmd="vehicle.rtl" icon={<Home size={15} />} label="RTL" />
          <CmdButton cmd="vehicle.setMode" icon={<Play size={15} />} label="Auto" args={{ mode: 'auto' }} />
          <CmdButton cmd="vehicle.pause" icon={<Pause size={15} />} label="Pause" tip="Pause / brake: hold position" />
          <CmdButton cmd="vehicle.resume" icon={<Play size={15} />} label="Continue" />
        </div>
        {estop(false)}
        {!beginner && (
          <Group title="Navigation" rail={rail}>
            <CmdButton cmd="vehicle.changeSpeed" icon={<Gauge size={15} />} label="Speed" args={async () => { const r = await promptDialog({ title: 'Change speed', fields: [{ key: 'speed', label: 'Target speed', type: 'number', value: 5, unit: 'm/s' }] }); return r ? { speed: r.speed } : null }} />
            <CmdButton cmd="vehicle.changeAltitude" icon={<ArrowUpDown size={15} />} label="Altitude" args={async () => { const r = await promptDialog({ title: 'Change altitude', fields: [{ key: 'altitude', label: 'Altitude above home', type: 'number', value: Math.round(gcs.active?.state.pos.relAlt || 20), unit: 'm' }] }); return r ? { altitude: r.altitude } : null }} />
            <CmdButton cmd="vehicle.setHome" icon={<MapPinned size={15} />} label="Set home" tip="Set home to the current vehicle position" />
            <CmdButton cmd="vehicle.orbit" icon={<Orbit size={15} />} label="Orbit" args={async () => {
              const v = gcs.active
              if (!v?.state.pos.valid) return null
              const r = await promptDialog({ title: 'Orbit current position', fields: [{ key: 'radius', label: 'Radius', type: 'number', value: 30, unit: 'm' }, { key: 'speed', label: 'Speed', type: 'number', value: 3, unit: 'm/s' }] })
              return r ? { lat: v.state.pos.lat, lon: v.state.pos.lon, radius: r.radius, speed: r.speed } : null
            }} />
          </Group>
        )}
        <Group title="Safety" defaultOpen={!beginner} rail={rail}>
          <HoldButton
            className="danger solid"
            onConfirm={() => run('vehicle.forceDisarm', {}, true)}
            disabled={forceDisarmAvail !== true}
            icon={<Ban size={15} />}
            tip={forceDisarmAvail === true ? 'Hold to force disarm immediately (bypasses safety checks)' : `Force disarm unavailable: ${forceDisarmAvail || 'no vehicle connected'}`}
          >
            Force disarm
          </HoldButton>
          <CmdButton cmd="vehicle.reboot" icon={<RotateCcw size={15} />} label="Reboot FC" />
          <button className="btn" onClick={() => useApp.getState().open('diagnostics')} data-tip="Find flight-controller problems and fix them (also reboot / factory reset)"><Stethoscope size={15} /><span className="btn-label">Diagnose</span></button>
          <button className="btn" onClick={() => useApp.getState().open('preflight')} data-tip="Go / no-go preflight checklist"><ClipboardCheck size={15} /><span className="btn-label">Preflight</span></button>
        </Group>
        {!beginner && (
          <Group title="Payload & accessories" defaultOpen={expert} count={12} rail={rail}>
            <CmdButton cmd="vehicle.gripper" icon={<Hand size={15} />} label="Grab" args={{ action: 'grab' }} />
            <CmdButton cmd="vehicle.gripper" icon={<Hand size={15} />} label="Release" args={{ action: 'release' }} />
            <CmdButton cmd="vehicle.servo" icon={<ToggleRight size={15} />} label="Servo…" args={async () => { const r = await promptDialog({ title: 'Set servo output', fields: [{ key: 'servo', label: 'Output', type: 'number', value: useSettings.getState().payload.payloadServo }, { key: 'pwm', label: 'PWM', type: 'number', value: 1500, unit: 'µs' }] }); return r }} />
            <CmdButton cmd="vehicle.relay" icon={<ToggleRight size={15} />} label="Relay…" args={async () => { const r = await promptDialog({ title: 'Set relay', fields: [{ key: 'relay', label: 'Relay', type: 'number', value: 0 }, { key: 'on', label: 'State', type: 'select', value: 1, options: [{ value: 1, label: 'On' }, { value: 0, label: 'Off' }] }] }); return r ? { relay: r.relay, on: !!r.on } : null }} />
            <CmdButton cmd="vehicle.cameraTrigger" icon={<Camera size={15} />} label="Photo" />
            <CmdButton cmd="vehicle.gimbal" icon={<Move3d size={15} />} label="Gimbal…" args={async () => { const r = await promptDialog({ title: 'Point gimbal', fields: [{ key: 'pitch', label: 'Pitch (−90 = down)', type: 'number', value: -45, unit: '°' }, { key: 'yaw', label: 'Yaw', type: 'number', value: 0, unit: '°' }] }); return r }} />
            <CmdButton cmd="vehicle.payloadRelease" icon={<PackageOpen size={15} />} label="Drop" tip="Release the payload" />
            <CmdButton cmd="vehicle.winch" icon={<Anchor size={15} />} label="Winch…" args={async () => { const r = await promptDialog({ title: 'Winch', fields: [{ key: 'action', label: 'Action', type: 'select', value: 'length', options: [{ value: 'length', label: 'Lower/raise to length (m)' }, { value: 'rate', label: 'Rate (m/s)' }, { value: 'relax', label: 'Relax' }] }, { key: 'value', label: 'Value', type: 'number', value: 5 }] }); return r }} />
            <CmdButton cmd="vehicle.parachute" icon={<Umbrella size={15} />} label="Parachute" variant="danger" className="solid" args={{ action: 'release' }} />
            <CmdButton cmd="vehicle.lights" icon={<Lightbulb size={15} />} label="Lights on" args={{ on: true }} />
            <CmdButton cmd="vehicle.lights" icon={<Lightbulb size={15} />} label="Lights off" args={{ on: false }} />
            <CmdButton cmd="vehicle.buzzer" icon={<Volume2 size={15} />} label="Buzzer" />
          </Group>
        )}
    </SidePanel>
    </div>
  )
}
export { cls }
