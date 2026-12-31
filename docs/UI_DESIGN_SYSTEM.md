# Skynox GCS — UI Design System

Status: **approved (premium light spec + Night theme).** Tokens live in `src/ui/theme/themes.ts`; this document mirrors them.

Two themes with the same token names: **Light** (the approved premium light palette, unchanged: cool neutrals, one blue
accent) and **Night** (true-black neutral greys, section 2.1). Light is the default.
Operational clarity first: a pilot must read state at a glance, so hierarchy comes from type, spacing and position, not
colour.

## 1. Principles

1. **One voice.** Every screen uses the same components; no one-off styles inside tabs.
2. **Colour means something.** Neutral for structure, the accent for "you can act here", status colours only for state.
3. **Quiet surfaces.** White cards on a cool off-white, 1px borders instead of heavy shadows, one soft shadow for floating things.
4. **Numbers first.** Telemetry uses tabular figures in a fixed position, so values never jump around.
5. **Nothing removed for looks.** Every existing function stays reachable.

## 2. Colour

All colours are tokens in `src/ui/theme/themes.ts`, applied as CSS variables. Components never use literal colours.

### Neutrals

| Token | Value | Use |
|---|---|---|
| `--bg` | `#F7F8FA` | App background |
| `--bg-elev` | `#FFFFFF` | Bars and rails (white on the bg, separated by a 1px border) |
| `--panel` | `#FFFFFF` | Cards, dialogs, panels (surface) |
| `--panel-sunk` | `#F1F3F6` | Surface subtle: table headers, row hover wells, code/terminal areas, video letterbox |
| `--input-bg` | `#F1F3F6` | Inputs, channel bars, plot backgrounds |
| `--border` | `#E3E6EB` | 1px hairlines, card and input edges (used instead of heavy shadows) |
| `--border-strong` | `#CBD1D9` | Secondary-button edges, toggle track, scrollbars, hovered edges |
| `--text` | `#0F172A` | Primary text (slate, never pure black) |
| `--text-dim` | `#5B6472` | Text secondary: labels, help text, labels next to values, default icon colour |
| `--text-faint` | `#8A93A1` | Muted: placeholders, disabled, timestamps — non-essential text only (≈3:1) |
| `--overlay` | `rgba(15, 23, 42, 0.32)` | Modal backdrop (slate tint) |

### Accent (the only brand colour)

| Token | Value | Use |
|---|---|---|
| `--accent` | `#2563EB` | Primary buttons, links, selection, focus ring, active nav and icons, mission route, drone marker |
| `--accent-hover` | `#1D4ED8` | Hover/pressed; text on `--accent-soft` (`--accent-2` is the same value) |
| `--accent-soft` | `#EAF1FE` | Selected rows, active nav background, accent badges |
| `--text-inverse` | `#FFFFFF` | Text on accent or status fills |

### Status (state only, never decoration)

| Token | Value | Soft background | Text shade (`--*-text`) | Meaning |
|---|---|---|---|---|
| `--ok` | `#16A34A` | `#EAF7EE` | `#15803D` | healthy, disarmed-safe, in sync, keep-in zone |
| `--warn` | `#D97706` | `#FEF4E6` | `#B45309` | attention, degraded, rally points |
| `--crit` | `#DC2626` | `#FDECEC` | `#B91C1C` | failure, ARMED, failsafe, no-fly zone, destructive action |
| `--info` | `#0891B2` | `#E6F6FA` | `#0E7490` | informational messages |

The base status colours are for fills, icons, borders, plot lines and map overlays. **Status text** (`.ok`, `.warn`,
`.crit`, `.info`, badges, console severities, top-bar chip values) uses the darker `--*-text` shade of the same hue,
because the base ok/warn/info values are only ~3.2–3.7:1 on white. Status colour is always paired with an icon or a
word, never colour alone.

### Attitude axes

| Token | Value | Use |
|---|---|---|
| `--axis-roll` | `#DC2626` (red) | Roll in every plot, bar and legend |
| `--axis-pitch` | `#16A34A` (green) | Pitch |
| `--axis-yaw` | `#2563EB` (blue) | Yaw |

