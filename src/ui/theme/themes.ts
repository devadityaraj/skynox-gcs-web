// Design tokens (docs/UI_DESIGN_SYSTEM.md). Two themes with identical token names: Light (the V1 palette) and Night
// (true-black neutral greys). Every component reads colours/shape/type from CSS variables; canvases, the map and three.js read them
// through token() and re-read on a theme change (onThemeChange / useThemeVersion).
import { useSyncExternalStore } from 'react'

export type ThemeId = 'light' | 'night'
export interface Theme { id: ThemeId; name: string; tokens: Record<string, string> }

const C = {
  bg: '#F7F8FA', panel: '#FFFFFF', sunk: '#F1F3F6', border: '#E3E6EB', borderStrong: '#CBD1D9',
  text: '#0F172A', dim: '#5B6472', faint: '#8A93A1', accent: '#2563EB', accentHover: '#1D4ED8', accentSoft: '#EAF1FE',
  ok: '#16A34A', warn: '#D97706', crit: '#DC2626', info: '#0891B2',
}

/** Brand mark and video OSD: the same in both themes (the logo is brand blue; the OSD sits on video, not on the UI). */
const FIXED = { 'logo-bg': '#2563EB', 'logo-fg': '#FFFFFF', 'osd-text': '#FFFFFF', 'osd-shadow': '#0F172A',
  // PFD lines and numbers: white with a dark halo over the deep sky / ground, the same in both themes (read outdoors)
  'hud-line': '#FFFFFF', 'hud-halo': 'rgba(0,0,0,0.7)' }

export const LIGHT: Theme = {
  id: 'light', name: 'Light', tokens: {
    ...FIXED,
    bg: C.bg, 'bg-elev': C.panel, panel: C.panel, 'panel-strong': C.panel, 'panel-sunk': C.sunk, overlay: 'rgba(15,23,42,0.32)',
    border: C.border, 'border-strong': C.borderStrong, text: C.text, 'text-dim': C.dim, 'text-faint': C.faint, 'text-inverse': '#FFFFFF',
    accent: C.accent, 'accent-hover': C.accentHover, 'accent-soft': C.accentSoft, 'accent-2': C.accentHover,
    // status fills/icons/borders use the spec colours; *-text are darker shades of the same hue for status text (WCAG AA ≥ 4.5:1 on white, bg and the soft fill)
    ok: C.ok, 'ok-soft': '#EAF7EE', 'ok-text': '#15803D', warn: C.warn, 'warn-soft': '#FEF4E6', 'warn-text': '#B45309',
    crit: C.crit, 'crit-soft': '#FDECEC', 'crit-text': '#B91C1C', info: C.info, 'info-soft': '#E6F6FA', 'info-text': '#0E7490',
    // attitude axes, the same in every plot, bar and label: roll red, pitch green, yaw blue
    'axis-roll': C.crit, 'axis-pitch': C.ok, 'axis-yaw': C.accent,
    'btn-bg': C.panel, 'btn-bg-hover': C.sunk, 'btn-text': C.text, 'btn-border': C.borderStrong, 'btn-primary': C.accent, 'btn-danger': C.crit,
    'input-bg': C.sunk, 'input-border': C.border,
    'map-path': C.accent, 'map-trail': 'rgba(37,99,235,0.6)', 'map-fence': C.ok, 'map-fence-excl': C.crit, 'map-rally': C.warn, 'map-home': C.text, 'map-vehicle': C.accent, 'map-gcs': C.dim,
    'widget-bg': C.panel, 'widget-border': C.border, 'widget-title': C.dim,
    'chart-1': C.accent, 'chart-2': C.crit, 'chart-3': C.ok, 'chart-4': '#9333EA', 'chart-5': '#EA580C', 'chart-6': C.info, 'chart-grid': C.border,
    // PFD: deep blue sky over deep brown ground, a clear split that reads as up / down outdoors
    'hud-sky': '#1F5FA8', 'hud-ground': '#6E4520', 'model-body': '#D5DAE1',
    radius: '8px', 'radius-sm': '6px', 'border-width': '1px',
    'space-1': '4px', 'space-2': '8px', 'space-3': '12px', 'space-4': '16px', 'space-5': '24px', 'space-6': '32px',
    font: `"Inter", "Segoe UI Variable Text", "Segoe UI", system-ui, -apple-system, sans-serif`, mono: `"JetBrains Mono", "Cascadia Mono", Consolas, ui-monospace, monospace`,
    'shadow-card': '0 1px 2px rgba(15,23,42,0.06)', 'shadow-1': '0 8px 24px rgba(15,23,42,0.08)',
    // glass (top bar and the flight side panels over the map): the panel colour at 85 % with a blur. 85 % is what the
    // worst case needs: over pure black imagery the panel blends to #D9D9D9, and text on it must still be AA. The
    // glass-* text shades are the slightly stronger secondary / accent / status shades used inside glass (all ≥ 4.5:1
    // over that worst case; tests/ui-glass.test.ts). glass-bg is the 85 % reference those tests use: the live fill is
    // color-mix(--panel, --glass-alpha) on .frosted::before (flight.css), so no CSS reads glass-bg
    'glass-bg': 'rgba(255,255,255,0.85)', 'glass-border': 'rgba(203,209,217,0.75)', 'glass-blur': '8px', 'glass-highlight': 'rgba(255,255,255,0.7)', 'glass-scrim-dir': '1',
    'glass-accent-soft': '#EAF1FE', 'glass-crit-soft': '#FDECEC', // opaque soft fills inside glass (badges never blend with the map)
    // see-through buttons and mode cards inside glass: a faint tint and a visible 1px border, no second opaque layer
    'glass-btn-bg': 'rgba(255,255,255,0.14)', 'glass-btn-hover': 'rgba(255,255,255,0.36)', 'glass-btn-border': 'rgba(15,23,42,0.34)',
    'glass-text-dim': '#424A57', 'glass-accent': '#1D4ED8', 'glass-ok-text': '#166534', 'glass-warn-text': '#92400E', 'glass-crit-text': '#B91C1C', 'glass-info-text': '#155E75',
    // panel open/close and hover: 150–250 ms ease-out, never a spring
    ease: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
    'font-size': '13px', 'anim-speed': '1',
  },
}

