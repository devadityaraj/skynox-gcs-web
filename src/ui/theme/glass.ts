// Glass opacity (Settings → Appearance → Panel transparency): ui.glassAlpha, the panel opacity in percent. Default is the
// see-through preset (35 %: the map stays clearly visible). Below 85 % a mild backdrop scrim (contrast down, brightness
// toward the panel colour) grows with s, and every label, icon and see-through button carries a panel-coloured halo, so
// text keeps AA against its halo while the map shows through. flight.css applies it.

export const GLASS = { min: 25, max: 100, step: 5, default: 35 } as const
/** The two presets in Settings: see-through (the default) and solid. */
export const GLASS_PRESETS = { seeThrough: 35, solid: 100 } as const
/** Scrim strength at s = 1 (α 25 %): backdrop contrast × (1 − 0.3 s), brightness × (1 ± 0.12 s) (+ Light, − Night):
 *  mild, so roads and buildings stay recognisable. */
export const SCRIM = { contrast: 0.3, brightness: 0.12 } as const
/** The previous default (85 %); a saved value equal to it is moved to the new default once (ui.glassV < 2). */
export const OLD_DEFAULT = 85

/** Saved value → a valid percent on the 5 % grid (garbage → the default). */
export const clampGlass = (x: unknown): number =>
  typeof x === 'number' && Number.isFinite(x) ? Math.min(GLASS.max, Math.max(GLASS.min, Math.round(x / GLASS.step) * GLASS.step)) : GLASS.default

/** The Settings slider shows transparency, not the stored opacity: 100 − ui.glassAlpha, so 0…75 %, default 65 %. */
export const transparencyPct = (glassAlpha: unknown) => 100 - clampGlass(glassAlpha)
/** Stored opacity for a slider (transparency) position. */
export const alphaForTransparency = (t: number) => clampGlass(100 - t)
/** Beyond the see-through preset the panels get thinner than the design point: labels rely on their halo alone. */
export const LOW_OPACITY_WARNING = 'labels rely on their halo; less readable over busy imagery'
export const beyondSeeThrough = (glassAlpha: unknown) => transparencyPct(glassAlpha) > 100 - GLASS_PRESETS.seeThrough
/** Screen-reader value of the slider; it warns only beyond the see-through preset (labels keep AA against their opaque
 *  halo ring up to there). */
export const transparencyText = (glassAlpha: unknown) => `${transparencyPct(glassAlpha)}% transparent${beyondSeeThrough(glassAlpha) ? `, ${LOW_OPACITY_WARNING}` : ''}`

/** CSS variables for a percent: --glass-alpha (0.25…1) and --glass-s (scrim and halo strength: 0 at ≥ 85 %, 1 at 25 %). */
export function glassVars(pct: unknown) {
  const alpha = clampGlass(pct) / 100
  return { alpha, s: +Math.max(0, Math.min(1, (0.85 - alpha) / 0.6)).toFixed(4) }
}