`axisToken(name)` / `axisVar(name)` in `themes.ts` map `'roll' | 'pitch' | 'yaw'` to the token (canvas) or `var()`
(style props). Used by the Tuning PID scope (achieved line), RC channel bars (Radio tab, FPV receiver), the gimbal
diagram and My Screen gimbal bars and line charts. Axis colours are for lines, bars and dots; a label next to them stays
in text colour (green text would fail AA).

### Contrast (WCAG 2.1)

| Pair | Ratio |
|---|---|
| text on card / bg / subtle | 17.9 / 16.8 / 16.1 |
| text-dim on card / bg / subtle | 6.0 / 5.6 / 5.4 |
| accent on card / bg / accent-soft | 5.2 / 4.9 / 4.6 |
| ok-text, warn-text, crit-text, info-text on card | 5.0, 5.0, 6.5, 5.4 |
| ok-text, warn-text, crit-text, info-text on their soft fill | 4.6, 4.6, 5.7, 4.8 |
| crit on card (status text allowed) | 4.8 |
| white on accent / crit / accent-hover | 5.2 / 4.8 / 6.7 |
| white on ok / warn (fills only, no small text) | 3.3 / 3.2 |
| text-faint on card / bg | 3.1 / 2.9 (non-essential text only) |

### Specialised colours (derived, still on-palette)

| Area | Tokens |
|---|---|
| Map overlays | `--map-path` accent; `--map-trail` accent at 60%; `--map-fence` ok; `--map-fence-excl` crit; `--map-rally` warn; `--map-home` text; `--map-gcs` text-dim; `--map-vehicle` accent with white outline |
| Waypoint markers | white disc, accent ring and number; selected = accent fill, white number; land = crit ring; ROI = warn ring |
| Charts (max 6 series, in order) | `--chart-1` `#2563EB`, `--chart-2` `#DC2626`, `--chart-3` `#16A34A`, `--chart-4` `#9333EA`, `--chart-5` `#EA580C`, `--chart-6` `#0891B2`; grid `--chart-grid` = border. Roll/pitch/yaw always use the axis tokens instead |
| PFD / attitude | `--hud-sky` `#1F5FA8` deep blue over `--hud-ground` `#6E4520` deep brown (readable outdoors); `--hud-line` white with a `--hud-halo` dark outline on every line and number (both themes); 3 px horizon, haloed ladder (dashed below the horizon, clipped inside the roll arc), roll ticks 10/20/30/45/60, larger outlined aircraft symbol (warn), heading tape with N/E/S/W in the accent colour; tapes on panel at 90% |
| 3D vehicle model | `--model-body` `#D5DAE1`, arms text-faint, front props accent, rear props warn, grid border |
| My Screen widgets | `--widget-bg` panel, `--widget-border` border, `--widget-title` text-dim |
| Terminals and consoles | `--input-bg` background, `--text` monospace |
| Video tiles | `--panel-sunk` letterbox; OSD text `--osd-text` (white) with an `--osd-shadow` halo, the same in both themes; the video itself is untouched |
| Brand mark | `--logo-bg` `#2563EB`, `--logo-fg` white, the same in both themes |

**Removed:** the "Dark" basemap and the old dark Electron window background (`#070b14`). The single-theme rule was
reversed by the owner: Night (2.1) is an additional, separately tuned token set, not the old dark look.

### 2.1 Night theme (black)

True-black, neutral grey surfaces with no blue tint (owner decision), off-white text, the one blue accent and the same
status / axis / chart hues. Every Light token has a Night value (checked by `tests/ui-theme.test.ts`, which also
checks the surfaces and text greys are neutral); only `--logo-*` and `--osd-*` are identical, and shape, spacing,
type and motion are shared. On black, shadows barely show, so borders carry the separation.

