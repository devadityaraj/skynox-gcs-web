import { createElement, lazy, Suspense, useEffect, useMemo, useState, type ComponentType } from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'framer-motion'
import { Search, X, Wand2, Compass, SlidersHorizontal, ShieldAlert, Route, Fence, Fan, Radio, ToggleRight, Cpu, Gauge, BatteryCharging, Antenna, Camera, FileDown, Code2, Sparkles, WandSparkles } from 'lucide-react'
import { useApp } from '../state/app'
import { useActiveVehicle, useV } from '../hooks/useVehicle'
import { loadMeta, type ParamMeta } from '../services/paramMeta'
import { Button, cls, fade } from '../components/ui'
import { useDialog } from '../components/dialogStack'
import './cc.css'

/** A lazily loaded tab plus its loader, so the rail can fetch the chunk before the click (hover / focus, and idle time
 *  once the Control Center is open). The same import() is reused, so the bundle's chunks stay exactly as they are. */
function lazyTab(load: () => Promise<{ default: ComponentType }>) {
  let mod: { default: ComponentType } | null = null, p: Promise<{ default: ComponentType }> | null = null
  const once = () => (p ??= load().then((m) => (mod = m), (e) => { p = null; throw e }))
  const Lazy = lazy(once)
  // once fetched, the tab renders directly: no Suspense fallback (and no reveal delay) for a prefetched tab
  const C = () => (mod ? createElement(mod.default) : createElement(Lazy))
  return { C, load: () => once().catch(() => undefined) }
}

// left-rail sections (docs/UI_DESIGN_SYSTEM.md §6); each tab names its section, in rail order
const SECTIONS = [
  { id: 'setup', label: 'Setup' },
  { id: 'plan', label: 'Plan' },
  { id: 'analyse', label: 'Analyse' },
  { id: 'expert', label: 'Expert' },
] as const

