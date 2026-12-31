# Building Skynox GCS for Windows and macOS

Skynox GCS is one codebase that builds into a desktop app for **Windows** (`.exe` installer) and **macOS** (`.dmg` / `.zip`, Apple Silicon and Intel). Linux (`.AppImage` / `.deb`) also works.

Apple only allows macOS apps to be built on a Mac. You have two ways to get the Mac app.

## Option A: automatic build on GitHub (no Mac needed)

The workflow `.github/workflows/build-desktop.yml` builds both platforms on GitHub's Windows and Mac build machines. It runs the unit tests and the typecheck first.

1. Put this project in a GitHub repository (it can be private).
2. On GitHub, open **Actions → Build desktop apps → Run workflow**.
3. When the run finishes (about 15 minutes), download the installers from the run page:
   - `skynox-gcs-windows`: `Skynox GCS Setup <version>.exe`
   - `skynox-gcs-macos`: `Skynox GCS-<version>-mac-arm64.dmg` (Apple Silicon: M1, M2, M3, M4) and `…-mac-x64.dmg` (Intel Macs)

Pushing a version tag such as `v1.0.1` builds the same files and attaches them to a GitHub Release.

## Option B: build on a Mac

```bash
# needs Node.js 24 (https://nodejs.org) and Xcode command-line tools: xcode-select --install
npm ci
npm run dist:mac        # creates release/*.dmg and release/*.zip for arm64 and x64
```

On Windows, run `npm run dist:win` to create `release/Skynox GCS Setup <version>.exe`.

## Code signing (optional, recommended for distribution)

Without signing, both apps work, but the operating system warns the first time:

- **macOS:** right-click the app → **Open** → **Open**. Or, in Terminal: `xattr -cr "/Applications/Skynox GCS.app"`.
- **Windows:** SmartScreen → **More info** → **Run anyway**.

To sign automatically on GitHub, add these repository secrets:

| Secret | Purpose |
|---|---|
| `MAC_CERT_P12_BASE64`, `MAC_CERT_PASSWORD` | "Developer ID Application" certificate (.p12, base64-encoded) |
| `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` | Apple notarization |
| `WIN_CERT_P12_BASE64`, `WIN_CERT_PASSWORD` | Windows code-signing certificate |

## What differs on macOS

| Feature | macOS behaviour |
|---|---|
| USB flight controllers and radios | Uses `/dev/cu.*` ports, picked automatically |
| Microphone (hold S to talk) and USB cameras | macOS asks for permission the first time |
| Menu bar | Standard app, Edit, View and Window menus, so Cmd+C, Cmd+V and Cmd+Q work |
| Skynox AI (Ollama) | Install the Ollama app from ollama.com; it is detected in `/Applications` or Homebrew |
| Voice recognition (Whisper) | `brew install whisper-cpp`, then download a speech model in Skynox AI → Setup |
| Video (FFmpeg) | `brew install ffmpeg`; it is found automatically |
| ArduPilot SITL simulator | ArduPilot does not publish macOS binaries; run `sim_vehicle.py` or Docker and connect to TCP 127.0.0.1:5760 |
| Firmware flashing (serial bootloader and DFU) | Same as on Windows |
