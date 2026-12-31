# Changelog

## Unreleased

### Added
- Geofence geometry validation (`src/core/fence.ts`): too few corners, duplicate corners, self-crossing outlines,
  zero-area zones, bad circle radius, invalid coordinates, home or return point inside a no-fly zone, return point
  outside the keep-in zones; warnings for very small zones and a missing return point.

### Fixed (mission planning)
- Survey: altitude 0, 100 % side overlap or zero standoff no longer freeze the app (endless loop); a clear error is
  shown instead. Concave survey areas no longer double back; vertex-grazing lines no longer add micro legs.
- Geometry near ±180° longitude is computed correctly; coordinates in degrees/minutes/seconds never show 60".
- QGroundControl `.plan` imports keep "unchanged" parameters (e.g. heading) instead of turning them into 0 — PX4 no
  longer turns north at every imported waypoint; upload verification accepts "unchanged" parameters.
- Fence download no longer trusts the vertex count reported by the vehicle blindly (adjacent zones stay separate;
  inconsistencies are reported).
- Surveys refuse settings that would produce a camera trigger distance under 1 cm (which the autopilot reads as
  "stop triggering") or a zero speed.
- Mission import rejects coordinates outside ±90°/±180° and CSV cells that are not numbers (e.g. a decimal comma),
  naming the row; CSV takeoff/RTL rows without a position load correctly; empty CSV parameter cells mean 0.
- Mission import: malformed files give a clear error instead of crashing, loading blank waypoints or silently dropping
  rows; re-importing our own KML/GPX no longer doubles every waypoint; unclosed polygon rings keep their last corner;
  empty CSV cells no longer become 0. Export output is unchanged.

### Added (maps)
- A reusable planning map for the Control Center: layer switcher, follow-drone, fit-all, centre on drone/GCS, live
  drone with heading and trail, GCS position, cursor coordinates, scale bar that follows the units setting, loading
  and error indicators. Built on the same map engine as the flight map.
- White outline under the mission route and the trail so they stay visible on satellite imagery.

### Fixed (maps)
- Double-click to finish a drawing no longer adds the last corner twice; pressing a waypoint without moving it no
  longer creates an undo step or marks the plan unsaved; mission, fence and rally have separate "unsaved" flags.
- The flight map's home marker shows the vehicle's real home (the RTL point); it no longer snaps back.
- GCS marker, GCS line and ADS-B traffic disappear when their data is gone; a drag released outside the map no longer
  gets stuck; follow mode no longer fights the user's panning; changing the GCS location source applies immediately.
- Esc closes the topmost dialog first; Esc while drawing on a planning map cancels the drawing without closing the
  Control Center.

### Changed
- One light theme ("Skynox"): warm ivory surfaces, white cards, charcoal text, one slate-blue accent, muted status
  colours. No black or dark surfaces anywhere in the app chrome, PFD, map overlays, 3D model, terminals or reports.
  Fonts are the system stacks (Segoe UI Variable, Cascadia Mono), so nothing is downloaded.
- Map overlays, waypoint markers and the PFD read their colours from the theme.

### Security
- The app window can only show the app itself: navigation to other sites is blocked, links open in the system
  browser, embedded webviews are refused, and the renderer runs sandboxed.
- Camera, microphone, location, USB/HID/serial and local-network access are granted only to the app, never to other
  content. Screen recording captures only the app's own window, never a whole screen.
- DevTools and test hooks are disabled in installed builds.
- Local REST/WebSocket API: a token is always required (`Authorization: Bearer <token>`, or `?token=` for WebSocket
  upgrades; `?token=` on plain HTTP no longer works). A token is generated when none is set. Requests from web pages
  (an `Origin` header) are refused unless allow-listed; 1 MB body limit; stricter WebSocket framing.
- SSH to the companion computer remembers each host's key and refuses a changed key; a "forget host key" action resets
  it. A damaged known-hosts file refuses connections instead of trusting every host.