const TABS = [
  { id: 'setup', group: 'setup', label: 'Setup Wizard', icon: Wand2, ...lazyTab(() => import('./tabs/SetupTab')), keywords: 'wizard first time frame', desc: 'Step-by-step first-time setup: frame, sensors, radio and failsafes.' },
  { id: 'calibration', group: 'setup', label: 'Calibration', icon: Compass, ...lazyTab(() => import('./tabs/CalibrationTab')), keywords: 'accelerometer compass gyro level radio esc baro airspeed auto calibrate', desc: 'Calibrate accelerometer, compass, radio, ESCs and more, or run them all with Auto Calibrate.' },
  { id: 'modes', group: 'setup', label: 'Flight Modes', icon: ToggleRight, ...lazyTab(() => import('./tabs/ModesTab')), keywords: 'flight mode switch fltmode', desc: 'Assign flight modes to the positions of your transmitter’s mode switch.' },
  { id: 'radio', group: 'setup', label: 'Radio / RC', icon: Radio, ...lazyTab(() => import('./tabs/RadioTab')), keywords: 'rc channels calibration joystick gamepad rssi protocol aux switch', desc: 'RC channels, receiver protocol, joystick or gamepad, and aux switches.' },
  { id: 'motors', group: 'setup', label: 'Motors & ESC', icon: Fan, ...lazyTab(() => import('./tabs/MotorsTab')), keywords: 'motor test esc dshot servo function spin', desc: 'Test motor order and direction, and set up ESCs and servo outputs.' },
  { id: 'sensors', group: 'setup', label: 'Sensors & Peripherals', icon: Cpu, ...lazyTab(() => import('./tabs/SensorsTab')), keywords: 'gps compass baro rangefinder lidar flow airspeed adsb gimbal gripper parachute serial can i2c led', desc: 'GPS, compass, rangefinder, airspeed, gimbal and other peripherals.' },
  { id: 'power', group: 'setup', label: 'Power & Battery', icon: BatteryCharging, ...lazyTab(() => import('./tabs/PowerTab')), keywords: 'battery monitor voltage current cells capacity smart', desc: 'Battery monitor, voltage and current sensing, cells and capacity.' },
  { id: 'failsafe', group: 'setup', label: 'Failsafe', icon: ShieldAlert, ...lazyTab(() => import('./tabs/FailsafeTab')), keywords: 'battery rc gcs ekf fence crash terrain', desc: 'What the vehicle does on low battery, RC or telemetry loss, and other failures.' },
  { id: 'mission', group: 'plan', label: 'Mission Planning', icon: Route, ...lazyTab(() => import('./tabs/MissionTab')), keywords: 'waypoints survey grid corridor structure scan upload download', desc: 'Plan waypoints, surveys and scans, check terrain clearance, then upload.' },
  { id: 'geofence', group: 'plan', label: 'Geofencing', icon: Fence, ...lazyTab(() => import('./tabs/GeofenceTab')), keywords: 'fence polygon circle no fly rally', desc: 'Keep-in and no-fly zones, rally points and what happens on a breach.' },
  { id: 'tuning', group: 'analyse', label: 'Tuning', icon: Gauge, ...lazyTab(() => import('./tabs/TuningTab')), keywords: 'pid autotune notch filter tecs l1 steering', desc: 'PID gains, AutoTune and filters.' },
  { id: 'autopid', group: 'analyse', label: 'Auto PID', icon: WandSparkles, ...lazyTab(() => import('./tabs/AutoPidTab')), keywords: 'auto pid tune tuning ai describe drone profile filters battery betaflight ardupilot px4 undo', desc: 'Describe your drone; Skynox proposes PID, filter and battery settings you review, apply and can undo.' },
  { id: 'logs', group: 'analyse', label: 'Logs & Analysis', icon: FileDown, ...lazyTab(() => import('../logs/LogsPage')), keywords: 'download log dataflash tlog analysis graph replay', desc: 'Download flight logs, graph them and replay flights.' },
  { id: 'telemetry', group: 'analyse', label: 'Telemetry & Links', icon: Antenna, ...lazyTab(() => import('./tabs/TelemetryTab')), keywords: 'stream rate radio sik frequency region bandwidth signing', desc: 'Stream rates, telemetry radios and link signing.' },
  { id: 'camera', group: 'analyse', label: 'Camera & Gimbal', icon: Camera, ...lazyTab(() => import('./tabs/CameraTab')), keywords: 'camera trigger gimbal roi photo video', desc: 'Camera triggering, gimbal control and region of interest.' },
  { id: 'parameters', group: 'expert', label: 'Full Parameters', icon: SlidersHorizontal, ...lazyTab(() => import('./tabs/ParametersTab')), keywords: 'params compare diff load save defaults', desc: 'Every flight-controller parameter: search, compare, load and save.' },
  { id: 'advanced', group: 'expert', label: 'Advanced & Developer', icon: Code2, ...lazyTab(() => import('./tabs/AdvancedTab')), keywords: 'mavlink inspector command lua script ftp console nsh dialect plugin debug', desc: 'MAVLink inspector, commands, Lua scripts, file transfer and the FC console.' },
  { id: 'pro', group: 'expert', label: 'Skynox Pro Tools', icon: Sparkles, ...lazyTab(() => import('./tabs/ProToolsTab')), keywords: 'preflight doctor replay report maintenance fleet notch crash battery companion cloud roles training', desc: 'Preflight doctor, reports, maintenance, fleet and other Skynox tools.' },
] as const satisfies readonly { group: (typeof SECTIONS)[number]['id']; [k: string]: unknown }[]

