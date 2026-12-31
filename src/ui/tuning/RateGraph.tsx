// Rate curves: deg/s against stick −100…100 %, one line per axis in its axis colour, optional dots at the live (or
// chosen) stick position. Light SVG; tabular axis labels; role="img" with a text summary.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { axisVar } from '../theme/themes'
import type { rateCurves } from './rateModel'

/** The element's rendered width in px, so a graph's viewBox matches it 1:1 (fills the card, text never stretches). */
export function useWidth<T extends Element>(fallback: number) {
  const ref = useRef<T>(null)
  const [w, setW] = useState(fallback)
  useEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => { const v = Math.round(e.contentRect.width); if (v > 0) setW(v) })
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}

type Curves = ReturnType<typeof rateCurves>
const H = 300, L = 52, R = 12, T = 22, B = 30
/** Round up to a readable axis limit (100, 200, 500, 1000…). */
const nice = (v: number) => { const p = 10 ** Math.floor(Math.log10(Math.max(1, v))); return [1, 2, 2.5, 5, 10].map((k) => k * p).find((k) => k >= v)! }

export interface RateScale { x: (stick: number) => number; y: (dps: number) => number }

export function RateGraph({ curves, children }: { curves: Curves; children?: (s: RateScale) => ReactNode }) {
  const [ref, W] = useWidth<SVGSVGElement>(600)
  const top = nice(Math.max(100, ...curves.map((c) => Math.abs(c.max))))
  const s: RateScale = { x: (v) => L + ((v + 1) / 2) * (W - L - R), y: (v) => T + ((top - v) / (2 * top)) * (H - T - B) }
  const summary = curves.length ? `Rate curves. ${curves.map((c) => `Max rate ${c.label.toLowerCase()} ${c.max} deg/s`).join(', ')}.` : 'No rate curve: rate parameters not reported.'
  return (
    <svg ref={ref} className="rg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={summary}>
      {[-1, -0.5, 0, 0.5, 1].map((v) => <g key={`y${v}`}><line x1={L} x2={W - R} y1={s.y(v * top)} y2={s.y(v * top)} className={v ? 'rg-grid' : 'rg-zero'} /><text x={L - 6} y={s.y(v * top) + 3} textAnchor="end" className="rg-txt">{Math.round(v * top)}</text></g>)}
      {[-1, -0.5, 0, 0.5, 1].map((v) => <g key={`x${v}`}><line x1={s.x(v)} x2={s.x(v)} y1={T} y2={H - B} className={v ? 'rg-grid' : 'rg-zero'} /><text x={s.x(v)} y={H - B + 14} textAnchor="middle" className="rg-txt">{v * 100}%</text></g>)}
      <text x={W - R} y={H - 4} textAnchor="end" className="rg-txt">stick</text><text x={L} y={11} className="rg-txt">deg/s</text>
      {curves.map((c) => <polyline key={c.id} points={c.points.map((p) => `${s.x(p.x).toFixed(1)},${s.y(p.y).toFixed(1)}`).join(' ')} className="rg-line" style={{ stroke: axisVar(c.axis) }} />)}
      {children?.(s)}
    </svg>
  )
}
