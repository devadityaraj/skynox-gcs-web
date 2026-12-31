// Vector RC transmitter: two gimbals, switches, knobs and sliders, driven live by the RC channels. Sticks, knobs and
// sliders ease toward the latest sample at 30 fps and write straight to their SVG elements (RC_CHANNELS arrives at
// ~10 Hz while the Radio tab is open), so an RC packet never re-renders the tab. Switches are discrete and re-render
// only their own component.
import { memo, useRef, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { gcs } from '../../state/app'
import { useEased } from '../../hooks/useEased'
import { useSettings } from '../../state/settings'
import { Button, Select, cls } from '../../components/ui'
import { AXIS_LABEL, RC_LIMITS, TX_CONTROLS, maxChannels, axisPos, noDataReason, normExtra, norm01, parseChannel, pickerCount, removeExtra, stickLayout, switch2, switch3, validPwm, type Axis, type ChanCal, type ControlKind, type StickMode } from './rcLogic'
import { useChannelAs, useRcConfig } from './useRc'

const TRAVEL = 34 // stick-tip travel from centre, SVG units
interface AxisSrc { axis: Axis; ch: number; cal: ChanCal }
const chan = (ch: number) => gcs.active?.state.rc.channels[ch - 1]

const Gimbal = memo(function Gimbal({ cx, cy, xs, ys, px4 }: { cx: number; cy: number; xs: AxisSrc; ys: AxisSrc; px4: boolean }) {
  const g = useRef<SVGGElement>(null), shaft = useRef<SVGLineElement>(null), tip = useRef<SVGCircleElement>(null)
  useEased(() => { const x = chan(xs.ch), y = chan(ys.ch); return [axisPos(xs.axis, x, xs.cal, px4), axisPos(ys.axis, y, ys.cal, px4), validPwm(x) || validPwm(y) ? 1 : 0] }, ([x, y, live]) => {
    const tx = String(cx + x * TRAVEL), ty = String(cy + y * TRAVEL)
    shaft.current?.setAttribute('x2', tx); shaft.current?.setAttribute('y2', ty)
    tip.current?.setAttribute('cx', tx); tip.current?.setAttribute('cy', ty)
    g.current?.classList.toggle('tx-nodata', live < 0.5)
  }, [xs.ch, ys.ch, xs.cal, ys.cal, xs.axis, ys.axis, px4])
  return (
    <g ref={g}>
      <circle cx={cx} cy={cy} r={50} className="tx-well" />
      <rect x={cx - TRAVEL} y={cy - TRAVEL} width={TRAVEL * 2} height={TRAVEL * 2} rx={6} className="tx-guide-box" />
      <line x1={cx - TRAVEL} y1={cy} x2={cx + TRAVEL} y2={cy} className="tx-guide" /><line x1={cx} y1={cy - TRAVEL} x2={cx} y2={cy + TRAVEL} className="tx-guide" />
      <line ref={shaft} x1={cx} y1={cy} x2={cx} y2={cy} className="tx-shaft" />
      <circle ref={tip} cx={cx} cy={cy} r={10} className="tx-tip" />
      <text x={cx} y={cy + 66} textAnchor="middle" className="tx-txt">{AXIS_LABEL[ys.axis]} · {AXIS_LABEL[xs.axis]}</text>
    </g>
  )
})

/** 2- or 3-position toggle switch on the top edge: the lever leans left / up / right with the position. */
const Switch = memo(function Switch({ x, y, id, kind, ch }: { x: number; y: number; id: string; kind: ControlKind; ch: number }) {
  // the position, not the PWM: re-renders only when the switch actually moves
  const pos = useChannelAs(ch, kind === 'sw2' ? switch2 : switch3) ?? null
  const angle = pos === null ? 0 : kind === 'sw2' ? (pos ? 28 : -28) : (pos - 1) * 32
  return (
    <g className={cls(pos === null && 'tx-nodata')}>
      <rect x={x - 9} y={y} width={18} height={9} rx={3} className="tx-ctl" />
      <g transform={`rotate(${angle} ${x} ${y + 4})`}><line x1={x} y1={y + 4} x2={x} y2={y - 16} className="tx-lever" /><circle cx={x} cy={y - 17} r={3.5} className="tx-knob" /></g>
      <text x={x} y={y + 20} textAnchor="middle" className="tx-txt">{id}</text>
    </g>
  )
})

/** Rotary knob: the pointer sweeps -135°…+135° with the channel's calibrated travel. */
const Pot = memo(function Pot({ x, y, id, ch, cal }: { x: number; y: number; id: string; ch: number; cal: ChanCal }) {
  const g = useRef<SVGGElement>(null), ptr = useRef<SVGLineElement>(null)
  useEased(() => { const p = chan(ch); return [norm01(p, cal), validPwm(p) ? 1 : 0] }, ([n, live]) => {
    ptr.current?.setAttribute('transform', `rotate(${-135 + n * 270} ${x} ${y})`)
    g.current?.classList.toggle('tx-nodata', live < 0.5)
  }, [ch, cal, x, y])
  return (
    <g ref={g}>
      <circle cx={x} cy={y} r={11} className="tx-ctl" />
      <line ref={ptr} x1={x} y1={y} x2={x} y2={y - 9} className="tx-pointer" transform={`rotate(-135 ${x} ${y})`} />
      <text x={x} y={y + 22} textAnchor="middle" className="tx-txt">{id}</text>
    </g>
  )
})

/** Side slider: the knob moves along the track with the channel's calibrated travel (top = high). */
const Slider = memo(function Slider({ x, y, h, id, ch, cal }: { x: number; y: number; h: number; id: string; ch: number; cal: ChanCal }) {
  const g = useRef<SVGGElement>(null), knob = useRef<SVGRectElement>(null)
  useEased(() => { const p = chan(ch); return [norm01(p, cal), validPwm(p) ? 1 : 0] }, ([n, live]) => {
    knob.current?.setAttribute('y', String(y + h - n * h - 5))
    g.current?.classList.toggle('tx-nodata', live < 0.5)
  }, [ch, cal, y, h])
  return (
    <g ref={g}>
      <rect x={x - 3} y={y} width={6} height={h} rx={3} className="tx-track" />
      <rect ref={knob} x={x - 7} y={y + h - 5} width={14} height={10} rx={3} className="tx-knob" />
      <text x={x} y={y + h + 14} textAnchor="middle" className="tx-txt">{id}</text>
    </g>
  )
})

// graphic positions of the switches, knobs and sliders (viewBox 400 × 290)
const PLACE: Record<string, { x: number; y: number }> = { SA: { x: 72, y: 40 }, SB: { x: 112, y: 40 }, SC: { x: 288, y: 40 }, SD: { x: 328, y: 40 }, S1: { x: 152, y: 100 }, S2: { x: 248, y: 100 }, LS: { x: 34, y: 120 }, RS: { x: 366, y: 120 } }

/** The transmitter with the Mode 1/2 toggle and the channel assignment of every switch, knob and slider (saved in
 *  settings.radio). Roll/pitch/yaw/throttle follow the vehicle's channel mapping and calibration. */
export function Transmitter() {
  const { map, cal, px4 } = useRcConfig()
  const mode = useSettings((s) => s.radio.stickMode)
  const controls = useSettings((s) => s.radio.controls)
  const setPath = useSettings((s) => s.setPath)
  const extra = useSettings((s) => s.radio.extraChannels)
  const lay = stickLayout(mode)
  const src = (axis: Axis): AxisSrc => ({ axis, ch: map[axis], cal: cal(map[axis]) })
  // CH1…N (the adapter's channels, or up to the highest added one, max 32); a control on a channel without data (CH19+
  // never has any over MAVLink) is greyed and its row says "no data" (NoData)
  const chOptions = [{ value: 0, label: 'None' }, ...Array.from({ length: pickerCount(px4, extra) }, (_, i) => ({ value: i + 1, label: `CH${i + 1}` }))]
  return (
    <div className="col" style={{ gap: 'var(--space-3)' }}>
      <div className="row between">
        <span className="label">Stick mode</span>
        <div className="row" role="group" aria-label="Stick mode" style={{ gap: 'var(--space-1)' }}>
          {([1, 2] as StickMode[]).map((m) => <Button key={m} size="sm" active={mode === m} aria-pressed={mode === m} onClick={() => setPath('radio.stickMode', m)} tip={m === 2 ? 'Mode 2: left stick throttle / yaw, right stick pitch / roll' : 'Mode 1: left stick pitch / yaw, right stick throttle / roll'}>Mode {m}</Button>)}
        </div>
      </div>
      <svg className="tx" viewBox="0 0 400 290" role="img" aria-label={`RC transmitter, mode ${mode}: left stick ${AXIS_LABEL[lay.left.y]} and ${AXIS_LABEL[lay.left.x]}, right stick ${AXIS_LABEL[lay.right.y]} and ${AXIS_LABEL[lay.right.x]}`}>
        <rect x={188} y={8} width={24} height={34} rx={6} className="tx-body" />
        <rect x={16} y={44} width={368} height={232} rx={40} className="tx-body" />
        <rect x={52} y={74} width={296} height={180} rx={28} className="tx-face" />
        <rect x={176} y={88} width={48} height={24} rx={5} className="tx-screen" /><text x={200} y={104} textAnchor="middle" className="tx-txt tx-screen-txt">MODE {mode}</text>
        <Gimbal cx={124} cy={170} xs={src(lay.left.x)} ys={src(lay.left.y)} px4={px4} />
        <Gimbal cx={276} cy={170} xs={src(lay.right.x)} ys={src(lay.right.y)} px4={px4} />
        {TX_CONTROLS.map((c) => {
          const p = PLACE[c.id], ch = controls[c.id] ?? 0
          return c.kind === 'pot' ? <Pot key={c.id} {...p} id={c.id} ch={ch} cal={cal(ch || 1)} />
            : c.kind === 'slider' ? <Slider key={c.id} {...p} h={90} id={c.id} ch={ch} cal={cal(ch || 1)} />
            : <Switch key={c.id} {...p} id={c.id} kind={c.kind} ch={ch} />
        })}
      </svg>
      <div className="tx-assign">
        {TX_CONTROLS.map((c) => (
          <label key={c.id} className="row" style={{ gap: 'var(--space-2)' }}>
            <span className="small dim grow">{c.label}<NoData ch={controls[c.id] ?? 0} /></span>
            <Select value={controls[c.id] ?? 0} ariaLabel={`Channel shown by ${c.label}`} onChange={(x) => setPath(`radio.controls.${c.id}`, Number(x))} options={chOptions} />
          </label>
        ))}
      </div>
      <ExtraChannels px4={px4} />
    </div>
  )
}

/** " · no data" after a control's label while its channel delivers no PWM (the graphic control is greyed too). */
function NoData({ ch }: { ch: number }) {
  const live = useChannelAs(ch, validPwm) // only "has data", not every PWM sample
  return ch > 0 && !live ? <span className="nodata" data-tip={noDataReason(ch)}> · no data</span> : null
}

/** "Channels": add channel numbers beyond the adapter's (for transmitters with more than 16 channels) so they can be
 *  assigned to a switch, knob or slider; saved in settings radio.extraChannels. */
function ExtraChannels({ px4 }: { px4: boolean }) {
  const extra = useSettings((s) => s.radio.extraChannels)
  const setPath = useSettings((s) => s.setPath)
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const add = () => {
    const r = parseChannel(text, px4, extra)
    if ('error' in r) { setError(r.error); return }
    setPath('radio.extraChannels', normExtra([...extra, r.ch])); setText(''); setError('')
  }
  const remove = (ch: number) => {
    const r = removeExtra(extra, useSettings.getState().radio.controls, ch, px4)
    setPath('radio.extraChannels', r.extra); setPath('radio.controls', r.controls)
  }
  return (
    <div className="col" style={{ gap: 'var(--space-2)' }}>
      <div className="row" style={{ gap: 'var(--space-2)' }}>
        <span className="label grow">Channels</span>
        <input className="input" style={{ width: 132 }} inputMode="numeric" placeholder="Add channel…" aria-label={`Add a channel number, 1 to ${RC_LIMITS.manual}`} aria-invalid={!!error} value={text}
          onChange={(e) => { setText(e.target.value); setError('') }} onKeyDown={(e) => { if (e.key === 'Enter') add() }} />
        <Button size="sm" icon={<Plus size={14} />} onClick={add}>Add</Button>
      </div>
      {error && <div className="small warn" role="alert">{error}</div>}
      {extra.length > 0 && <div className="tx-chips" aria-label="Added channels">{extra.map((ch) => (
        <span key={ch} className="badge" data-tip={ch > RC_LIMITS.mavlink ? noDataReason(ch) : undefined}>CH{ch}{ch > RC_LIMITS.mavlink ? ' · no live data' : ''}
          <button type="button" aria-label={`Remove channel ${ch}`} onClick={() => remove(ch)}><X size={12} /></button></span>
      ))}</div>}
      <div className="tiny dim">CH1–CH{maxChannels(px4)} are always listed. Add higher channels (up to CH{RC_LIMITS.manual}) to assign them to a switch, knob or slider. MAVLink carries at most {RC_LIMITS.mavlink} channels: CH{RC_LIMITS.mavlink + 1} and above can be assigned but never show live data.</div>
    </div>
  )
}