export default function ControlCenter() {
  const tab = useApp((s) => s.ccTab)
  const highlight = useApp((s) => s.ccHighlight)
  const close = () => useApp.getState().open('controlCenter', false)
  const setTab = (t: string, h?: string) => useApp.setState({ ccTab: t, ccHighlight: h ?? null })
  const [q, setQ] = useState('')
  const v = useActiveVehicle()
  const vclass = useV((s) => s.vclass) ?? 'copter'
  const [meta, setMeta] = useState<Map<string, ParamMeta>>(new Map())
  useEffect(() => { loadMeta(vclass).then(setMeta) }, [vclass])
  useDialog(close) // Esc closes the CC only when no dialog is open above it
  // prefetch the other tabs' chunks one at a time in idle time, so a first visit opens without the loading skeleton
  useEffect(() => {
    const idle = (f: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(f, { timeout: 300 }) : setTimeout(f, 50))
    let i = 0, stop = false
    // one chunk at a time (each waits for the previous one), so the prefetch never competes with what the user is doing
    const next = () => { if (stop || i >= TABS.length) return; void TABS[i++].load().finally(() => idle(next)) }
    const t = setTimeout(() => idle(next), 600) // after the CC's own first paint
    return () => { stop = true; clearTimeout(t) }
  }, [])
  // scroll highlighted parameter into view
  useEffect(() => {
    if (!highlight) return
    const t = setTimeout(() => {
      const el = document.querySelector(`[data-param="${highlight}"], [data-anchor="${highlight}"]`) as HTMLElement | null
      if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 2500) }
    }, 500)
    return () => clearTimeout(t)
  }, [highlight, tab])

  const results = useMemo(() => {
    const s = q.trim().toLowerCase()
    if (s.length < 2) return []
    const out: { kind: 'tab' | 'param'; label: string; sub: string; tab: string; target?: string }[] = []
    for (const t of TABS) if (t.label.toLowerCase().includes(s) || t.keywords.includes(s)) out.push({ kind: 'tab', label: t.label, sub: 'Tab', tab: t.id })
    const names = new Set<string>([...(v?.params.list.map((p) => p.name) ?? []), ...meta.keys()])
    for (const n of names) {
      const m = meta.get(n)
      const hay = `${n} ${m?.DisplayName ?? ''} ${m?.Description ?? ''}`.toLowerCase()
      if (hay.includes(s)) out.push({ kind: 'param', label: n, sub: m?.DisplayName ?? (v?.params.has(n) ? `= ${v.params.get(n)}` : ''), tab: 'parameters', target: n })
      if (out.length > 60) break
    }
    return out
  }, [q, meta, v])

  const Active = TABS.find((t) => t.id === tab) ?? TABS[0]
  // portal + opacity-only fade: no transform is left on .cc, so nothing inside is clipped to it
  return createPortal(
    // cc-backdrop starts below the top bar, so its Fly/Plan/Setup/Analyse/Expert tabs stay usable while the CC is open
    <motion.div className="backdrop cc-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={fade()} onMouseDown={(e) => { if (e.target === e.currentTarget) close() }}>
      <motion.div className="cc modal" role="dialog" aria-modal={false} aria-label="Control Center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={fade()}>
        <div className="cc-rail">
          <nav className="cc-nav" aria-label="Control Center tabs">
            {SECTIONS.map((s) => (
              <div key={s.id} className="cc-sec" role="group" aria-label={s.label}>
                <div className="cc-sec-title label">{s.label}</div>
                {TABS.filter((t) => t.group === s.id).map((t) => (
                  <button key={t.id} className={cls('cc-nav-item', tab === t.id && 'on')} aria-current={tab === t.id ? 'page' : undefined} onClick={() => { setTab(t.id); setQ('') }} onPointerEnter={t.load} onFocus={t.load} data-training={`cc-${t.id}`}>
                    <t.icon size={16} /><span className="grow">{t.label}</span>
                  </button>
                ))}
              </div>
            ))}
          </nav>
        </div>
        <div className="cc-main">
          <div className="cc-head">
            <div className="cc-heading">
              <h2 className="cc-title t-page"><Active.icon size={20} />{Active.label}</h2>
              <div className="cc-desc t-small ellipsis">{Active.desc}</div>
            </div>
            <div className="cc-search">
              <Search size={15} className="dim" />
              <input autoFocus aria-label="Search the Control Center" placeholder="Search any setting, parameter or calibration…" value={q} onChange={(e) => setQ(e.target.value)} />
              {q && <button className="btn xs ghost icon" aria-label="Clear search" onClick={() => setQ('')}><X size={12} /></button>}
              {results.length > 0 && (
                <div className="cc-results glass">
                  {results.map((r, i) => (
                    <button key={i} onClick={() => { setTab(r.tab, r.target); setQ('') }}>
                      <span className={cls('badge', r.kind === 'tab' ? 'info' : '')}>{r.kind === 'tab' ? 'TAB' : 'PARAM'}</span>
                      <span className="mono">{r.label}</span><span className="dim small ellipsis grow">{r.sub}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <Button variant="ghost" iconOnly onClick={close} aria-label="Close" tip="Close (Esc)" tipPos="left"><X size={18} /></Button>
          </div>
          <div className="cc-body">
            <Suspense fallback={<div className="col" style={{ gap: 10 }}><div className="skeleton" style={{ height: 120 }} /><div className="skeleton" style={{ height: 220 }} /></div>}>
              <motion.div key={Active.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={fade()}>
                <Active.C />
              </motion.div>
            </Suspense>
          </div>
        </div>
      </motion.div>
    </motion.div>,
    document.body,
  )
}
export { TABS }