- Backups no longer contain secrets (API token, signing key, cloud AI keys); restoring a backup keeps this
  installation's secrets, switches the local API off and restarts the app. Oversized or malformed backup files are
  refused instead of crashing.
- Settings → Local API shows the token (masked, copy, regenerate), the URL and how to authenticate; the role
  descriptions state exactly what the Observer role locks (Command Bus commands only).
- AI proxy requests are limited to http/https with a 5-minute timeout and a 50 MB response cap.

### Packaging
- The installer no longer contains source maps (the main-process TypeScript used to ship inside `main.cjs.map`),
  TypeScript sources, or duplicate copies of renderer libraries: `app.asar` went from 108.5 MB to 7.0 MB.
- Main and preload are minified. Electron fuses are set (no RunAsNode, NODE_OPTIONS or inspector; asar integrity
  checked; app code only from the asar). An installed build refuses to start with remote-debugging or inspector
  switches.
- The placeholder update server was removed; "check for updates" reports that updates are not configured.

### Changed (layout)
- Flight screen: 48 px top bar, 96 px bottom bar, side panels laid out by a grid (no hard-coded offsets) that
  collapse to labelled icon rails below 1440 px width; the PFD docks bottom-left by layout; emergency stop, force
  disarm, parachute and motor-test Stop stay filled red.
- Control Center: full-window below 1440×900; navigation grouped into Setup / Plan / Fly & Analyse / Expert with a
  description per tab; nested dialogs cover the whole window; Esc closes only the topmost dialog.
- Toasts: bottom-right, clear of the modes column and map tools; critical toasts stay until dismissed and are never
  pushed out by newer messages ("+N more critical" when there are many).
- Training tour steps inside the Control Center are visible again.

### Removed
- The other six built-in themes, Theme Studio, the theme toggle, the AI and command-palette theme commands, and the
  "Dark" basemap. Old saved settings that used a removed theme or the dark basemap load normally.

### Changed (tests)
- `npm test` runs only the offline suites. The ArduPilot SITL suite (needs network) runs with `npm run test:sitl`.

### Fixed
- Commands: a command answered "in progress" can no longer hang forever (fails when the link is lost or after
  10 minutes), and it no longer blocks later sends of the same command. Availability is checked again after a
  confirmation dialog.
- Emergency stop: still sendable when the heartbeat is stale, no longer waits behind a pending arm/disarm, and when an
  arm/disarm reply could be confused with its own it decides from the next heartbeat (falls back to flight
  termination if the vehicle still reports armed).
- Telemetry from gimbals, cameras and companion computers no longer overwrites autopilot state; the MAVLink inspector
  shows them as `NAME:component`.
- "Arming motors" and similar messages are no longer reported as pre-arm failures; PX4 "Arming denied" is recognised.
- After a flight-controller reboot, stream rates, version and home are requested again (also with redundant links).
- IMU values are always in mG (PX4 HIGHRES_IMU was mixed in as m/s²).
- Mission/fence/rally transfers ignore replies meant for another component or GCS; "clear" reports vehicle errors.
- A link closed while opening no longer leaks timers or reports success; signing can be applied before the first
  open so a link that connects on a retry is signed.
- ADS-B traffic disappears 30 s after the feed stops.
- Redundant links (e.g. radio + LTE): a lagging link can no longer flip armed state, flight mode or position back;
  the app fails over to the other link after 5 s without heartbeats on the current one (it used to stay on a radio
  that kept talking even when the drone was out of range).
- Redundant links, continued: attitude, position and GPS take the freshest sample from any link, so a stalled
  primary link no longer freezes the display; the app switches back to a link that is fresher again; the same status
  message received on two links is shown once; mission transfers and MAVFTP downloads ignore duplicate or stale
  replies from the other link (a stale reply could previously corrupt a downloaded log or parameter file).
