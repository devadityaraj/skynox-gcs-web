import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'framer-motion'
import { Search, Command, SlidersHorizontal, LayoutGrid, Sparkles, CornerDownLeft } from 'lucide-react'
import { bus } from '../state/commands'
import { CC_TABS as CC_TAB_TITLES } from '../flight/nav'
import { useApp, toast, promptDialog, gcs, type Panel } from '../state/app'
import { cls, fade } from './ui'
import { useDialog } from './dialogStack'
import type { CommandDef } from '../../core/commandBus'

interface Item { kind: 'command' | 'tab' | 'panel' | 'param' | 'ask'; id: string; title: string; sub: string; disabled?: string; run: () => void }

const PANEL_NAMES: [Panel, string][] = [['controlCenter', 'Control Center'], ['myScreen', 'My Screen'], ['firmware', 'Firmware'], ['video', 'Video'], ['logs', 'Logs & Data Download'], ['ai', 'Skynox AI'], ['settings', 'Settings'], ['preflight', 'Preflight check'], ['identity', 'FC Identity & Health'], ['fleet', 'Fleet dashboard'], ['replay', 'Flight replay'], ['training', 'Training mode'], ['fpv', 'FPV configurator'], ['connect', 'Connect'], ['about', 'About Skynox GCS']]

async function runWithArgs(d: CommandDef) {
  const args = Object.entries(d.args ?? {})
  let a: Record<string, any> = {}
  if (args.some(([, s]) => s.required) || args.length) {
    const r = await promptDialog({
      title: d.title, message: d.description,
      fields: args.map(([k, s]) => ({ key: k, label: s.description || k, type: s.enum ? 'select' : s.type === 'number' ? 'number' : 'text', value: s.default ?? (s.enum ? s.enum[0] : ''), options: s.enum?.map((e: any) => ({ value: e, label: String(e) })) })),
    })
    if (!r) return
    a = Object.fromEntries(Object.entries(r).filter(([, x]) => x !== '' && x !== undefined))
    for (const [k, s] of args) if (s.type === 'boolean' && typeof a[k] === 'string') a[k] = /^(1|true|on|yes)$/i.test(a[k])
    for (const [k, s] of args) if ((s.type === 'object' || s.type === 'array') && typeof a[k] === 'string') { try { a[k] = JSON.parse(a[k]) } catch { /* keep string */ } }
  }
  try { const r = await bus.run(d.id, a); toast('ok', d.title, typeof r === 'string' ? r : r && typeof r === 'object' ? JSON.stringify(r).slice(0, 300) : undefined) } catch (e) { if (!/cancelled/.test((e as Error).message)) toast('crit', d.title, (e as Error).message) }
}

export default function CommandPalette() {
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(0)
  const close = () => useApp.getState().open('palette', false)
  const list = useRef<HTMLDivElement>(null)
  useDialog(close)
  const items = useMemo<Item[]>(() => {
    const s = q.trim().toLowerCase()
    const out: Item[] = []
    const match = (...t: (string | undefined)[]) => !s || t.some((x) => x?.toLowerCase().includes(s))
    for (const d of bus.list()) {
      if (!match(d.title, d.description, d.id, ...(d.keywords ?? []))) continue
      const av = bus.availability(d.id)
      out.push({ kind: 'command', id: d.id, title: d.title, sub: d.description, disabled: av === true ? undefined : av, run: () => { close(); runWithArgs(d) } })
    }
    // the Control Center's own tab titles (flight/nav.ts mirrors its registry; tests/ui-nav.test.ts keeps them in step)
    for (const t of CC_TAB_TITLES) if (match(t.title, t.id, 'control center')) out.push({ kind: 'tab', id: t.id, title: `Control Center → ${t.title}`, sub: 'Open tab', run: () => { close(); useApp.getState().openCC(t.id) } })
    for (const [p, name] of PANEL_NAMES) if (match(name, p)) out.push({ kind: 'panel', id: p, title: name, sub: 'Open', run: () => { close(); useApp.getState().open(p) } })
    if (s.length >= 3 && gcs.active) for (const p of gcs.active.params.list) { if (p.name.toLowerCase().includes(s)) out.push({ kind: 'param', id: p.name, title: p.name, sub: `= ${p.value}`, run: () => { close(); useApp.getState().openCC('parameters', p.name) } }); if (out.length > 120) break }
    if (s.length > 3) out.push({ kind: 'ask', id: 'ask', title: `Ask Skynox AI: "${q}"`, sub: 'Natural language', run: () => { close(); useApp.getState().open('ai'); import('../ai/assistant').then((a) => a.ask(q)) } })
    const rank = (i: Item) => (i.title.toLowerCase().startsWith(s) ? 0 : 1) + (i.disabled ? 2 : 0) + (i.kind === 'param' ? 1 : 0)
    return s ? out.sort((a, b) => rank(a) - rank(b)).slice(0, 80) : out.slice(0, 80)
  }, [q])
  useEffect(() => setSel(0), [q])
  useEffect(() => { (list.current?.children[sel] as HTMLElement | undefined)?.scrollIntoView({ block: 'nearest' }) }, [sel])
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel(Math.min(items.length - 1, sel + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel(Math.max(0, sel - 1)) }
    else if (e.key === 'Enter') { const it = items[sel]; if (it && !it.disabled) it.run() }
  }
  const ICON = { command: Command, tab: SlidersHorizontal, panel: LayoutGrid, param: SlidersHorizontal, ask: Sparkles }
  return createPortal(
    <motion.div className="backdrop" style={{ alignItems: 'flex-start', paddingTop: '12vh' }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={fade()} onMouseDown={(e) => { if (e.target === e.currentTarget) close() }}>
      <motion.div className="modal" role="dialog" aria-modal="true" aria-label="Command palette" style={{ width: 'min(680px, 94vw)', maxHeight: '70vh' }} initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} transition={fade()}>
        <div className="cc-search" style={{ margin: 12, maxWidth: 'none' }}><Search size={16} className="dim" /><input autoFocus placeholder="Type a command, setting, parameter or question…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={key} /><span className="badge tiny">Ctrl K</span></div>
        <div ref={list} style={{ overflowY: 'auto', padding: '0 8px 8px' }}>
          {items.map((it, i) => { const I = ICON[it.kind]; return (
            <button key={`${it.kind}:${it.id}`} className={cls('cc-nav-item', i === sel && 'on')} style={{ width: '100%', opacity: it.disabled ? 0.5 : 1 }} onMouseEnter={() => setSel(i)} onClick={() => !it.disabled && it.run()} data-tip={it.disabled}>
              <I size={15} /><div className="col grow" style={{ gap: 0, minWidth: 0 }}><span className="small">{it.title}</span><span className="tiny dim ellipsis">{it.disabled ?? it.sub}</span></div>{i === sel && !it.disabled && <CornerDownLeft size={13} className="dim" />}
            </button>
          ) })}
          {!items.length && <div className="dim small" style={{ padding: 16 }}>No matches.</div>}
        </div>
      </motion.div>
    </motion.div>,
    document.body,
  )
}
