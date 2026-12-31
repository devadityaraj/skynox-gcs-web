import React, { isValidElement, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { X, AlertTriangle, XCircle, TrendingUp, TrendingDown } from 'lucide-react'
import { bus } from '../state/commands'
import { toast } from '../state/app'
import { useSettings } from '../state/settings'
import { useSpringApply, animConfig } from '../anim/engine'
import { useV } from '../hooks/useVehicle'
import { useDialog } from './dialogStack'

export function cls(...c: (string | false | null | undefined)[]) { return c.filter(Boolean).join(' ') }

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'danger' | 'ghost'; size?: 'xs' | 'sm' | 'lg'; icon?: ReactNode; active?: boolean; busy?: boolean; tip?: string; tipPos?: string; iconOnly?: boolean }
export function Button({ variant, size, icon, active, busy, tip, tipPos, iconOnly, className, children, ...rest }: BtnProps) {
  // an icon-only button (no children, or a lone lucide icon: a forwardRef object type) is named by its tooltip for
  // screen readers; an explicit aria-label still wins
  const textless = children === undefined || children === null || children === false || (isValidElement(children) && typeof children.type === 'object')
  return (
    <button aria-label={textless && tip ? tip.split('\n')[0] : undefined} {...rest} data-tip={tip} data-tip-pos={tipPos} className={cls('btn', variant, size, active && 'active', busy && 'busy', iconOnly && 'icon', className)}>
      {icon}{children}
    </button>
  )
}

/** Keyboard access for a clickable row or line (give it tabIndex={0}): Enter / Space on the focused element itself runs
 *  its onClick. Keys typed in controls inside it are left alone. */
export const clickOnKey = (e: React.KeyboardEvent<HTMLElement>) => {
  if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return
  e.preventDefault(); e.currentTarget.click()
}

/** Button wired to a Command Bus command. Disabled with an explanatory tooltip when unavailable. */
export function CmdButton({ cmd, args, confirmed, label, icon, variant, size, className, onDone, tip, children, quiet }: { cmd: string; args?: any | (() => any | Promise<any>); confirmed?: boolean; label?: ReactNode; icon?: ReactNode; variant?: BtnProps['variant']; size?: BtnProps['size']; className?: string; onDone?: (r: any) => void; tip?: string; children?: ReactNode; quiet?: boolean }) {
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle')
  const avail = useV(() => bus.availability(cmd), { hz: 4 }) ?? bus.availability(cmd)
  const def = bus.get(cmd)
  const disabled = avail !== true || state === 'busy'
  const run = async () => {
    setState('busy')
    try {
      const a = typeof args === 'function' ? await args() : args
      if (a === null) { setState('idle'); return }
      const r = await bus.run(cmd, a ?? {}, { confirmed })
      setState('done')
      onDone?.(r)
      if (!quiet) toast('ok', def?.title ?? cmd, typeof r === 'string' ? r : undefined, 2500)
      setTimeout(() => setState('idle'), 1200)
    } catch (e) {
      setState('idle')
      const msg = (e as Error).message
      if (!/cancelled by user/.test(msg)) toast('crit', def?.title ?? cmd, msg)
    }
  }
  return (
    <button className={cls('btn', variant, size, state === 'busy' && 'busy', state === 'done' && 'done', className)} disabled={disabled} onClick={run}
      data-tip={avail !== true ? avail : tip ?? def?.description}>
      {icon}<span className="btn-label">{label ?? children ?? def?.title}</span>
    </button>
  )
}

/** Hold-to-confirm button for destructive actions (spec: Emergency Stop, safety interlocks). */
export function HoldButton({ onConfirm, children, ms, className, disabled, tip, icon }: { onConfirm: () => void; children: ReactNode; ms?: number; className?: string; disabled?: boolean; tip?: string; icon?: ReactNode }) {
  const hold = ms ?? useSettings.getState().safety.holdMs
  const fill = useRef<HTMLDivElement>(null)
  const timer = useRef<number | null>(null)
  const start = useRef(0)
  const begin = () => {
    if (disabled) return
    start.current = performance.now()
    const tick = () => {
      const p = Math.min(1, (performance.now() - start.current) / hold)
      if (fill.current) fill.current.style.transform = `scaleX(${p})`
      if (p >= 1) { end(); onConfirm(); return }
      timer.current = requestAnimationFrame(tick)
    }
    timer.current = requestAnimationFrame(tick)
  }
  const end = () => {
    if (timer.current) cancelAnimationFrame(timer.current)
    timer.current = null
    if (fill.current) fill.current.style.transform = 'scaleX(0)'
  }
  return (
    <button className={cls('btn hold', className)} disabled={disabled} onPointerDown={begin} onPointerUp={end} onPointerLeave={end} data-tip={tip ?? `Hold ${(hold / 1000).toFixed(1)} s to confirm`}
      onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && !timer.current) begin() }} onKeyUp={end}>
      <div className="fill" ref={fill} />{icon}{children}
    </button>
  )
}

