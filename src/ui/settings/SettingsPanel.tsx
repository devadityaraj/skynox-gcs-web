import { useEffect, useState, type ReactNode } from 'react'
import { Settings as Cog, Globe, Palette, Map as MapIcon, Plug, MapPin, ShieldCheck, Bell, Package, FileDown, Video, Download, Info, RotateCcw, Upload, Webhook } from 'lucide-react'
import { Modal, Button, NumberInput, Select, Toggle, Field, Kv, cls } from '../components/ui'
import { ApiAccess } from './ApiAccess'
import { isPackagedBuild } from './settingsLogic'
import { GLASS, GLASS_PRESETS, LOW_OPACITY_WARNING, alphaForTransparency, beyondSeeThrough, transparencyPct, transparencyText } from '../theme/glass'
import { useSettings, DEFAULT_SETTINGS, setTheme, type Settings } from '../state/settings'
import { useApp, toast, confirmDialog } from '../state/app'
import { LANGUAGES, applyLanguage, useT } from '../i18n'
import { openFile, getAppInfo } from '../platform/bridge'
import { listPorts, portLabel, requestPort, type PortInfo } from '../services/connection'
import { PRESETS } from '../anim/engine'

const SECTIONS = [
  { id: 'general', label: 'General', icon: Globe },
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'map', label: 'Map', icon: MapIcon },
  { id: 'connection', label: 'Connection', icon: Plug },
  { id: 'gcs', label: 'GCS location', icon: MapPin },
  { id: 'safety', label: 'Safety', icon: ShieldCheck },
  { id: 'alerts', label: 'Alerts & voice', icon: Bell },
  { id: 'payload', label: 'Payload', icon: Package },
  { id: 'logs', label: 'Logs', icon: FileDown },
  { id: 'video', label: 'Video', icon: Video },
  { id: 'api', label: 'Local API', icon: Webhook },
  { id: 'updates', label: 'Updates', icon: Download },
  { id: 'about', label: 'About & privacy', icon: Info },
] as const

const COUNTRIES: [string, string, string][] = [['IN', 'India', 'DGCA Digital Sky: register the drone (UIN), get permission for yellow zones, no flying in red zones; max 400 ft AGL.'], ['US', 'United States', 'FAA Part 107 (commercial) or recreational rules; Remote ID required; LAANC for controlled airspace; max 400 ft AGL.'], ['GB', 'United Kingdom', 'CAA: Flyer ID and Operator ID; Open category A1–A3; max 120 m.'], ['EU', 'European Union', 'EASA Open/Specific categories, class marks C0–C6, operator registration, max 120 m.'], ['AU', 'Australia', 'CASA: register drones, RePL/ReOC for commercial, max 120 m, 30 m from people.'], ['CA', 'Canada', 'Transport Canada: register, Basic/Advanced certificate, max 122 m.'], ['JP', 'Japan', 'MLIT: registration and Remote ID for drones ≥100 g; permission for DID areas.'], ['AE', 'UAE', 'GCAA/DCAA registration and permits required.'], ['BR', 'Brazil', 'ANAC/DECEA: SISANT registration, SARPAS flight requests.'], ['ZA', 'South Africa', 'SACAA: RPAS regulations Part 101.'], ['OTHER', 'Other', 'Check your national aviation authority rules before flying.']]

function Row({ label, children, hint }: { label: ReactNode; children: ReactNode; hint?: ReactNode }) {
  return <div className="row" style={{ padding: '7px 0', borderBottom: '1px solid var(--border)', alignItems: 'flex-start' }}><div style={{ width: 240, flex: 'none' }}><div className="small">{label}</div>{hint && <div className="tiny dim">{hint}</div>}</div><div className="grow row wrap">{children}</div></div>
}

