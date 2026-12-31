import { describe, it, expect, vi } from 'vitest'
import { LIGHT, NIGHT, THEMES, alpha, applyTheme, onThemeChange, themeId, themeTokens } from '../src/ui/theme/themes'

vi.mock('../src/ui/platform/bridge', async (orig) => ({ ...(await orig<any>()), db: { get: async () => undefined, set: async () => {} } }))
// A fake MapLibre map like the live flight map: its style is built, but isStyleLoaded() is false (tiles / setData pending)
vi.mock('maplibre-gl', () => {
  class FakeMap {
    layers = new Set<string>(); sources = new Set<string>(); h = new Map<string, Set<(e?: any) => void>>()
    paint: [string, string, unknown][] = []; images = ['wp|1|#2563EB|0']; removed: string[] = []
    constructor(o: { style: { layers: { id: string }[] } }) { for (const l of o.style.layers) this.layers.add(l.id) }
    addControl() {}
    on(t: string, f: (e?: any) => void) { if (!this.h.has(t)) this.h.set(t, new Set()); this.h.get(t)!.add(f); return this }
    off(t: string, f: (e?: any) => void) { this.h.get(t)?.delete(f); return this }
    once(t: string, f: (e?: any) => void) { return this.on(t, f) }
    remove() { for (const f of [...(this.h.get('remove') ?? [])]) f() }
    isStyleLoaded() { return false }
    getLayer(id: string) { return this.layers.has(id) ? {} : undefined }
    getSource(id: string) { return this.sources.has(id) ? { setData() {} } : undefined }
    addSource(id: string) { this.sources.add(id) }
    addLayer(l: { id: string }) { this.layers.add(l.id) }
    setPaintProperty(id: string, k: string, v: unknown) { this.paint.push([id, k, v]) }
    listImages() { return this.images }
    removeImage(id: string) { this.removed.push(id) }
    hasImage() { return false }
  }
  return { Map: FakeMap, NavigationControl: class {}, ScaleControl: class { setUnit() {} }, Marker: class {}, setWorkerUrl: () => {} }
})
vi.mock('maplibre-gl/dist/maplibre-gl-worker.mjs?url', () => ({ default: '' }))

/** document / getComputedStyle / localStorage stubs: token() reads the active theme's values, like the browser would. */
const stubDom = () => {
  vi.stubGlobal('document', { documentElement: { style: { setProperty: () => {}, colorScheme: '' }, dataset: {} } })
  vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: (p: string) => themeTokens()[p.replace(/^--/, '')] ?? '' }))
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
}

