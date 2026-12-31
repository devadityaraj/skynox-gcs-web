import { useEffect, useRef, useState } from 'react'
import { Gamepad2, Radio, RadioOff, AlertTriangle } from 'lucide-react'
import { useActiveVehicle, useV } from '../../hooks/useVehicle'
import { NeedVehicle, ParamSection, useMeta, useParamsRev, ParamEditor } from '../paramUi'
import { Button, Empty, Section, Select, Toggle, Kv, cls } from '../../components/ui'
import { bus } from '../../state/commands'
import { confirmDialog, toast, gcs } from '../../state/app'
import { manualControl, rcOverride } from '../../../core/vehicle/actions'
import { MSG_ID } from '../../../core/mavlink'
import { overrideStep, rcLive } from '../radio/rcLogic'
import type { Vehicle } from '../../../core/vehicle/Vehicle'
import { Transmitter } from '../radio/Transmitter'
import { ChannelBars } from '../radio/ChannelBars'
import { CalWizard } from '../radio/CalWizard'
import { MappingCard } from '../radio/MappingCard'

/** Live RC: the transmitter graphic beside the CH1–16 bars, or a clean empty state while no RC data arrives. */
function LiveRc({ live }: { live: boolean }) {
  const rc = useV((s) => ({ count: s.rc.count, rssi: s.rc.rssi }), { hz: 2 })
  const sub = live && rc ? `${rc.count} channels · RSSI ${rc.rssi === 255 ? 'n/a' : Math.round((rc.rssi / 254) * 100) + '%'}` : 'no RC input received'
  return (
    <Section title={<><Radio size={16} />Live RC</>} sub={sub}>
      {!live ? <Empty icon={<RadioOff size={28} />} title="No RC signal"><div className="small">Turn on your transmitter and check the receiver (binding, wiring and RC_PROTOCOLS).</div></Empty> : (
        <div className="cc-split" style={{ '--side': '380px', '--fill': '420px' } as React.CSSProperties}>
          <div className="cc-side"><Transmitter /></div>
          <div className="cc-fill"><ChannelBars /></div>
        </div>
      )}
    </Section>
  )
}

function AuxSwitches() {
  const v = useActiveVehicle()!
  const meta = useMeta()
  useParamsRev()
  const rc = useV((s) => s.rc.channels, { hz: 8 }) ?? []
  const [edits, setEdits] = useState<Record<string, number>>({})
  const chans = Array.from({ length: 16 }, (_, i) => i + 1).filter((i) => v.params.has(`RC${i}_OPTION`) && i >= 5)
  if (!chans.length) return null
  const n = Object.keys(edits).length
  return (
    <Section title="Auxiliary switch functions" sub="RCx_OPTION — what each switch does" right={n > 0 && <Button size="sm" variant="primary" onClick={() => bus.run('params.setMany', { values: edits }).then(() => setEdits({})).catch((e) => !/cancelled/.test(e.message) && toast('crit', 'Aux switches', e.message))}>Write {n}</Button>}>
      <div className="cc-grid" style={{ '--min': '330px', gap: 8 } as React.CSSProperties}>
        {chans.map((i) => {
          const pwm = rc[i - 1] ?? 0
          const pos = pwm === 0 ? '—' : pwm < 1300 ? 'LOW' : pwm > 1700 ? 'HIGH' : 'MID'
          return (
            <div key={i} className="row" data-param={`RC${i}_OPTION`} style={{ padding: 6, border: '1px solid var(--border)', borderRadius: 10 }}>
              <b className="mono" style={{ width: 44 }}>CH{i}</b>
              <div className="grow"><ParamEditor name={`RC${i}_OPTION`} meta={meta.get(`RC${i}_OPTION`)} value={edits[`RC${i}_OPTION`] ?? v.params.get(`RC${i}_OPTION`)} onChange={(x) => setEdits({ ...edits, [`RC${i}_OPTION`]: x })} /></div>
              <span className={cls('badge', pos === 'HIGH' ? 'ok' : pos === 'MID' ? 'info' : '')}>{pos}</span>
            </div>
          )
        })}
      </div>
    </Section>
  )
}

