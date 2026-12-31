// Filter sub-tab: the response graph (gyro / D-term or per-axis rate filters) at the board's sample rate, the filter
// fields grouped as on the board, and (Betaflight) the gyro / D-term filter sliders previewed with the core
// bfSliderFilters. Edits go into the page's shared edit model.
import { useState } from 'react'
import { Activity, SlidersHorizontal, Waves } from 'lucide-react'
import { bfSliderFilters } from '../../core/tuning/sliders'
import { Section, Select, Tabs } from '../components/ui'
import { fieldMeta } from './model'
import { AP_FILTER_GROUPS, BF_FILTER_GROUPS, BF_FILTER_SLIDERS, PX4_FILTER_GROUPS, apFilterView, bfFilterView, px4FilterView, type LoopRates } from './filterModel'
import type { RateKind } from './rateModel'
import { FilterGraph } from './FilterGraph'
import { FieldGrid, type FieldProps } from './Fields'
import { GainSlider } from './Sliders'
import { LoadingCard } from './Shell'

const VIEWS: Record<RateKind, { id: string; label: string }[]> = {
  betaflight: [{ id: 'gyro', label: 'Gyro' }, { id: 'dterm', label: 'D-term' }],
  ardupilot: [{ id: 'gyro', label: 'Gyro' }, { id: 'RLL', label: 'Roll rate PID' }, { id: 'PIT', label: 'Pitch rate PID' }, { id: 'YAW', label: 'Yaw rate PID' }],
  px4: [{ id: 'gyro', label: 'Gyro' }, { id: 'dterm', label: 'D-term' }],
}

export function FiltersPanel({ kind, rates, value, meta, changed, onChange, onPatch, disabled, loading }: FieldProps & { kind: RateKind; rates: LoopRates; onPatch: (values: Record<string, number>) => void }) {
  const [which, setWhich] = useState(VIEWS[kind][0].id)
  const groups = kind === 'betaflight' ? BF_FILTER_GROUPS : kind === 'ardupilot' ? AP_FILTER_GROUPS : PX4_FILTER_GROUPS
  if (loading && !groups.some((g) => g.names.some((n) => value(n) !== undefined))) return <LoadingCard />
  const names = [...groups.flatMap((g) => g.names), ...(kind === 'betaflight' ? BF_FILTER_SLIDERS : [])]
  const p = Object.fromEntries(names.flatMap((n) => (value(n) === undefined ? [] : [[n, value(n)!]])))
  const view = kind === 'betaflight' ? bfFilterView(p, which as 'gyro' | 'dterm', rates) : kind === 'ardupilot' ? apFilterView(p, which as 'gyro' | 'RLL' | 'PIT' | 'YAW', rates) : px4FilterView(value, which as 'gyro' | 'dterm', rates)
  // a filter slider change also rewrites the cutoffs it controls, exactly as the firmware would (core bfSliderFilters)
  const slide = (patch: Record<string, number>) => {
    const merged = { ...p, ...patch }, out = bfSliderFilters(merged)
    onPatch({ ...patch, ...Object.fromEntries(Object.entries(out).filter(([k, v]) => typeof v === 'number' && v !== merged[k]) as [string, number][]) })
  }
  const fp = { value, meta, changed, onChange, disabled }
  return (
    <>
      <Section title={<><Waves size={16} />Filter response</>} sub={`${view.fs} Hz sample rate${rates.estimated ? ' (estimated)' : ''}`}>
        <Tabs value={which} onChange={setWhich} tabs={VIEWS[kind]} />
        <div style={{ marginTop: 'var(--space-3)' }}><FilterGraph view={view} /></div>
        <div className="tiny dim" style={{ marginTop: 'var(--space-2)' }}>Sample rate: {rates.source}.{view.note ? ` ${view.note}` : ''}</div>
      </Section>
      {kind === 'betaflight' && value('simplified_gyro_filter') !== undefined && (
        <Section title={<><SlidersHorizontal size={16} />Filter sliders</>} sub="Betaflight simplified tuning: moving a slider recalculates the cutoffs it controls">
          <div className="tune-sliders">
            {(['gyro', 'dterm'] as const).map((f) => {
              const on = `simplified_${f}_filter`, mul = `simplified_${f}_filter_multiplier`, m = fieldMeta(mul), v = value(mul)
              return (
                <div key={f} className="col" style={{ gap: 'var(--space-2)' }}>
                  <label className="row small" style={{ gap: 'var(--space-2)' }}><span className="grow">{fieldMeta(on).label}</span><Select value={value(on)!} ariaLabel={`${fieldMeta(on).label} (${on})`} disabled={disabled} onChange={(x) => slide({ [on]: Number(x) })} options={[{ value: 0, label: 'OFF' }, { value: 1, label: 'ON' }]} /></label>
                  {v !== undefined && <GainSlider label={m.label} tip={m.tip} value={v} min={m.min} max={m.max} step={m.step} text={(v / (m.div ?? 1)).toFixed(2)} disabled={disabled || !value(on)} changed={changed(mul)} onChange={(x) => slide({ [mul]: x })} />}
                </div>
              )
            })}
          </div>
        </Section>
      )}
      <Section title={<><Activity size={16} />Filter settings</>}>
        {groups.map((g) => g.names.some((n) => value(n) !== undefined) && (
          <div key={g.title} className="tune-group"><div className="label">{g.title}</div><FieldGrid names={g.names} {...fp} /></div>
        ))}
        {!groups.some((g) => g.names.some((n) => value(n) !== undefined)) && <div className="dim small">No filter settings reported by this {kind === 'betaflight' ? 'board' : 'vehicle'}.</div>}
      </Section>
    </>
  )
}
