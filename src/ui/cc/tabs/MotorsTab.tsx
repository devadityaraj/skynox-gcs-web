import { useRef, useState } from 'react'
import { Fan, AlertTriangle, Play, ListOrdered, Square } from 'lucide-react'
import { useActiveVehicle, useV } from '../../hooks/useVehicle'
import { NeedVehicle, ParamSection, useMeta, useParamsRev, ParamEditor } from '../paramUi'
import { Button, NumberInput, Section, Toggle, cls } from '../../components/ui'
import { bus } from '../../state/commands'
import { confirmDialog, toast } from '../../state/app'
import { motorCount } from '../../../core/vehicle/calibration'
import { sleep } from '../../../core/util/emitter'

/** Motor positions (angle from front, clockwise) and spin direction for common frames (ArduPilot numbering). */
function layout(n: number, frameType: number): { angle: number; cw: boolean; num: number }[] {
  if (n === 4) {
    // FRAME_TYPE 1 = X, 0 = Plus
    return frameType === 0
      ? [{ angle: 90, cw: false, num: 1 }, { angle: 270, cw: false, num: 2 }, { angle: 0, cw: true, num: 3 }, { angle: 180, cw: true, num: 4 }]
      : [{ angle: 45, cw: false, num: 1 }, { angle: 225, cw: false, num: 2 }, { angle: 315, cw: true, num: 3 }, { angle: 135, cw: true, num: 4 }]
  }
  if (n === 6) return [{ angle: 90, cw: true, num: 1 }, { angle: 270, cw: false, num: 2 }, { angle: 330, cw: true, num: 3 }, { angle: 150, cw: false, num: 4 }, { angle: 30, cw: false, num: 5 }, { angle: 210, cw: true, num: 6 }]
  if (n === 8) return [0, 180, 45, 135, 315, 225, 270, 90].map((a, i) => ({ angle: a, cw: [false, false, true, true, true, true, false, false][i], num: i + 1 }))
  return Array.from({ length: n }, (_, i) => ({ angle: (360 / n) * i, cw: i % 2 === 0, num: i + 1 }))
}

function MotorDiagram({ n, frameType, spinning, onClick }: { n: number; frameType: number; spinning: number | null; onClick: (m: number) => void }) {
  const mots = layout(n, frameType)
  // test order (A,B,C…) is clockwise from front-right; map motor number -> letter
  const order = [...mots].sort((a, b) => ((a.angle + 359) % 360) - ((b.angle + 359) % 360))
  return (
    <svg viewBox="-110 -110 220 220" className="motor-diagram">
      <polygon points="0,-24 10,8 -10,8" fill="var(--accent)" opacity={0.9} />
      <text x={0} y={-30} textAnchor="middle" fontSize={9} fill="var(--text-dim)">FRONT</text>
      {mots.map((m) => {
        const r = (m.angle * Math.PI) / 180, x = Math.sin(r) * 72, y = -Math.cos(r) * 72
        const letter = String.fromCharCode(65 + order.indexOf(m))
        const on = spinning === order.indexOf(m) + 1
        return (
          <g key={m.num} onClick={() => onClick(order.indexOf(m) + 1)} style={{ cursor: 'pointer' }}>
            <line x1={0} y1={0} x2={x} y2={y} stroke="var(--border-strong)" strokeWidth={5} />
            <circle cx={x} cy={y} r={24} fill={on ? 'color-mix(in srgb, var(--accent) 30%, transparent)' : 'var(--panel)'} stroke={m.cw ? 'var(--accent)' : 'var(--ok)'} strokeWidth={2.5}>
              {on && <animate attributeName="stroke-dasharray" values="0 160;160 0" dur="0.6s" repeatCount="indefinite" />}
            </circle>
            <path d={m.cw ? `M ${x - 12} ${y - 14} A 18 18 0 0 1 ${x + 12} ${y - 14}` : `M ${x + 12} ${y - 14} A 18 18 0 0 0 ${x - 12} ${y - 14}`} fill="none" stroke={m.cw ? 'var(--accent)' : 'var(--ok)'} strokeWidth={2} markerEnd="url(#arr)" />
            <text x={x} y={y + 4} textAnchor="middle" fontSize={14} fontWeight={600} fill="var(--text)">{m.num}</text>
            <text x={x} y={y + 16} textAnchor="middle" fontSize={8} fill="var(--text-dim)">{letter} · {m.cw ? 'CW' : 'CCW'}</text>
          </g>
        )
      })}
      <defs><marker id="arr" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="var(--text-dim)" /></marker></defs>
    </svg>
  )
}