// ---- WCAG 2.x contrast, with rgba() fills blended over the surface they sit on ----
const rgb = (c: string, over?: number[]): number[] => {
  const m = /^rgba?\(([^)]+)\)$/.exec(c)
  if (m) { const [r, g, b, a = 1] = m[1].split(',').map(Number); return over ? [r, g, b].map((v, i) => v * a + over[i] * (1 - a)) : [r, g, b] }
  return [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
}
const lum = (c: number[]) => { const [r, g, b] = c.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
const contrast = (a: number[], b: number[]) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
const isColour = (v: string) => /^#[0-9a-f]{6}$/i.test(v) || /^rgba?\(/.test(v)

describe('Night token set', () => {
  it('has exactly the Light token names', () => {
    expect(Object.keys(NIGHT.tokens).sort()).toEqual(Object.keys(LIGHT.tokens).sort())
    expect(Object.keys(THEMES)).toEqual(['light', 'night'])
  })
  it('nothing stays light: every colour differs from Light except the brand mark, the video OSD and the PFD lines', () => {
    const fixed = ['logo-bg', 'logo-fg', 'osd-text', 'osd-shadow', 'hud-line', 'hud-halo']
    const same = Object.keys(LIGHT.tokens).filter((k) => isColour(LIGHT.tokens[k]) && LIGHT.tokens[k] === NIGHT.tokens[k])
    expect(same.sort()).toEqual(fixed.sort())
    // surfaces are neutral black greys (owner decision: no blue tint), from true black up
    expect(NIGHT.tokens.bg).toBe('#000000')
    for (const k of ['bg', 'bg-elev', 'panel', 'panel-strong', 'panel-sunk', 'input-bg', 'border', 'border-strong', 'btn-bg', 'btn-bg-hover', 'text', 'text-dim', 'text-faint', 'text-inverse', 'model-body']) {
      const [r, g, b] = rgb(NIGHT.tokens[k]); expect(r === g && g === b, `${k} ${NIGHT.tokens[k]} is a neutral grey`).toBe(true)
    }
    for (const k of ['bg', 'panel', 'panel-strong', 'panel-sunk']) expect(lum(rgb(NIGHT.tokens[k]))).toBeLessThan(0.012)
  })
  it('keeps the approved V1 Light palette', () => {
    expect(LIGHT.tokens).toMatchObject({ bg: '#F7F8FA', panel: '#FFFFFF', text: '#0F172A', 'text-dim': '#5B6472', accent: '#2563EB', 'ok-text': '#15803D', 'warn-text': '#B45309', 'crit-text': '#B91C1C', 'info-text': '#0E7490', 'text-inverse': '#FFFFFF' })
  })
  it('Night text tokens pass WCAG AA (4.5:1) on panel, sunk and bg', () => {
    const T = NIGHT.tokens
    for (const fg of ['text', 'text-dim', 'accent', 'accent-hover', 'ok-text', 'warn-text', 'crit-text', 'info-text']) {
      for (const bg of ['panel', 'panel-sunk', 'bg', 'panel-strong']) expect(contrast(rgb(T[fg]), rgb(T[bg])), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5)
    }
    // status text on its own soft badge fill (rgba over panel)
    for (const s of ['ok', 'warn', 'crit', 'info']) expect(contrast(rgb(T[`${s}-text`]), rgb(T[`${s}-soft`], rgb(T.panel))), `${s}-text on ${s}-soft`).toBeGreaterThanOrEqual(4.5)
    // text-inverse is the ink on the bright Night fills
    for (const fill of ['btn-primary', 'btn-danger', 'accent', 'crit', 'ok-text', 'map-home', 'map-gcs']) expect(contrast(rgb(T['text-inverse']), rgb(T[fill])), `text-inverse on ${fill}`).toBeGreaterThanOrEqual(4.5)
    // the brand mark and video OSD are the same in both themes and readable
    expect(contrast(rgb(T['logo-fg']), rgb(T['logo-bg']))).toBeGreaterThanOrEqual(4.5)
  })
})

describe('applying a theme', () => {
  it('sets every variable, the colour scheme and data-theme, mirrors to localStorage and signals once per change', () => {
    const props = new Map<string, string>(), store = new Map<string, string>()
    const root = { style: { setProperty: (k: string, v: string) => props.set(k, v), colorScheme: '' }, dataset: {} as Record<string, string> }
    vi.stubGlobal('document', { documentElement: root })
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) })
    try {
      const seen: string[] = []
      const off = onThemeChange(() => seen.push(themeId()))
      applyTheme('night')
      expect(props.get('--bg')).toBe(NIGHT.tokens.bg)
      expect(props.size).toBe(Object.keys(NIGHT.tokens).length)
      expect([root.style.colorScheme, root.dataset.theme, store.get('skynox.theme')]).toEqual(['dark', 'night', 'night'])
      expect(themeTokens()).toBe(NIGHT.tokens)
      applyTheme('night') // no change, no signal
      applyTheme('light')
      expect(seen).toEqual(['night', 'light'])
      expect(root.style.colorScheme).toBe('light')
      off()
    } finally { vi.unstubAllGlobals() }
  })
})

