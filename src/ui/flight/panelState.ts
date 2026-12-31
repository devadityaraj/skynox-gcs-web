// Flight-screen side panels: open/closed state for this session only (not persisted) and their collapsed-header summaries.
import { create } from 'zustand'

export type SidePanelId = 'vehicle' | 'modes'

export const useSidePanels = create<{ closed: Partial<Record<SidePanelId, boolean>>; toggle: (id: SidePanelId) => void }>((set, get) => ({
  closed: {},
  toggle: (id) => set({ closed: { ...get().closed, [id]: !get().closed[id] } }),
}))

/** Arm-state badge: ARMED (crit), DISARMED (neutral) or "No vehicle" (neutral) when nothing is connected. */
export const armBadge = (armed: boolean | undefined): { text: string; tone: 'armed' | 'neutral' } =>
  armed === undefined ? { text: 'No vehicle', tone: 'neutral' } : armed ? { text: 'ARMED', tone: 'armed' } : { text: 'DISARMED', tone: 'neutral' }

/** Flight-mode badge text: the mode name, "—" when not connected or unknown. */
export const modeBadge = (mode: string | undefined) => mode?.trim() || '—'
