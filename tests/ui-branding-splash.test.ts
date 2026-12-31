import { describe, it, expect, vi } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { hideSplash, splashError, FADE_MS } from '../src/ui/splash'

vi.mock('../src/ui/platform/bridge', async (orig) => ({ ...(await orig<any>()), db: { get: async () => undefined, set: async () => {} } }))

const src = (f: string) => readFileSync(f, 'utf8')
const uiFiles = (readdirSync('src/ui', { recursive: true }) as string[]).filter((f) => /\.(tsx?|css)$/.test(f)).map((f) => [f.replace(/\\/g, '/'), src(join('src/ui', f))] as const)

describe('P3 branding: one brand mark in the chrome', () => {
  it('BrandMark is rendered only by the top bar (the About panel keeps its large BrandLogo)', () => {
    const users = uiFiles.filter(([f, s]) => f !== 'components/Brand.tsx' && /<BrandMark\b/.test(s)).map(([f]) => f)
    expect(users).toEqual(['flight/TopBar.tsx'])
    expect(src('src/ui/about/AboutPanel.tsx')).toMatch(/<BrandLogo\b/)
  })
  it('the Control Center title block and the bottom-bar SKYNOX tile are gone', () => {
    for (const [f, s] of uiFiles) expect(s, f).not.toMatch(/cc-brand|skynox-btn/)
    expect(src('src/ui/flight/BottomBar.tsx')).not.toMatch(/SKYNOX/)
  })
  it('the Control Center stays reachable: top-bar tabs, the C shortcut, the palette ("Control Center") and the gear menu', () => {
    expect(src('src/ui/components/Shortcuts.tsx')).toMatch(/key: 'c', label: 'Control Center'/)
    expect(src('src/ui/components/CommandPalette.tsx')).toMatch(/\['controlCenter', 'Control Center'\]/)
    expect(src('src/ui/flight/TopBar.tsx')).toMatch(/'Control Center', \(\) => a\(\)\.openCC\(a\(\)\.ccTab\)/)
  })
})

describe('P4 startup splash', () => {
  const html = src('index.html')
  it('is drawn before JS, outside #root (React must not wipe it), with the logo, the name and reduced-motion handling', () => {
    expect(html.indexOf('id="boot"')).toBeLessThan(html.indexOf('id="root"'))
    expect(html).toMatch(/<div id="root"><\/div>/)
    expect(html).toMatch(/src="\/src\/ui\/assets\/skynox-mark\.png"/)
    expect(html).toMatch(/Skynox GCS( \(Beta Version\))?<\/div>/)
    expect(html).toMatch(/@media \(prefers-reduced-motion: reduce\)/)
    // transparent until the theme variables exist: the Light / Night window background shows, never a white flash
    expect(html).toMatch(/#boot \{[^}]*background: var\(--bg, transparent\)/)
  })
  const fakeDoc = () => {
    const h: Record<string, () => void> = {}
    const el = { classList: new Set<string>(), removed: false, addEventListener: (t: string, f: () => void) => { h[t] = f }, remove() { this.removed = true } } as any
    el.classList.add = Set.prototype.add.bind(el.classList)
    return { el, h, doc: { getElementById: (id: string) => (id === 'boot' ? el : null) } as any }
  }
  it('fades out after the first painted frames and is removed when the fade ends (no minimum delay)', () => {
    const { el, h, doc } = fakeDoc()
    const frames: (() => void)[] = []
    hideSplash(doc, (f) => frames.push(f))
    expect(el.classList.has('out')).toBe(false)
    frames.shift()!(); frames.shift()!()
    expect(el.classList.has('out')).toBe(true)
    expect(el.removed).toBe(false)
    h.transitionend()
    expect(el.removed).toBe(true) // no longer able to intercept input
  })
  it('is removed anyway when there is no transition (reduced motion)', () => {
    vi.useFakeTimers()
    try {
      const { el, doc } = fakeDoc()
      hideSplash(doc, (f) => f())
      vi.advanceTimersByTime(FADE_MS + 100)
      expect(el.removed).toBe(true)
    } finally { vi.useRealTimers() }
  })
  it('does nothing when the splash is already gone', () => {
    expect(() => hideSplash({ getElementById: () => null } as any, (f) => f())).not.toThrow()
  })
  it('a failed boot stops the animation and shows the error instead of an endless splash', () => {
    const bar = { textContent: '', attrs: {} as Record<string, string>, setAttribute(k: string, v: string) { this.attrs[k] = v } }
    const classes = new Set<string>()
    const b: any = { classList: { add: (c: string) => classes.add(c) }, lastElementChild: bar }
    splashError(new Error('settings database unreadable'), { getElementById: () => b } as any)
    expect(classes.has('failed')).toBe(true)
    expect(bar.textContent).toBe('Startup failed: settings database unreadable')
    expect(bar.attrs.role).toBe('alert')
    expect(html).toMatch(/#boot\.failed \.boot-mark::after \{ animation: none/)
    expect(src('src/ui/main.tsx')).toMatch(/boot\(\)\.catch\(\(e\) => \{ splashError\(e\); throw e \}\)/)
  })
})

describe('P5 map at startup', () => {
  it('old settings without the key start on satellite; an explicit choice is kept and applied', async () => {
    const { normalizeSettings, DEFAULT_SETTINGS } = await import('../src/ui/state/settings')
    expect(DEFAULT_SETTINGS.map.startProvider).toBe('satellite')
    expect(normalizeSettings({ map: { provider: 'light', labels: true } }).map).toMatchObject({ provider: 'satellite', labels: false, startProvider: 'satellite' })
    expect(normalizeSettings({ map: { provider: 'osm' } }).map).toMatchObject({ provider: 'satellite', startProvider: 'satellite' })
    expect(normalizeSettings({ map: { provider: 'satellite', startProvider: 'light' } }).map).toMatchObject({ provider: 'light', startProvider: 'light' })
    expect(normalizeSettings({ map: { startProvider: 'hybrid' } }).map).toMatchObject({ provider: 'satellite', labels: true })
    expect(normalizeSettings({ map: { startProvider: 'mars' } }).map).toMatchObject({ provider: 'satellite', startProvider: 'satellite' })
  })
})
