// Top-bar navigation: Fly = the flight screen; the other tabs open the Control Center on their group (cc/ControlCenter SECTIONS).
import type { LinkConfig } from '../../core/link/Connection'

export type NavId = 'fly' | 'plan' | 'setup' | 'analyse' | 'expert'

/** Control Center tab titles (the rail labels). */
const TITLES: Record<string, string> = {
  setup: 'Setup Wizard', calibration: 'Calibration', modes: 'Flight Modes', radio: 'Radio / RC', motors: 'Motors & ESC', sensors: 'Sensors & Peripherals',
  power: 'Power & Battery', failsafe: 'Failsafe', mission: 'Mission Planning', geofence: 'Geofencing', tuning: 'Tuning', autopid: 'Auto PID',
  logs: 'Logs & Analysis', telemetry: 'Telemetry & Links', camera: 'Camera & Gimbal', parameters: 'Full Parameters', advanced: 'Advanced & Developer', pro: 'Skynox Pro Tools',
}
/** Control Center tab → group and title, in rail order. Mirrors cc/ControlCenter TABS so the top bar and the command
 *  palette don't load the (lazy) Control Center; tests/ui-nav.test.ts fails if the two drift apart. */
export const CC_TABS: readonly { id: string; group: string; title: string }[] = [
  ...['setup', 'calibration', 'modes', 'radio', 'motors', 'sensors', 'power', 'failsafe'].map((id) => ({ id, group: 'setup' })),
  ...['mission', 'geofence'].map((id) => ({ id, group: 'plan' })),
  ...['tuning', 'autopid', 'logs', 'telemetry', 'camera'].map((id) => ({ id, group: 'analyse' })),
  ...['parameters', 'advanced', 'pro'].map((id) => ({ id, group: 'expert' })),
].map((t) => ({ ...t, title: TITLES[t.id] }))

/** Active top-bar tab: Fly while the Control Center is closed, otherwise the group of its open tab. */
export const activeNav = (ccOpen: boolean, ccTab: string, tabs: readonly { id: string; group: string }[] = CC_TABS): NavId =>
  ccOpen ? ((tabs.find((t) => t.id === ccTab)?.group as NavId | undefined) ?? 'setup') : 'fly'

/** Control Center tab a group tab opens: the current tab when it already belongs to that group, else the group's first tab. */
export const navTab = (group: Exclude<NavId, 'fly'>, ccTab: string, tabs: readonly { id: string; group: string }[] = CC_TABS) =>
  tabs.find((t) => t.id === ccTab && t.group === group)?.id ?? tabs.find((t) => t.group === group)?.id ?? ccTab

/** Escape in a bar popover: close it and return focus to its trigger, and mark the event handled so the dialog stack
 *  (components/dialogStack escapeTop) does not also close the Control Center underneath. */
export const popoverEscape = (e: Pick<KeyboardEvent, 'key' | 'preventDefault'>, close: () => void, refocus: () => void) => {
  if (e.key !== 'Escape') return
  e.preventDefault(); close(); refocus()
}

/** Moves focus to the next (d = 1) / previous (d = -1) button in `box`, wrapping around. */
export const focusStep = (box: Element, d: 1 | -1) => {
  const bs = [...box.querySelectorAll<HTMLElement>('button')]
  const i = bs.indexOf(document.activeElement as HTMLElement)
  bs[((i < 0 ? (d > 0 ? -1 : 0) : i) + d + bs.length) % bs.length]?.focus()
}

/** E-STOP tooltip: how to use it when available, otherwise why it is unavailable (the Command Bus reason, or no vehicle). */
export const estopTip = (avail: true | string | undefined) =>
  avail === true ? 'EMERGENCY STOP — hold to kill all motors' : avail ? `Emergency stop unavailable: ${avail}` : 'Emergency stop unavailable: no vehicle connected'

/** Short link name for the top bar: "COM5 · 57600", "UDP 14550", else the link's own label. */
export const shortLink = (c: LinkConfig, label: string) => (c.type === 'serial' ? `${c.path} · ${c.baud}` : c.type === 'udp' ? `UDP ${c.port}` : label)
