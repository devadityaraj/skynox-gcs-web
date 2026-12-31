// My Screen layouts: multiple screens of freely placed, resizable widgets, persisted in SQLite.
import { create } from 'zustand'
import { db, saveAs, openFile } from '../platform/bridge'
import { CATALOG_MAP, WIDGET_PRESETS } from './catalog'
import { bus } from '../state/commands'
import { useApp } from '../state/app'
import { CommandError } from '../../core/commandBus'
import type { AnimPreset } from '../state/settings'

export interface WidgetCfg {
  title?: string
  units?: 'auto' | 'metric' | 'imperial' | 'nautical' | 'aviation'
  decimals?: number
  min?: number
  max?: number
  warn?: number
  crit?: number
  below?: boolean
  signal?: string
  message?: string
  field?: string
  param?: string
  expr?: string
  signals?: string[]
  vehicle?: number
  refreshHz?: number
  fontScale?: number
  display?: 'auto' | 'number' | 'dial' | 'bar' | 'sparkline'
  color?: string
  animStyle?: string
  smoothing?: number
  staleSec?: number
  extra?: Record<string, any>
}
export interface WidgetInst { id: string; type: string; x: number; y: number; w: number; h: number; cfg: WidgetCfg }
export interface Screen { id: string; name: string; widgets: WidgetInst[]; cell: number; snap: boolean; preset?: AnimPreset; updated: number }

let n = 0
const nid = () => `w${Date.now().toString(36)}${(n++).toString(36)}`

interface Store { screens: Screen[]; activeId: string | null; loaded: boolean; selected: string | null; timeTravel: number | null }
export const useMyScreens = create<Store>(() => ({ screens: [], activeId: null, loaded: false, selected: null, timeTravel: null }))

const save = (s: Screen) => db.set('screens', s.id, { ...s, updated: Date.now() })

export async function loadScreens() {
  const rows = await db.list<Screen>('screens')
  // collapse duplicates (same name and same widget layout), e.g. a preset applied several times: keep the newest
  const sig = (s: Screen) => `${s.name}|${s.widgets.map((w) => `${w.type}@${w.x},${w.y},${w.w},${w.h}`).sort().join(';')}`
  const byKey = new Map<string, Screen>()
  for (const r of rows.map((x) => x.value).sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0))) {
    if (byKey.has(sig(r))) { db.delete('screens', r.id); continue }
    byKey.set(sig(r), r)
  }
  const screens = [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name))
  const activeId = (await db.get<string>('screensMeta', 'active')) ?? screens[0]?.id ?? null
  useMyScreens.setState({ screens, activeId, loaded: true })
}