export default function SettingsPanel() {
  const s = useSettings()
  const t = useT()
  const [sec, setSec] = useState<string>('general')
  const [ports, setPorts] = useState<PortInfo[]>([])
  const info = getAppInfo()
  useEffect(() => { listPorts().then(setPorts).catch(() => {}) }, [])
  const set = (p: Partial<Settings>) => s.set(p)
  const close = () => useApp.getState().open('settings', false)
  return (
    <Modal title={t('Settings')} icon={<Cog size={18} />} wide glass onClose={close}>
      <div className="row" style={{ alignItems: 'flex-start', gap: 24, minHeight: '65vh' }}>
        {/* sticky: the section list stays in view while a long section scrolls the dialog body */}
        <nav className="col" aria-label="Settings sections" style={{ width: 200, flex: 'none', gap: 2, position: 'sticky', top: 0 }}>{SECTIONS.map((x) => <button key={x.id} className={cls('cc-nav-item', sec === x.id && 'on')} aria-current={sec === x.id ? 'true' : undefined} onClick={() => setSec(x.id)}><x.icon size={15} />{x.label}</button>)}</nav>
        <div className="col grow" style={{ minWidth: 0 }}>
          <div className="t-section">{SECTIONS.find((x) => x.id === sec)?.label}</div>
          {sec === 'general' && <>
            <Row label={t('Language')} hint="Navigation is translated; technical names stay in English."><Select value={s.language} onChange={(l) => { set({ language: l }); applyLanguage(l) }} options={LANGUAGES.map((l) => ({ value: l.id, label: l.name }))} /></Row>
            <Row label={t('Units')}><Select value={s.units} onChange={(u) => set({ units: u })} options={[{ value: 'metric', label: 'Metric (m, m/s, °C)' }, { value: 'imperial', label: 'Imperial (ft, mph, °F)' }, { value: 'nautical', label: 'Nautical (ft, kn)' }, { value: 'aviation', label: 'Aviation (ft, kn, ft/min)' }]} /></Row>
            <Row label="Coordinate format"><Select value={s.coordFormat} onChange={(c) => set({ coordFormat: c })} options={[{ value: 'decimal', label: 'Decimal degrees' }, { value: 'dms', label: 'Degrees minutes seconds' }, { value: 'utm', label: 'UTM' }, { value: 'mgrs', label: 'MGRS' }]} /></Row>
            <Row label="Time format"><Select value={s.timeFormat} onChange={(x) => set({ timeFormat: x })} options={[{ value: '24h', label: '24-hour' }, { value: '12h', label: '12-hour' }]} /></Row>
            <Row label="Experience level" hint="Beginner hides advanced parameters and adds guidance."><Select value={s.uiMode} onChange={(x) => set({ uiMode: x })} options={[{ value: 'beginner', label: 'Beginner' }, { value: 'standard', label: 'Standard' }, { value: 'expert', label: 'Expert' }]} /></Row>
            <Row label="Text size"><input type="range" min={0.8} max={1.5} step={0.05} value={s.textScale} onChange={(e) => set({ textScale: +e.target.value })} /><span className="mono">{Math.round(s.textScale * 100)}%</span></Row>
            <Row label="Region / regulations" hint={COUNTRIES.find((c) => c[0] === s.region)?.[2]}><Select value={s.region} onChange={(r) => set({ region: r })} options={COUNTRIES.map(([v, l]) => ({ value: v, label: l }))} /></Row>
          </>}
          {sec === 'appearance' && <>
            <Row label="Panel transparency" hint={s.ui.reduceTransparency ? 'Reduce transparency is on: the panels are solid.' : `See-through (${transparencyPct(GLASS_PRESETS.seeThrough)} %, the default) keeps the map clearly visible; labels keep a halo so they stay readable.${beyondSeeThrough(s.ui.glassAlpha) ? ` Beyond See-through: ${LOW_OPACITY_WARNING}.` : ''}`}>
              <div className="row" role="group" aria-label="Panel transparency presets" style={{ gap: 4 }}>
                {([['See-through', GLASS_PRESETS.seeThrough], ['Solid', GLASS_PRESETS.solid]] as const).map(([name, a]) => <Button key={name} size="sm" active={s.ui.glassAlpha === a} aria-pressed={s.ui.glassAlpha === a} disabled={s.ui.reduceTransparency} onClick={() => s.setPath('ui.glassAlpha', a)}>{name}</Button>)}
              </div>
              <input type="range" min={transparencyPct(GLASS.max)} max={transparencyPct(GLASS.min)} step={GLASS.step} value={transparencyPct(s.ui.glassAlpha)} disabled={s.ui.reduceTransparency} aria-label="Panel transparency" aria-valuetext={transparencyText(s.ui.glassAlpha)} onChange={(e) => s.setPath('ui.glassAlpha', alphaForTransparency(+e.target.value))} /><span className="mono">{transparencyPct(s.ui.glassAlpha)}%</span></Row>
            <Row label="Reduce transparency" hint="Solid top bar and flight panels instead of see-through glass (also follows the system setting where supported)."><Toggle on={s.ui.reduceTransparency} onChange={(x) => s.setPath('ui.reduceTransparency', x)} /></Row>
            <Row label="Theme" hint="Night: black for low light. Applies instantly; printed reports stay light."><Select value={s.ui.theme} onChange={(t) => setTheme(t)} options={[{ value: 'light', label: 'Light' }, { value: 'night', label: 'Night' }]} /></Row>
            <Row label="Animation quality" hint="Lower on slow PCs; 'off' disables motion."><Select value={s.animQuality} onChange={(x) => set({ animQuality: x })} options={[{ value: 'high', label: 'High' }, { value: 'balanced', label: 'Balanced' }, { value: 'low', label: 'Low' }, { value: 'off', label: 'Off' }]} /></Row>
            <Row label="Animation preset"><Select value={s.animPreset} onChange={(x) => set({ animPreset: x })} options={Object.entries(PRESETS).map(([k, p]) => ({ value: k as any, label: p.label }))} /></Row>
            <Row label="Reduce motion" hint="Respects accessibility needs."><Toggle on={s.reduceMotion} onChange={(x) => set({ reduceMotion: x })} /></Row>
          </>}
          {sec === 'map' && <>
            <Row label="Map at startup" hint="Every launch starts on this base map; the layer button still changes the map during a session."><Select value={s.map.startProvider} onChange={(x) => s.setPath('map.startProvider', x)} options={[{ value: 'satellite', label: 'Satellite' }, { value: 'light', label: 'Light (muted street map)' }, { value: 'osm', label: 'Street (OpenStreetMap)' }, { value: 'topo', label: 'Terrain' }, { value: 'hybrid', label: 'Hybrid (satellite + labels)' }]} /></Row>
            <Row label="Base map" hint="This session only."><Select value={s.map.provider} onChange={(x) => s.setPath('map.provider', x)} options={[{ value: 'light', label: 'Light (muted street map)' }, { value: 'satellite', label: 'Satellite' }, { value: 'osm', label: 'Street (OpenStreetMap)' }, { value: 'topo', label: 'Terrain' }, ...s.map.customProviders.map((c) => ({ value: c.id, label: c.name }))]} /></Row>
            <Row label="Labels overlay" hint="This session only; choose Hybrid under Map at startup to always start with labels."><Toggle on={s.map.labels} onChange={(x) => s.setPath('map.labels', x)} /></Row>
            <Row label="3D terrain"><Toggle on={s.map.terrain3d} onChange={(x) => s.setPath('map.terrain3d', x)} /></Row>
            <Row label="Hillshade"><Toggle on={s.map.hillshade} onChange={(x) => s.setPath('map.hillshade', x)} /></Row>
            <Row label="Show ADS-B traffic"><Toggle on={s.map.showAdsb} onChange={(x) => s.setPath('map.showAdsb', x)} /></Row>
            <Row label="Trail length (points)"><NumberInput value={s.map.trailLength} min={0} max={50000} onCommit={(x) => s.setPath('map.trailLength', x)} /></Row>
            <Row label="Offline mode" hint="Prefer cached tiles (cache areas with the map's download tool)."><Toggle on={s.map.offline} onChange={(x) => s.setPath('map.offline', x)} /></Row>
            <Row label="Custom tile server" hint="XYZ URL with {z}/{x}/{y}"><Button size="sm" onClick={async () => {
              const r = await (await import('../state/app')).promptDialog({ title: 'Add tile server', fields: [{ key: 'name', label: 'Name', type: 'text', value: 'My tiles' }, { key: 'url', label: 'URL template', type: 'text', value: 'https://tile.example.com/{z}/{x}/{y}.png' }, { key: 'maxZoom', label: 'Max zoom', type: 'number', value: 19 }] })
              if (!r?.url) return
              const c = { id: `custom-${Date.now().toString(36)}`, name: r.name, url: r.url, ext: 'png', maxZoom: +r.maxZoom, attribution: r.name }
              s.setPath('map.customProviders', [...s.map.customProviders, c])
            }}>Add…</Button>{s.map.customProviders.map((c) => <span key={c.id} className="badge">{c.name}</span>)}</Row>
            <Row label="No-fly / airspace overlays" hint="Import GeoJSON from your aviation authority (stored in browser storage)."><Button size="sm" icon={<Upload size={13} />} onClick={async () => { const f = await openFile([{ name: 'GeoJSON', extensions: ['geojson', 'json'] }]); if (f) { const txt = new TextDecoder().decode(f.data); try { JSON.parse(txt); const key = f.path ?? `webfile:${f.name}`; s.setPath('map.noFlyGeojson', [...new Set([...s.map.noFlyGeojson, key])]); toast('ok', 'Airspace overlay added', f.name) } catch { toast('crit', 'Invalid GeoJSON') } } }}>Import GeoJSON</Button>{s.map.noFlyGeojson.map((n) => <span key={n} className="badge">{n.split(/[\\/]/).pop()} <button className="btn xs ghost" onClick={() => s.setPath('map.noFlyGeojson', s.map.noFlyGeojson.filter((x) => x !== n))}>×</button></span>)}</Row>
          </>}
          {sec === 'connection' && <>
            <Row label="Auto-connect" hint="Detect flight controllers on USB/serial automatically."><Toggle on={s.connection.auto} onChange={(x) => s.setPath('connection.auto', x)} /></Row>
            <Row label="Default baud rate"><Select value={s.connection.baud} onChange={(x) => s.setPath('connection.baud', Number(x))} options={[57600, 115200, 230400, 460800, 921600, 1500000].map((b) => ({ value: b, label: String(b) }))} /></Row>
            <Row label="GCS system ID" hint="Use 255 unless you run several GCSs."><NumberInput value={s.connection.gcsSysid} min={1} max={255} onCommit={(x) => s.setPath('connection.gcsSysid', x)} /></Row>
            <Row label="Record telemetry (.tlog)"><Toggle on={s.connection.tlog} onChange={(x) => s.setPath('connection.tlog', x)} /></Row>
            <Row label="Download parameters on connect"><Toggle on={s.connection.autoParams} onChange={(x) => s.setPath('connection.autoParams', x)} /></Row>
            <Row label="Download mission/fence/rally on connect"><Toggle on={s.connection.autoMission} onChange={(x) => s.setPath('connection.autoMission', x)} /></Row>
            <Row label="MAVLink 2 signing" hint={s.connection.signingKey ? 'A signing key is configured.' : 'Not configured.'}><Button size="sm" onClick={() => { close(); useApp.getState().open('connect') }}>Configure in Connect</Button></Row>
          </>}
          {sec === 'gcs' && <>
            <Row label="GCS position source"><Select value={s.gcsLocation.source} onChange={(x) => s.setPath('gcsLocation.source', x)} options={[{ value: 'device', label: 'This computer (OS location)' }, { value: 'nmea', label: 'External GPS (NMEA serial)' }, { value: 'manual', label: 'Manual' }]} /></Row>
            {s.gcsLocation.source === 'manual' && <Row label="Manual position"><NumberInput value={s.gcsLocation.lat} onCommit={(x) => s.setPath('gcsLocation.lat', x)} /><NumberInput value={s.gcsLocation.lon} onCommit={(x) => s.setPath('gcsLocation.lon', x)} /><NumberInput value={s.gcsLocation.alt} unit="m" onCommit={(x) => s.setPath('gcsLocation.alt', x)} /></Row>}
            {s.gcsLocation.source === 'nmea' && <Row label="NMEA port"><Select value={s.gcsLocation.nmeaPort} onChange={(x) => s.setPath('gcsLocation.nmeaPort', x)} options={[{ value: '', label: 'Choose port…' }, ...ports.map((p) => ({ value: p.path, label: portLabel(p) }))]} /><Select value={s.gcsLocation.nmeaBaud} onChange={(x) => s.setPath('gcsLocation.nmeaBaud', Number(x))} options={[4800, 9600, 19200, 38400, 57600, 115200].map((b) => ({ value: b, label: String(b) }))} /><Button size="sm" onClick={() => requestPort().then((p) => { setPorts((prev) => [...prev.filter((x) => x.path !== p.path), p]); s.setPath('gcsLocation.nmeaPort', p.path) }).catch((e) => toast('warn', 'Web Serial', e.message))}>Pair GPS…</Button></Row>}
            <div className="tiny dim">Changes apply on next start (or reconnect of the NMEA receiver).</div>
          </>}
          {sec === 'safety' && <>
            <Row label="Confirm risky actions" hint="Arm, takeoff, parameter writes, etc. Critical actions are always confirmed."><Toggle on={s.safety.confirmRisky} onChange={(x) => s.setPath('safety.confirmRisky', x)} /></Row>
            <Row label="Hold-to-confirm time" hint="For emergency stop / motor kill."><NumberInput value={s.safety.holdMs} min={500} max={5000} unit="ms" onCommit={(x) => s.setPath('safety.holdMs', x)} /></Row>
            <Row label="Type to confirm erase/reset"><Toggle on={s.safety.typedConfirmForErase} onChange={(x) => s.setPath('safety.typedConfirmForErase', x)} /></Row>
            <Row label="Role" hint="Only Observer is enforced, for Command Bus commands (most buttons, AI, API). Pilot has the same access as Admin. Parameter writes, RC override, Fleet buttons, firmware flashing and Advanced tools are not locked by any role."><Select value={s.role} onChange={(x) => set({ role: x })} options={[{ value: 'admin', label: 'Admin' }, { value: 'pilot', label: 'Pilot' }, { value: 'observer', label: 'Observer' }]} /></Row>
          </>}
          {sec === 'alerts' && <>
            <Row label="Voice alerts"><Toggle on={s.alerts.voice} onChange={(x) => s.setPath('alerts.voice', x)} /></Row>
            <Row label="Sound alerts"><Toggle on={s.alerts.sound} onChange={(x) => s.setPath('alerts.sound', x)} /></Row>
            <Row label="Announce messages from severity"><Select value={s.alerts.minSeverity} onChange={(x) => s.setPath('alerts.minSeverity', Number(x))} options={[[2, 'Critical only'], [3, 'Errors'], [4, 'Warnings'], [5, 'Notices'], [6, 'Info']].map(([v, l]) => ({ value: v as number, label: l as string }))} /></Row>
            <Row label="Battery warning / critical"><NumberInput value={s.alerts.batteryWarnPct} unit="%" onCommit={(x) => s.setPath('alerts.batteryWarnPct', x)} /><NumberInput value={s.alerts.batteryCritPct} unit="%" onCommit={(x) => s.setPath('alerts.batteryCritPct', x)} /></Row>
            <Row label="Skynox AI" hint="Requires local LLM / Whisper on the desktop app."><span className="badge warn">Available on Local App only</span></Row>
          </>}
          {sec === 'payload' && <>
            <Row label="Lights relay"><NumberInput value={s.payload.lightsRelay} min={0} max={15} onCommit={(x) => s.setPath('payload.lightsRelay', x)} /></Row>
            <Row label="Payload release servo"><NumberInput value={s.payload.payloadServo} min={1} max={32} onCommit={(x) => s.setPath('payload.payloadServo', x)} /></Row>
            <Row label="Open / closed PWM"><NumberInput value={s.payload.payloadOpenPwm} unit="µs" onCommit={(x) => s.setPath('payload.payloadOpenPwm', x)} /><NumberInput value={s.payload.payloadClosePwm} unit="µs" onCommit={(x) => s.setPath('payload.payloadClosePwm', x)} /></Row>
            <Row label="Winch instance"><NumberInput value={s.payload.winchInstance} min={1} max={4} onCommit={(x) => s.setPath('payload.winchInstance', x)} /></Row>
          </>}
          {sec === 'logs' && <>
            <Row label="Download new logs after disarm"><Toggle on={s.logs.autoAfterDisarm} onChange={(x) => s.setPath('logs.autoAfterDisarm', x)} /></Row>
            <Row label="Download new logs on connect"><Toggle on={s.logs.autoOnConnect} onChange={(x) => s.setPath('logs.autoOnConnect', x)} /></Row>
            <Row label="Only logs not downloaded before"><Toggle on={s.logs.autoNewOnly} onChange={(x) => s.setPath('logs.autoNewOnly', x)} /></Row>
            <Row label="Allow downloading while armed" hint="Not recommended: uses telemetry bandwidth in flight."><Toggle on={s.logs.allowArmedDownload} onChange={(x) => s.setPath('logs.allowArmedDownload', x)} /></Row>
          </>}
          {sec === 'video' && <>
            <Row label="Available on Web Beta" hint="USB / capture cards, WebRTC (WHEP), and HTTP MJPEG work directly in the browser."><span className="badge ok">USB · WebRTC · MJPEG</span></Row>
            <Row label="RTSP / UDP / SRT / FFmpeg" hint="Requires FFmpeg and raw network sockets."><span className="badge warn">Available on Desktop App</span></Row>
            <Row label="Feeds"><Button size="sm" onClick={() => { close(); useApp.getState().open('video') }}>Open video manager</Button></Row>
          </>}
          {sec === 'updates' && <>
            <Kv k="Current version" v={`${info.version} · Skynox GCS (Beta Version)`} />
            <div className="small" style={{ marginTop: 8 }}>You are running <b>Skynox GCS (Beta Version)</b>. Refresh the page after a new deployment to receive updates.</div>
          </>}
          {sec === 'api' && <ApiAccess />}
          {sec === 'about' && <>
            <Kv k="Skynox GCS" v={`${info.version} · Beta Version`} /><Kv k="Browser" v={info.browser} /><Kv k="Platform" v={info.platform} />
            <Row label="Anonymous usage statistics" hint="Off by default. Nothing is sent unless you enable it."><Toggle on={s.telemetryOptIn} onChange={(x) => set({ telemetryOptIn: x })} /></Row>
            <Row label="Reset settings" hint="Restores defaults (your screens and logs are kept)."><Button size="sm" variant="danger" icon={<RotateCcw size={13} />} onClick={async () => { if (await confirmDialog({ title: 'Reset all settings?', message: 'Every preference returns to its default value.', risk: 'risky', actor: 'user' })) { s.set({ ...DEFAULT_SETTINGS }); toast('ok', 'Settings reset') } }}>Reset</Button></Row>
            <div className="tiny dim" style={{ marginTop: 10 }}>MAVLink definitions © MAVLink project (MIT/LGPL headers). Parameter metadata © ArduPilot (GPLv3 data, downloaded at runtime). Map data © OpenStreetMap contributors / Esri / OpenTopoMap. Skynox GCS contains no code copied from Mission Planner or QGroundControl.</div>
          </>}
        </div>
      </div>
    </Modal>
  )
}
void Field
