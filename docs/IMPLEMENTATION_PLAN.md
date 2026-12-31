# Skynox GCS — Implementation Plan

Status: **waiting for owner approval** (Phase 0 milestone). No code has been changed.
Companion documents: [ARCHITECTURE.md](ARCHITECTURE.md), [UI_DESIGN_SYSTEM.md](UI_DESIGN_SYSTEM.md).

## 0. Decisions needed before work starts

| # | Decision | Recommendation |
|---|---|---|
| D1 | **Logs folders.** The renderer cannot load without `src/ui/logs/` and `src/core/logs/`, so nothing can be checked in the running app until they are supplied. | Supply the folders. Until then, work continues on everything that can be verified by typecheck, unit tests and build. |
| D2 | **Remove the other 6 built-in themes, Theme Studio, the theme toggle and the AI "change theme" command** (substantial deletion; required for "one theme"). | Approve. The token system stays; only one theme is defined. |
| D3 | **Fonts.** Inter and JetBrains Mono are referenced but never bundled; on stock Windows the app falls back to Segoe UI / Consolas. | Use the system stack (Segoe UI Variable, Cascadia Mono): no new dependency, works offline. Bundling Inter would need a new font package. |
| D4 | **Obfuscation.** Needs a new dependency (`javascript-obfuscator`) and can break code that relies on function names. | Skip. Ship minified bundles, no source maps, asar, and Electron fuses. Revisit only if you want it. |
| D5 | **Auto-update placeholder** `https://updates.skynox.example/gcs`. | Remove the `publish` block and hide "Check for updates" until a real update server exists. |
| D6 | **Security hardening** that changes behaviour: require a token for the local REST/WebSocket API, restrict permissions to the app's own origin, add a navigation guard, enable the renderer sandbox, verify SSH host keys. | Approve as task S4. Each change is listed in section 4. |
| D7 | **Firmware safety guards** that could block a flash that works today: DFU board check (with an explicit override, like the serial path), refusing to reboot a vehicle into its bootloader unless it is connected over local USB serial. | Approve. Both have an override. |

## 1. Phases

Order follows the spec, with the one-line blocker fix first because everything else depends on it.

| Phase | Content | Can run before D1 is resolved? |
|---|---|---|
| 2 (first) | `.gitignore` fix | yes |
| 1 | Design tokens, shared components, then every screen | code yes; visual check no |
| 4 | Shared map engine, Mission map, Geofence map, live positions | code and unit tests yes; visual check no |
| 3 | Functional testing and bug fixes: video, firmware, Pro Tools, Advanced | yes (simulated devices, unit tests) |
| 5 | Junk removal: **proposal only**, then wait for approval | yes |
| 6 | QA: typecheck, all suites, build | partly (typecheck and build fail until D1) |
| 7 | Windows installer with source protection | builds only after D1 |
| 8 | Release validation: install, launch, navigate | only after D1 |

## 2. Tasks

Developers work in parallel, one per area: **dev-ui** = `src/ui/`; **dev-lib** = `src/core/`, `tests/`;
**dev-server** = `electron/`, `scripts/`, `package.json`, `vite.config.ts`, `.gitignore`, CI. Every task goes through
`pm` review (up to 3 rounds), then `integrator`, then `final-reviewer`.

