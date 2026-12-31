// Rateprofile sub-tab: per-axis rate table (Betaflight in Configurator display units, capped per rates_type), the live
// max rate, and the rate curves with the stick position on them: live RC for MAVLink (the Radio tab's channel hooks and
// normalisation), a stick slider for Betaflight (MSP RC is not polled while the page holds the CLI).
import { useState } from 'react'
import { Gauge, TrendingUp } from 'lucide-react'
import { Empty, Section, Select } from '../components/ui'
import { useChannel, useRcConfig } from '../cc/radio/useRc'
import { axisPos, validPwm } from '../cc/radio/rcLogic'
import { fieldMeta } from './model'
import { bfTypeChange, bfRateMeta, bfRatesType, type Clamps, presentRates, rateCurves, rateSpec, type RateKind } from './rateModel'
import { RateGraph, type RateScale } from './RateGraph'
import { NumberField } from './NumberField'
import type { FieldProps } from './Fields'
import { LoadingCard } from './Shell'

type Curves = ReturnType<typeof rateCurves>

/** Dots at the live stick position (RC_CHANNELS at ~30 fps), each axis on its own curve. */
function LiveDots({ curves, s }: { curves: Curves; s: RateScale }) {
  const { map, cal, px4 } = useRcConfig()
  const ch = { roll: useChannel(map.roll), pitch: useChannel(map.pitch), yaw: useChannel(map.yaw) }
  return <>{curves.map((c) => {
    const pwm = ch[c.axis]
    if (!validPwm(pwm)) return null
    // the Radio tab's mapping: PX4 pitch is inverted (stick forward = nose down = negative rate)
    const x = axisPos(c.axis, pwm, cal(map[c.axis]), px4)
    return <circle key={c.id} cx={s.x(x)} cy={s.y(c.at(x))} r={5} className="rg-dot" style={{ fill: `var(--axis-${c.axis})` }} />
  })}</>
}

