import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { LIGHT, NIGHT } from '../src/ui/theme/themes'
import { pitchLadder, ROLL_TICKS, rollTickAngle, headingTicks, headingText, labelFits, LABEL_X, LABEL_W, MAJOR, WING } from '../src/ui/flight/pfdGeometry'
import { estopTip } from '../src/ui/flight/nav'
import { clampGlass, glassVars, SCRIM, GLASS_PRESETS, transparencyPct, alphaForTransparency, transparencyText } from '../src/ui/theme/glass'

// ---- WCAG 2.x contrast; rgba() colours are blended over what is underneath ----
const rgb = (c: string, over?: number[]): number[] => {
  const m = /^rgba?\(([^)]+)\)$/.exec(c)
  if (m) { const [r, g, b, a = 1] = m[1].split(',').map(Number); return over ? [r, g, b].map((v, i) => v * a + over[i] * (1 - a)) : [r, g, b] }
  return [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
}
const lum = (c: number[]) => { const [r, g, b] = c.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
const contrast = (a: number[], b: number[]) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
const WHITE = [255, 255, 255], BLACK = [0, 0, 0]

describe('glass panels stay legible over any imagery (P1)', () => {
  // inside .frosted, these tokens are what text uses (flight.css maps --text-dim → --glass-text-dim, etc.)
  const onGlass = { text: 'text', 'text-dim': 'glass-text-dim', accent: 'glass-accent', 'ok-text': 'glass-ok-text', 'warn-text': 'glass-warn-text', 'crit-text': 'glass-crit-text', 'info-text': 'glass-info-text' }
  for (const T of [LIGHT, NIGHT]) {
    it(`${T.name}: from 85 % opacity up (glass-bg, the reference), every text token on glass is ≥ 4.5:1 flat over pure white and black`, () => {
      const t = T.tokens
      for (const under of [WHITE, BLACK]) {
        const bg = rgb(t['glass-bg'], under) // blur cannot make it worse than the flat worst case
        for (const [role, tok] of Object.entries(onGlass)) expect(contrast(rgb(t[tok]), bg), `${role} over ${under === WHITE ? 'white' : 'black'}`).toBeGreaterThanOrEqual(4.5)
      }
    })
    it(`${T.name}: see-through (below 85 %), every label is ≥ 4.5:1 against its halo, which is the opaque panel colour from 70 % down`, () => {
      const t = T.tokens
      for (const [role, tok] of Object.entries(onGlass)) expect(contrast(rgb(t[tok]), rgb(t.panel)), role).toBeGreaterThanOrEqual(4.5)
      // the halo colour is color-mix(panel, min(1, 4 s)): full panel colour once s ≥ 0.25, i.e. at 70 % opacity and below
      for (const pct of [70, 50, 35, 25]) expect(Math.min(1, glassVars(pct).s * 4), `${pct} %`).toBe(1)
      // see-through buttons: a faint tint (8–14 %) and a clearly visible border, no second opaque layer
      const a = (c: string) => Number(/,\s*([\d.]+)\)$/.exec(c)![1])
      expect(a(t['glass-btn-bg'])).toBeGreaterThanOrEqual(0.08); expect(a(t['glass-btn-bg'])).toBeLessThanOrEqual(0.14)
      expect(a(t['glass-btn-border'])).toBeGreaterThanOrEqual(0.25)
      expect(t['glass-blur']).toBe('8px')
    })
  }
  it('labels, icons and see-through buttons carry the halo; the solid controls keep their fill and no halo', () => {
    const css = readFileSync('src/ui/flight/flight.css', 'utf8')
    expect(css).toMatch(/\.frosted \{[^}]*--glass-halo-c: color-mix\(in srgb, var\(--panel\) calc\(min\(1, var\(--glass-s, 0\) \* 4\) \* 100%\), transparent\);[^}]*text-shadow: var\(--glass-halo\);/)
    // what is really drawn: an OPAQUE 1 px ring (eight unblurred offsets in the halo colour) around every glyph, then a soft
    // fade; the "≥ 4.5:1 against the halo" assertion above is the text against that ring
    const halo = /--glass-halo: ([^;]+);/.exec(css)![1].split(/,\s*(?![^(]*\))/)
    const ring = ['1px 0 0', '-1px 0 0', '0 1px 0', '0 -1px 0', '1px 1px 0', '-1px -1px 0', '1px -1px 0', '-1px 1px 0'].map((o) => `${o} var(--glass-halo-c)`)
    expect(halo.slice(0, 8)).toEqual(ring)
    expect(halo.slice(8)).toEqual(['0 0 3px var(--glass-halo-c)', '0 0 5px var(--glass-halo-c)'])
    // icons: four unblurred 1 px drop-shadows
    expect(css).toMatch(/\.lucide \{ filter: drop-shadow\(1px 0 0 var\(--glass-halo-c\)\) drop-shadow\(-1px 0 0 var\(--glass-halo-c\)\) drop-shadow\(0 1px 0 var\(--glass-halo-c\)\) drop-shadow\(0 -1px 0 var\(--glass-halo-c\)\); \}/)
    expect(css).toMatch(/\.frosted \.btn:not\(\.primary, \.solid, \.active, \.current, \.disarm\) \{ --b: var\(--gbtn-bg\); border-color: var\(--gbtn-border\); \}/)
    expect(css).toMatch(/\.frosted :is\(\.btn\.primary, \.btn\.solid, \.btn\.active, \.mode-btn\.current, \.lp-arm\.disarm\) \{ text-shadow: none; \}/)
    expect(css).toMatch(/\.frosted :is\(\.sp-head, \.lp-head\) \{ background: color-mix\(in srgb, var\(--panel\) 85%, transparent\);/) // local scrims
    expect(css).toMatch(/\.btn\.danger\.solid:disabled \{ background: var\(--panel\)/) // the disabled E-STOP stays opaque and findable
  })
  it('no more blur layers than before: the top bar and the two side panels; the map tools are see-through without one', () => {
    const tsx = ['src/ui/flight/TopBar.tsx', 'src/ui/flight/SidePanel.tsx', 'src/ui/map/MapView.tsx'].map((f) => readFileSync(f, 'utf8')).join('\n')
    expect(tsx.match(/frosted(?![\w-])/g)).toHaveLength(3)
    expect(tsx).toMatch(/className="map-tools glass frosted flat"/)
    expect(readFileSync('src/ui/flight/flight.css', 'utf8')).toMatch(/\.frosted\.flat::before \{ -webkit-backdrop-filter: none; backdrop-filter: none; \}/)
  })
  it('the glass CSS maps the on-glass shades, blurs, and turns solid with Reduce transparency or prefers-reduced-transparency', () => {
    const css = readFileSync('src/ui/flight/flight.css', 'utf8')
    expect(css).toMatch(/\.frosted \{[^}]*--text-dim: var\(--glass-text-dim\)[^}]*--crit-text: var\(--glass-crit-text\)[^}]*--accent-soft: var\(--glass-accent-soft\); --crit-soft: var\(--glass-crit-soft\)/)
    expect(css).toMatch(/\.frosted::before \{[^}]*backdrop-filter: blur\(var\(--glass-blur\)\)/)
    const solid = "text-shadow: none; --glass-halo: none; --glass-halo-c: transparent; --gbtn-bg: var(--btn-bg); --gbtn-hover: var(--btn-bg-hover); --gbtn-border: var(--btn-border); }"
    expect(css).toContain(`:root[data-transparency='reduced'] .frosted { ${solid}`)
    expect(css).toMatch(/:root\[data-transparency='reduced'\] \.frosted::before \{ background: var\(--panel\); -webkit-backdrop-filter: none; backdrop-filter: none; \}/)
    expect(css).toContain(`@media (prefers-reduced-transparency: reduce) {\n  .frosted { ${solid}\n  .frosted::before { background: var(--panel); -webkit-backdrop-filter: none; backdrop-filter: none; }\n}`)
  })
  it('tooltips are never trapped: the blur lives on ::before, so .frosted itself is no containing block for fixed elements', () => {
    // backdrop-filter, filter, transform, will-change or contain on an ancestor make position: fixed tooltips relative
    // to it (and clipped by it); the glass panel itself (rules whose subject is .frosted) must carry none of them
    const css = readFileSync('src/ui/flight/flight.css', 'utf8')
    const own = [...css.matchAll(/(?:^|\n)[^\n{]*\.frosted(?:\.[\w-]+)*\s*\{([^}]*)\}/g)].map((m) => m[1]).join('\n')
    expect(own).toMatch(/isolation: isolate/)
    expect(own).not.toMatch(/backdrop-filter|(?:^|[\s;])filter:|transform:|will-change|contain:/)
  })
  for (const T of [LIGHT, NIGHT]) {
    it(`${T.name}: badges and selections inside glass use opaque soft fills that keep their text at least 4.5:1`, () => {
      const t = T.tokens
      for (const k of ['glass-accent-soft', 'glass-crit-soft']) expect(t[k]).toMatch(/^#[0-9A-F]{6}$/i) // opaque: the map never shows through
      expect(contrast(rgb(t['glass-accent']), rgb(t['glass-accent-soft']))).toBeGreaterThanOrEqual(4.5) // .cc-nav-item.on, .btn.active
      expect(contrast(rgb(t['accent-hover']), rgb(t['glass-accent-soft']))).toBeGreaterThanOrEqual(4.5) // .sp-badge.mode, .badge.info
      expect(contrast(rgb(t['glass-crit-text']), rgb(t['glass-crit-soft']))).toBeGreaterThanOrEqual(4.5) // .sp-badge.armed, .badge.crit
    })
  }
})

