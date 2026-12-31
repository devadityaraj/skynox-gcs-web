# Skynox GCS (Beta Version)

Browser-based Ground Control Station by **Skynox Sentinals** for **ArduPilot**, **PX4**, and **Betaflight / INAV** vehicles — running directly in modern Chromium browsers over **HTTPS**.

## Features on Web Beta
- **Live Flight Screen** — Interactive satellite/topo/street maps (MapLibre GL), draggable & resizable HUD/PFD (Circle with rotating 360° compass bezel & Square modes), left flight controls (`Arm`, `Takeoff`, `Land`, `RTL`, `Auto`, `Pause`, `Continue`, hold-to-confirm `EMERGENCY STOP` & `Force disarm`), compact flight mode selector (hold-to-switch), and live battery readout (voltage + `%` to critical on ArduPilot/PX4; voltage only on INAV/Betaflight).
- **Mission Planning, Setup, Analysis & Expert Tools** — Floating Liquid Glass Control Center over the live map.
- **Browser Connectivity** — Web Serial (USB/radios/MSP/NMEA), WebSocket (`wss://`), Web Bluetooth (BLE), and in-browser `.tlog` replay.
- **Logs & Health** — Open local `.BIN` / `.log` / `.tlog` files privately in your browser (nothing is uploaded), export CSV/KML/GPX/MAT, inspect FC identity, run diagnostics, and check preflight readiness.
- **Invite-Only Auth** — Firebase Email/Password authentication with persistent auto-login (`browserLocalPersistence`) and a translucent Liquid Glass **Special Guest Beta Tester** welcome overlay.
- **Flight Safety Guards** — `beforeunload` confirmation, Screen Wake Lock, and background-tab warning while a vehicle is armed.

> **Browser support:** Use **Chrome**, **Edge**, or **Opera** over **HTTPS** (or `localhost`). Firefox and Safari do not support Web Serial / WebUSB / Web Bluetooth.
>
> **Desktop App only:** Raw UDP/TCP links, SITL, SSH terminal, local REST/WS API, RTSP/UDP/SRT/FFmpeg video streams, serial bootloader firmware flashing, and **Skynox AI** (local LLM / Whisper) require the local desktop app.

## Local Development

```bash
cp .env.example .env   # fill in your Firebase Web App config
npm install
npm run dev
```

### Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start Vite dev server |
| `npm run typecheck` | Run TypeScript type check |
| `npm run build` | Build production static bundle into `dist/` |
| `npm run preview` | Preview built `dist/` locally |
| `npm test` | Run Vitest unit test suite |

## Environment Variables

Configure these in `.env` locally (never commit `.env`) and in your hosting dashboard:

```env
VITE_FIREBASE_API_KEY=
VITE_FIREBASE_AUTH_DOMAIN=
VITE_FIREBASE_PROJECT_ID=
VITE_FIREBASE_STORAGE_BUCKET=
VITE_FIREBASE_MESSAGING_SENDER_ID=
VITE_FIREBASE_APP_ID=
```

## Static Deployment

Ready for **Cloudflare Pages**, **Vercel**, **Netlify**, or **Nginx / Docker**.

- **Build command:** `npm run build`
- **Build output directory:** `dist` *(critical — do not serve the repo root `/`)*
- **Firebase Console:** Enable Email/Password sign-in, add invited tester accounts, and add your deployed domain to **Authorized domains**.

See [docs/WEB_DEPLOYMENT.md](docs/WEB_DEPLOYMENT.md) for security headers (`public/_headers`, `vercel.json`, `netlify.toml`, `nginx.conf`) and production hardening notes.

---

**Skynox Sentinals** · *Guardians of the Sky*