| Token | Night | Token | Night |
|---|---|---|---|
| `--bg` | `#000000` | `--text` | `#EDEDED` |
| `--panel`, `--bg-elev` | `#0E0E0E` | `--text-dim` | `#A6A6A6` |
| `--panel-strong` | `#141414` | `--text-faint` | `#7A7A7A` (non-essential only) |
| `--panel-sunk` | `#181818` | `--text-inverse` | `#0A0A0A` (ink on bright fills) |
| `--input-bg` | `#0A0A0A` | `--overlay` | `rgba(0,0,0,0.7)` |
| `--border` | `#262626` | `--border-strong` | `#363636` |
| `--accent` | `#4F8EF7` | `--accent-hover`, `--accent-2` | `#60A5FA` |
| `--accent-soft` | `rgba(79,142,247,0.16)` | `--btn-bg` / hover | `#161616` / `#1F1F1F` |
| `--ok` / `--ok-text` / soft | `#22C55E` / `#4ADE80` / `rgba(34,197,94,0.14)` | `--warn` / `--warn-text` / soft | `#F59E0B` / `#FBBF24` / `rgba(245,158,11,0.14)` |
| `--crit` / `--crit-text` / soft | `#EF4444` / `#F87171` / `rgba(239,68,68,0.15)` | `--info` / `--info-text` / soft | `#06B6D4` / `#22D3EE` / `rgba(6,182,212,0.14)` |
| `--axis-roll` / `-pitch` / `-yaw` | `#F87171` / `#4ADE80` / `#60A5FA` | `--chart-1…6` | `#60A5FA` `#F87171` `#4ADE80` `#C084FC` `#FB923C` `#22D3EE` |
| `--hud-sky` / `--hud-ground` | `#173A66` / `#4E3119` (deep blue over deep brown, darker than Light) | `--model-body` | `#A3A3A3` |
| `--map-path`, `--map-vehicle` | `#60A5FA` | `--map-trail` | `rgba(96,165,250,0.6)` |
| `--shadow-card` / `--shadow-1` | `0 1px 2px rgba(0,0,0,.6)` / `0 8px 24px rgba(0,0,0,.7)` | `--chart-grid`, `--widget-border` | `#262626` |