- Redundant links, emergency stop: a reply is accepted only from the main link or the link the command went out on,
  so a late copy of an old reply can no longer confirm an emergency stop; when the stop has to be confirmed by a
  heartbeat, a heartbeat from another link counts only if that link is shown to be current, otherwise flight
  termination is sent. A main link whose attitude stream stalls no longer hands over to a link that is seconds behind.
  GPS keeps updating after the link that last reported it stops.
- "Telemetry lost" and "Connection failed" now clear themselves when the link comes back ("Telemetry restored").
- DFU flashing: Intel HEX files are fully validated (missing end record, wrong lengths, data after the end); the image
  must fit the chip's writable flash before anything is erased; the written image is read back and compared when the
  bootloader allows it, otherwise the result says "not verified"; raw `.bin` files are only placed at 0x08000000 when
  the image proves it, otherwise an address is required; a board check compares the chip with the firmware target
  and asks for confirmation when it cannot tell (e.g. F411 vs F446). The DfuSe memory layout is now decoded correctly
  (writable/erasable flags were mixed up).
- MSP / FPV: Betaflight blackbox download works with large frames; CLI timeouts are reported instead of silently
  "succeeding"; reading settings leaves the CLI without rebooting on Betaflight 4.x; "Stop motors" goes out ahead of
  any queued motor command and can't be confirmed by an old reply.
- Firmware: Cancel now really cancels (download, cloud build, bootloader wait) up to the start of erase; from erase
  to verification it is refused with an explanation, because stopping there always leaves the board without
  firmware. Cancelling the offline library or Identify no longer stops a running flash. A failure before erase
  reboots the board into its current firmware. Quitting during a flash asks first. Boards with an old bootloader are
  reported as "not verified" instead of verified. The bootloader search no longer probes (and resets) Arduino boards,
  tries the expected port first, and now includes CUAV boards. A corrupt or unwritable catalog cache no longer breaks
  the firmware list.
- Video panel: a dropped feed reconnects automatically with backoff ("Reconnecting in N s… (attempt k)", Retry now,
  Stop); status is always visible on the tile and "live" appears only once a frame actually plays; an unsupported
  codec stops FFmpeg and offers "Turn on Transcode"; editing a feed URL applies on Enter/blur instead of restarting
  FFmpeg on every keystroke; recordings stream to disk (no longer held in memory), keep recording while the window
  is minimised, and stop with a clear message if the disk fills; USB camera unplug/permission and WebRTC failures
  are handled; FFmpeg install shows progress and restarts waiting feeds.
- File streams (telemetry logs, recordings): a write failure (disk full, permission, or more than 64 MB waiting on a
  slow disk) stops the stream and is reported in the app instead of failing silently; writes no longer block the
  app; quitting or relaunching waits up to 3 s for pending writes, and always completes even if a cleanup step fails.
- Video: a missing FFmpeg no longer crashes the app; a stream that sends no video (30 s at start, 10 s once running)
  is ended with a clear message instead of freezing; FFmpeg is stopped when its window reloads or crashes; temporary
  SDP files are cleaned up; FFmpeg's error output no longer grows without limit. `udp://0.0.0.0:<port>` is now read
  as RTP H.264 like `udp://:<port>` (add any `?option` for raw MPEG-TS).
- A missing Ollama no longer crashes the app or leaves processes running.
- A corrupt database no longer leaves the app without a window: the file is kept as `skynox.sqlite.corrupt-<time>` and
  the app starts with a fresh one.
- Only one copy of the app runs per profile; a second launch focuses the first window (two copies used to overwrite
  each other's database).
- Map tile cache: provider names are validated, so a crafted name can no longer delete or read files outside the cache.
- Smaller fixes: PDF report window leak, update-progress listeners piling up, sends to closed windows.
- `.gitignore`: the bare `logs` pattern excluded the `src/ui/logs/` and `src/core/logs/` source folders. Now only the
  top-level `/logs/` folder and `*.log` files are ignored.