/** Night: true-black, neutral grey surfaces (no blue tint; owner decision), off-white text, the one blue accent and the
 *  status / axis / chart colours. Text tokens pass WCAG AA on panel, strong, sunk and bg (contrast table in
 *  docs/UI_DESIGN_SYSTEM.md; checked in tests/ui-theme.test.ts). text-inverse is the dark ink for text on the bright
 *  Night fills (accent, status, home marker), the Material "on-primary" pattern. */
const N = {
  bg: '#000000', panel: '#0E0E0E', strong: '#141414', sunk: '#181818', border: '#262626', borderStrong: '#363636',
  text: '#EDEDED', dim: '#A6A6A6', faint: '#7A7A7A', ink: '#0A0A0A', accent: '#4F8EF7', accentHover: '#60A5FA',
  ok: '#22C55E', warn: '#F59E0B', crit: '#EF4444', info: '#06B6D4',
}
export const NIGHT: Theme = {
  id: 'night', name: 'Night', tokens: {
    ...LIGHT.tokens, // shape, spacing, type and motion are shared; every colour is overridden below
    bg: N.bg, 'bg-elev': N.panel, panel: N.panel, 'panel-strong': N.strong, 'panel-sunk': N.sunk, overlay: 'rgba(0,0,0,0.7)',
    border: N.border, 'border-strong': N.borderStrong, text: N.text, 'text-dim': N.dim, 'text-faint': N.faint, 'text-inverse': N.ink,
    accent: N.accent, 'accent-hover': N.accentHover, 'accent-soft': 'rgba(79,142,247,0.16)', 'accent-2': N.accentHover,
    ok: N.ok, 'ok-soft': 'rgba(34,197,94,0.14)', 'ok-text': '#4ADE80', warn: N.warn, 'warn-soft': 'rgba(245,158,11,0.14)', 'warn-text': '#FBBF24',
    crit: N.crit, 'crit-soft': 'rgba(239,68,68,0.15)', 'crit-text': '#F87171', info: N.info, 'info-soft': 'rgba(6,182,212,0.14)', 'info-text': '#22D3EE',
    'axis-roll': '#F87171', 'axis-pitch': '#4ADE80', 'axis-yaw': N.accentHover,
    'btn-bg': '#161616', 'btn-bg-hover': '#1F1F1F', 'btn-text': N.text, 'btn-border': N.borderStrong, 'btn-primary': N.accent, 'btn-danger': N.crit,
    'input-bg': '#0A0A0A', 'input-border': N.border,
    'map-path': N.accentHover, 'map-trail': 'rgba(96,165,250,0.6)', 'map-fence': '#4ADE80', 'map-fence-excl': '#F87171', 'map-rally': '#FBBF24', 'map-home': N.text, 'map-vehicle': N.accentHover, 'map-gcs': N.dim,
    'widget-bg': N.panel, 'widget-border': N.border, 'widget-title': N.dim,
    'chart-1': N.accentHover, 'chart-2': '#F87171', 'chart-3': '#4ADE80', 'chart-4': '#C084FC', 'chart-5': '#FB923C', 'chart-6': '#22D3EE', 'chart-grid': N.border,
    // a deep (darker than Light) blue sky over deep brown ground: a clear split, not glaring at night
    'hud-sky': '#173A66', 'hud-ground': '#4E3119', 'model-body': '#A3A3A3',
    // on black, shadows barely show: borders carry the separation
    'shadow-card': '0 1px 2px rgba(0,0,0,0.6)', 'shadow-1': '0 8px 24px rgba(0,0,0,0.7)',
    // glass over the map: worst case is very bright imagery (panel at 85 % over white blends to #323232). glass-bg is the
    // 85 % reference for tests/ui-glass.test.ts only; the live fill is color-mix(--panel, --glass-alpha) on .frosted::before
    'glass-bg': 'rgba(14,14,14,0.85)', 'glass-border': 'rgba(54,54,54,0.8)', 'glass-blur': '8px', 'glass-highlight': 'rgba(255,255,255,0.06)', 'glass-scrim-dir': '-1',
    'glass-accent-soft': '#182233', 'glass-crit-soft': '#3A1A1A', // opaque soft fills inside glass
    'glass-btn-bg': 'rgba(255,255,255,0.08)', 'glass-btn-hover': 'rgba(255,255,255,0.16)', 'glass-btn-border': 'rgba(255,255,255,0.28)',
    'glass-text-dim': '#BDBDBD', 'glass-accent': '#60A5FA', 'glass-ok-text': '#4ADE80', 'glass-warn-text': '#FBBF24', 'glass-crit-text': '#FCA5A5', 'glass-info-text': '#22D3EE',
  },
}
export const THEMES: Record<ThemeId, Theme> = { light: LIGHT, night: NIGHT }
export const isThemeId = (x: unknown): x is ThemeId => x === 'light' || x === 'night'