export function RatesPanel({ kind, has, value, meta, changed, onChange, disabled, loading }: FieldProps & { kind: RateKind; has: (n: string) => boolean }) {
  const [stick, setStick] = useState(0.5)
  const [clamped, setClamped] = useState<Clamps>({})
  const type = bfRatesType(value('rates_type'))
  const setType = (x: number) => {
    const { values, clamps } = bfTypeChange(bfRatesType(x), value, clamped)
    onChange('rates_type', x)
    for (const [n, v] of Object.entries(values)) onChange(n, v)
    setClamped(clamps)
  }
  // only the clamps still staged (a revert or a later edit drops them from the note)
  const clampNote = Object.keys(clamped).filter((n) => changed(n) && value(n) === clamped[n].to).map((n) => { const m = bfRateMeta(type, n), v = value(n)!; return `${n} → ${+(v / (m.div ?? 1)).toFixed(2)}${m.unit ? ` ${m.unit}` : ''}` })
  const spec = presentRates(rateSpec(kind, type), has)
  const fm = (n: string) => (kind === 'betaflight' ? bfRateMeta(type, n) : meta(n))
  const curves = rateCurves(spec.rows, value)
  if (!spec.rows.length && loading) return <LoadingCard />
  if (!spec.rows.length) return <div className="card"><Empty icon={<Gauge size={28} />} title="No rate parameters"><div className="small">{kind === 'ardupilot' ? 'This firmware does not report ACRO_RP_RATE / ACRO_Y_RATE (Copter acro rates).' : 'This board did not report its rate settings.'}</div></Empty></div>
  const typeMeta = fieldMeta('rates_type'), quick = value('quickrates_rc_expo')
  return (
    <>
      <Section title={<><Gauge size={16} />Rates</>} sub={kind === 'betaflight' ? `${type} rates · values as Configurator shows them` : kind === 'ardupilot' ? 'ACRO_* (Acro mode)' : 'MC_ACRO_* (Acro mode)'}
        right={kind === 'betaflight' && value('rates_type') !== undefined && <div className="row" style={{ gap: 'var(--space-3)' }}>
          <label className="row small" style={{ gap: 'var(--space-2)' }}><span className="dim nowrap">Rates type</span><Select value={value('rates_type')!} ariaLabel="Rates type (rates_type)" disabled={disabled} onChange={(x) => setType(Number(x))} options={(typeMeta.options ?? []).map((o, i) => ({ value: i, label: o }))} /></label>
          {type === 'QUICK' && quick !== undefined && <label className="row small" style={{ gap: 'var(--space-2)' }}><span className="dim nowrap">RC expo first</span><Select value={quick} ariaLabel="Quick rates RC expo (quickrates_rc_expo)" disabled={disabled} onChange={(x) => onChange('quickrates_rc_expo', Number(x))} options={[{ value: 0, label: 'OFF' }, { value: 1, label: 'ON' }]} /></label>}
        </div>}>
        <div className="cc-table-scroll">
          <table className="tbl pid-tbl" aria-label="Rates">
            <thead><tr><th>Axis</th>{spec.cols.map((c) => <th key={c.id} className="num">{c.label}{c.unit ? ` (${c.unit})` : ''}</th>)}{kind === 'betaflight' && <th className="num">Max rate (deg/s)</th>}</tr></thead>
            <tbody>{spec.rows.map((r) => (
              <tr key={r.id} className={`pid-row axis-${r.axis}`}>
                <th scope="row">{r.label}</th>
                {spec.cols.map((c) => { const n = r.cells[c.id], v = n && has(n) ? value(n) : undefined; return <td key={c.id} className="num">{n && v !== undefined ? <NumberField value={v} meta={fm(n)} changed={changed(n)} disabled={disabled} label={`${r.label} ${c.label} (${n})`} onChange={(x) => onChange(n, x)} /> : <span className="dim">—</span>}</td> })}
                {/* Betaflight's full-stick rate is derived from three numbers; ArduPilot / PX4 set it directly */}
                {kind === 'betaflight' && <td className="num mono">{curves.find((x) => x.id === r.id)?.max ?? '—'}</td>}
              </tr>
            ))}</tbody>
          </table>
        </div>
        {kind === 'betaflight' && <div className="tiny dim" style={{ marginTop: 'var(--space-2)' }}>Changing the rates type keeps the stored numbers (the same numbers mean different rates): check the curves before saving.{clampNote.length > 0 && <> Clamped to the {type} limits, as Betaflight does on boot: {clampNote.join(', ')}.</>}</div>}
      </Section>
      <Section title={<><TrendingUp size={16} />Rate curves</>} sub={kind === 'betaflight' ? 'drag the stick position to read off each axis' : 'dots: live stick position from your transmitter'}>
        <RateGraph curves={curves}>{(s) => kind === 'betaflight'
          ? curves.map((c) => <circle key={c.id} cx={s.x(stick)} cy={s.y(c.at(stick))} r={5} className="rg-dot" style={{ fill: `var(--axis-${c.axis})` }} />)
          : <LiveDots curves={curves} s={s} />}</RateGraph>
        {kind === 'betaflight' && (
          <label className="tune-slider" style={{ marginTop: 'var(--space-2)' }}>
            <span className="small">Stick position</span>
            <input type="range" min={-100} max={100} step={1} value={Math.round(stick * 100)} aria-label="Stick position for the rate readout" onChange={(e) => setStick(Number(e.target.value) / 100)} />
            <span className="mono small">{Math.round(stick * 100)}%</span>
          </label>
        )}
        <div className="row wrap small" style={{ gap: 'var(--space-4)', marginTop: 'var(--space-2)' }}>
          {curves.map((c) => <span key={c.id} className="row" style={{ gap: 6 }}><span className="dot" style={{ color: `var(--axis-${c.axis})` }} />{c.label}<b className="mono">{c.max}</b><span className="dim">deg/s max</span></span>)}
        </div>
      </Section>
    </>
  )
}
