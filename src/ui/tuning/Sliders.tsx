// PID slider blocks. Betaflight: the simplified_* settings (CLI units, 100 = 1.00x) and the slider mode; the container
// previews the table with the core bfSliderPids. ArduPilot / PX4: firmware-neutral multipliers applied by the core
// scaleTable to the values when a slider first moved (the baseline).
import { AlertTriangle, RotateCcw, SlidersHorizontal } from 'lucide-react'
import type { Scale } from '../../core/tuning/sliders'
import { Button, Section, Select, cls } from '../components/ui'
import { AP_SLIDERS, BF_SLIDER_NAMES, fieldMeta } from './model'

export function GainSlider({ label, tip, value, min, max, step, onChange, text, disabled, changed }: { label: string; tip: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; text: string; disabled?: boolean; changed?: boolean }) {
  return (
    <label className={cls('tune-slider', changed && 'changed')}>
      <span className="small" data-tip={tip}>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} disabled={disabled} aria-label={label} aria-valuetext={text} onChange={(e) => onChange(Number(e.target.value))} />
      <span className="mono small">{text}</span>
    </label>
  )
}

export function BfSlidersPanel({ value, changed, onChange, off, disabled }: { value: (n: string) => number | undefined; changed: (n: string) => boolean; onChange: (patch: Record<string, number>) => void; off: boolean; disabled?: boolean }) {
  const mode = value('simplified_pids_mode')
  const modeMeta = fieldMeta('simplified_pids_mode')
  const sliders = BF_SLIDER_NAMES.filter((n) => n !== 'simplified_pids_mode' && value(n) !== undefined)
  return (
    <Section title={<><SlidersHorizontal size={16} />PID sliders</>} sub="Betaflight simplified tuning: preview updates the table"
      right={mode !== undefined && <label className="row small" style={{ gap: 'var(--space-2)' }}><span className="dim">Slider mode</span><Select value={mode} ariaLabel="Slider mode" disabled={disabled} onChange={(x) => onChange({ simplified_pids_mode: Number(x) })} options={(modeMeta.options ?? []).map((o, i) => ({ value: i, label: o }))} /></label>}>
      {off && <div className="row small warn" role="status" style={{ marginBottom: 'var(--space-3)' }}><AlertTriangle size={16} />Sliders off — table edited manually. Moving a slider recalculates the PIDs from the sliders.</div>}
      {mode === undefined ? <div className="dim small">This board does not report the simplified tuning sliders.</div> : (
        <div className="tune-sliders">
          {sliders.map((n) => { const m = fieldMeta(n); const v = value(n)!; return <GainSlider key={n} label={m.label} tip={m.tip} value={v} min={m.min} max={m.max} step={m.step} text={(v / (m.div ?? 1)).toFixed(2)} disabled={disabled || !mode} changed={changed(n)} onChange={(x) => onChange({ [n]: x })} /> })}
        </div>
      )}
    </Section>
  )
}

export function ApSlidersPanel({ scale, onScale, onReset, disabled }: { scale: Scale; onScale: (s: Scale) => void; onReset: () => void; disabled?: boolean }) {
  const moved = Object.values(scale).some((x) => x !== undefined && x !== 1)
  return (
    <Section title={<><SlidersHorizontal size={16} />PID sliders</>} sub="scale the table relative to the values when a slider first moved"
      right={<Button size="sm" variant="ghost" icon={<RotateCcw size={16} />} disabled={!moved} onClick={onReset}>Reset sliders</Button>}>
      <div className="tune-sliders">
        {AP_SLIDERS.map((s) => { const v = scale[s.key] ?? 1; return <GainSlider key={s.key} label={s.label} tip={s.tip} value={v} min={0.5} max={1.5} step={0.05} text={`${v.toFixed(2)}×`} disabled={disabled} changed={v !== 1} onChange={(x) => onScale({ ...scale, [s.key]: x })} /> })}
      </div>
      <div className="tiny dim" style={{ marginTop: 'var(--space-2)' }}>A GCS helper, not a firmware setting: it rewrites the gains in the table, which you then save.</div>
    </Section>
  )
}
