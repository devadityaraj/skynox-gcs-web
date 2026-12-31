// Filter frequency response: magnitude (dB) against Hz from 0 to Nyquist for the whole chain (bold) and each stage
// (thin, highlightable from the legend), the dynamic low-pass at its max cutoff (dashed), shaded dynamic-LPF and
// dynamic-notch bands, and optionally the phase as a lighter line on its own scale. role="img" with a text summary.
import { useState } from 'react'
import { cls } from '../components/ui'
import { responseData, type FilterView } from './filterModel'
import { useWidth } from './RateGraph'

const H = 300, L = 46, R = 46, T = 12, B = 30, DB_MIN = -40, DB_MAX = 5
const STAGE_COLORS = ['var(--chart-4)', 'var(--chart-5)', 'var(--chart-6)', 'var(--chart-1)', 'var(--chart-3)', 'var(--chart-2)']
const ticks = (max: number) => { const step = [50, 100, 200, 250, 500, 1000, 2000].find((s) => max / s <= 8) ?? 5000; return Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step) }

/** The -3 dB point of a response (first frequency where it drops to -3 dB), for the summary. */
const cut3 = (pts: { hz: number; db: number }[]) => pts.find((p) => p.db <= -3)?.hz

export function FilterGraph({ view }: { view: FilterView }) {
  const [ref, W] = useWidth<SVGSVGElement>(640)
  const [phase, setPhase] = useState(false)
  // a click pins a stage; hover previews one without touching the pin
  const [pin, setPin] = useState<string | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const hi = hover ?? pin
  const d = responseData(view)
  const x = (hz: number) => L + (hz / d.nyquist) * (W - L - R)
  const y = (db: number) => T + ((DB_MAX - Math.max(DB_MIN, Math.min(DB_MAX, db))) / (DB_MAX - DB_MIN)) * (H - T - B)
  const phMin = Math.min(-90, ...d.total.map((p) => p.phase))
  const yp = (ph: number) => T + (ph / phMin) * (H - T - B)
  const line = (pts: { hz: number; db: number }[]) => pts.map((p) => `${x(p.hz).toFixed(1)},${y(p.db).toFixed(1)}`).join(' ')
  const c3 = cut3(d.total)
  const summary = `${view.label} filter response at ${view.fs} Hz sample rate: ${view.stages.length} stage(s)${view.stages.length ? ` (${view.stages.map((s) => s.label).join(', ')})` : ''}${c3 !== undefined ? `, -3 dB at about ${Math.round(c3)} Hz` : ''}, ${Math.round(d.total[d.total.length - 1].db)} dB at Nyquist ${Math.round(d.nyquist)} Hz.${view.bands.map((b) => ` ${b.label}.`).join('')}`
  return (
    <div className="col" style={{ gap: 'var(--space-2)' }}>
      <svg ref={ref} className="rg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={summary}>
        {view.bands.map((b) => <rect key={b.label} x={x(b.from)} y={T} width={Math.max(1, x(Math.min(b.to, d.nyquist)) - x(b.from))} height={H - T - B} className={cls('fg-band', b.kind)} />)}
        {[0, -10, -20, -30, -40].map((v) => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className={v ? 'rg-grid' : 'rg-zero'} /><text x={L - 6} y={y(v) + 3} textAnchor="end" className="rg-txt">{v}</text></g>)}
        {ticks(d.nyquist).map((hz) => <g key={hz}><line x1={x(hz)} x2={x(hz)} y1={T} y2={H - B} className="rg-grid" /><text x={x(hz)} y={H - B + 14} textAnchor="middle" className="rg-txt">{hz}</text></g>)}
        <text x={W - R} y={H - 4} textAnchor="end" className="rg-txt">Hz</text><text x={4} y={T + 8} className="rg-txt">dB</text>
        {d.stages.map((s, i) => <polyline key={s.id} points={line(s.pts)} className={cls('fg-stage', hi && hi !== s.id && 'dim')} style={{ stroke: STAGE_COLORS[i % STAGE_COLORS.length], strokeWidth: hi === s.id ? 2.5 : 1.25 }} />)}
        {d.totalAlt && <polyline points={line(d.totalAlt)} className="fg-total alt" />}
        <polyline points={line(d.total)} className={cls('fg-total', hi && 'dim')} />
        {phase && <>
          <polyline points={d.total.map((p) => `${x(p.hz).toFixed(1)},${yp(p.phase).toFixed(1)}`).join(' ')} className="fg-phase" />
          {[0, 0.5, 1].map((k) => <text key={k} x={W - R + 6} y={yp(phMin * k) + 3} className="rg-txt">{Math.round(phMin * k)}°</text>)}
        </>}
      </svg>
      <div className="row wrap small" style={{ gap: 'var(--space-2) var(--space-4)' }}>
        <span className="row" style={{ gap: 6 }}><span className="fg-key total" />Whole chain{d.totalAlt ? ' (dynamic LPF at min)' : ''}</span>
        {d.totalAlt && <span className="row" style={{ gap: 6 }}><span className="fg-key alt" />at dynamic max</span>}
        {view.stages.map((s, i) => (
          <button key={s.id} type="button" className={cls('fg-legend', hi === s.id && 'on')} aria-pressed={pin === s.id} onClick={() => setPin(pin === s.id ? null : s.id)} onMouseEnter={() => setHover(s.id)} onMouseLeave={() => setHover(null)}>
            <span className="fg-key" style={{ background: STAGE_COLORS[i % STAGE_COLORS.length] }} />{s.label}
          </button>
        ))}
        {view.bands.map((b) => <span key={b.label} className="row" style={{ gap: 6 }}><span className={cls('fg-key band', b.kind)} />{b.label}</span>)}
        <label className="row" style={{ gap: 6, marginLeft: 'auto' }}><input type="checkbox" checked={phase} onChange={(e) => setPhase(e.target.checked)} />Show phase</label>
      </div>
      {!view.stages.length && <div className="small dim">No filter is active in this chain (every cutoff is 0 / off): the response is flat.</div>}
    </div>
  )
}