export function Toggle({ on, onChange, label, disabled, ariaLabel }: { on: boolean; onChange: (v: boolean) => void; label?: ReactNode; disabled?: boolean; ariaLabel?: string }) {
  return (
    <label className="row" style={{ cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.5 : 1 }} onClick={() => !disabled && onChange(!on)}>
      <div className={cls('toggle', on && 'on')} role="switch" aria-checked={on} aria-label={ariaLabel ?? (typeof label === 'string' ? label : undefined)} tabIndex={0} onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); onChange(!on) } }} />
      {label && <span>{label}</span>}
    </label>
  )
}

export function Field({ label, children, hint, error }: { label: ReactNode; children: ReactNode; hint?: ReactNode; error?: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}{error ? <small className="field-error">{error}</small> : hint && <small className="dim">{hint}</small>}</label>
}

export function NumberInput({ value, onChange, min, max, step, className, unit, disabled, onCommit, ariaLabel }: { value: number; onChange?: (v: number) => void; onCommit?: (v: number) => void; min?: number; max?: number; step?: number; className?: string; unit?: string; disabled?: boolean; ariaLabel?: string }) {
  const [txt, setTxt] = useState(String(value ?? ''))
  useEffect(() => { setTxt(Number.isFinite(value) ? String(+Number(value).toPrecision(8)) : '') }, [value])
  const n = Number(txt)
  const invalid = txt !== '' && (!Number.isFinite(n) || (min !== undefined && n < min) || (max !== undefined && n > max))
  const commit = () => { if (!invalid && txt !== '') { onChange?.(n); onCommit?.(n) } }
  return (
    <div className="row" style={{ gap: 4 }} data-tip={invalid ? `Allowed: ${min ?? '−∞'} … ${max ?? '∞'}` : undefined}>
      <input className={cls('input sm mono', invalid && 'invalid', className)} aria-label={ariaLabel} aria-invalid={invalid || undefined} value={txt} disabled={disabled} inputMode="decimal" step={step}
        onChange={(e) => { setTxt(e.target.value); const v = Number(e.target.value); if (e.target.value !== '' && Number.isFinite(v) && onChange && !onCommit) onChange(v) }}
        onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit() }} />
      {unit && <span className="dim small nowrap">{unit}</span>}
    </div>
  )
}

export function Select<T extends string | number>({ value, onChange, options, className, disabled, ariaLabel }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[] | readonly T[]; className?: string; disabled?: boolean; ariaLabel?: string }) {
  const opts = (options as any[]).map((o) => (typeof o === 'object' ? o : { value: o, label: String(o) }))
  return (
    <select className={cls('input sm', className)} value={String(value)} disabled={disabled} aria-label={ariaLabel} onChange={(e) => {
      const o = opts.find((x) => String(x.value) === e.target.value)
      if (o) onChange(o.value)
    }}>
      {opts.map((o) => <option key={String(o.value)} value={String(o.value)}>{o.label}</option>)}
    </select>
  )
}

export function Tabs<T extends string>({ value, onChange, tabs }: { value: T; onChange: (v: T) => void; tabs: { id: T; label: ReactNode }[] }) {
  return <div className="tabs" role="tablist">{tabs.map((t) => <button key={t.id} role="tab" aria-selected={value === t.id} className={value === t.id ? 'on' : ''} onClick={() => onChange(t.id)}>{t.label}</button>)}</div>
}

export function Progress({ value, indet, color }: { value?: number; indet?: boolean; color?: string }) {
  return <div className={cls('progress', indet && 'indet')}><div style={{ width: `${Math.max(0, Math.min(100, value ?? 0))}%`, ...(color ? { background: color } : {}) }} /></div>
}

/** 160 ms ease-out fade for dialogs; instant when motion is off. */
export const fade = () => ({ duration: animConfig().off ? 0 : 0.16, ease: 'easeOut' as const })

/** Dialog rendered in a portal on document.body, so it always covers the whole window (even when opened inside the
 *  Control Center); Esc closes only the topmost dialog (dialogStack). */
export function Modal({ title, onClose, children, footer, width = 720, icon, wide, glass }: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: number | string; icon?: ReactNode; wide?: boolean; glass?: boolean }) {
  useDialog(onClose)
  const titleId = useId()
  return createPortal(
    <motion.div className={cls('backdrop', glass && 'lg-backdrop')} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={fade()} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <motion.div className={cls('modal', glass && 'lg-glass')} role="dialog" aria-modal="true" aria-labelledby={titleId} style={{ width: wide ? 'min(1500px, 96vw)' : width, maxWidth: '96vw' }}
        initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={fade()}>
        <div className="modal-head">{icon}<h2 className="grow" id={titleId}>{title}</h2><Button variant="ghost" size="sm" iconOnly onClick={onClose} aria-label="Close"><X size={16} /></Button></div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </motion.div>
    </motion.div>,
    document.body,
  )
}