| ID | Task | Dev | Depends | Done when |
|---|---|---|---|---|
| **B1** | `.gitignore`: `logs` → `/logs/`, `.log` → `*.log`; stop ignoring `build/` resources needed by mac builds | server | – | `git check-ignore src/ui/logs/x.ts` prints nothing |
| **U1** | Design tokens: one theme from UI_DESIGN_SYSTEM.md in `themes.ts`; remove other themes, Theme Studio, toggle, AI theme command (D2) | ui | – | `applyTheme` has one theme; no theme switch left in UI, palette or AI |
| **U2** | Purge black and hard-coded colours: CSS, PFD canvas, MapLibre paint, waypoint icons, 3D model, terminals, boot splash, reports; make map/PFD colours follow tokens | ui | U1 | grep finds no `#000`, near-black or `rgba(0,0,0` outside video content; map colours read tokens on theme apply |
| **U3** | Shared components restyled per design system: Button, inputs, Select, Toggle, Tabs (one sub-nav style), Table, Section/Card, Modal (fix nested Esc and the `.cc` containing-block bug), Toast, Tooltip, Empty/Loading/Error states; typography scale tied to the Text size setting | ui | U1 | every component in ui.tsx matches the spec; nested modals cover the window; Esc closes only the top dialog |
| **U4** | Shell: top bar, bottom bar (shorter), Control Center rail grouped into sections, header with search; remove magic-number coupling (`left:268`, `right:220`…) | ui | U3 | flight screen and CC usable at 1366×768 with no overlap |
| **M1** | Shared map engine: extract style/base layers, overlays, plan → GeoJSON, live layers (vehicle, trail, home, GCS), editing into `src/ui/map/engine/`; MapView rebuilt on it with identical behaviour; only the main map owns `mapRef` | ui | U2 | MapView behaves as before; unit tests for GeoJSON builders |
| **M2** | `PlanMap` component: per-instance follow, fit-all, layer switcher (satellite, hybrid, street, terrain; dark removed), scale bar following units, cursor coordinates, loading/error overlay, ResizeObserver, full disposal on unmount | ui | M1 | two instances can mount and unmount repeatedly without leaks |
| **M3** | Mission tab map: click add, drag, right-click delete, numbered markers, route, per-leg and total distance/time, upload/download, save/load (formats unchanged); survey/corridor/structure draw on the tab map (fixes dialogs never opening) | ui | M2 | every listed action works in the tab without closing the CC |
| **M4** | Geofence tab map: draw polygon/circle incl/excl, insert/delete/drag vertices, move whole zone, delete, return point drawn and draggable, rally, upload/download, validation messages | ui | M2, L1 | every listed action works in the tab; invalid fences cannot be uploaded without an explicit override |
| **M5** | Map bug fixes: double-click adds vertex twice, click marks plan dirty, per-kind dirty flags, home snaps back, stale GCS/ADS-B layers, drag stuck when mouse leaves the map, follow fights user pan, GCS location restarts when its settings change | ui | M1 | each bug has a regression check |
| **L1** | Geofence geometry validation in `src/core/`: ≥3 vertices, self-intersection, duplicate vertices, radius > 0, home/return inside keep-in and outside no-fly | lib | – | unit tests cover every rule |
| **L2** | Core bug fixes: IN_PROGRESS command hang (cap + link loss), telemetry not filtered by component, pre-arm regex, re-init after FC reboot, IMU unit mismatch, signing/tlog on late connect, mission upload sender filter and `clear()` guard | lib | – | unit tests for each |
| **L3** | Firmware and MSP core: Intel HEX EOF/length checks, image-fits-layout check, MSP v1 jumbo frames, CLI timeout errors, `exit noreboot` for read-only CLI sessions; tests with simulated serial bootloader and fake DFU device | lib | – | new tests pass; no hardware claimed |
| **L4** | Test config: `npm test` runs offline suites only; SITL only via `npm run test:sitl` | lib | – | `npm test` passes with no network |
| **S1** | Video backend: handle spawn errors (crash today), bound stderr, `-rw_timeout`/stall watchdog, reconnect with backoff, clean temp SDP files, kill FFmpeg on renderer reload/crash, `udp://0.0.0.0:port` support, extract `buildArgs` for tests | server | – | unit tests with mocked spawn; FFmpeg test-pattern integration test if FFmpeg is present |
| **S2** | Firmware backend: honour cancel during download and cloud build, per-job abort, `BlPort.open` leak, corrupt catalog cache refetch, block quit during a flash, bootloader scan limited to known bootloader VIDs | server | – | tests with mocked serial binding |
| **S3** | Main-process robustness: Ollama ENOENT crash, startup failure shows an error window, `isDestroyed` guards, single-instance lock, report:pdf window leak, tile path traversal, update listener pile-up | server | – | each fix has a test or a reproducible check |
| **S4** | Security hardening (D6) | server | D6 | listed changes in place; app still connects, streams and flashes |
| **U5** | Video UI: reconnect/retry button, visible error states, codec-unsupported stops FFmpeg, USB camera race and unplug handling, no restart per keystroke, recording streamed to disk instead of RAM | ui | S1 | manual checklist in TEST_REPORT.md |
| **U6** | Firmware UI: cancel really cancels, no reboot of non-USB vehicles (D7), DFU board check (D7), Esc cannot close the panel mid-flash, truthful "verified" wording | ui | S2, L3 | simulated-device tests; wording matches what is checked |
| **U7** | Pro Tools and Advanced: wire Simulator to the SITL tab, correct API help endpoints, enforce or remove the Pilot role claim, fix CalibrationTab hooks crash, MyScreen null-vehicle crashes, frozen telemetry selectors, gimbal keyboard control, `.sep-v` | ui | U3 | every control verified or fixed |
| **U8** | Screen-by-screen redesign of all 17 Control Center tabs and the panels to the design system | ui | U3, U4 | each tab passes the checklist in UI_DESIGN_SYSTEM.md at 1366×768 |
| **J1** | Junk-removal **proposal** (section 5): list, reason, dependencies, impact | all | – | list delivered; nothing deleted before approval |
| **P1** | Packaging: no source maps shipped, minified main/preload, Electron fuses, exclude build-time resources, move already-bundled UI libraries to devDependencies, remove duplicate `resources` copy, strip test hooks from production | server | D4, D5 | `npm run dist:win` produces an installer with no `.map` files and fuses set |
| **Q1** | Integrator: typecheck, every suite, build, run, installer, install, launch | integrator | all | outputs recorded in TEST_REPORT.md |
| **R1** | Final review | final-reviewer | Q1 | SHIP |

