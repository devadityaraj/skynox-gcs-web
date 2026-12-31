// CH1–CH16 bars (CH18 on PX4) plus the channels the user added (Radio → Channels): live PWM (scale 900–2100 µs so
// 1000–2000 sits inside), min/max markers (captured while the calibration wizard runs, else the stored RCx_MIN/MAX), a
// tick at trim and a mono readout; a channel without data says so. Each row subscribes to its own channel at ~30 fps.
import { memo, useEffect, useRef } from 'react'
import { axisVar } from '../../theme/themes'
import { useSettings } from '../../state/settings'
import { gcs } from '../../state/app'
import { onVehicleFrame } from '../../hooks/useVehicle'
import { AXES, AXIS_LABEL, barChannels, barPct, noDataReason, paintValues, validPwm, type ChanCal } from './rcLogic'
import { useChannelAs, useRcCal, useRcConfig } from './useRc'

const pct = barPct

const ChanRow = memo(function ChanRow({ ch, name, cal, color }: { ch: number; name: string; cal: ChanCal; color?: string }) {
  // React re-renders the row only when the channel gains or loses data; the live bar, readout and aria value are written
  // straight to the DOM on each frame the PWM changed (a 16-channel transmitter at 10 Hz is 160 updates a second)
  const live = useChannelAs(ch, validPwm) ?? false
  const bar = useRef<HTMLDivElement>(null), val = useRef<HTMLDivElement>(null), out = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    let last: number | undefined
    const paint = () => {
      const pwm = gcs.active?.state.rc.channels[ch - 1]
      if (pwm === last) return
      const p = paintValues(pwm, cal.trim)
      if (!p) return
      last = pwm
      if (val.current) { val.current.style.left = p.left; val.current.style.width = p.width }
      if (out.current) out.current.textContent = p.text
      bar.current?.setAttribute('aria-valuenow', p.ariaNow)
    }
    paint()
    return onVehicleFrame(paint)
  }, [ch, cal.trim, live])
  // primitives (not an array) so the zustand selector stays stable between renders
  const cmin = useRcCal((s) => (s.step > 1 ? s.cap?.min[ch - 1] : undefined)), cmax = useRcCal((s) => (s.step > 1 ? s.cap?.max[ch - 1] : undefined))
  const captured = Number.isFinite(cmin) && Number.isFinite(cmax)
  const mn = captured ? cmin! : cal.min, mx = captured ? cmax! : cal.max
  // no data (an undelivered channel, or CH19+ which MAVLink cannot carry): a plain note instead of an empty bar
  if (!live && !captured) return (
    <div className="rc-row" data-tip={noDataReason(ch)}>
      <span className="ellipsis">CH{ch} <span className="dim tiny">{name}</span></span>
      <span className="rc-nodata tiny" role="note" aria-label={noDataReason(ch)}>no data on this link</span>
      <span className="mono faint">—</span>
    </div>
  )
  return (
    <div className="rc-row">
      <span className="ellipsis">CH{ch} <span className="dim tiny">{name}</span></span>
      <div ref={bar} className="rc-bar" role="meter" aria-label={`Channel ${ch}${name ? ` ${name}` : ''}`} aria-valuemin={900} aria-valuemax={2100}>
        <div className="rng" style={{ left: `${pct(mn)}%`, width: `${pct(mx) - pct(mn)}%` }} />
        <div className="mm" style={{ left: `${pct(mn)}%` }} /><div className="mm" style={{ left: `calc(${pct(mx)}% - 2px)` }} />
        {live && <div ref={val} className="val" style={{ background: color }} />}
        <div className="trim" style={{ left: `${pct(cal.trim)}%` }} />
      </div>
      <span ref={out} className={live ? 'mono' : 'mono faint'}>{live ? '' : '—'}</span>
    </div>
  )
})

export function ChannelBars() {
  const { map, cal, get, px4 } = useRcConfig()
  const extra = useSettings((s) => s.radio.extraChannels)
  const calibrating = useRcCal((s) => s.step > 1)
  const names: Record<number, string> = {}
  for (const a of AXES) names[map[a]] = AXIS_LABEL[a]
  // flight-mode channel: ArduPilot FLTMODE_CH (Copter) / MODE_CH (Plane, Rover), PX4 RC_MAP_FLTMODE (0 = none)
  const fm = get('FLTMODE_CH') ?? get('MODE_CH') ?? get('RC_MAP_FLTMODE'); if (fm && !names[fm]) names[fm] = 'Flight mode'
  return (
    <div className="col" style={{ gap: 'var(--space-2)' }}>
      <div className="rc-bars">
        {barChannels(px4, extra).map((ch) => <ChanRow key={ch} ch={ch} name={names[ch] ?? ''} cal={cal(ch)} color={axisVar(names[ch])} />)}
      </div>
      <div className="tiny dim">Bars span 900–2100 µs. Outer marks: {calibrating ? 'min / max captured so far' : 'calibrated min / max (RCx_MIN / MAX)'}; dark tick: trim. Roll, pitch and yaw use their axis colours.</div>
    </div>
  )
}