describe('theme setting', () => {
  it('defaults to Light, keeps a saved Night, and resets anything invalid', async () => {
    const { normalizeSettings, DEFAULT_SETTINGS } = await import('../src/ui/state/settings')
    expect(DEFAULT_SETTINGS.ui.theme).toBe('light')
    expect(normalizeSettings(undefined).ui.theme).toBe('light')
    expect(normalizeSettings({ ui: { theme: 'night' } }).ui.theme).toBe('night')
    expect(normalizeSettings({ ui: { theme: 'blue' } }).ui.theme).toBe('light')
    expect(normalizeSettings({ ui: 'night' }).ui.theme).toBe('light')
  })
  it('loads settings saved by older builds: the removed top-level theme field is dropped, the rest kept', async () => {
    const { normalizeSettings } = await import('../src/ui/state/settings')
    const s = normalizeSettings({ theme: 'dark', units: 'imperial', map: { provider: 'dark' } }) as any
    expect(s.theme).toBeUndefined()
    expect(s.ui.theme).toBe('light')
    expect(s.units).toBe('imperial')
    expect(s.map.provider).toBe('satellite') // the removed 'dark' base map: every launch starts on map.startProvider
  })
})

describe('reports stay light', () => {
  it('use the Light tokens explicitly, whatever the app theme', async () => {
    const { REPORT_TOKENS, calReportHtml } = await import('../src/ui/reports/html')
    expect(REPORT_TOKENS).toBe(LIGHT.tokens)
    vi.stubGlobal('document', { documentElement: { style: { setProperty: () => {}, colorScheme: '' }, dataset: {} } })
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
    try {
      applyTheme('night')
      const html = calReportHtml({ time: 0, vehicle: 'V', firmware: 'F', vclass: 'copter', results: [], params: {} })
      expect(html).toContain(`background:${LIGHT.tokens.panel}`)
      expect(html).not.toContain(NIGHT.tokens.panel)
      expect(html).not.toContain(NIGHT.tokens.text)
    } finally { applyTheme('light'); vi.unstubAllGlobals() }
  })
})

describe('live map follows a theme switch', () => {
  it('repaints background, base tiles, overlays and waypoint icons even while tiles / setData are pending', async () => {
    stubDom()
    const { createMap, basePaint } = await import('../src/ui/map/engine/style')
    const { addOverlays } = await import('../src/ui/map/engine/overlays')
    applyTheme('light')
    const m: any = createMap({} as any, { center: [0, 0], zoom: 3, base: { provider: 'light', labels: false }, units: 'metric' })
    try {
      addOverlays(m, ['mission'])
      m.paint.length = 0
      applyTheme('night')
      expect(m.paint).toContainEqual(['mission-casing', 'line-color', alpha(NIGHT.tokens.panel, 0.85)])
      expect(m.paint).toContainEqual(['mission-line', 'line-color', NIGHT.tokens['map-path']])
      expect(m.paint).toContainEqual(['bg', 'background-color', NIGHT.tokens.bg])
      const night = basePaint('light', 'night')
      expect(m.paint).toContainEqual(['base', 'raster-brightness-min', night['raster-brightness-min']])
      expect(m.paint).toContainEqual(['base', 'raster-brightness-max', night['raster-brightness-max']])
      expect(m.removed).toEqual(['wp|1|#2563EB|0']) // cached waypoint discs are redrawn in the new colours
      m.paint.length = 0
      applyTheme('light')
      expect(m.paint).toContainEqual(['bg', 'background-color', LIGHT.tokens.bg])
      expect(m.paint).toContainEqual(['base', 'raster-brightness-min', basePaint('light', 'light')['raster-brightness-min']])
    } finally { m.remove(); applyTheme('light'); vi.unstubAllGlobals() }
  })
})

describe('Night basemap', () => {
  it('inverts only the Light street tiles; satellite, hybrid and terrain are unchanged', async () => {
    const { basePaint } = await import('../src/ui/map/engine/style')
    const n = basePaint('light', 'night')
    expect(n['raster-brightness-min']).toBeGreaterThan(n['raster-brightness-max'])
    for (const p of ['satellite', 'topo', 'osm']) expect(basePaint(p, 'night')).toEqual(basePaint(p, 'light'))
    expect(Object.keys(n).sort()).toEqual(Object.keys(basePaint('satellite')).sort()) // same keys: a switch resets fully
  })
})
