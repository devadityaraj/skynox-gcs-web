// Message console: vehicle STATUSTEXT + GCS events with filters, search, repeat counters,
// plain-language hints for pre-arm failures and a direct "Fix" into FC diagnostics.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, Trash2, Copy, ArrowDown, Wrench, X } from 'lucide-react'
import { useConsole, type ConsoleLine } from '../state/console'
import { useApp, toast } from '../state/app'
import { PREARM_HELP } from '../ai/intents'
import { clickOnKey, cls } from '../components/ui'

type Tab = 'all' | 'warn' | 'err' | 'fc' | 'gcs'
const TABS: { id: Tab; label: string; test: (l: ConsoleLine) => boolean }[] = [
  { id: 'all', label: 'All', test: () => true },
  { id: 'warn', label: 'Warnings', test: (l) => l.sev <= 4 },
  { id: 'err', label: 'Errors', test: (l) => l.sev <= 3 },
  { id: 'fc', label: 'Vehicle', test: (l) => l.src !== 'GCS' && l.src !== 'CMD' && l.src !== 'AI' },
  { id: 'gcs', label: 'GCS', test: (l) => l.src === 'GCS' || l.src === 'CMD' || l.src === 'AI' },
]
const SRC_CLASS: Record<string, string> = { FC: 'src-fc', GCS: 'src-gcs', CMD: 'src-cmd', AI: 'src-ai' }
const hhmmss = (t: number) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}` }
const hintFor = (text: string) => (/^(PreArm|Arm|Preflight)/i.test(text) || /ENOSPC|log directory|unhealthy|not calibrated/i.test(text) ? PREARM_HELP.find(([re]) => re.test(text))?.[1] : undefined)

export default function MessageConsole() {
  const lines = useConsole((s) => s.lines)
  const [tab, setTab] = useState<Tab>('all')
  const [q, setQ] = useState('')
  const [searching, setSearching] = useState(false)
  const [open, setOpen] = useState<number | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const [stick, setStick] = useState(true)
  const [unseen, setUnseen] = useState(0)
  const shown = useMemo(() => {
    const t = TABS.find((x) => x.id === tab)!.test
    const f = q.trim().toLowerCase()
    return lines.filter((l) => t(l) && (!f || l.text.toLowerCase().includes(f) || l.src.toLowerCase() === f)).slice(-400)
  }, [lines, tab, q])
  const counts = useMemo(() => ({ warn: lines.filter((l) => l.sev === 4).length, err: lines.filter((l) => l.sev <= 3).length }), [lines])
  const last = shown[shown.length - 1]
  useEffect(() => {
    if (stick && ref.current) ref.current.scrollTop = ref.current.scrollHeight
    else if (!stick) setUnseen((n) => n + 1)
  }, [last?.id, last?.count, shown.length])
  useEffect(() => { if (stick) setUnseen(0) }, [stick])
  const toBottom = () => { if (ref.current) ref.current.scrollTop = ref.current.scrollHeight; setStick(true) }
  const copy = () => navigator.clipboard.writeText(shown.map((l) => `${hhmmss(l.time)} ${l.src} ${l.text}${l.count ? ` (×${l.count})` : ''}`).join('\n')).then(() => toast('ok', 'Messages copied', `${shown.length} lines`, 2000))
  return (
    <div className="mc">
      <div className="mc-head">
        <span className="panel-title">Messages</span>
        <div className="tabs mc-tabs" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} className={cls(tab === t.id && 'on')} onClick={() => setTab(t.id)}>
              {t.label}{t.id === 'warn' && counts.warn > 0 && <i className="mc-n warn">{counts.warn}</i>}{t.id === 'err' && counts.err > 0 && <i className="mc-n crit">{counts.err}</i>}
            </button>
          ))}
        </div>
        <div className="grow" />
        {searching ? (
          <div className="mc-search"><Search size={12} /><input autoFocus placeholder="Filter messages…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { setQ(''); setSearching(false) } }} />
            <button className="mc-icon" onClick={() => { setQ(''); setSearching(false) }} aria-label="Close search"><X size={12} /></button></div>
        ) : <button className="mc-icon" onClick={() => setSearching(true)} data-tip="Search" aria-label="Search messages"><Search size={13} /></button>}
        <button className="mc-icon" onClick={copy} data-tip="Copy visible messages" aria-label="Copy messages"><Copy size={13} /></button>
        <button className="mc-icon" onClick={() => useConsole.getState().clear()} data-tip="Clear" aria-label="Clear messages"><Trash2 size={13} /></button>
      </div>
      <div className="console mc-body" ref={ref} onScroll={(e) => { const el = e.currentTarget; setStick(el.scrollHeight - el.scrollTop - el.clientHeight < 30) }}>
        {!shown.length && <div className="faint mc-empty">{lines.length ? 'No messages match this filter.' : 'No messages yet — vehicle messages and GCS events appear here.'}</div>}
        {shown.map((l) => {
          const hint = hintFor(l.text)
          return (
            <div key={l.id} className={cls('mc-line', `sev-row-${Math.min(l.sev, 6)}`, hint && 'has-hint', open === l.id && 'open')} onClick={() => hint && setOpen(open === l.id ? null : l.id)} {...(hint ? { role: 'button', tabIndex: 0, 'aria-expanded': open === l.id, onKeyDown: clickOnKey } : {})}>
              <span className="t">{hhmmss(l.time)}</span>
              <span className={cls('mc-src', SRC_CLASS[l.src] ?? 'src-fc')}>{l.src}</span>
              <span className={cls('mc-text', `sev-${l.sev}`)}>{l.text}{l.count ? <i className="mc-count">×{l.count}</i> : null}</span>
              {hint && <button className="mc-fix" onClick={(e) => { e.stopPropagation(); useApp.getState().open('diagnostics') }} data-tip="Open FC diagnostics & fix"><Wrench size={11} />Fix</button>}
              {hint && open === l.id && <div className="mc-hint">{hint}</div>}
            </div>
          )
        })}
      </div>
      {!stick && unseen > 0 && <button className="mc-new" onClick={toBottom}><ArrowDown size={12} />New messages</button>}
    </div>
  )
}