/** Gamepad / joystick control via MANUAL_CONTROL (or RC override). Sending starts only after explicit confirmation. */
function Joystick() {
  const [pads, setPads] = useState<Gamepad[]>([])
  const [idx, setIdx] = useState(0)
  const [enabled, setEnabled] = useState(false)
  const [mode, setMode] = useState<'manual' | 'override'>('manual')
  const [axes, setAxes] = useState<number[]>([])
  const [buttons, setButtons] = useState<number>(0)
  const [map, setMap] = useState({ roll: 0, pitch: 1, throttle: 3, yaw: 2, invPitch: true, invThrottle: true, deadband: 0.05 })
  const raf = useRef(0)
  const last = useRef(0)
  const active = useActiveVehicle()
  // the vehicle the last RC override was actually sent to: the release goes there (see overrideStep)
  const holder = useRef<Vehicle | null>(null)
  // the vehicle joystick control was enabled for (set in enable): frames go only to it
  const target = useRef<Vehicle | null>(null)
  const sync = (vehicle: Vehicle | null, overriding: boolean) => {
    const r = overrideStep(holder.current, { vehicle, overriding })
    if (r.release) rcOverride(r.release, [0, 0, 0, 0])
    holder.current = r.holder
  }
  useEffect(() => {
    const scan = () => setPads((navigator.getGamepads?.() ?? []).filter(Boolean) as Gamepad[])
    scan()
    window.addEventListener('gamepadconnected', scan); window.addEventListener('gamepaddisconnected', scan)
    const loop = (t: number) => {
      const gp = navigator.getGamepads?.()[idx]
      if (gp) {
        const a = gp.axes.map((x) => (Math.abs(x) < map.deadband ? 0 : x))
        let b = 0; gp.buttons.forEach((x, i) => { if (x.pressed) b |= 1 << i })
        if (t - last.current > 50) {
          setAxes(a); setButtons(b)
          const v = gcs.active
          // only the vehicle control was enabled for: a newly active vehicle never gets a frame before the remount
          if (enabled && v && v === target.current) {
            const roll = a[map.roll] ?? 0, pitch = (a[map.pitch] ?? 0) * (map.invPitch ? -1 : 1), yaw = a[map.yaw] ?? 0, thr = (a[map.throttle] ?? 0) * (map.invThrottle ? -1 : 1)
            if (mode === 'manual') manualControl(v, pitch * 1000, roll * 1000, ((thr + 1) / 2) * 1000, yaw * 1000, b)
            else { sync(v, true); rcOverride(v, [1500 + roll * 500, 1500 - pitch * 500, 1500 + thr * 500, 1500 + yaw * 500].map(Math.round)); holder.current = v }
          }
          last.current = t
        }
      }
      raf.current = requestAnimationFrame(loop)
    }
    raf.current = requestAnimationFrame(loop)
    return () => { cancelAnimationFrame(raf.current); window.removeEventListener('gamepadconnected', scan); window.removeEventListener('gamepaddisconnected', scan) }
  }, [idx, enabled, mode, map])
  // release the holder when override stops (back to manual, disabled) or the active vehicle changes; and on unmount
  // (tab closed, or the Radio content remounting for another vehicle) release the vehicle that holds it, not gcs.active
  useEffect(() => sync(active, enabled && mode === 'override'), [active, enabled, mode])
  useEffect(() => () => sync(null, false), [])
  const enable = async (on: boolean) => {
    if (on && !(await confirmDialog({ title: 'Enable joystick control?', message: 'The gamepad will directly control the vehicle. Make sure sticks are centred and throttle is at minimum. You can disable it at any time.', risk: 'risky', actor: 'user', confirmLabel: 'Enable joystick' }))) return
    if (!on) sync(null, false) // release the vehicle holding the override right away
    target.current = on ? gcs.active : null // the vehicle the operator confirmed control of
    setEnabled(on)
  }
  return (
    <Section title={<><Gamepad2 size={16} />Joystick / gamepad</>} sub={pads.length ? `${pads.length} detected` : 'connect a USB/Bluetooth gamepad and press any button'}>
      {!pads.length ? <Empty icon={<Gamepad2 size={24} />} title="No gamepad detected yet"><div className="small">Most controllers appear after you press a button.</div></Empty> : (
        <div className="cc-split" style={{ '--side': '340px', '--fill': '360px' } as React.CSSProperties}>
          <div className="col cc-side" style={{ maxWidth: 400 }}>
            <Select value={idx} onChange={(x) => setIdx(Number(x))} options={pads.map((p) => ({ value: p.index, label: p.id.slice(0, 50) }))} />
            <Select value={mode} onChange={setMode} options={[{ value: 'manual', label: 'MANUAL_CONTROL (recommended)' }, { value: 'override', label: 'RC override channels 1-4' }]} />
            {(['roll', 'pitch', 'throttle', 'yaw'] as const).map((k) => <div key={k} className="row"><span style={{ width: 70 }} className="dim">{k}</span><Select value={map[k]} onChange={(x) => setMap({ ...map, [k]: Number(x) })} options={(axes.length ? axes : [0, 0, 0, 0]).map((_, i) => ({ value: i, label: `Axis ${i}` }))} /></div>)}
            <div className="row"><Toggle on={map.invPitch} onChange={(x) => setMap({ ...map, invPitch: x })} label="Invert pitch" /><Toggle on={map.invThrottle} onChange={(x) => setMap({ ...map, invThrottle: x })} label="Invert throttle" /></div>
            <Toggle on={enabled} onChange={enable} label={<b className={enabled ? 'warn' : ''}>{enabled ? 'Joystick ACTIVE — controlling vehicle' : 'Enable joystick control'}</b>} />
            {enabled && <div className="tiny warn row"><AlertTriangle size={12} />Make sure RC failsafe and GCS failsafe are configured.</div>}
          </div>
          <div className="col cc-fill">
            {axes.map((a, i) => <div key={i} className="bar-row"><span>Axis {i}</span><div className="chbar"><div className="mark" style={{ left: `${(a + 1) * 50}%` }} /></div><span className="mono">{a.toFixed(2)}</span></div>)}
            <div className="row wrap" style={{ gap: 4 }}>{Array.from({ length: 16 }, (_, i) => <span key={i} className={cls('badge', buttons & (1 << i) ? 'ok' : '')}>{buttons & (1 << i) ? <span className="dot" /> : null}B{i}</span>)}</div>
          </div>
        </div>
      )}
    </Section>
  )
}