## 3. Bugs and architectural issues found

Full detail with file:line references is kept in the review notes; the most important are below. "Verified" means
confirmed by reading the code, not by running it.

### Critical (data loss, crash, or hardware risk)
1. Firmware: **Cancel during download is ignored**; the board is rebooted, erased and flashed anyway (`FirmwarePanel.tsx:86-114`, `firmware.ts:228`).
2. Firmware: the active vehicle is **rebooted into its bootloader even over telemetry/UDP/SITL**, leaving it stuck until power-cycled (`FirmwarePanel.tsx:100-108, 200-205`).
3. Firmware: **DFU path has no board check** and pushes every flight controller on the PC into DFU (`dfuEntry.ts:15,53-69`).
4. Video: **missing FFmpeg crashes the main process** (no `error` listener on spawn, `video.ts:78-84`). Same pattern for Ollama (`ai.ts:158`).
5. Commands: an **IN_PROGRESS ACK can hang a command forever** and block every later send of it (`commands.ts:100`).
6. Startup: a corrupt database leaves the app **running with no window** (`db.ts`, `main.ts` whenReady chain).
7. Two app instances **overwrite each other's database** (no single-instance lock).
8. Packaging: **main-process source code ships** inside `main.cjs.map`.

### High
* Calibration tab hooks-order crash when a vehicle connects or disconnects (`CalibrationTab.tsx:152`).
* My Screen widgets crash with no vehicle (`widgets.tsx:275,281,286,297,561`).
* Several telemetry widgets never refresh (selectors return mutated objects): Power, Sensors, Motors tabs, EKF widget.
* Telemetry from gimbals/cameras/companions overwrites autopilot state (no component filter).
* Mission survey/corridor/structure dialogs never open (`MissionTab.tsx:159-162`).
* Video: no reconnection, stderr grows unbounded, recordings held in RAM (≈3.6 GB/h).
* MSP: jumbo frames unsupported (blackbox download), CLI timeouts report success, reading settings may reboot the FC.

### Security (task S4, needs D6)
* Any renderer compromise reaches full file system, process spawn and SSH; no navigation guard; sandbox off.
* Local API: token optional, LAN binding possible, `Access-Control-Allow-Origin: *`, no WebSocket origin check.
* Permissions granted to every origin; USB/HID devices auto-selected; screen capture may fall back to a whole screen.
* SSH accepts any host key. Downloaded executables (SITL, FFmpeg, Whisper, Piper) are not checksum-verified.
* Tile provider id allows path traversal (`tiles:clear('..')` deletes userData).

### UI / maps
* Nested modals are clipped to the Control Center and Esc closes both (`cc.css:1` perspective, `ControlCenter.tsx:42`).
* Map overlay colours don't follow theme changes; scale bar ignores unit changes.
* Map: double-click adds a vertex twice, click marks the plan dirty, one `dirty` flag for three kinds, home snaps back,
  stale GCS/ADS-B layers, no fit-all, no cursor coordinates, no loading/error state, fence return point not drawn.
* GCS location ignores settings changes until restart.
* Text size setting doesn't scale px-sized UI. Fixed widths break at 1366×768 (Mission editor 420px, PFD at `left:268`).

## 4. Security hardening detail (D6)

| Change | Effect on users |
|---|---|
| `will-navigate`/`will-redirect` guard: main frame stays on `app://` | none |
| `sandbox: true` for the renderer | none (preload already uses only contextBridge/ipcRenderer) |
| Permission handlers allow only the app's own origin | none |
| Screen capture picks the app window, never falls back to a whole screen | Screen recording records only the app |
| Local API requires a token; LAN binding requires a token; WebSocket origin check | API clients must send the token (**external contract change**) |
| SSH: remember host key on first connect, warn on change | one prompt on first connect |
| Tile provider ids restricted to `[a-z0-9-]` | none |
| Test hooks (`SKYNOX_SCREENSHOT_JS`, `app:capture`, devtools IPC) disabled in packaged builds | none |

