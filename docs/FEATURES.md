# Skynox GCS — Living Feature Checklist

Legend: ✅ works and was tested against ArduCopter 4.7.2 SITL or by unit tests · 🟡 implemented, but needs real hardware to verify (**hardware-verified: pending**) · ⛔ stubbed or disabled with a tooltip

How it was verified: `npm test` (unit tests: MAVLink codec/parser/signing, expressions, param.pck, DataFlash parsing and analysis, exports, Intel HEX/DfuSe, SiK presets, failsafe mapping), `npm run test:sitl` (real SITL), and Electron E2E scripts `tests/e2e/cc.js` and `tests/e2e/panels.js`. The E2E scripts open every Control Center tab and every panel, and check that each renders without errors.

## Core / link
| Feature | Status |
|---|---|
| MAVLink 2 codec generated from the official XML (common + ardupilotmega), v1/v2 parsing, CRC_EXTRA | ✅ |
| Message signing (setup key, require signed) | ✅ unit · 🟡 on hardware |
| UDP / TCP links | ✅ SITL |
| Serial link with auto-detect and baud scan | 🟡 |
| Multi-vehicle routing, fleet panel | ✅ SITL (single vehicle) · 🟡 swarm |
| Auto-reconnect and link quality stats | ✅ |
| Telemetry log (tlog) recording and replay | ✅ |
| Custom dialect loader (persisted) | ✅ |
| SiK radio config (AT commands, region presets) | ✅ unit · 🟡 radio |

## Vehicle microservices
| Feature | Status |
|---|---|
| Parameters: full download with gap fill, edit, diff, file import/export, param.pck defaults over MAVFTP | ✅ |
| Commands with ACK, retry and IN_PROGRESS progress, plus undo history | ✅ |
| Mission / fence / rally upload and download | ✅ |
| MAVFTP browser | ✅ |
| Log download (LOG_*) with resume, auto-download after disarm | ✅ |
| Calibrations (accel, compass, level, radio, ESC) driven by the data table | ✅ SITL flows · 🟡 physical sensors |
| Lua scripts upload and restart (MAV_CMD 42701) | ✅ SITL |
| SERIAL_CONTROL console | 🟡 |

## Flight UI
| Feature | Status |
|---|---|
| Window fitting: UI zoom for small or high-DPI screens, window kept inside the display, top bar compacts itself | ✅ 1366×690 and 1920×1000 |
| Map (MapLibre, offline tile cache, custom providers, no-fly GeoJSON, ADS-B) | ✅ |
| PFD, 3D vehicle model, top and bottom bars, flight actions with safety confirmations | ✅ |
| Command palette, toasts (with close and action buttons), voice alerts | ✅ |
| Top bar status chips (link with retry countdown, GPS, battery, radio, EKF, pre-arm) that open the related screen | ✅ |
| Message console: filter tabs, search, copy, repeat counters, pre-arm explanations with Fix | ✅ |
| Link errors explained in plain language; reconnect backoff 2 → 15 s | ✅ |
| Battery-to-get-home reserve monitor (voice + one-click RTL when margin runs out) | ✅ SITL + unit tests |
| Keyboard shortcuts with "?" overlay; hold S to talk to Skynox AI | ✅ |
| My Screen: 55 widget kinds, editor, presets | ✅ |
| Single light theme (design tokens), languages (including RTL) | ✅ |
| Training / guided tour | ✅ |

## Control Center (18 tabs)
Setup, Parameters, Calibration, Modes, Failsafe (with simulator), Motors, Radio (including gamepad joystick), Sensors, Tuning (PID scope, autotune), Auto PID (describe the drone; the rules engine proposes, you confirm, undo any time), Power, Telemetry, Camera/Gimbal, Mission planner (survey, corridor and structure scans, landing pattern, terrain profile), Geofence, Advanced (inspector, raw sender, FTP, Lua, console, dialects, command log), Pro Tools (25 tools).
All tabs render against SITL ✅. Motor test, joystick control and gimbal control are 🟡 on real airframes.
Auto PID known limit: it checks the vehicle is disarmed (and is the right one) immediately before each parameter write, but `params.setMany` writes one parameter at a time and does not stop if the vehicle is armed part-way through a write (pending an owner decision on the command's API).

## Logs and analysis
| Feature | Status |
|---|---|
| DataFlash .bin, ULog, tlog parsing | ✅ (DataFlash covered by unit tests and a real SITL log) |
| Automatic findings: vibration, clipping, battery and internal resistance, GPS, EKF, CPU, errors, crash, motor saturation, notch suggestion | ✅ |
| Export to CSV, KML, GPX, MATLAB v5, PDF report, flight-data package | ✅ |

## Health and identity
| Feature | Status |
|---|---|
| Preflight check | ✅ |
| Identity / authenticity report (shown as a confidence score, never an absolute "fake" verdict) | ✅ SITL · 🟡 real boards |

## FC diagnostics & reset
| Feature | Status |
|---|---|
| FC diagnose & fix: parameters, pre-arm messages, SYS_STATUS sensor health, power, CPU, EKF, vibration, telemetry → one-click fixes via the Command Bus, "Fix all" with automatic parameter backup | ✅ SITL + unit tests |
| Betaflight/INAV arming-blocker explanations with fixes (reboot, accel calibration, exit CLI) | 🟡 |
| FC reset: reboot, reboot to bootloader, reboot FPV board to DFU, factory reset (backup first) | ✅ SITL (reboot/reset) · 🟡 DFU |

## Skynox AI (local)
| Feature | Status |
|---|---|
| Chat through Ollama; actions go through the Command Bus with permissions and confirmations | ✅ when Ollama is installed |
| Whisper speech-to-text, Piper text-to-speech (installers built in) | 🟡 depends on the machine |

## Firmware
| Feature | Status |
|---|---|
| ArduPilot catalog: all boards (apj and hex-only), heli variants, older stable releases, one row per build with .apj (serial) + _with_bl.hex (DFU) | ✅ |
| Board detection: MAVLink board ID, unique USB IDs only (shared IDs such as 0x1209/0x5741 are no longer guessed), "Identify board" reads the ID from the bootloader | ✅ MAVLink · 🟡 bootloader read |
| Offline firmware library (per board, or every board's latest stable) | ✅ |
| Serial bootloader flash: timeouts on port open/write, cancel, auto-connect paused while flashing, board-ID check before erase | 🟡 |
| STM32 DFU (WebUSB DfuSe) flash | ✅ unit (HEX/layout) · 🟡 device |
| Betaflight cloud build: board target from MSP board name (not the MCU), releases per target, receiver protocol choice, build status polling | ✅ API verified · 🟡 flash |
| Automatic DFU entry: MSP reboot → 'R' bootloader request → CLI "bl" → BOOT-button fallback, then auto-flash | 🟡 |

## FPV (MSP) and video
| Feature | Status |
|---|---|
| MSP connect, status, receiver, motors (with safety), CLI, blackbox | 🟡 |
| Video: RTSP/UDP via FFmpeg→MSE, WHEP, UVC, MJPEG, OSD, record, snapshot | 🟡 (panel works; feeds need a camera) |

## Platform
| Feature | Status |
|---|---|
| SQLite persistence (settings, history, events) | ✅ |
| Local REST/WebSocket API, companion SSH | ✅ API · 🟡 SSH target |
| Auto-updater (electron-updater) | 🟡 needs a release feed |
| Windows packaging (electron-builder NSIS installer, app icon) | ✅ `release/Skynox GCS Setup 1.0.0.exe` built; the unpacked app launches and renders |
| Code signing with a trusted certificate | ⛔ needs a certificate |
