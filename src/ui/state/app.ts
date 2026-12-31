import { create } from 'zustand'
import { Gcs } from '../../core/Gcs'
import { makeTransport } from '../platform/transports'
import type { Vehicle } from '../../core/vehicle/Vehicle'
import type { Connection, LinkState } from '../../core/link/Connection'
import type { Risk } from '../../core/commandBus'

export const gcs = new Gcs(makeTransport)

export type Panel = 'controlCenter' | 'firmware' | 'video' | 'myScreen' | 'myScreenEdit' | 'logs' | 'ai' | 'palette' | 'connect' | 'settings' | 'preflight' | 'identity' | 'fleet' | 'replay' | 'training' | 'fpv' | 'about' | 'diagnostics'

export interface ToastAction { label: string; cmd: string; args?: Record<string, unknown> }
export interface Toast { id: number; kind: 'ok' | 'warn' | 'crit' | 'info'; title: string; body?: string; time: number; ttl: number; action?: ToastAction; key?: string }
export interface ConfirmState { title: string; message: string; risk: Risk; actor: string; typed?: string; resolve: (ok: boolean) => void; danger?: boolean; confirmLabel?: string }
export interface PromptState { title: string; message?: string; fields: { key: string; label: string; type?: 'number' | 'text' | 'select'; value?: any; options?: { value: any; label: string }[]; unit?: string }[]; resolve: (v: Record<string, any> | null) => void }

interface AppStore {
  vehicles: Vehicle[]
  activeId: number | null
  links: { id: string; label: string; state: LinkState }[]
  panels: Partial<Record<Panel, boolean>>
  ccTab: string
  ccHighlight: string | null
  toasts: Toast[]
  confirm: ConfirmState | null
  prompt: PromptState | null
  mapAction: { kind: 'measure' | 'draw-fence' | 'draw-survey' | 'draw-offline' | 'pick-point' | null; cb?: (v: any) => void; hint?: string }
  replayActive: boolean
  open: (p: Panel, on?: boolean) => void
  toggle: (p: Panel) => void
  openCC: (tab: string, highlight?: string) => void
  /** `key` names a condition (e.g. `link-lost:1`): a new toast with that key replaces the old one, and `dismissKey` clears it once the condition ends */
  toast: (kind: Toast['kind'], title: string, body?: string, ttl?: number, action?: ToastAction, key?: string) => void
  dismiss: (id: number) => void
  dismissKey: (key: string) => void
}

let toastId = 1
export const useApp = create<AppStore>((set, get) => ({
  vehicles: [],
  activeId: null,
  links: [],
  panels: {},
  ccTab: 'setup',
  ccHighlight: null,
  toasts: [],
  confirm: null,
  prompt: null,
  mapAction: { kind: null },
  replayActive: false,
  open: (p, on = true) => set({ panels: { ...get().panels, [p]: on } }),
  toggle: (p) => set({ panels: { ...get().panels, [p]: !get().panels[p] } }),
  openCC: (tab, highlight) => set({ panels: { ...get().panels, controlCenter: true }, ccTab: tab, ccHighlight: highlight ?? null }),
  // auto-dismiss after 5 s (or ttl); crit stays until the operator dismisses it
  toast: (kind, title, body, ttl = 5000, action, key) => {
    const t: Toast = { id: toastId++, kind, title, body, time: Date.now(), ttl, action, key }
    // an identical notification (or one with the same key) already on screen is replaced (moved to the end) instead of
    // stacking; at most 3 kept, dropping the oldest non-crit first: crit is never evicted (the view collapses older crit, see visibleToasts)
    const next = [...get().toasts.filter((x) => (x.title !== title || x.body !== body) && (!key || x.key !== key)), t]
    while (next.length > 3) { const i = next.findIndex((x) => x.kind !== 'crit' && x !== t); if (i < 0) break; next.splice(i, 1) }
    set({ toasts: next })
    if (kind !== 'crit') setTimeout(() => get().dismiss(t.id), ttl)
  },
  dismiss: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
  dismissKey: (key) => set({ toasts: get().toasts.filter((t) => t.key !== key) }),
}))

export const toast = (...a: Parameters<AppStore['toast']>) => useApp.getState().toast(...a)

/** Toasts to draw: only the newest 3 crit unless `all`; `hidden` = the older crit folded into a "+N more critical" row. */
export function visibleToasts(list: Toast[], all = false) {
  const hidden = all ? [] : list.filter((t) => t.kind === 'crit').slice(0, -3)
  return { shown: list.filter((t) => !hidden.includes(t)), hidden }
}

export function confirmDialog(o: Omit<ConfirmState, 'resolve'>): Promise<boolean> {
  return new Promise((resolve) => useApp.setState({ confirm: { ...o, resolve } }))
}
export function promptDialog(o: Omit<PromptState, 'resolve'>): Promise<Record<string, any> | null> {
  return new Promise((resolve) => useApp.setState({ prompt: { ...o, resolve } }))
}

// keep the store in sync with the core
const syncLinks = (links: Connection[]) => useApp.setState({ links: links.map((l) => ({ id: l.id, label: l.label, state: l.state })) })
gcs.on('links', syncLinks)
gcs.on('linkState', () => syncLinks(gcs.links))
gcs.on('vehicles', (vs) => useApp.setState({ vehicles: vs }))
gcs.on('active', (v) => useApp.setState({ activeId: v?.sysid ?? null }))

export const activeVehicle = () => gcs.active
