# Test report

Date: 2026-11-04. Working tree with all approved tasks (uncommitted). Machine: Windows 11, Node 22.18, Electron 44.8.

**Labels used below**
* **PASS** — ran and passed.
* **SIM PASS** — passed against a simulated device or a local simulation; no physical hardware was connected.
* **SITL PASS** — passed against the real ArduPilot SITL simulator (downloaded official binaries).
* **BLOCKED** — could not run; the reason is given. Nothing marked BLOCKED was claimed to work.

**Blocker D1:** `src/ui/logs/` and `src/core/logs/` are not in the repository (excluded by the old `.gitignore`).
Until they are supplied, the real renderer build, the Windows installer, `tests/core.test.ts` and the Logs screens
cannot be built or tested. Where a check needed a running renderer, an in-memory stand-in for the three missing
UI modules was used (never written to the repository); those results are marked "(stub)".

## 1. Functional testing

| Module | Test | Result | Notes |
|---|---|---|---|
| Video | USB camera | BLOCKED | No camera connected. Logic covered: getUserMedia race, unplug → reconnect, permission denial not retried (code review + unit tests of helpers). |
| Video | RTSP / UDP (FFmpeg) | SIM PASS | `tests/video.test.ts` (FFmpeg argument building, UDP/RTP rules, crash/timeout/cleanup with mocked process); `tests/ui-video.test.ts` (backoff, fMP4 init-segment parsing, codec strings). Local FFmpeg 9.0.2 test-pattern streams (H.264, HEVC) parsed correctly. No real camera. |
| Video | Start/stop, switching, reconnect, recording | SIM PASS | Unit tests + code review; recording streams to disk with write-error reporting (`tests/streams.test.ts`). Not exercised against a real stream in the app. |
| Firmware | Board detection | SIM PASS | `tests/firmware.test.ts` (fake ArduPilot/PX4 bootloader), `tests/ui-firmware-safety.test.ts` (USB-link rules), `tests/usbIds.test.ts`. No board connected. |
| Firmware | Serial bootloader flash, wrong board, bad file, disconnect, cancel | SIM PASS | `tests/firmware.test.ts`: board mismatch reboots without erasing, external-flash images rejected, oversize rejected, CRC mismatch, old bootloader → "not verified", disconnect mid-program, cancel before erase, cancel refused during erase. |
| Firmware | DFU | SIM PASS | `tests/dfu.test.ts` (fake DfuSe device: layout parsing, fit check before erase, read-back verify, board identity), Intel HEX validation. No board connected. |
| FPV / MSP | Motors stop, CLI, blackbox | SIM PASS | `tests/msp.test.ts`, `tests/ui-fpv-blackbox.test.ts`. No flight controller connected. |
| Mission | Waypoint operations | PASS | `tests/missionPlan.test.ts`, `tests/formats.test.ts`, `tests/ui-planGeometry.test.ts`, `tests/map-geojson.test.ts`, `tests/map-engine.test.ts`. Map interactions not exercised by hand (stub dev run showed the tab and map render). |
| Mission | Upload / download | SITL PASS | `tests/sitl/copter.test.ts`: upload, verify and download of mission, fence and rally against ArduCopter SITL. `tests/missionProtocol.test.ts` for protocol edge cases. |
| Geofence | Polygon / circle, validation | PASS | `tests/fence.test.ts` (17 geometry rules); fence upload/download SITL PASS (above). Drawing tools not exercised by hand. |
| Telemetry | Live positions, redundant links | PASS | `tests/vehicle.test.ts` (component filtering, reboot detection, lagging second link, failover, switch-back), `tests/link.test.ts`. Live drone on the planning maps not checked visually with a vehicle. |
| Commands | Emergency stop, IN_PROGRESS, confirmation | PASS | `tests/commands.test.ts`, incl. two-link cases: stale reply on the lagging link, primary quiet or switched during the wait, final reply after a link switch. Not checked with two real links. |
| Security | Navigation guard, permissions, API auth, SSH host keys, packaged guards | PASS | `tests/security.test.ts`, `tests/main-window.test.ts`. |
| UI | Control Center | PASS (stub) | Dev-mode run at the integrator: all 17 tabs opened with no runtime errors; Logs tab empty because of D1. Screenshots: scratchpad `q1\dev-*.png`. |
| UI | 1366×768 layout | NOT VERIFIED | Layouts were computed and reviewed; the test laptop's display scaling (~1.5×) gave a 1507×756 CSS viewport, so the < 1440 px rail layout was not seen on screen. |
| Build | Production build | BLOCKED (renderer) | Main process build PASS (minified, no source maps). Renderer build fails only on the missing logs import (D1). Stub renderer build PASS. |
| Installer | Install and launch | BLOCKED | Needs D1. Packaged app (stub renderer, unpacked) launches: window renders the light UI, database created, serial native module loaded, no errors; `--remote-debugging-port` and `--inspect` exit with code 1. |