function ServoOutputs() {
  const v = useActiveVehicle()!
  const meta = useMeta()
  useParamsRev()
  const servo = useV((s) => s.servo.slice(0, 16), { hz: 8 }) ?? []
  const [edits, setEdits] = useState<Record<string, number>>({})
  const rows = Array.from({ length: 16 }, (_, i) => i + 1).filter((i) => v.params.has(`SERVO${i}_FUNCTION`))
  if (!rows.length) return null
  const n = Object.keys(edits).length
  return (
    <Section title="Servo / motor outputs" sub="function, range, reverse and live output" right={n > 0 && <><Button size="sm" onClick={() => setEdits({})}>Discard</Button><Button size="sm" variant="primary" onClick={() => bus.run('params.setMany', { values: edits }).then(() => setEdits({})).catch((e) => !/cancelled/.test(e.message) && toast('crit', 'Outputs', e.message))}>Write {n}</Button></>}>
      <div className="cc-table-scroll"><table className="tbl" style={{ minWidth: 720 }}>
        <thead><tr><th>#</th><th>Function</th><th style={{ width: '22%' }}>Live</th><th>Min</th><th>Trim</th><th>Max</th><th>Reversed</th></tr></thead>
        <tbody>{rows.map((i) => {
          const g = (k: string) => edits[`SERVO${i}_${k}`] ?? v.params.get(`SERVO${i}_${k}`)
          const s = (k: string, x: number) => setEdits({ ...edits, [`SERVO${i}_${k}`]: x })
          const pwm = servo[i - 1] ?? 0
          const mn = g('MIN') ?? 1000, mx = g('MAX') ?? 2000
          return (
            <tr key={i} data-param={`SERVO${i}_FUNCTION`}>
              <td className="mono">{i}</td>
              <td><ParamEditor name={`SERVO${i}_FUNCTION`} meta={meta.get(`SERVO${i}_FUNCTION`)} value={g('FUNCTION')} onChange={(x) => s('FUNCTION', x)} /></td>
              <td><div className="bar-row" style={{ gridTemplateColumns: '1fr 44px' }}><div className="chbar"><div className="fill" style={{ width: `${Math.max(0, Math.min(100, ((pwm - mn) / (mx - mn || 1)) * 100))}%` }} /></div><span className="mono tiny">{pwm || '—'}</span></div></td>
              <td><NumberInput value={g('MIN') ?? 0} onCommit={(x) => s('MIN', x)} /></td>
              <td><NumberInput value={g('TRIM') ?? 0} onCommit={(x) => s('TRIM', x)} /></td>
              <td><NumberInput value={g('MAX') ?? 0} onCommit={(x) => s('MAX', x)} /></td>
              <td><input type="checkbox" aria-label={`Output ${i} reversed`} checked={!!g('REVERSED')} onChange={(e) => s('REVERSED', e.target.checked ? 1 : 0)} /></td>
            </tr>
          )
        })}</tbody>
      </table></div>
    </Section>
  )
}