export default function RadioTab() {
  const v = useActiveVehicle()
  const live = useV((s) => rcLive(s.rc, Date.now()), { hz: 2 }) ?? false
  // RC_CHANNELS normally streams at 2 Hz: 10 Hz while this tab is open (smooth sticks, no missed extremes when
  // calibrating, still light on a 57600 telemetry radio), back to the autopilot's default rate when it closes
  useEffect(() => {
    if (!v) return
    v.setMessageRate(MSG_ID.RC_CHANNELS, 10).catch(() => {})
    return () => { v.setMessageRate(MSG_ID.RC_CHANNELS, 'default').catch(() => {}) }
  }, [v])
  return (
    <NeedVehicle what="radio setup">
      {v && (
        // keyed by vehicle: staged mapping / aux edits and the joystick override never carry over to another vehicle
        <div key={v.sysid} className="col" style={{ gap: 12 }}>
          <LiveRc live={live} />
          <CalWizard live={live} />
          <MappingCard />
          {/* stick mapping lives in the mapping card above */}
          <ParamSection title="Receiver & RSSI" params={['RC_PROTOCOLS', 'RC_OPTIONS', 'RSSI_TYPE', 'RSSI_CHANNEL', 'RSSI_CHAN_LOW', 'RSSI_CHAN_HIGH', 'RC_SPEED', 'RC_OVERRIDE_TIME', 'RC_FS_TIMEOUT']} />
          <AuxSwitches />
          <Joystick />
          <Section title="Receiver info"><Kv k="Protocol mask" v={v.params.get('RC_PROTOCOLS') ?? '—'} /><Kv k="Channels seen" v={v.state.rc.count || '—'} /></Section>
        </div>
      )}
    </NeedVehicle>
  )
}
