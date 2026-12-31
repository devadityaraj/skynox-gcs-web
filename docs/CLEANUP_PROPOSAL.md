# Cleanup proposal (Phase 5) — waiting for owner approval

Nothing below has been deleted. Each item was re-checked with a repository-wide search on 2026-11-04.
`src/ui/logs/` and `src/core/logs/` are still missing, so anything marked **(re-check after logs)** may be used by that
code and must be checked again once the folders are supplied.

## Already done as part of approved decisions

| Item | Decision |
|---|---|
| 6 extra themes, Theme Studio, theme toggle, AI/command theme switching, `data-skin` attributes | D2 |
| "Dark" basemap (CARTO `dark_all`) | D2 (single light theme) |
| `updates.skynox.example` placeholder update server (`build.publish` is now `null`) | D5 |
| Dead theme tokens (`glow`, `glass-blur`, `glow-strength`, `anim-style`) | D2 |
| Unused `#vglow` SVG filter in vehicle markers | map bug fix |

## Proposed removals

### A. Unused main-process IPC handlers (attack surface, no renderer caller)

| Channel(s) | File | Why | Impact |
|---|---|---|---|
| `app:relaunch`, `app:zoom` | electron/main.ts | never called | none |
| `db:export`, `db:import` | electron/db.ts | never called; `db:import` overwrites the database and relaunches | none (Pro Tools backup uses its own zip export) |
| `files:append`, `files:mkdir` | electron/files.ts | never called **(re-check after logs)** | none |
| `tiles:providers`, `tiles:stats`, `tiles:clear` | electron/tiles.ts | never called; `tiles:clear` deletes folders | none (could instead become a "Clear map cache" button — say if wanted) |
| `ssh:exec`, `ssh:list`, `ssh:download`, `ssh:upload` | electron/companion.ts | never called; give file transfer and command execution on the companion computer | none (the interactive SSH shell stays) |
| `video:installProgress` push | electron/video.ts | sent but nothing listens | none (or wire it to a progress bar — say if wanted) |

### B. Bluetooth device picker — needs a decision, not just removal

`electron/main.ts` intercepts `select-bluetooth-device` and sends `bt:devices`, but nothing in the renderer listens or
answers `bt:select`. A Bluetooth (BLE) telemetry connection therefore waits forever for a device choice.

| Option | Effect |
|---|---|
| **1. Build a small device picker** (recommended) | BLE radios work; the user picks the device |
| 2. Remove the interception | Electron picks the first device it finds |
| 3. Remove BLE links entirely | BLE option disappears from the Connect dialog |

### C. Unused renderer code

| Item | Location | Impact |
|---|---|---|
| `assets/skynox-wordmark.png` | src/ui/assets | none (no reference) |
| `cc/mapDraw.ts` (`drawOnMap`, `pickOnMap`) | src/ui/cc | none: the Mission and Geofence tabs now draw on their own maps (re-check CameraTab ROI and Pro Tools offline-maps callers first) |
| `export { lazy }` | App.tsx | none |
| `export { cls }` | flight/LeftPanel.tsx | none |
| `export { TABS }` (duplicate of `CC_TABS`) | cc/ControlCenter.tsx | none |
| `export { signalList }` | myscreen/widgets.tsx | none |
| `useAsync` | components/ui.tsx | none |
| `activeVehicle` | state/app.ts | none |
| `ExplainButton`, `useSortedParams`, `usePick`, `useParam` | cc/paramUi.tsx | none |
| `void X` dead-import suppressions | ProToolsTab, TelemetryTab, TuningTab, SettingsPanel, FleetPanel, TrainingPanel, planStore, configCommands, startup | none **(ProToolsTab: re-check after logs)** |
| Unused animation preset fields (`glow`, `trails`, `tilt`, `overshoot`, `smoothing`) | anim/engine.ts | none |
| `ModelProps.color` | three/VehicleModel.tsx | none |
| Unused CSS: `.prearm-banner`, `.upper`, `.console .line`, `.console .src`, `.ctl-grid .wide`; duplicate `.side.left`, `.bottombar`, `.btn:disabled` rules | styles.css, flight.css | none |
| "hardware-verified: pending" developer notes shown in the UI | AdvancedTab.tsx, TelemetryTab.tsx | text only |

### D. Settings with no effect

| Item | Why | Impact |
|---|---|---|
| "Anonymous usage statistics" toggle (`telemetryOptIn`) | nothing reads it; no statistics are ever sent | toggle removed |
| `updates.auto` toggle | nothing reads it; updates are not configured (D5) | toggle removed with the "Check for updates" row |

### E. Language dictionaries (`src/ui/i18n.ts`)

Only four Settings labels use translations; the rest of the UI is English-only, so choosing another language changes
almost nothing. `applyLanguage` (right-to-left layout for Arabic) is used.

| Option | Effect |
|---|---|
| **1. Remove the 10 dictionaries and the language picker** (recommended until real translation work is planned) | English only, ~10 KB less, no misleading setting |
| 2. Keep as is | Picker stays but barely changes anything |

### F. Duplicate helpers (consolidate, no behaviour change)

GPS fix labels (3 copies), inline distance maths (2, replace with `core/util/geo`), health score ring (2), terminal box
(3), custom modal backdrops in ControlCenter / CommandPalette (now portalled; could use `Modal`).

## Kept on purpose (reference data)

Calibration tables, MAVLink dialect XML and generated code, the `CAMERAS` sensor database, USB vendor/product tables,
widget presets, default checklists and maintenance tasks, `resources/icon.png`, flight-mode tables, parameter aliases.

## To approve

Reply with the sections to apply, e.g. "A, C, D, E1, F; B1".
