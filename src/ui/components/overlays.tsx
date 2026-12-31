import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { CheckCircle2, AlertTriangle, XCircle, Info, ShieldAlert, Bot, X } from 'lucide-react'
import { useApp, visibleToasts } from '../state/app'
import { bus } from '../state/commands'
import { Button, Modal, NumberInput, Select } from './ui'

export function Toasts() {
  const toasts = useApp((s) => s.toasts)
  const dismiss = useApp((s) => s.dismiss)
  const [all, setAll] = useState(false)
  const icon = { ok: <CheckCircle2 size={18} color="var(--ok)" />, warn: <AlertTriangle size={18} color="var(--warn)" />, crit: <XCircle size={18} color="var(--crit)" />, info: <Info size={18} color="var(--info)" /> }
  const { shown, hidden } = visibleToasts(toasts, all)
  const older = visibleToasts(toasts).hidden // crit beyond the newest 3, whether expanded or not
  useEffect(() => { if (!older.length) setAll(false) }, [older.length])
  // portalled like Modal so toasts stay above open dialogs
  return createPortal(
    <div className="toasts" aria-live="polite">
      {older.length > 0 && (
        <div className="toast-more glass">
          <XCircle size={15} color="var(--crit)" />
          <button className="btn xs ghost grow" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `+${hidden.length} more critical`}</button>
          <button className="btn xs ghost" onClick={() => { older.forEach((t) => dismiss(t.id)); setAll(false) }}>Dismiss older</button>
        </div>
      )}
      <AnimatePresence initial={false}>
        {shown.map((t) => (
          <motion.div key={t.id} layout className={`toast glass ${t.kind}`} initial={{ x: 24, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 24, opacity: 0, height: 0, marginTop: -8 }} onClick={() => dismiss(t.id)}>
            {icon[t.kind]}
            <div className="grow"><div className="ttl">{t.title}</div>{t.body && <div className="body" title={t.body}>{t.body}</div>}
              {t.action && <button className="btn sm primary toast-act" onClick={(e) => { e.stopPropagation(); dismiss(t.id); bus.run(t.action!.cmd, t.action!.args ?? {}, { actor: 'user' }).catch((err) => useApp.getState().toast('crit', t.action!.label, (err as Error).message)) }}>{t.action.label}</button>}</div>
            <button className="toast-x" aria-label="Dismiss notification" title="Dismiss" onClick={(e) => { e.stopPropagation(); dismiss(t.id) }}><X size={15} /></button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>,
    document.body,
  )
}

export function ConfirmDialog() {
  const c = useApp((s) => s.confirm)
  const [typed, setTyped] = useState('')
  useEffect(() => setTyped(''), [c])
  if (!c) return null
  const close = (ok: boolean) => { c.resolve(ok); useApp.setState({ confirm: null }) }
  const needsTyped = !!c.typed
  return (
    <AnimatePresence>
      <Modal title={c.title} onClose={() => close(false)} width={500} icon={c.actor === 'ai' ? <Bot size={20} color="var(--accent)" /> : c.risk === 'critical' ? <ShieldAlert size={20} color="var(--crit)" /> : <AlertTriangle size={20} color="var(--warn)" />}
        footer={<><Button onClick={() => close(false)} autoFocus>Cancel</Button><Button variant={c.risk === 'critical' || c.danger ? 'danger' : 'primary'} className={c.risk === 'critical' || c.danger ? 'solid' : undefined} disabled={needsTyped && typed !== c.typed} onClick={() => close(true)}>{c.confirmLabel ?? 'Confirm'}</Button></>}>
        <div className="col">
          {c.actor === 'ai' && <div className="badge info" style={{ width: 'fit-content' }}><Bot size={12} />Requested by Skynox AI</div>}
          <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{c.message}</div>
          {needsTyped && <><div className="small dim">Type <b className="mono">{c.typed}</b> to confirm.</div><input className="input mono" value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus /></>}
        </div>
      </Modal>
    </AnimatePresence>
  )
}

export function PromptDialog() {
  const p = useApp((s) => s.prompt)
  const [vals, setVals] = useState<Record<string, any>>({})
  useEffect(() => { if (p) setVals(Object.fromEntries(p.fields.map((f) => [f.key, f.value]))) }, [p])
  if (!p) return null
  const close = (ok: boolean) => { p.resolve(ok ? vals : null); useApp.setState({ prompt: null }) }
  return (
    <Modal title={p.title} onClose={() => close(false)} width={420} footer={<><Button onClick={() => close(false)}>Cancel</Button><Button variant="primary" onClick={() => close(true)}>OK</Button></>}>
      <form className="col" onSubmit={(e) => { e.preventDefault(); close(true) }}>
        {p.message && <div className="dim small">{p.message}</div>}
        {p.fields.map((f) => (
          <label key={f.key} className="field"><span>{f.label}</span>
            {f.type === 'select' ? <Select value={vals[f.key]} onChange={(v) => setVals({ ...vals, [f.key]: v })} options={f.options ?? []} />
              : f.type === 'text' ? <input className="input sm" value={vals[f.key] ?? ''} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })} autoFocus />
                : <NumberInput value={vals[f.key]} unit={f.unit} onChange={(v) => setVals({ ...vals, [f.key]: v })} />}
          </label>
        ))}
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}