// ---- active theme + change signal (canvases, the map and three.js re-read token() when it fires) ----
const STORE_KEY = 'skynox.theme' // mirrors the setting so the first paint (boot splash) already has the right theme
let current: ThemeId = 'light', version = 0
const subs = new Set<() => void>()
export const themeId = () => current
/** The active theme's token values (for canvases that draw every frame). */
export const themeTokens = () => THEMES[current].tokens
/** Calls fn after every theme change; returns unsubscribe. */
export const onThemeChange = (fn: () => void) => { subs.add(fn); return () => { subs.delete(fn) } }
/** Re-renders the calling component on a theme change (returns a version number, for effect / memo deps). */
export const useThemeVersion = () => useSyncExternalStore(onThemeChange, () => version)
/** The theme saved by the last run (localStorage), for the first paint before the settings database has loaded. */
export const storedTheme = (): ThemeId => { try { const t = localStorage.getItem(STORE_KEY); return isThemeId(t) ? t : 'light' } catch { return 'light' } }

export function applyTheme(id: ThemeId = current) {
  const root = document.documentElement
  for (const [k, v] of Object.entries(THEMES[id].tokens)) root.style.setProperty(`--${k}`, v)
  root.style.colorScheme = id === 'night' ? 'dark' : 'light' // native scrollbars, selects, checkboxes, date pickers
  root.dataset.theme = id
  try { localStorage.setItem(STORE_KEY, id) } catch { /* private mode */ }
  const changed = id !== current
  current = id
  if (changed) { version++; for (const f of [...subs]) f() }
  return THEMES[id].tokens
}

/** 'roll' | 'pitch' | 'yaw' (any case) → its axis token name ('axis-roll'…); anything else → undefined. */
export const axisToken = (name?: string) => (/^(roll|pitch|yaw)$/i.test(name ?? '') ? `axis-${name!.toLowerCase()}` : undefined)
/** Same, as a CSS value ('var(--axis-roll)') for style props; undefined leaves the default colour. */
export const axisVar = (name?: string) => { const t = axisToken(name); return t && `var(--${t})` }
export const token = (k: string) => getComputedStyle(document.documentElement).getPropertyValue(`--${k}`).trim()
/** '#RRGGBB' token value → rgba() string, for APIs that can't use color-mix (canvas gradients, MapLibre). */
export const alpha = (hex: string, a: number) => { const n = parseInt(hex.slice(1, 7), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})` }