describe('Panel transparency slider (P1 add-on)', () => {
  it('ui.glassAlpha is clamped to 25…100 on a 5 % grid; missing → the see-through 35; Reduce transparency still wins', async () => {
    expect([clampGlass(85), clampGlass(10), clampGlass(120), clampGlass(72), clampGlass('70'), clampGlass(undefined), clampGlass(NaN)]).toEqual([85, 25, 100, 70, 35, 35, 35])
    expect(GLASS_PRESETS).toEqual({ seeThrough: 35, solid: 100 })
    expect(glassVars(85)).toEqual({ alpha: 0.85, s: 0 })
    expect(glassVars(25)).toEqual({ alpha: 0.25, s: 1 })
    expect(glassVars(35)).toEqual({ alpha: 0.35, s: 0.8333 })
    expect(glassVars(70)).toEqual({ alpha: 0.7, s: 0.25 })
    expect(glassVars(100)).toEqual({ alpha: 1, s: 0 })
    const { normalizeSettings } = await import('../src/ui/state/settings')
    // the slider shows transparency (100 - opacity): 0…75 %, default 65 %; the stored value stays the opacity
    expect([transparencyPct(35), transparencyPct(100), transparencyPct(25), transparencyPct(undefined)]).toEqual([65, 0, 75, 65])
    expect([alphaForTransparency(0), alphaForTransparency(65), alphaForTransparency(75), alphaForTransparency(90)]).toEqual([100, 35, 25, 25])
    expect(transparencyText(85)).toBe('15% transparent')
    expect(transparencyText(100)).toBe('0% transparent')
    expect(transparencyText(80)).toBe('20% transparent')
    expect(transparencyText(35)).toBe('65% transparent') // the see-through preset: labels keep AA against their halo ring
    expect(transparencyText(30)).toBe('70% transparent, labels rely on their halo; less readable over busy imagery') // beyond it
    expect(transparencyText(25)).toBe('75% transparent, labels rely on their halo; less readable over busy imagery')
    const panel = readFileSync('src/ui/settings/SettingsPanel.tsx', 'utf8')
    expect(panel).toMatch(/<Row label="Panel transparency"[\s\S]{0,900}\[\['See-through', GLASS_PRESETS\.seeThrough\], \['Solid', GLASS_PRESETS\.solid\]\][\s\S]{0,600}aria-label="Panel transparency" aria-valuetext=\{transparencyText\(s\.ui\.glassAlpha\)\}[^\n]*\{transparencyPct\(s\.ui\.glassAlpha\)\}%/)
    expect(normalizeSettings({ ui: { theme: 'night' } }).ui.glassAlpha).toBe(35)
    expect(normalizeSettings({ ui: { theme: 'light', glassAlpha: 62 } }).ui.glassAlpha).toBe(60)
    // a saved 85 from before the see-through default was the old default: it moves to 35 once; a chosen 85 stays
    expect(normalizeSettings({ ui: { theme: 'light', glassAlpha: 85 } }).ui).toMatchObject({ glassAlpha: 35, glassV: 2, glassNotice: true })
    expect(normalizeSettings({ ui: { theme: 'light', glassAlpha: 85, glassV: 2 } }).ui).toMatchObject({ glassAlpha: 85, glassNotice: false })
    expect(normalizeSettings({ ui: { theme: 'light' } }).ui.glassNotice).toBe(false) // a new install: no notice
    expect(normalizeSettings({ ui: { theme: 'light', glassAlpha: 100 } }).ui.glassAlpha).toBe(100)
    const css = readFileSync('src/ui/flight/flight.css', 'utf8')
    expect(css).toMatch(/\.frosted::before \{[^}]*background: color-mix\(in srgb, var\(--panel\) calc\(var\(--glass-alpha, 0\.35\) \* 100%\), transparent\)/)
    expect(css).toMatch(new RegExp(`\\.frosted::before \\{[^}]*contrast\\(calc\\(1 - ${SCRIM.contrast} \\* var\\(--glass-s, 0\\)\\)\\) brightness\\(calc\\(1 \\+ ${SCRIM.brightness} \\* var\\(--glass-s, 0\\) \\* var\\(--glass-scrim-dir, 1\\)\\)\\)`))
  })
  // worst-case contrast at a given alpha: the backdrop (pure white or black) after the scrim, then the panel at alpha
  const worst = (T: typeof LIGHT, pct: number) => {
    const { alpha, s } = glassVars(pct), t = T.tokens, dir = Number(t['glass-scrim-dir'])
    const c = 1 - SCRIM.contrast * s, b = 1 + SCRIM.brightness * s * dir
    const filt = (v: number) => Math.max(0, Math.min(255, ((v / 255 - 0.5) * c + 0.5) * b * 255))
    const roles = { text: 'text', secondary: 'glass-text-dim', accent: 'glass-accent', status: ['glass-ok-text', 'glass-warn-text', 'glass-crit-text', 'glass-info-text'] } as const
    const out: Record<string, number> = {}
    for (const under of [0, 255]) {
      const bg = rgb(t.panel).map((v) => v * alpha + filt(under) * (1 - alpha))
      for (const [role, tok] of Object.entries(roles)) for (const k of ([] as string[]).concat(tok)) out[role] = Math.min(out[role] ?? 99, +contrast(rgb(t[k]), bg).toFixed(2))
    }
    return out
  }
  it('worst-case FLAT contrast table (reported; without the halo): 85 % passes AA flat; below it labels rely on the halo', () => {
    const table = Object.fromEntries([LIGHT, NIGHT].flatMap((T) => [25, 35, 55, 70, 85].map((p) => [`${T.name} ${p}%`, worst(T, p)])))
    expect(table).toEqual({
      'Light 25%': { text: 2.83, secondary: 1.42, accent: 1.06, status: 1.03 },
      'Light 35%': { text: 3.61, secondary: 1.81, accent: 1.35, status: 1.31 },
      'Light 55%': { text: 5.99, secondary: 3, accent: 2.25, status: 2.17 },
      'Light 70%': { text: 8.75, secondary: 4.38, accent: 3.28, status: 3.17 },
      'Light 85%': { text: 12.62, secondary: 6.32, accent: 4.74, status: 4.57 },
      'Night 25%': { text: 2.64, secondary: 1.64, accent: 1.22, status: 1.63 },
      'Night 35%': { text: 3.05, secondary: 1.9, accent: 1.4, status: 1.88 },
      'Night 55%': { text: 4.52, secondary: 2.82, accent: 2.08, status: 2.79 },
      'Night 70%': { text: 6.76, secondary: 4.21, accent: 3.11, status: 4.17 },
      'Night 85%': { text: 10.93, secondary: 6.81, accent: 5.03, status: 6.74 },
    })
    for (const T of ['Light', 'Night']) for (const v of Object.values(table[`${T} 85%`])) expect(v).toBeGreaterThanOrEqual(4.5)
  })
})

