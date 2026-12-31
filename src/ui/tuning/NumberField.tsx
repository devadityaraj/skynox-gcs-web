// One numeric gain input for the tuning page. ArrowUp/Down ± step (Shift ×10); mouse wheel only while focused (a
// stray scroll never changes a gain); typing is committed on Enter / blur, clamped with clampStep; text that isn't a
// number shows an inline error. Values read from the board are shown as they are (never snapped). Mono, tabular.
import { useEffect, useId, useRef, useState } from 'react'
import type { FieldMeta } from '../../core/tuning/fields'
import { cls } from '../components/ui'
import { commitField, fieldText, stepValue, wheelValue } from './model'

export function NumberField({ value, meta, onChange, changed, label, disabled }: { value: number | undefined; meta: FieldMeta; onChange: (v: number) => void; changed?: boolean; label: string; disabled?: boolean }) {
  const ref = useRef<HTMLInputElement>(null)
  const [text, setText] = useState(fieldText(value, meta))
  const [err, setErr] = useState('')
  const [editing, setEditing] = useState(false)
  const latest = useRef({ value, onChange, meta })
  latest.current = { value, onChange, meta }
  useEffect(() => { if (!editing) { setText(fieldText(value, meta)); setErr('') } }, [value, editing, meta.div])
  // wheel needs a non-passive native listener to stop the page scrolling, and only acts while the input is focused
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const h = (e: WheelEvent) => {
      const { value: v, meta: m, onChange: set } = latest.current
      const next = wheelValue(v ?? m.min, m, e.deltaY, document.activeElement === el, e.shiftKey)
      if (next === null) return
      e.preventDefault()
      set(next); setText(fieldText(next, m)); setErr('')
    }
    el.addEventListener('wheel', h, { passive: false })
    return () => el.removeEventListener('wheel', h)
  }, [])
  /** false = invalid text: the text and its error stay (still "editing") until corrected or Escape */
  const commit = () => {
    const r = commitField(text, value, meta)
    if ('unchanged' in r) { setErr(''); return true }
    if ('error' in r) { setErr(r.error); return false }
    setErr('')
    if (r.value !== value) onChange(r.value)
    setText(fieldText(r.value, meta))
    return true
  }
  const range = `${fieldText(meta.min, meta)} … ${fieldText(meta.max, meta)}${meta.unit ? ` ${meta.unit}` : ''}`
  const help = `${meta.tip ? meta.tip + ' ' : ''}Range ${range}, step ${fieldText(meta.step, meta)}.`
  const descId = useId()
  return (
    <span className={cls('nf', changed && 'changed')} data-tip={err || `${meta.tip ? meta.tip + '\n' : ''}Range ${range} · step ${fieldText(meta.step, meta)}\n↑/↓ step · Shift ×10 · wheel while focused`}>
      {/* the tooltip is not read by screen readers: the same help as a hidden description */}
      <span id={descId} hidden>{help}</span>
      <input ref={ref} type="text" inputMode="decimal" spellCheck={false} className={cls('input sm mono nf-input', err && 'invalid')} aria-label={label} aria-describedby={descId} aria-invalid={!!err} disabled={disabled} value={text}
        onChange={(e) => { setText(e.target.value); setEditing(true) }}
        onFocus={() => setEditing(true)}
        onBlur={() => { if (commit()) setEditing(false) }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const v = stepValue(value ?? meta.min, meta, e.key === 'ArrowUp' ? 1 : -1, e.shiftKey); onChange(v); setText(fieldText(v, meta)); setErr('') }
          else if (e.key === 'Enter') commit()
          // Escape restores the value and must not close the Control Center underneath (dialog stack ignores handled keys)
          else if (e.key === 'Escape') { e.preventDefault(); setText(fieldText(value, meta)); setErr(''); setEditing(false) }
        }} />
      {err && <small className="field-error nf-error" role="alert">{err}</small>}
    </span>
  )
}
