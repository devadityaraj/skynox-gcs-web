# Skynox GCS — Architecture

Skynox GCS is a drone ground control station: an Electron desktop app whose React renderer talks MAVLink (ArduPilot,
PX4) and MSP (Betaflight-family) to flight controllers over serial, UDP, TCP, WebSocket and BLE.

> Reviewed 2026-11-04 from the code in this repository. `src/ui/logs/` and `src/core/logs/` are referenced by the code
> but are not in the repository (see [Known gaps](#known-gaps)).

## 1. Process layout

```text
┌──────────────────────────── Electron main process (Node) ────────────────────────────┐
│ main.ts      window, app:// + skytile:// protocols, permissions, SITL + updater IPC  │
│ links.ts     serial / UDP / TCP byte transports, 4 ms batching          links:*      │
│ db.ts        SQLite (sql.js WASM) in memory, flushed to userData        db:*         │
│ tiles.ts     skytile:// disk tile cache, offline packs                  tiles:*      │
│ files.ts     dialogs, file IO, streaming writers (tlog), HTML→PDF       files:* …    │
│ firmware.ts  catalogs, APJ verify, serial-bootloader flasher, metadata  fw:*, meta:* │
│ video.ts     FFmpeg → fragmented MP4 over IPC                           video:*      │
│ ai.ts        Ollama, Whisper.cpp STT, Piper TTS, installers             ai:*         │
│ companion.ts SSH shell / exec / SFTP (ssh2)                             ssh:*        │
│ api.ts       local REST + WebSocket API bridged to the renderer         api:*        │
│ sitl.ts      ArduPilot SITL downloader/launcher (also used by tests)    sitl:*       │
└───────────────────────────────▲──────────────────────────────────────────────────────┘
                                │ preload.ts: window.skynox.{invoke, send, on}
                                │ (channel prefix allow-list)
┌───────────────────────────────┴───────── Renderer (Chromium) ────────────────────────┐
│ src/ui/platform/bridge.ts   ipc/db/files wrappers; browser fallbacks when !isDesktop │
│ src/ui/platform/transports.ts  Transport per link kind (ipc, ws, ble, replay)        │
│                                                                                      │
│ src/core/   pure TypeScript, no DOM / Node APIs (also runs under vitest)             │
│ src/ui/     React 19 + zustand + MapLibre + uPlot + three.js                         │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

**Rule:** the main process moves bytes and touches the OS. It holds no vehicle logic. All MAVLink parsing, vehicle
state and commands live in `src/core/` in the renderer.

## 2. Folder map

```text
electron/            main process (see section 1)
src/core/            pure TypeScript
  mavlink/           dialect compiler (XML→defs, CRC_EXTRA), codec, v1/v2 parser, signing, tlog, sha256
    generated/       produced by `npm run gen:mavlink` from resources/mavlink/*.xml (official)
  link/              Connection (transport + parser + encoder + GCS heartbeat + stats + reconnect), SiK radios
  vehicle/           Vehicle model (single source of truth) and microservices:
                     commands (ACK/retry/IN_PROGRESS), params (gap fill, bytewise), mission (mission/fence/rally),
                     logs (LOG_* with resume), ftp (MAVFTP burst), calibration engine, actions (per firmware)
  data/              data-driven tables: modes, calibrations, parameter aliases (4.7 renames), failsafe, USB ids
  health/            diagnostics, param doctor, preflight, board identity, battery reserve
  formats/           mission files (.waypoints, .plan, KML/KMZ, GPX, CSV, GeoJSON), param.pck
  firmware/          STM32 DfuSe + Intel HEX
  msp/               MSP v1/v2 codec, client, CLI
  Gcs.ts             owns links + vehicles, routes packets, multi-vehicle, link failover
  commandBus.ts      typed commands; UI buttons and Skynox AI call the SAME commands
  missionPlan.ts     Plan model (items, fence, rally) and plan ↔ MAVLink mission conversion
  survey.ts          grid / corridor / structure survey generators
src/ui/              React renderer
  App.tsx            flight screen: map stage + panels + Control Center modal
  map/               shared map engine, MapView (flight map), PlanMap (planning map), offline map dialog
  cc/                Control Center (17 tabs)
  mission/planStore  mission/fence/rally editing store, upload/download, templates
  flight/            top bar, PFD, left panel, flight CSS
  video/ fpv/ firmware/ health/ myscreen/ settings/ connect/ ai/ replay/ reports/ training/ three/
  state/             useApp, useSettings, command definitions
  services/          connection (auto-connect, tlog), gcsLocation, terrain, battery reserve, param metadata
  hooks/useVehicle   useV / onVehicleFrame telemetry subscription
  theme/             design tokens (themes.ts): the single Skynox theme
  components/ui.tsx  shared component library
tests/               vitest: core.test.ts, mavlink.test.ts (offline); sitl/ (needs ArduPilot SITL download)
scripts/             dev runner, main-process build, MAVLink code generator, launcher
resources/           icon, MAVLink XML (build-time only)
```

## 3. IPC

The preload exposes `window.skynox.{invoke, send, on}` and allows any channel whose prefix matches
`links|db|files|stream|report|tiles|fw|meta|ai|video|ssh|api|app|sitl|update|bt`. Without the preload (plain browser),
`bridge.ts` rejects IPC calls, stores `db` in `localStorage`, and map tiles go straight to HTTPS.

| Prefix | Handler | Purpose | Notable channels |
|---|---|---|---|
| `links:` | links.ts | MAVLink byte transports | `listPorts`, `open`, `close`, `write` (send); push `data`, `closed` |
| `db:` | db.ts | key/value store and event log | `get`, `set`, `delete`, `list`, `event`, `events`, `export`, `import` |
| `files:` `stream:` `report:` | files.ts | file IO, dialogs, append streams, PDF | `read`, `write`, `saveDialog`, `openPath`, `stream:open/write/close`, `report:pdf` |
| `tiles:` | tiles.ts | tile cache and offline packs | `setCustom`, `setOffline`, `estimate`, `download`, `cancel`; push `progress` |
| `fw:` `meta:` | firmware.ts | firmware catalogs and flashing, parameter metadata | `ardupilotBoards`, `download`, `inspect`, `flash`, `cancel`, `identify`; push `progress` |
| `video:` | video.ts | FFmpeg streams | `status`, `installFfmpeg`, `start`, `stop`; push `data`, `ended` |
| `ai:` | ai.ts | local AI | `status`, `install`, `transcribe`, `speak`, `ollamaEnsure`, `http`, `pull` |
| `ssh:` | companion.ts | companion computer | `connect`, `shell`, `input` (send), `disconnect`; push `data`, `closed` |
| `api:` | api.ts | local REST/WS API | `start`, `stop`; push `request`; `response`, `broadcast` (send) |
| `app:` `sitl:` `update:` `bt:` | main.ts | app info, devtools, SITL, updater, BLE picker | `app:info`, `sitl:start`, `update:check` |

Defined but unused by the renderer: `bt:select`/`bt:devices`, `app:relaunch`, `app:zoom`, `db:export`, `db:import`,
`files:append`, `files:mkdir`, `tiles:providers`, `tiles:stats`, `tiles:clear`, `ssh:exec/list/download/upload`,
`video:installProgress` (push with no listener).

## 4. Telemetry flow

```text
serial/UDP/TCP (main) ──4 ms batches──► links:data ──► ipcTransport
WebSocket / BLE / tlog replay (renderer) ─────────────► Transport
                                                             │
Connection.onData ─► MavParser (v1/v2, CRC, signature) ─► MavPacket {name,msg,sysid,compid,time}
                                                             │
Gcs.route ─► tlog buffer ─► Vehicle.handle(p) ─► mutates v.state in place ─► touch(): rev++, emit 'change'
                                                             │
useVehicle.ts: one requestAnimationFrame loop compares gcs.active.rev
   ├─ useV(selector, {hz, eq})      React components (re-render only when the selected value changes)
   └─ onVehicleFrame(fn)            imperative drawing (map markers, canvases)
```

* Telemetry is **not** in a zustand store. It lives on `Vehicle` objects and is read through `useV`.
* `Vehicle.state` objects (`pos`, `att`, `vfr`, `battery`, `imu`, `trail`, …) are mutated in place. A `useV` selector
  must return primitives or a fresh object, otherwise `shallowEqual` never sees a change.
* Default stream rates: position 5 Hz, attitude 10 Hz, VFR_HUD 5 Hz.

**For maps:** drone position from `gcs.active.state.pos` (via `onVehicleFrame` for smooth markers), heading from
`state.att.yaw` (radians), trail from `state.trail` (`[lon, lat, relAlt]`, capped at 20 000), home from `useV(s => s.home)`
or `usePlan(s => s.home)`, GCS position from `useGcsPos(s => s.pos)`.

## 5. Command flow

```text
CmdButton / AI tool call ─► CommandBus.run(cmd, args)
   availability (vehicle, link, disarmed-only, role) ─► arg validation ─► AI permission gate ─► confirm dialog
   ─► def.run(args, ctx) ─► actions.ts (per firmware/class) ─► CommandManager
        COMMAND_LONG/INT, ACK match on command + target_system, 1.5 s timeout × 3 retries,
        IN_PROGRESS extends the wait, COMMAND_CANCEL on abort
   ─► MavEncoder (v2) ─► Connection.write ─► links:write ─► port
```

Command definitions: `src/ui/state/commands.ts`, `src/ui/state/configCommands.ts`, `src/ui/mission/planStore.ts`.

## 6. State stores (zustand)

| Store | File | Holds |
|---|---|---|
| `useApp` | ui/state/app.ts | vehicles, active vehicle, links, open panels, Control Center tab, toasts, dialogs, `mapAction` |
| `useSettings` | ui/state/settings.ts | all persisted settings (map, connection, GCS location, safety, AI, alerts), saved to db |
| `useConn` | ui/services/connection.ts | serial ports, auto-connect scan, history |
| `useGcsPos` | ui/services/gcsLocation.ts | GCS position from OS geolocation, NMEA serial or manual |
| `usePlan` | ui/mission/planStore.ts | plan (home, items, fence, fence return, rally), selection, undo/redo, transfer progress |
| `useConsole` | ui/state/console.ts | console lines |
| `useReserve` | ui/services/batteryReserve.ts | return-home battery reserve |
| `useAi` | ui/ai/assistant.ts | assistant chat and voice state |
| `useAutoCal` | ui/cc/autoCalibrate.ts | auto-calibration run |
| `useMsp` | ui/fpv/mspSession.ts | MSP client and live data |
| `useMyScreens` | ui/myscreen/store.ts | custom screens and widgets |

## 7. Mapping

```text
src/ui/map/engine/        shared map engine (no React)
  geojson.ts              pure plan → GeoJSON builders (unit-tested)
  style.ts                createMap, base layers, waypoint icons, scale units, onDispose
  overlays.ts             addOverlays(which), plan overlays + home marker
  live.ts                 vehicle markers, trail, GCS marker/line, ADS-B, follow, first-fix jump
  editing.ts              drag / click editing with per-instance mode and callbacks
src/ui/map/MapView.tsx    flight map (owns mapRef; flight context menu; shows the vehicle's real home)
src/ui/map/PlanMap.tsx    planning map for Control Center tabs (own follow/layers/tools; shows the plan home)
```

* **Three map instances:** the flight `MapView`, and one `PlanMap` each in the Mission and Geofence tabs (mounted
  only while the tab is open; disposed on unmount). MyScreen also has a minimal map widget.
* **Style:** inline; raster `base` (satellite, hybrid, street/OSM, terrain/topo, custom), raster `labels`,
  raster-dem `dem` for hillshade and 3D terrain.
* **Tiles:** on desktop every URL is `skytile://<provider>/z/x/y`. `electron/tiles.ts` serves from
  `userData/tiles`, refreshes after 30 days, serves stale tiles when offline, and downloads offline packs (6 workers).
* **Overlays:** GeoJSON sources for fence, mission line and points (canvas-drawn numbered icons), rally, survey
  preview, trail, GCS line, measure, draw, ADS-B, no-fly zones. DOM markers for vehicles (spring-smoothed heading
  arrow), home, GCS.
* **Updates:** plan layers rebuild on every `usePlan` change and every 3 s; vehicle markers on the shared animation
  loop; trail, follow, GCS and ADS-B on a 400 ms interval.
* **Editing:** drag waypoints, rally points and fence vertices; click to add waypoints in edit mode. The flight map's
  context menu has flight commands. The Mission and Geofence tabs draw on their own `PlanMap` with a `tool`
  (point / circle / line / polygon) and a tab-supplied context menu, so the Control Center stays open.
* **Singletons:** `mapRef.map` is claimed only by the flight map (used by the survey command for "current view").
  `useApp.mapAction` and the global map settings drive only the flight map; each `PlanMap` keeps its own state.
* **Keyboard:** Esc closes the topmost dialog first; Esc while a `PlanMap` tool is active cancels the tool instead.

## 8. Mission, geofence, rally

* Model: `core/missionPlan.ts` — `PlanItem` (MAVLink item + id), `FenceZone` (polygon or circle, inclusion or
  exclusion), `fenceReturn`, `rally[]`, `home`.
* Editing store: `ui/mission/planStore.ts` with undo/redo (100), clipboard, templates in db (`missionTemplates`).
* Vehicle transfer: `core/vehicle/mission.ts` implements the MAVLink mission protocol for `mission_type`
  mission / fence / rally with retries, then `uploadAndVerify` downloads and compares. ArduPilot home is item 0.
* Files: `core/formats/mission.ts` imports/exports QGC WPL 110, QGC `.plan`, KML/KMZ, GPX, CSV, GeoJSON. **Formats
  are frozen** (owner approval needed to change).

## 9. Video

```text
USB / capture card ──getUserMedia──────────────────────────────► <video>
WebRTC (WHEP) ──RTCPeerConnection──────────────────────────────► <video>
MJPEG (HTTP) ──<img>
RTSP / UDP / RTP / SRT ─► electron/video.ts spawns FFmpeg
      (copy or libx264 ultrafast) ─► fragmented MP4 on stdout ─► video:data ─► MediaSource / SourceBuffer ─► <video>
Recording: canvas (video + OSD) ─► captureStream(30) ─► MediaRecorder (webm/vp9) ─► Documents/Skynox GCS/Recordings
```

* FFmpeg is found from a custom path, `userData/ffmpeg`, then `PATH`; Windows can download a build.
* Up to 5 feeds (`VideoPanel.tsx`). The Camera tab is MAVLink camera and gimbal control, not streaming.
* FPV (`src/ui/fpv/`, `core/msp/`): MSP v1/v2 over serial, 10 Hz polling, CLI passthrough, blackbox download.

## 10. Firmware

```text
Catalogs: ArduPilot manifest, GitHub releases (PX4, iNav, …), Betaflight cloud build  (cached in userData/firmware)
                │
Board detection: AUTOPILOT_VERSION board id ─► unique USB VID/PID ─► "Identify" via bootloader
                │
Serial path (ArduPilot/PX4 .apj/.px4, electron/firmware.ts):
   reboot to bootloader ─► find bootloader port ─► sync ─► GET_DEVICE ─► board-id check (mismatch = abort, nothing
   erased) ─► size check ─► CHIP_ERASE ─► PROG_MULTI ─► GET_CRC (bootloader rev ≥ 3) ─► REBOOT
DFU path (STM32 .hex/.bin, src/core/firmware/dfu.ts over WebUSB):
   enter DFU (MSP reboot, CLI `bl`, or BOOT button) ─► DfuSe layout ─► erase touched sectors ─► write ─► leave DFU
```

* Progress is pushed as `fw:progress {stage, pct, msg, kind?, jobId?, skipped?}`; one flash job runs at a time.
  `skipped: true` on the verify stage means the bootloader is too old to report a CRC, so the image was not verified.
* Every operation is a job with its own cancel. `fw:cancel(kind?)` targets `'flash'` (download, cloud build, flash),
  `'prefetch'` or `'identify'`; no argument cancels every job. Cancel works up to the start of CHIP_ERASE. From erase
  until the CRC check a cancel is refused (`fw:cancel` returns `false`), because stopping there always leaves the
  board without firmware.
* A failure before erase reboots the board back into its current firmware. A failure after erase leaves it in its
  bootloader, ready to be flashed again.
* Quitting the app while a flash is erasing, programming or verifying asks Wait / Quit anyway.

## 11. Build and packaging

| Part | Tool | Output | Source maps | Minified |
|---|---|---|---|---|
| Main + preload | esbuild (`scripts/build-main.mjs`) | `dist-electron/*.cjs` | production: none; dev (`scripts/dev.mjs`): yes | production: yes |
| Renderer | Vite 8 | `dist/` | no | yes |
| Installer | electron-builder 26 (NSIS x64) | `release/` | — | — |

* **What ships:** `app.asar` holds only `dist/`, `dist-electron/main.cjs` + `preload.cjs`, `resources/icon.png`,
  `package.json` and the runtime dependencies (`electron-updater`, `serialport`, `sql.js`, `ssh2`). Renderer libraries
  are bundled by Vite and listed as devDependencies, so they are not copied again. No `.map`, TypeScript sources,
  tests, docs or scripts are shipped (`tests/packaging.test.ts` guards this).
* **Unpacked:** `@serialport/**` (native binding) and `sql.js/dist/sql-wasm.wasm`. `npmRebuild` is off; the
  win32-x64 N-API prebuild of the serial binding is used.
* **Electron fuses:** RunAsNode off, NODE_OPTIONS off, Node CLI inspect off, cookie encryption on, embedded asar
  integrity validation on, only load app from asar on, file: protocol extra privileges off.
* **Packaged-only guards:** DevTools disabled, test hooks disabled, and the app exits if started with
  `--remote-debugging-port`, `--remote-debugging-pipe`, `--inspect` or `--inspect-brk`.
* **Updates:** `build.publish` is `null`, so no `app-update.yml` ships and `update:check` answers "Updates are not
  configured for this build" without using the network. (Leaving `publish` out would make electron-builder point the
  updater at the GitHub repository from the git remote.)
* **Limits:** `app.asar` can still be extracted; the minified code stays readable (strings, IPC channel names);
  third-party modules ship unminified; files in `app.asar.unpacked` are not covered by the integrity check. Code
  signing (not configured) would add publisher identity and remove SmartScreen warnings, but does not prevent reading
  or reverse-engineering the app.
* CI (`.github/workflows/build-desktop.yml`) builds Windows on tags or manual runs; macOS is commented out.

## Rules

* UI and AI never talk to the autopilot directly: Vehicle Model + Command Bus only.
* Parameter names are resolved through `data/paramAliases.ts` (ArduPilot 4.7 renamed many).
* Flight modes / calibrations come from `src/core/data/*` per firmware & vehicle class.
* Every long operation: progress + cancel (AbortSignal) + result from vehicle ACK.
* Tests: `npm test` (unit) and `npm run test:sitl` (real ArduPilot SITL, auto-downloaded). Note: `npm test` currently
  also picks up `tests/sitl/` because `vite.config.ts` includes `tests/**/*.test.ts`.

## Known gaps

* `src/ui/logs/` (logService, LogsPage, LogsPanel) and `src/core/logs/` (dataflash, analysis, export) are missing. The
  bare `logs` line in `.gitignore` excluded them. Until they are restored the renderer fails on load and
  `tests/core.test.ts` cannot run.
* Issues found during the review are listed in `docs/IMPLEMENTATION_PLAN.md`.