`--text-inverse` is dark in Night: the Night fills (accent buttons, crit, the status step badges, the home marker, the
selected waypoint) are bright, so dark ink passes AA where white would not (Material's dark "on-primary" pattern).

**Night contrast (WCAG 2.1)** — on panel / bg / sunk / strong:

| Text | Ratio | Text | Ratio |
|---|---|---|---|
| text | 16.5 / 17.9 / 15.2 / 15.7 | ok-text | 11.1 / 12.1 / 10.2 / 10.6 |
| text-dim | 7.9 / 8.6 / 7.3 / 7.6 | warn-text | 11.6 / 12.6 / 10.6 / 11.0 |
| accent | 6.0 / 6.5 / 5.5 / 5.7 | crit-text | 7.0 / 7.6 / 6.4 / 6.7 |
| accent-hover | 7.6 / 8.3 / 7.0 / 7.2 | info-text | 10.7 / 11.6 / 9.8 / 10.2 |
| text-faint (non-essential) | 4.5 / 4.9 / 4.1 / 4.3 | | |

Status text on its soft fill (over panel): ok 9.0, warn 9.3, crit 6.1, info 8.8, accent-hover on accent-soft 6.2.
Ink (`--text-inverse`) on accent / crit / ok-text / map-home / map-gcs: 6.2 / 5.3 / 11.4 / 16.9 / 8.1.

**Switching.** Setting `ui.theme` (`'light' | 'night'`, default `'light'`) is saved with the other settings and also
mirrored to `localStorage` so the boot splash paints in the right theme. Old saved settings load unchanged (the removed
top-level `theme` field is dropped). Switches: the Sun/Moon button next to the top-bar gear (a toggle: name "Night
theme", `aria-pressed`, tooltip "Switch to Night/Light theme"), the gear menu, Settings → Appearance → Theme, and the
command "Toggle Night theme". A switch applies instantly with no reload: `applyTheme()` rewrites the CSS variables,
sets `color-scheme` (native scrollbars and form controls) and `data-theme`, and fires `onThemeChange` /
`useThemeVersion()`. That signal makes the map re-paint its background, base tiles, overlays and waypoint icons,
rebuilds the My Screen mini-map, and re-renders the three.js model; the PFD, Tuning scope and video OSD canvases read
the tokens every frame.

**Night map.** Only the Light (muted street) base map changes: the same OSM tiles are inverted with MapLibre raster
paint (`raster-brightness-min` 0.8 > `raster-brightness-max` 0.04, saturation −1, contrast +0.1): neutral black land,
lighter grey water and roads, light labels, no blue tint. No other tile service. Satellite, Hybrid, Street and
Terrain are drawn as-is, and the base-map choice does not change with the theme. MapLibre's dark control icons are
inverted in Night (CSS filter).

### 2.2 Glass (top bar, Vehicle Controls, Flight Modes)

The top bar, the two flight side panels and the map tools are see-through "glass" over the map (class `.frosted`; the
map tools `.frosted.flat`, without a blur layer of their own); the map canvas reaches up under the top bar. Owner
decision: the map must stay clearly visible through them, so by default the panel fill is 35 % with an 8 px blur and a
mild scrim. The fill is `color-mix(in srgb, var(--panel) calc(var(--glass-alpha) * 100%), transparent)` plus the
`backdrop-filter` (blur `--glass-blur` 8 px, `saturate(1.4)` and the scrim below), both on `.frosted::before`.
They are on the pseudo-element, not on `.frosted` itself, because a `backdrop-filter` (or filter / transform) on an
ancestor becomes the containing block of its `position: fixed` descendants: the anchored tooltips would be clipped
inside the panel. `.frosted` only sets `position: relative; isolation: isolate`, the border (`--glass-border`), the inner
highlight (`--glass-highlight`) and the on-glass token remaps. `--glass-bg` is the 85 % reference colour the contrast
tests use; no CSS reads it.

**Legibility rule (see-through).** Below 85 % opacity, legibility comes from the text, not from a dense fill: every label,
icon and see-through button on glass carries a panel-coloured halo (`--glass-halo`: an OPAQUE 1 px ring, eight unblurred
text-shadow offsets in the full panel colour from 70 % opacity down, then a soft 3 px / 5 px fade; icons get four
unblurred 1 px drop-shadows; buttons take it explicitly because the UA stylesheet sets `text-shadow: none` on them), so
each label is AA against the ring it is drawn on (the glass shades on the opaque panel: ≥ 4.5:1 for every role, both
themes). Small header text sits on opaque local scrims (`.sp-head`, `.lp-head` and the top-bar tabs: the panel at 85 %;
the current-mode row and badges are opaque soft fills), and the top-bar tabs use weight 600. Buttons and mode cards add
no second opaque layer: `--glass-btn-bg` (Light white 14 %, Night white 8 %) and a 1px `--glass-btn-border`; Arm, the
solid emergency controls, active controls, the current mode and Disarm keep their solid fills and no halo. Measured on
real satellite imagery at the default 35 % (screenshot pixels): the ring pixels next to the glyphs read 8.9–17.9:1
(p5) for panel headers, group headers, CURRENT MODE, control buttons and mode cards, Light over dense forest and Night
over glacier snow; without the ring the same labels would be 2.7–9.5:1.

**Reference (85 % and up).** At 85 % opacity or more, text on glass is AA flat over any imagery. The worst case is the flat blend
of the glass over pure black (Light) or pure white (Night): `#D9D9D9` and `#323232`; a blur cannot make it worse. 85 % is
the alpha that case needs, together with slightly stronger on-glass shades used only inside glass: `--glass-text-dim`,
`--glass-accent`, `--glass-ok/warn/crit/info-text` (Light `#424A57` `#1D4ED8` `#166534` `#92400E` `#B91C1C` `#155E75`;
Night `#BDBDBD` `#60A5FA` `#4ADE80` `#FBBF24` `#FCA5A5` `#22D3EE`). Worst-case contrast at 85 %: Light text 12.6,
secondary 6.3, accent 4.7, status 4.6–5.1; Night text 10.9, secondary 6.8, accent 5.0, status 6.7–7.7
(`tests/ui-glass.test.ts`).

**Opaque soft fills.** Inside glass, `--accent-soft` and `--crit-soft` map to the opaque `--glass-accent-soft` (Light
`#EAF1FE`, Night `#182233`) and `--glass-crit-soft` (`#FDECEC`, `#3A1A1A`), so badges and selected items never blend
with the map: their text stays ≥ 4.5:1 at any opacity.

**Panel transparency.** Settings → Appearance → Panel transparency: presets **See-through** (the default, 65 %
transparent) and **Solid** (0 %), and a slider 0–75 % in 5 % steps (stored as the opacity `ui.glassAlpha`, 25–100,
default 35; a saved 85 from before the see-through default moves to 35 once, `ui.glassV` 2). Below 85 % opacity the scrim
grows with the strength `s` (0 at 85 %, 1 at 25 %): the backdrop gets `contrast(1 − 0.3 s)` and `brightness(1 ± 0.12 s)`
(toward the panel colour), mild so roads and buildings stay recognisable. The flat worst case over pure black / white
(no halo) is asserted in `tests/ui-glass.test.ts` (35 %: Light text 3.6, Night 3.1; accent / status 1.3–1.9), which is
why the halo ring is mandatory below 85 %. Beyond the see-through preset (more than 65 % transparent) the slider's hint
and its screen-reader value warn: "labels rely on their halo; less readable over busy imagery". When the migration moves a
saved 85 % to 35 %, a one-time notice says so ("Panels are now see-through. Settings → Panel transparency → Solid
restores the previous look.", `ui.glassNotice`).

**Reduce transparency.** Settings → Appearance → Reduce transparency (`ui.reduceTransparency`, default off; sets
`data-transparency="reduced"`) turns the glass solid and overrides the slider; so does the system
`prefers-reduced-transparency` where supported. Measured cost with the map re-rendering every frame: 60 fps either way
(p95 16.8 ms glass vs. 16.8–17.0 ms solid).

**Emergency controls** (E-STOP, Force disarm) stay solid red when available. When unavailable they keep an opaque
`--panel` fill at every glass opacity, a full `--crit` border (≥ 3:1 against the fill and against the glass around it)
and a `--crit-text` label (≥ 4.5:1), no hover, and a tooltip that says why ("Emergency stop unavailable: no vehicle
connected", or the Command Bus reason).

**Reports stay light.** Printed / PDF reports (`src/ui/reports/html.ts`) always use the Light tokens (`REPORT_TOKENS`),
whatever the app theme.

## 3. Typography

Bundled fonts (`@fontsource/inter`, `@fontsource/jetbrains-mono`, latin subset, imported in `src/ui/main.tsx`), served
from the app bundle (no network; CSP `font-src 'self'`), with system fallbacks after them:

* UI: `"Inter", "Segoe UI Variable Text", "Segoe UI", system-ui, -apple-system, sans-serif` — weights 400/500/600/700
* Live numbers and code: `"JetBrains Mono", "Cascadia Mono", Consolas, ui-monospace, monospace` — weights 400/500
  (heavier mono weights render at 500: `font-synthesis-weight: none`, no faux bold)
* `font-variant-numeric: tabular-nums` on `body`, so every number (Inter or mono) keeps a fixed width

Every size is a multiple of the base size (`--font-size`, 13px) so the **Text size** setting scales the whole UI.

| Role | Size | Line | Weight | Notes |
|---|---|---|---|---|
| Page heading (CC tab title, dialog title) | 1.54em (20px) | 28px | 600 | |
| Section heading | 1.15em (15px) | 22px | 600 | |
| Card title | 1em (13px) | 18px | 600 | |
| Body | 1em (13px) | 20px | 400 | |
| Small / help text | 0.92em (12px) | 17px | 400 | `--text-dim` |
| Technical label | 0.85em (11px) | 14px | 600 | uppercase, letter-spacing 0.06em, `--text-dim` |
| Table text | 0.96em (12.5px) | 18px | 400 | numbers right-aligned, mono |
| Telemetry value (top bar, tiles) | 1.23em–2.15em (16–28px) | 1.1 | 600 | mono, tabular |
| Telemetry unit | 0.85em | – | 500 | `--text-dim`, after the value |

Weights used: 400, 500, 600, 700 (700 for the armed state, mode and emphasis only).

## 4. Spacing, shape, elevation, motion, focus, icons

* **Spacing (8px grid):** tokens `--space-1`…`--space-6` = 4, 8, 12, 16, 24, 32 px, used by the shared components in
  `styles.css`. Card padding 16; section gap 16; control gap 8; page (CC body) padding 24; modal 16×24.
* **Radius:** `--radius` 8px cards, dialogs, panels, popovers; `--radius-sm` 6px inputs, buttons, badges, nav items;
  999 pills.
* **Borders:** 1px `--border` everywhere (cards, inputs, dividers); secondary buttons 1px `--border-strong`.
* **Elevation:** two levels only.
  * Level 0 (cards): 1px border + `--shadow-card` `0 1px 2px rgba(15,23,42,0.06)`.
  * Level 1 (floating: popovers, menus, dialogs, toasts, map tools, docked PFD): `--shadow-1` `0 8px 24px rgba(15,23,42,0.08)`.
* **No** glow, glass blur on content, 3D tilt, gradients on buttons, or perspective transforms.
* **Motion:** 150–250 ms ease-out for panel open/close and hovers, never a spring or overshoot. CSS: `--t` is a whole
  timing (`180ms` + `--ease` `cubic-bezier(0.2, 0.8, 0.2, 1)`), used as `transition: <prop> var(--t)`. framer-motion:
  `fade()` (160 ms ease-out) on dialogs, and `<MotionConfig transition={fade()}>` in `App.tsx` makes every other
  motion component (slides, layout moves) a tween too. Telemetry smoothing (`anim/engine.ts` springs for needles, PFD,
  map markers) is data filtering, not UI motion, and is unchanged. Respects the "reduce motion" setting and the system
  `prefers-reduced-motion` (CSS durations collapse to 1 ms; framer-motion `reducedMotion="user"`). Popovers fade in 6 px
  from their anchor (160 ms); toasts slide 24 px; dialogs fade and rise 8 px; skeletons shimmer with a transform-only band.
  Live values that change many times a second (radio channel bars, the heartbeat blink) are written to the DOM directly,
  not through React state.
* **Focus:** `:focus-visible` draws a 2px `--accent` outline (offset 2px) on every interactive element; inputs and the
  search fields show an accent border + 1px ring instead.

### Icons

* One set: **lucide-react**. No emoji or Unicode pictographs as icons (status dots are `.dot`).
* Stroke width 1.5 everywhere (`.lucide { stroke-width: 1.5 }` in `styles.css`).
* Size by context (CSS, overrides the `size` prop): 16px in buttons and tabs, 18px in navigation (Control Center rail),
  12px in badges. Empty states and dialog headers keep their larger explicit sizes.
* Colour: inherits the text colour; inside secondary buttons icons default to `--text-dim`; active controls (`.btn.active`,
  `.cc-nav-item.on`) turn accent. Status icons use the status colour.

## 5. Components

All in `src/ui/components/ui.tsx` (and `overlays.tsx`). Tabs compose these; they don't restyle them.

| Component | Spec |
|---|---|
| **Button** | 32px high (sm 28, xs 24, lg 40), radius 6, weight 500, 16px icon. *Primary*: accent fill, white text. *Secondary* (default): white, `--border-strong`, `--text`. *Ghost*: no border, `--text-dim`, hover `--panel-sunk`. *Danger*: white, `--crit-text` text, `--crit` border; filled crit (`.danger.solid`) only inside a confirmation and on emergency controls a pilot must find instantly (emergency stop, force disarm, parachute, motor-test Stop). Busy shows a spinner and keeps the width. |
| **HoldButton** | Secondary button with a crit fill that grows while held. |
| **Input / NumberInput** | 32px, `--input-bg` (surface subtle), 1px `--border`, radius 6; focus = 2px accent ring; unit suffix in `--text-dim`; error = crit border plus message below. |
| **Select** | Same frame as Input with a chevron. Menus are level-1 floating. |
| **Toggle** | 32×18 track: off `--border-strong`, on `--accent`; white knob. |
| **Tabs (sub-navigation)** | One style for every sub-nav: text tabs with a 2px accent underline on the active tab. Replaces rows of `btn sm active`. |
| **Section / Card** | White, 1px border, `--shadow-card`, radius 8, padding 16. Header: card title, optional sub text in `--text-dim`, actions right-aligned. |
| **Table** | Header row on `--panel-sunk`, technical-label style; rows 36px with a hairline between them; hover `--bg`; selected `--accent-soft`; numbers right-aligned mono; sticky header when scrolling. |
| **Modal / Dialog** | White, radius 8, level 1; header with title and close; footer right-aligned (secondary then primary). Backdrop `--overlay`. Rendered in a portal so nested dialogs cover the window. Esc closes only the topmost dialog. |
| **Confirm (critical)** | Modal with a crit icon, a plain statement of consequence, and a crit primary button; typed confirmation for destructive firmware/reset actions (existing behaviour kept). |
| **Toast** | Bottom-right stack, white, level 1, 3px left edge in the status colour, icon, title and one line; auto-dismiss 5 s except crit. |
| **Tooltip** | `--panel` surface (white in Light, near-black in Night), level 1, `--text` 12px, 6px radius, 400 ms delay. |
| **Badge / status pill** | Soft status background, `--*-text` status text, 6px radius, 11px label style, 12px icon. |
| **Telemetry tile** | Label (technical style) above value (mono) and unit; value turns warn/crit by threshold and adds an icon. |
| **Empty state** | Centred icon in `--text-faint`, one line title, one line of help, optional primary action. |
| **Loading state** | Skeleton bars in `--panel-sunk` for content; inline spinner in buttons; map shows a small "Loading map…" chip. |
| **Error state** | Card with crit left edge, what failed, and a Retry action. Replaces silent failures. |
| **Progress** | 6px track `--panel-sunk`, accent fill, percentage in mono beside it; stage list for multi-step jobs (firmware). |

## 6. Navigation and layout

### Flight screen

* **Top bar** (48px, white, 1px bottom border), nothing else on it (`flight/TopBar.tsx`):
  * **Brand:** logo tile + "Skynox GCS" (the text hides below 1100px).
  * **Tabs:** Fly · Plan · Setup · Analyse · Expert, lucide icon + label, active = 2px accent underline. Fly is the
    flight screen (closes the Control Center); the others open the Control Center on that group (the open tab is kept
    when it already belongs to the group). The Control Center opens below the bar, so the tabs stay usable. Tab and
    arrow keys move between tabs. Below 1280px the labels collapse to icons with tooltips.
  * **Connection indicator** (right): status dot (ok / warn / crit / idle) + short link name ("COM5 · 57600",
    "UDP 14550") + the state in words when unhealthy. Click: the link list, the vehicle switcher (2+ vehicles) and
    "Connections…"; with no link it opens the Connect dialog.
  * **Menu** (settings icon): Settings, Connections, Command palette, Skynox AI, Fleet, Keyboard shortcuts, Training,
    About. Popovers take focus (arrow keys in the menu) and Escape closes only the popover, returning focus.
  * Flight mode and arm state are not in the bar: they live in the side panels.
* **Map** fills the stage. Map tools sit in one vertical floating group at the top-right, laid out with flex, not
  `right: 220px` offsets. Default base map: Light (OSM tiles muted to the palette); Satellite is one click away.
* **Side panels:** Vehicle controls (left, 248px) and Flight modes (right, 200px), both scroll independently and
  become icon rails below 1440px. Each collapses from a chevron in its header (`flight/SidePanel.tsx`; open/closed is
  remembered for the session only). Collapsed: a slim header plus a summary row: the arm-state badge (ARMED =
  `--crit-soft` / `--crit-text`, bold; DISARMED and "No vehicle" neutral) or the flight-mode badge (`--accent-soft` /
  `--accent-hover`, "—" when not connected). Open: the current mode is on top of Flight modes and the arm state sits
  above the Arm button. **E-STOP is never hidden:** a collapsed Vehicle controls panel keeps a compact hold-to-stop
  E-STOP in its summary row.
* **PFD** docks bottom-left of the stage by layout, not `left: 268px`; floating, it stays inside the stage.
* **Bottom bar** (132px): a 36px **status strip** on top, then the console row (Control Center tile, message console,
  quick buttons). The strip (`statusModel.ts`) has groups split by a hairline: [link · flight controller]
  [GPS · EKF · radio] [battery, with the return-home reserve badge only when low] [pre-arm] … [flight timer · clock ·
  alerts]. **Quiet when normal, prominent when not:** an OK or idle chip is quiet (icon plus a short value, no tint, no
  label, e.g. "Ready" for ready to arm); a warn or crit chip adds its label and a tinted fill (warn icon in
  `--warn-text`). Every detail ("Ready to arm", HDOP, battery time left, each pre-arm reason) is in the chip's tooltip
  (hover or keyboard focus) and aria-label. Compaction (c1–c4) only tightens spacing and shortens text; the clock is the
  only chip it hides (last level). The left groups sit in a clipping box: at the very narrowest they give way, never the
  right group with the unread-alerts count.

### Control Center

* Full-window sheet below 1440×900, centred 1480×940 above. No perspective transform.
* **Left rail** (232px, `--bg-elev`), grouped:
  * **Setup:** Setup Wizard, Calibration, Flight Modes, Radio / RC, Motors & ESC, Sensors, Power & Battery, Failsafe
  * **Plan:** Mission Planning, Geofencing
  * **Analyse:** Tuning, Logs & Analysis, Telemetry & Links, Camera & Gimbal
  * **Expert:** Full Parameters, Advanced & Developer, Pro Tools
* **Header:** tab title (page heading), short description, global search on the right.
* **Body:** 24px padding, scrolls; cards in a 12-column grid that collapses to 1 column below 1100px of content width.

### Mission and Geofence tabs

* Split view: the **map takes the left 60%** (minimum 520px), the item list and editor the right 40%.
* When the map (min 520px) and the list (min 400px) no longer fit side by side (about 930px of tab content width),
  the map sits on top (min 360px high) and the list below. At 1366×768 the split view is used.
* Map toolbar (top-left on the map): draw tools for the tab. Map controls (top-right): layers, follow drone,
  fit all, centre on GCS. Bottom-left: cursor coordinates and scale bar. Bottom-right: zoom.

## 7. Responsive behaviour

| Width × height | Behaviour |
|---|---|
| ≥ 1600 × 900 | Everything as designed |
| 1366 × 768 (minimum supported) | CC full-window; side panels collapsible (icon rails); bottom bar 132px incl. the status strip; Mission/Geofence split 55/45 with a 520px map; tables scroll inside their card, never the page |
| < 1366 | Not a target; layouts stack rather than overflow |

Every Control Center tab is checked at 1366×768 for: no horizontal page scroll, no clipped controls, no overlapping
floating elements, readable tables.

## 8. Screen checklist (used in review)

- [ ] Uses only shared components and tokens (no literal colours, no inline font sizes in px)
- [ ] In Light no dark surfaces (and no pure-black text); in Night neutral black greys with no light patches (check both themes)
- [ ] lucide icons only (no emoji), roll/pitch/yaw in the axis colours, status text in the `--*-text` shades
- [ ] Muted `--text-faint` only on non-essential text; live numbers in `--mono`
- [ ] Clear page heading and section structure
- [ ] Empty, loading and error states present where data can be missing
- [ ] Status shown with icon or text, not colour alone
- [ ] Works at 1366×768
- [ ] Keyboard: tab order, visible focus ring, Esc closes only the top dialog
- [ ] All previous functions still reachable