export { AnimatePresence, motion }

/** Odometer-style rolling number with trend arrow and threshold pulse (spec 19.2). */
export function RollingNumber({ value, decimals = 1, className, trend, thresholds }: { value: number | undefined; decimals?: number; className?: string; trend?: boolean; thresholds?: { warn?: number; crit?: number; below?: boolean } }) {
  const ref = useRef<HTMLSpanElement>(null)
  const prev = useRef<number | undefined>(undefined)
  const trendRef = useRef<HTMLSpanElement>(null)
  const v = value ?? NaN
  useSpringApply(v, (x) => { if (ref.current) ref.current.textContent = Number.isFinite(x) ? x.toFixed(decimals) : '—' })
  useEffect(() => {
    if (trend && trendRef.current && prev.current !== undefined && Number.isFinite(v)) {
      const d = v - prev.current
      trendRef.current.dataset.dir = Math.abs(d) < Math.pow(10, -decimals) ? '' : d > 0 ? 'up' : 'down'
      trendRef.current.style.color = d > 0 ? 'var(--ok)' : 'var(--info)'
    }
    prev.current = v
  }, [v])
  let state = ''
  if (thresholds && Number.isFinite(v)) {
    const below = thresholds.below
    if (thresholds.crit !== undefined && (below ? v <= thresholds.crit : v >= thresholds.crit)) state = 'crit'
    else if (thresholds.warn !== undefined && (below ? v <= thresholds.warn : v >= thresholds.warn)) state = 'warn'
  }
  return <span className={cls('mono', state, state === 'crit' && 'pulse', className)}><span ref={ref}>{Number.isFinite(v) ? v.toFixed(decimals) : '—'}</span>{trend && <span ref={trendRef} className="trend"><TrendingUp size={12} aria-label="rising" /><TrendingDown size={12} aria-label="falling" /></span>}</span>
}

export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="empty">{icon && <span className="empty-icon">{icon}</span>}<div className="bold">{title}</div>{children}{action}</div>
}

/** Loading placeholder bar (spec: skeletons in --panel-sunk for content that is still loading). */
export function Skeleton({ h = 16, w = '100%' }: { h?: number | string; w?: number | string }) {
  return <div className="skeleton" style={{ height: h, width: w }} aria-hidden />
}

/** Failure card: crit left edge, what failed, optional Retry. */
export function ErrorState({ title, children, onRetry }: { title: ReactNode; children?: ReactNode; onRetry?: () => void }) {
  return (
    <div className="card error-state" role="alert">
      <XCircle size={18} className="crit" />
      <div className="col grow" style={{ gap: 4 }}><div className="bold">{title}</div>{children && <div className="small dim">{children}</div>}</div>
      {onRetry && <Button size="sm" onClick={onRetry}>Retry</Button>}
    </div>
  )
}

/** Telemetry tile: technical label above a mono value and unit; warn/crit colour the value and add an icon. */
export function TelemetryTile({ label, value, unit, state }: { label: ReactNode; value: ReactNode; unit?: ReactNode; state?: 'warn' | 'crit' }) {
  return (
    <div className="tile">
      <div className="label">{label}</div>
      <div className={cls('tile-value mono', state)}>{state === 'crit' ? <XCircle size={14} /> : state === 'warn' ? <AlertTriangle size={14} /> : null}{value}{unit && <span className="tile-unit">{unit}</span>}</div>
    </div>
  )
}

export function Kv({ k, v, mono = true }: { k: ReactNode; v: ReactNode; mono?: boolean }) {
  return <div className="row between" style={{ padding: '3px 0', borderBottom: '1px dashed var(--border)' }}><span className="dim">{k}</span><span className={mono ? 'mono' : ''} style={{ textAlign: 'right' }}>{v}</span></div>
}

export function Section({ title, children, right, sub }: { title: ReactNode; children: ReactNode; right?: ReactNode; sub?: ReactNode }) {
  return <div className="card"><div className="section-title">{title}{sub && <span className="sub">{sub}</span>}<div className="grow" />{right}</div>{children}</div>
}

/** Run an async action with toast feedback; returns a [run, busy] pair. */
export function useAsync() {
  const [busy, setBusy] = useState(false)
  const run = async <T,>(fn: () => Promise<T>, ok?: string): Promise<T | undefined> => {
    setBusy(true)
    try { const r = await fn(); if (ok) toast('ok', ok); return r } catch (e) { toast('crit', 'Failed', (e as Error).message); return undefined } finally { setBusy(false) }
  }
  return [run, busy] as const
}