## 2. Automated suites

| Suite | Command | Result |
|---|---|---|
| Typecheck | `npx tsc --noEmit -p tsconfig.json` | 14 errors, all caused by the missing logs modules (ControlCenter 1, ProToolsTab 4, main.tsx 1, panels.tsx 1, tests/core.test.ts 7). No other errors. |
| Unit tests (offline) | `npm test` | 35 files, 418 tests passed (run twice, no flakiness). 1 file blocked: `tests/core.test.ts` (D1). |
| ArduPilot SITL | `npm run test:sitl` | 10 / 10 passed in 118 s (identify, full parameter download, parameter write, mission/fence/rally upload-verify-download, flight modes, arm-takeoff-fly-RTL-land, log list/download, MAVFTP, gyro/baro calibration, motor test). |
| Main build | `node scripts/build-main.mjs` | PASS: `main.cjs` 68.3 KB, `preload.cjs` 549 B, no `.map`. |
| Renderer build | `npx vite build` | BLOCKED (D1): single error, unresolved `./logs/logService`. |

New test files written tonight: fence, commands, vehicle, missionProtocol, link, ftp, firmware, dfu, msp, video, streams,
main-process, main-window, security, packaging, map-geojson, map-engine, formats, missionPlan, survey, geo, usbIds,
identity, and the ui-* suites (dialog stack, toasts, training selectors, plan geometry, intents, connection/tlog,
settings, video, firmware safety, FPV blackbox, health ring).

## 3. Package inspection (stub renderer, verification only)

| Check | Result |
|---|---|
| `app.asar` | 7.05 MB, 629 entries (was 108.5 MB / 9085 entries) |
| Source maps / TypeScript sources / tests / docs in the package | none |
| `node_modules` in the package | runtime dependencies only (electron-updater, serialport, sql.js, ssh2 and their dependencies) |
| Electron fuses | RunAsNode off, NODE_OPTIONS off, Node CLI inspect off, cookie encryption on, embedded asar integrity on, only load app from asar on, file: extra privileges off |
| Tampered `main.cjs` | app refuses to start (asar integrity violation) |
| Debugging switches | `--remote-debugging-port`, `--remote-debugging-pipe`, `--inspect`, `--inspect-brk` → exit code 1 |
| Update server | none configured; no `app-update.yml` shipped |

## 4. Needs a real device or the missing folders

* A real Windows installer build, install, launch and uninstall (D1).
* The Logs screens and `tests/core.test.ts` (D1).
* USB camera, RTSP/UDP camera, recording to disk while minimised.
* Flashing a real ArduPilot/PX4 board over serial and a real Betaflight/STM32 board over DFU; `exit noreboot` on
  Betaflight 4.4+; DFU memory-layout strings on an H7 board.
* Two real telemetry links at once (radio + LTE/UDP).
* PX4 / VTOL takeoff items at latitude/longitude 0,0 (see the owner decisions in the final report).
* Visual check at a true 1366×768 viewport (display scaling 100 %).
