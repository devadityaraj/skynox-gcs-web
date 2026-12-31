// Keyboard shortcuts for navigation (never flight commands) and the "?" help overlay.
import { useEffect } from 'react'
import { create } from 'zustand'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { Keyboard, X } from 'lucide-react'
import { useApp, type Panel } from '../state/app'
import { bus } from '../state/commands'
import { useSettings } from '../state/settings'
import { usePlan } from '../mission/planStore'
import { keyLabel } from '../ai/pushToTalkKey'
import { useDialog } from './dialogStack'

interface Sc { key: string; label: string; run: () => void }
const open = (p: Panel) => useApp.getState().open(p)
const SHORTCUTS: Sc[] = [
  { key: 'c', label: 'Control Center', run: () => useApp.getState().openCC(useApp.getState().ccTab) },
  { key: 'm', label: 'My Screen dashboard', run: () => open('myScreen') },
  { key: 'p', label: 'Plan a mission', run: () => { usePlan.setState({ editing: true }); useApp.getState().openCC('mission') } },
  { key: 'd', label: 'FC diagnose & fix', run: () => open('diagnostics') },
  { key: 'h', label: 'Health report', run: () => open('identity') },
  { key: 'k', label: 'Preflight checklist', run: () => open('preflight') },
  { key: 'l', label: 'Logs', run: () => open('logs') },
  { key: 'v', label: 'Video', run: () => useApp.getState().toggle('video') },
  { key: 'f', label: 'Follow vehicle on map', run: () => { bus.run('ui.toggleFollow', {}, { actor: 'user' }).catch(() => {}) } },
  { key: 'a', label: 'Skynox AI', run: () => useApp.getState().toggle('ai') },
]
const MOD = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform) ? '⌘' : 'Ctrl'
const typing = (t: EventTarget | null) => { const el = t as HTMLElement | null; return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable) }

const useShortcuts = create<{ show: boolean }>(() => ({ show: false }))
/** Show / hide the shortcuts overlay (the "?" key, or the top-bar menu). */
export const toggleShortcuts = () => useShortcuts.setState({ show: !useShortcuts.getState().show })

export function ShortcutsOverlay() {
  const show = useShortcuts((s) => s.show)
  const setShow = (x: boolean | ((was: boolean) => boolean)) => useShortcuts.setState({ show: typeof x === 'function' ? x(useShortcuts.getState().show) : x })
  const ptt = useSettings((s) => s.ai.pttKey)
  useDialog(() => setShow(false), show)
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || e.repeat || typing(e.target)) return
      if (e.key === '?') { e.preventDefault(); setShow((x) => !x); return }
      // navigation shortcuts only on the flight screen (no panel open), so they never clash with editors
      const anyOpen = Object.values(useApp.getState().panels).some(Boolean)
      if (anyOpen) return
      const sc = SHORTCUTS.find((x) => x.key === e.key.toLowerCase())
      if (sc) { e.preventDefault(); setShow(false); sc.run() }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])
  const rows: [string, string][] = [
    ...SHORTCUTS.map((s) => [s.key.toUpperCase(), s.label] as [string, string]),
    ...(ptt ? [[`Hold ${keyLabel(ptt)}`, 'Talk to Skynox AI (release to send)'] as [string, string]] : []),
    [`${MOD} + K`, 'Command palette — search any action or setting'],
    ['F11', 'Full screen'],
    ['Esc', 'Close dialog / cancel map tool'],
    ['?', 'Show / hide this help'],
  ]
  return createPortal(
    <AnimatePresence>
      {show && (
        <motion.div className="sc-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setShow(false)}>
          <motion.div className="sc-card glass" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Keyboard shortcuts">
            <div className="row" style={{ marginBottom: 10 }}><Keyboard size={18} color="var(--accent)" /><b className="grow" style={{ fontSize: 15 }}>Keyboard shortcuts</b><button className="mc-icon" onClick={() => setShow(false)} aria-label="Close"><X size={14} /></button></div>
            <div className="sc-grid">{rows.map(([k, l]) => <div key={k} className="sc-row"><kbd>{k}</kbd><span>{l}</span></div>)}</div>
            <div className="tiny dim" style={{ marginTop: 10 }}>Letter shortcuts work on the flight screen and are ignored while typing. Flight commands are never bound to single keys.</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}