export const myscreen = {
  active(): Screen | undefined { const s = useMyScreens.getState(); return s.screens.find((x) => x.id === s.activeId) },
  create(name = 'My Screen'): Screen {
    const sc: Screen = { id: `s${Date.now().toString(36)}`, name, widgets: [], cell: 40, snap: true, updated: Date.now() }
    useMyScreens.setState((s) => ({ screens: [...s.screens, sc], activeId: sc.id }))
    save(sc); db.set('screensMeta', 'active', sc.id)
    return sc
  },
  update(id: string, fn: (s: Screen) => Screen) {
    let out: Screen | undefined
    useMyScreens.setState((st) => ({ screens: st.screens.map((s) => (s.id === id ? (out = fn(s)) : s)) }))
    if (out) save(out)
  },
  setActive(id: string) { useMyScreens.setState({ activeId: id }); db.set('screensMeta', 'active', id) },
  rename(id: string, name: string) { myscreen.update(id, (s) => ({ ...s, name })) },
  duplicate(id: string) {
    const src = useMyScreens.getState().screens.find((s) => s.id === id)
    if (!src) return
    const copy: Screen = { ...structuredClone(src), id: `s${Date.now().toString(36)}`, name: `${src.name} copy`, widgets: src.widgets.map((w) => ({ ...w, id: nid() })) }
    useMyScreens.setState((s) => ({ screens: [...s.screens, copy], activeId: copy.id }))
    save(copy)
  },
  remove(id: string) {
    useMyScreens.setState((s) => { const screens = s.screens.filter((x) => x.id !== id); return { screens, activeId: screens[0]?.id ?? null } })
    db.delete('screens', id)
  },
  addWidget(type: string, at?: { x: number; y: number }, cfg: WidgetCfg = {}): WidgetInst {
    const c = CATALOG_MAP.get(type)
    if (!c) throw new Error(`Unknown widget "${type}"`)
    let sc = myscreen.active() ?? myscreen.create()
    const pos = at ?? freeSpot(sc, c.w, c.h)
    const w: WidgetInst = { id: nid(), type, x: pos.x, y: pos.y, w: c.w, h: c.h, cfg: { signal: c.signal, ...(c.thresholds ?? {}), ...cfg } }
    myscreen.update(sc.id, (s) => ({ ...s, widgets: [...s.widgets, w] }))
    return w
  },
  updateWidget(id: string, patch: Partial<WidgetInst> | ((w: WidgetInst) => WidgetInst)) {
    const sc = myscreen.active()
    if (!sc) return
    myscreen.update(sc.id, (s) => ({ ...s, widgets: s.widgets.map((w) => (w.id === id ? (typeof patch === 'function' ? patch(w) : { ...w, ...patch }) : w)) }))
  },
  removeWidget(id: string) { const sc = myscreen.active(); if (sc) myscreen.update(sc.id, (s) => ({ ...s, widgets: s.widgets.filter((w) => w.id !== id) })) },
  duplicateWidget(id: string) {
    const sc = myscreen.active()
    const w = sc?.widgets.find((x) => x.id === id)
    if (!sc || !w) return
    myscreen.update(sc.id, (s) => ({ ...s, widgets: [...s.widgets, { ...structuredClone(w), id: nid(), x: w.x + 1, y: w.y + 1 }] }))
  },
  applyPreset(key: string, replace = false) {
    const p = WIDGET_PRESETS[key]
    if (!p) throw new Error(`Unknown preset ${key}`)
    // re-applying a preset updates its existing screen instead of adding another tab with the same name
    const existing = replace ? useMyScreens.getState().screens.find((x) => x.name === p.name) : undefined
    if (existing) myscreen.setActive(existing.id)
    const sc = existing ?? (replace || !myscreen.active() ? myscreen.create(p.name) : myscreen.active()!)
    const widgets = p.widgets.filter((w) => CATALOG_MAP.has(w.type)).map((w) => {
      const c = CATALOG_MAP.get(w.type)!
      return { id: nid(), type: w.type, x: w.x, y: w.y, w: w.w ?? c.w, h: w.h ?? c.h, cfg: { signal: c.signal, ...(c.thresholds ?? {}) } }
    })
    myscreen.update(sc.id, (s) => ({ ...s, widgets: [...(replace ? [] : s.widgets), ...widgets] }))
  },
  async exportScreen(id: string) {
    const sc = useMyScreens.getState().screens.find((s) => s.id === id)
    if (sc) await saveAs(`${sc.name.replace(/\W+/g, '_')}.skynoxscreen`, JSON.stringify({ format: 'skynoxscreen', version: 1, screen: sc }, null, 2), [{ name: 'Skynox screen', extensions: ['skynoxscreen'] }])
  },
  async importScreen() {
    const f = await openFile([{ name: 'Skynox screen', extensions: ['skynoxscreen', 'json'] }])
    if (!f) return
    const j = JSON.parse(new TextDecoder().decode(f.data))
    const src: Screen = j.screen ?? j
    if (!Array.isArray(src.widgets)) throw new Error('Not a .skynoxscreen file')
    const sc: Screen = { ...src, id: `s${Date.now().toString(36)}`, widgets: src.widgets.filter((w) => CATALOG_MAP.has(w.type)).map((w) => ({ ...w, id: nid() })), updated: Date.now() }
    useMyScreens.setState((s) => ({ screens: [...s.screens, sc], activeId: sc.id }))
    save(sc)
  },
}

function freeSpot(sc: Screen, w: number, h: number) {
  const occ = (x: number, y: number) => sc.widgets.some((o) => x < o.x + o.w && x + w > o.x && y < o.y + o.h && y + h > o.y)
  for (let y = 0; y < 400; y++) for (let x = 0; x <= 24 - w; x++) if (!occ(x, y)) return { x, y }
  return { x: 0, y: 0 }
}

bus.registerAll([
  { id: 'myscreen.addWidget', title: 'Add widget to My Screen', description: 'Add a widget by type id (e.g. groundspeed, battery_pct, battery_voltage, alt_rel, attitude_3d, mini_map, live_chart, video_feed, compass_rose, rc_bars, vibration).', category: 'ui', risk: 'safe',
    args: { type: { type: 'string', description: 'widget type id', required: true } },
    run: async (a) => {
      const type = CATALOG_MAP.has(a.type) ? a.type : [...CATALOG_MAP.values()].find((c) => c.name.toLowerCase().includes(String(a.type).toLowerCase()))?.type
      if (!type) throw new CommandError(`No widget called "${a.type}"`)
      myscreen.addWidget(type)
      useApp.getState().open('myScreenEdit')
      return `Added ${CATALOG_MAP.get(type)!.name}`
    } },
  { id: 'myscreen.applyPreset', title: 'Apply widget preset', description: `Create a dashboard from a preset: ${Object.keys(WIDGET_PRESETS).join(', ')}.`, category: 'ui', risk: 'safe',
    args: { preset: { type: 'string', description: 'preset key', required: true, enum: Object.keys(WIDGET_PRESETS) } }, run: async (a) => { myscreen.applyPreset(a.preset, true); useApp.getState().open('myScreen') } },
  { id: 'myscreen.open', title: 'Open My Screen', description: 'Show the custom dashboard.', category: 'ui', risk: 'safe', run: async () => useApp.getState().open('myScreen') },
])