export default function MotorsTab() {
  const v = useActiveVehicle()
  useParamsRev()
  const armed = useV((s) => s.armed)
  const esc = useV((s) => s.esc.slice(), { hz: 4 }) ?? []
  const [throttle, setThrottle] = useState(8)
  const [secs, setSecs] = useState(2)
  const [propsOff, setPropsOff] = useState(false)
  const [spinning, setSpinning] = useState<number | null>(null)
  const stop = useRef(false)
  if (!v) return <NeedVehicle what="motor setup">{null}</NeedVehicle>
  const n = motorCount(v)
  const multi = ['copter', 'heli', 'vtol', 'sub'].includes(v.vclass)
  const test = async (m: number) => {
    if (!propsOff) { toast('warn', 'Confirm propellers are removed first'); return }
    setSpinning(m)
    try { await bus.run('vehicle.motorTest', { motor: m, throttle, seconds: secs }, { confirmed: true }); await sleep(secs * 1000) } catch (e) { toast('crit', `Motor ${m}`, (e as Error).message) } finally { setSpinning(null) }
  }
  const testAll = async () => {
    if (!propsOff || !(await confirmDialog({ title: 'Test all motors in sequence', message: `Each motor spins at ${throttle}% for ${secs} s, in order A, B, C…. PROPELLERS MUST BE REMOVED.`, risk: 'critical', actor: 'user', confirmLabel: 'Spin motors' }))) return
    stop.current = false
    for (let m = 1; m <= n; m++) { if (stop.current) break; await test(m); await sleep(400) }
  }
  return (
    <div className="col" style={{ gap: 12 }}>
      {multi && (
        <Section title={<><Fan size={16} />Motor test</>} sub={`${n} motors · ${v.state.firmware} ${v.vclass}`}>
          <div className="cc-split" style={{ '--side': '300px', '--fill': '420px' } as React.CSSProperties}>
            <div className="cc-side" style={{ maxWidth: 320, margin: '0 auto' }}><MotorDiagram n={n} frameType={v.params.get('FRAME_TYPE') ?? 1} spinning={spinning} onClick={test} /></div>
            <div className="col cc-fill">
              <label className={cls('card row', !propsOff && 'warn')} style={{ borderColor: propsOff ? 'var(--ok)' : 'var(--warn)', cursor: 'pointer' }}>
                <input type="checkbox" checked={propsOff} onChange={(e) => setPropsOff(e.target.checked)} /><AlertTriangle size={16} color="var(--warn)" /><span><b>I have removed all propellers</b> and the vehicle is secured.</span>
              </label>
              <div className="row"><span className="dim" style={{ width: 90 }}>Throttle</span><input type="range" min={1} max={30} value={throttle} onChange={(e) => setThrottle(+e.target.value)} className="grow" aria-label="Motor test throttle" /><span className="mono">{throttle}%</span></div>
              <div className="row"><span className="dim" style={{ width: 90 }}>Duration</span><NumberInput value={secs} min={0.5} max={10} onChange={setSecs} unit="s" /></div>
              <div className="row wrap">
                {Array.from({ length: n }, (_, i) => <Button key={i} disabled={armed || !propsOff || spinning !== null} icon={<Play size={13} />} onClick={() => test(i + 1)} active={spinning === i + 1}>Motor {String.fromCharCode(65 + i)}</Button>)}
              </div>
              <div className="row">
                <Button variant="primary" icon={<ListOrdered size={14} />} disabled={armed || !propsOff || spinning !== null} onClick={testAll}>Test all in sequence</Button>
                {spinning !== null && <Button variant="danger" className="solid" icon={<Square size={14} />} onClick={() => { stop.current = true; bus.run('vehicle.motorTest', { motor: spinning, throttle: 0, seconds: 0.5 }, { confirmed: true }).catch(() => {}) }}>Stop</Button>}
              </div>
              <div className="tiny dim">Click a motor on the diagram to spin it. Letters show the test order (clockwise from front-right); numbers are output channels. Blue = clockwise, green = counter-clockwise.{armed && ' Disarm to test motors.'}</div>
            </div>
          </div>
        </Section>
      )}
      {esc.length > 0 && (
        <Section title="ESC telemetry">
          <div className="row wrap">{esc.map((e, i) => <div key={i} className="card" style={{ minWidth: 130 }}><b>ESC {i + 1}</b><div className="small mono">{e.rpm.toFixed(0)} rpm</div><div className="small mono">{e.temp.toFixed(0)} °C</div><div className="small mono">{e.voltage.toFixed(1)} V · {e.current.toFixed(1)} A</div></div>)}</div>
        </Section>
      )}
      <ParamSection title="ESC & motor output" params={['motPwmType', 'MOT_PWM_MIN', 'MOT_PWM_MAX', 'MOT_SPIN_ARM', 'MOT_SPIN_MIN', 'MOT_SPIN_MAX', 'MOT_THST_HOVER', 'MOT_THST_EXPO', 'MOT_SPOOL_TIME', 'SERVO_DSHOT_RATE', 'SERVO_DSHOT_ESC', 'SERVO_BLH_MASK', 'SERVO_BLH_AUTO', 'SERVO_BLH_TRATE', 'BRD_IO_DSHOT', 'escCalibration', 'MOT_BAT_VOLT_MAX', 'MOT_BAT_VOLT_MIN', 'SERVO_RATE']} />
      <ServoOutputs />
    </div>
  )
}