describe('see-through migration notice', () => {
  it('is shown once: taking it clears the persisted flag', async () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} }) // setPath's debounced save runs after the test
    const { useSettings, takeGlassNotice, GLASS_NOTICE, normalizeSettings } = await import('../src/ui/state/settings')
    useSettings.setState(normalizeSettings({ ui: { theme: 'light', glassAlpha: 85 } }))
    expect(takeGlassNotice()).toBe(GLASS_NOTICE)
    expect(GLASS_NOTICE).toBe('Panels are now see-through. Settings → Panel transparency → Solid restores the previous look.')
    expect(useSettings.getState().ui.glassNotice).toBe(false) // setPath also saves it, so a restart does not show it again
    expect(takeGlassNotice()).toBeNull()
    expect(readFileSync('src/ui/main.tsx', 'utf8')).toMatch(/const notice = takeGlassNotice\(\)[^\n]*\n\s*if \(notice\) setTimeout\(\(\) => toast\('info', 'See-through panels', notice/)
  })
})

describe('disabled emergency controls stay easy to find (P1)', () => {
  // .btn.danger.solid:disabled: an opaque --panel fill at any glass opacity, crit-text label (on glass: glass-crit-text),
  // full --crit outline
  for (const T of [LIGHT, NIGHT]) {
    it(`${T.name}: the disabled E-STOP label is ≥ 4.5:1 on its opaque fill; its outline is ≥ 3:1 inside and out`, () => {
      const t = T.tokens
      for (const label of ['crit-text', 'glass-crit-text']) expect(contrast(rgb(t[label]), rgb(t.panel)), label).toBeGreaterThanOrEqual(4.5)
      // the border is opaque --crit: at least 3:1 against the fill of the button and against the glass around it (the
      // glass-bg token, i.e. the default 85 % glass, blended over pure white and pure black imagery)
      expect(contrast(rgb(t.crit), rgb(t.panel))).toBeGreaterThanOrEqual(3)
      for (const under of [WHITE, BLACK]) expect(contrast(rgb(t.crit), rgb(t['glass-bg'], under)), `outline over ${under === WHITE ? 'white' : 'black'}`).toBeGreaterThanOrEqual(3)
    })
  }
  it('its tooltip always says why it is unavailable (never "undefined")', () => {
    expect(estopTip(true)).toMatch(/hold to kill all motors/)
    expect(estopTip('Observer role: commands are locked')).toBe('Emergency stop unavailable: Observer role: commands are locked')
    expect(estopTip(undefined)).toBe('Emergency stop unavailable: no vehicle connected')
  })
  it('the rule sets the background itself (the old one only changed --b, which .btn:disabled overrides)', () => {
    const css = readFileSync('src/ui/flight/flight.css', 'utf8')
    expect(css).toMatch(/\.btn\.danger\.solid:disabled \{ background: var\(--panel\); border-color: var\(--crit\); color: var\(--crit-text\)/)
  })
})

describe('PFD colours and geometry (P2)', () => {
  for (const T of [LIGHT, NIGHT]) {
    it(`${T.name}: deep sky and ground, a clear split, white lines readable on both`, () => {
      const t = T.tokens, sky = rgb(t['hud-sky']), ground = rgb(t['hud-ground']), line = rgb(t['hud-line'])
      expect(lum(sky)).toBeLessThan(0.15); expect(lum(ground)).toBeLessThan(0.15) // dark enough for white lines outdoors
      expect(contrast(line, sky)).toBeGreaterThanOrEqual(4.5)
      expect(contrast(line, ground)).toBeGreaterThanOrEqual(4.5)
      expect(sky[2]).toBeGreaterThan(sky[0]) // blue above
      expect(ground[0]).toBeGreaterThan(ground[2]) // brown below
      expect(contrast(rgb(t['model-body']), ground)).toBeGreaterThanOrEqual(3) // the 3D drone stands out from the ground
    })
  }
  it('pitch ladder: every 5° within ±30°, no rung at 0, majors every 10°, positive pitch above the horizon', () => {
    const r = pitchLadder(0, 4)
    expect(r.map((x) => x.deg)).toEqual([-30, -25, -20, -15, -10, -5, 5, 10, 15, 20, 25, 30])
    expect(r.find((x) => x.deg === 10)).toEqual({ deg: 10, y: -40, major: true })
    expect(r.find((x) => x.deg === -5)).toEqual({ deg: -5, y: 20, major: false })
    expect(pitchLadder(15, 4).map((x) => x.deg)).toEqual([-15, -10, -5, 5, 10, 15, 20, 25, 30, 35, 40, 45])
  })
  it('ladder numbers are never cut by the roll-arc clip nor drawn on the aircraft wings', () => {
    expect(MAJOR).toBeLessThan(WING) // rungs are shorter than the wings
    expect(LABEL_X - LABEL_W).toBeGreaterThan(MAJOR) // and the numbers sit past the rung ends
    const R = 250 * 0.38, ppd = 250 / 70 // the default 340 x 250 PFD
    expect(labelFits(LABEL_X, -10 * ppd, R)).toBe(true) // level flight: +/-10 numbered
    expect(labelFits(LABEL_X, 10 * ppd, R)).toBe(true)
    expect(labelFits(LABEL_X, -20 * ppd, R)).toBe(false) // +/-20 would cross the clip edge: rung only
    expect(labelFits(LABEL_X, 0, R)).toBe(false) // pitch +/-10: the 10 rung passes the wings, so no number on the wing tips
    expect(labelFits(-LABEL_X, 5, R)).toBe(false)
    expect(labelFits(LABEL_X, 58 * Math.tan(0.3), R, 0.3)).toBe(false) // banked: the wing tip swings onto the rung end
    expect(labelFits(-LABEL_X, -58 * Math.tan(0.3), R, 0.3)).toBe(false)
    expect(labelFits(LABEL_X, 20, R, -0.5)).toBe(true) // banked the other way, that same spot is clear
    // any label that is drawn lies wholly inside the clip and at least 4 px clear of both wings (checked finely here)
    const D = Math.PI / 180, bad: string[] = []
    let drawn = 0
    for (let roll = -60; roll <= 60; roll += 3) for (let y = -120; y <= 120; y += 1) for (const x of [-LABEL_X, LABEL_X]) if (labelFits(x, y, R, roll * D)) {
      drawn++
      if (Math.hypot(LABEL_X + LABEL_W, Math.abs(y) + 8) > R - 8) bad.push(`clip ${roll} ${x} ${y}`)
      for (let t = 20; t <= WING; t += 0.25) for (const k of [t, -t]) if (Math.abs(k * Math.cos(roll * D) - x) <= LABEL_W + 4 && Math.abs(k * Math.sin(roll * D) - y) <= 8 + 4) bad.push(`wing ${roll} ${x} ${y}`)
    }
    expect(drawn).toBeGreaterThan(1000)
    expect(bad).toEqual([])
    expect(labelFits(LABEL_X, -10 * (180 / 70), 180 * 0.38)).toBe(false) // a minimum-size PFD shows rungs without numbers
  })
  it('roll ticks at 10/20/30/45/60 each side, long at 30/60 and the 0 index; angles measured from the top', () => {
    expect(ROLL_TICKS.map((t) => t.deg)).toEqual([-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60])
    expect(ROLL_TICKS.filter((t) => t.major).map((t) => t.deg)).toEqual([-60, -30, 0, 30, 60])
    expect(rollTickAngle(0)).toBeCloseTo(-Math.PI / 2)
    expect(rollTickAngle(30)).toBeCloseTo(-Math.PI / 3) // right of top on screen (clockwise)
  })
  it('heading tape wraps through north, labels every 30° with N/E/S/W emphasised', () => {
    const t = headingTicks(350, 3, 30)
    expect(t[0]).toMatchObject({ deg: 320, x: -90 })
    const n = t.find((x) => x.deg === 0)!
    expect(n).toMatchObject({ x: 30, label: 'N', cardinal: true })
    expect(t.find((x) => x.deg === 330)).toMatchObject({ label: '33', cardinal: false })
    expect(headingTicks(90, 3, 10).find((x) => x.deg === 90)).toMatchObject({ x: 0, label: 'E', cardinal: true })
    expect([headingText(0), headingText(359.6), headingText(-90), headingText(450)]).toEqual(['000°', '000°', '270°', '090°'])
  })
})