## 5. Junk-removal candidates (Phase 5 — for approval, nothing deleted yet)

No mock or demo data was found; the widgets, health screens, Camera and Sensors tabs are wired to live telemetry.

| Candidate | Why | Depends on it | Impact |
|---|---|---|---|
| 6 extra themes, Theme Studio, theme toggle, `ui.setTheme`, `data-skin` attributes | single theme (D2) | Settings, palette, AI intents, Pro Tools tile, backup | none beyond theme switching |
| "Dark" basemap (CARTO `dark_all`) | black surface | Settings map list, tiles provider list | one fewer base layer |
| `updates.skynox.example` publish block and "Check for updates" (D5) | placeholder server | Settings | none until a real server exists |
| `i18n.ts` 10 language dictionaries | only 4 Settings labels are translated; the rest of the UI is English | SettingsPanel, `applyLanguage` (RTL) | Language picker removed or reduced |
| `assets/skynox-wordmark.png` | unreferenced | – | none |
| Unused exports: `App.tsx:70`, `LeftPanel.tsx:105`, `ControlCenter.tsx:117 TABS`, `widgets.tsx:604`, `useAsync`, `activeVehicle`, `ExplainButton`, `useSortedParams`, `usePick`, `useParam` | dead code | – | none |
| `void X` dead-import suppressions in 9 files | dead code | – | none |
| Unused animation preset fields, `ModelProps.color`, `#vglow` filter | dead code | – | none |
| `telemetryOptIn` setting | no consumer | Settings toggle | toggle removed |
| Unused CSS (`.prearm-banner`, `.upper`, `.console .line/.src`, `.ctl-grid .wide`) and duplicate rules | dead CSS | – | none |
| Unused IPC handlers: `bt:*`, `app:relaunch`, `app:zoom`, `db:export/import`, `files:append/mkdir`, `tiles:providers/stats/clear`, `ssh:exec/list/download/upload` | attack surface, unused (some may be used by the missing logs code — re-check after D1) | – | none |
| "hardware-verified: pending" developer notes in UI copy | not user-facing text | – | none |
| Duplicate helpers (GPS fix labels ×3, inline distance ×2, score ring ×2, terminal box ×3, custom modals ×2) | duplication | listed files | consolidated, no behaviour change |

**Keep:** calibration tables, MAVLink dialect and generated code, `CAMERAS` sensor database, USB id tables, widget
presets, default checklists and maintenance tasks, `resources/icon.png`.

## 6. Testing strategy

| Level | What | How |
|---|---|---|
| Unit (offline) | core: geofence validation, mission conversions, formats, survey, commands, MSP, Intel HEX/DfuSe, APJ; map GeoJSON builders; video arg building | vitest, `npm test` |
| Simulated device | serial bootloader (scripted responder on `@serialport/binding-mock`, already installed), fake WebUSB DFU device, fake MSP flight controller, mocked FFmpeg spawn | vitest |
| Integration | real FFmpeg test pattern → fragmented MP4 box check (only if FFmpeg is available); ArduPilot SITL suite (needs network) | vitest |
| App | launch Electron, open every Control Center tab, mission and geofence maps, video panel, firmware panel at 1366×768; screenshots | after D1 only |
| Build | `npm run typecheck`, `npm run build`, `npm run dist:win`, install, launch, uninstall | integrator |

Physical hardware results are reported only when a device was actually connected. Everything else is marked SIMULATED.

## 7. Risks

* **D1 blocks every visual check.** Design and map work can be built and unit-tested, but not seen, until the logs
  folders arrive. UI changes made blind carry more risk; they will be checked screen by screen once the app loads.
* **WebGL contexts.** The main map stays alive under the Control Center; each tab map adds a context. Tab maps must be
  disposed on unmount (Chromium allows about 16).
* **Refactoring MapView** touches the flight screen used in the air. Behaviour must stay identical; it is refactored
  before new features are added.
* **Firmware guards** can block a flash that works today; both have overrides.
* **SITL tests** need network access to firmware.ardupilot.org and GitHub.
* **The CI workflow** runs a subset of tests; it is not changed unless approved.

## 8. Tracking

Progress lives in `PROGRESS.md`, results in `TEST_REPORT.md`, changes in `CHANGELOG.md` (created when work starts).
