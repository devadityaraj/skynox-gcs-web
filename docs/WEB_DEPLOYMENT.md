# Hosting Skynox GCS on the Internet

Skynox GCS is now a pure static web application built with Vite. Running `npm run build` outputs a deployable website in `dist/` with no Electron or desktop runtime required.

> **Important:** Serve the site over **HTTPS** in production. Browsers require a secure context (`https://` or `http://localhost`) for Web Serial, WebUSB, Web Bluetooth, Microphone, Camera, and Geolocation.

## Quick start (local)

```bash
npm install
npm run dev       # development server at http://localhost:5173
npm run build     # production static site in ./dist
npm run preview   # preview ./dist locally at http://localhost:4173
```

## Deploy anywhere

- **Vercel:** Import the repo or run `npx vercel --prod` (configured via `vercel.json`).
- **Netlify:** Connect the repo or drag-and-drop `dist/` (configured via `netlify.toml`).
- **Cloudflare Pages:** Build command `npm run build`, output directory `dist`.
- **GitHub Pages / Nginx / S3:** Upload the contents of `dist/` and serve `index.html` for unknown routes.
- **Docker:**
  ```bash
  docker build -t skynox-gcs .
  docker run -p 8080:80 skynox-gcs
  ```

## Browser capabilities

| Feature | Web App Support |
| --- | --- |
| USB Serial (MAVLink / SiK / MSP / NMEA) | Works directly in Chrome / Edge via **Web Serial API** |
| WebSocket (`ws://` / `wss://`) | Works in all browsers |
| Bluetooth LE (NUS / HM-10 bridges) | Works in Chrome / Edge via **Web Bluetooth API** |
| DFU Firmware Flashing (`.hex` / `.bin`) | Works in Chrome / Edge via **WebUSB** |
| Telemetry Log Replay (`.tlog`) | Works in all browsers (local file picker) |
| DataFlash Log Analysis (`.bin` / `.log`) | Works in all browsers (parsed client-side) |
| Storage, Snapshots, Checklists, Action Log | Stored locally in **IndexedDB** / `localStorage` |
| Video | USB/capture card (`getUserMedia`), WebRTC (WHEP), MJPEG, WebM recording |
| Reports | Browser print-to-PDF and JSON/CSV/KML/GPX/MAT downloads |
| Raw UDP / TCP / SSH / local FFmpeg / local SITL | Blocked by browser sandbox — use a WebSocket bridge (e.g. `mavlink-router` + `websockify`, or MediaMTX WebRTC/WHEP for video) |

## Production security checklist (`.com` / `.in` hosting)

1. **Lock Firebase Authorized Domains:** In **Firebase Console → Authentication → Settings → Authorized domains**, keep ONLY your production domain (e.g. `yourdomain.com` / `yourdomain.in`) and remove unused domains.
2. **Restrict your Firebase Web API Key by HTTP referrer:** In **Google Cloud Console → APIs & Services → Credentials**, select the browser API key used by Firebase, choose **Websites**, and allow only `https://yourdomain.com/*` (or `https://yourdomain.in/*`). Even if someone copies your built files locally, Firebase Auth will reject requests from other domains.
3. **Enable Firebase App Check:** Protect Auth requests from automated scripts and bots using reCAPTCHA v3 / Enterprise.
4. **Put Cloudflare (WAF + DDoS + Rate Limiting) in front of your static host:** Blocks scrapers, brute-force requests, and volumetric attacks before they ever reach your origin server.
5. **Security headers & hardened build (already configured):**
   - `window.__skynox` console handle is stripped from production builds (`import.meta.env.DEV` only).
   - No source maps (`sourcemap: false`), no `.env` or source files shipped in `dist/`.
   - Strict headers (`CSP`, `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `HSTS`, `COOP`, `CORP`, `nosniff`) in `vercel.json`, `netlify.toml`, and `nginx.conf`.
   - `nginx.conf` hides server version, blocks dotfiles/source extensions, and allows only `GET`/`HEAD`/`OPTIONS`.

> **Important browser truth:** Because any static website sends HTML/CSS/JS to the visitor's browser to execute it, no website can 100% prevent a determined user from opening DevTools or saving the minified bundle. Real protection comes from **no secrets in client code**, **Firebase domain/API-key restrictions**, **invite-only server-side Auth**, **CSP/security headers**, and **Cloudflare/host WAF + rate limiting**.
