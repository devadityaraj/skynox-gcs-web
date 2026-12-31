import { useEffect, useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'framer-motion'
import { GraduationCap, ChevronRight, ChevronLeft, X, CheckCircle2, Cpu } from 'lucide-react'
import { Modal, Button, Toggle, cls } from '../components/ui'
import { useApp, toast } from '../state/app'
import { useSettings } from '../state/settings'

interface Step { sel?: string; title: string; text: string; before?: () => void }
interface Tour { id: string; title: string; desc: string; steps: Step[] }

const TOURS: Tour[] = [
  { id: 'basics', title: 'The flight screen', desc: 'Map, controls, flight modes, instruments and the bottom bar.', steps: [
    { title: 'Welcome to Skynox GCS', text: 'This short tour shows where everything is. Use Next / Back, or Esc to leave. Nothing is sent to a vehicle during tours.' },
    { sel: '.topbar', title: 'Top bar', text: 'Fly, Plan, Setup, Analyse and Expert switch between the flight screen and the Control Center. On the right: the connection (click for links and vehicles) and the menu with settings and other tools.' },
    { sel: '.status-strip', title: 'Vehicle status', text: 'Link quality, flight controller, GPS, battery, radio, EKF, pre-arm, flight time and alerts at a glance. Click an item for details.' },
    { sel: '.side.left', title: 'Vehicle controls', text: 'Arm, takeoff, land, RTL, pause and payload actions. Risky actions always ask for confirmation; emergency stop needs a hold.' },
    { sel: '.side.right', title: 'Flight modes', text: 'The modes your vehicle supports. The active mode is highlighted; more modes are under "All modes".' },
    { sel: '.pfd', title: 'Primary flight display', text: 'Attitude, heading, speed and altitude tapes — the same instruments pilots use.' },
    { sel: '.bottombar', title: 'Bottom bar', text: 'The status strip, console messages and the buttons for My Screen, Firmware, Video, Logs, Plan and Health. The Control Center opens from the top-bar tabs (or press C).' },
    { title: 'Command palette', text: 'Press Ctrl+K anywhere to search every command, setting and parameter — or ask Skynox AI.' },
  ] },
  { id: 'cc', title: 'Control Center', desc: 'Setup, calibration, parameters, failsafes, missions…', steps: [
    { title: 'Control Center', text: 'All configuration lives here, in 17 tabs, with a global search at the top.', before: () => useApp.getState().openCC('setup') },
    { sel: '.cc-search', title: 'Search anything', text: 'Type any setting or parameter name/description and jump straight to it.' },
    { sel: '[data-training="cc-calibration"]', title: 'Calibration', text: 'One-tap Auto Calibrate runs every calibration your vehicle needs, with a 3D guide.', before: () => useApp.getState().openCC('calibration') },
    { sel: '[data-training="cc-failsafe"]', title: 'Failsafes', text: 'Configure what happens on low battery, RC or telemetry loss — and preview it with the simulator.', before: () => useApp.getState().openCC('failsafe') },
    { sel: '[data-training="cc-mission"]', title: 'Missions', text: 'Plan waypoints, surveys, corridor and structure scans; check terrain clearance and upload.', before: () => useApp.getState().openCC('mission') },
    { title: 'Done', text: 'Close the Control Center with Esc or the × button.', before: () => useApp.getState().open('controlCenter', false) },
  ] },
  { id: 'sim', title: 'Practice with the simulator', desc: 'Start a simulated drone and fly a safe first mission.', steps: [
    { title: 'Simulator (SITL)', text: 'Skynox can download and run the official ArduPilot simulator for copter, plane, rover, sub and more. Everything behaves like a real vehicle.' },
    { title: 'Start it', text: 'Open Connect → Simulator, choose a vehicle and press Start. Skynox connects automatically.', before: () => useApp.getState().open('connect') },
    { title: 'Fly', text: 'Use Takeoff in the left panel, right-click the map → "Fly here", then RTL. Try a failsafe from the Failsafe simulator.' },
  ] },
]

function Spotlight({ sel }: { sel?: string }) {
  const [r, setR] = useState<DOMRect | null>(null)
  useLayoutEffect(() => {
    if (!sel) { setR(null); return }
    let raf = 0
    // follows the target every frame, but re-renders only when its box actually moved
    const same = (a: DOMRect | null, b: DOMRect | null) => a === b || (!!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height)
    const upd = () => { const el = document.querySelector(sel), n = el ? el.getBoundingClientRect() : null; setR((o) => (same(o, n) ? o : n)); raf = requestAnimationFrame(upd) }
    const t = setTimeout(upd, 300)
    return () => { clearTimeout(t); cancelAnimationFrame(raf) }
  }, [sel])
  if (!r) return null
  return <motion.div layout style={{ position: 'fixed', left: r.left - 6, top: r.top - 6, width: r.width + 12, height: r.height + 12, borderRadius: 14, boxShadow: '0 0 0 9999px var(--overlay), 0 0 0 2px var(--accent)', pointerEvents: 'none', zIndex: 1650 }} />
}

export default function TrainingPanel() {
  const done = useSettings((s) => s.training.done)
  const showOnStart = useSettings((s) => s.training.showOnStart)
  const [tour, setTour] = useState<Tour | null>(null)
  const [i, setI] = useState(0)
  const close = () => useApp.getState().open('training', false)
  const step = tour?.steps[i]
  useEffect(() => { step?.before?.() }, [tour, i])
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (!tour) return; if (e.key === 'Escape') setTour(null); if (e.key === 'ArrowRight') next(); if (e.key === 'ArrowLeft') setI(Math.max(0, i - 1)) }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  })
  const finish = () => { if (tour) useSettings.getState().setPath('training.done', [...new Set([...done, tour.id])]); setTour(null); toast('ok', 'Tour complete') }
  const next = () => { if (!tour) return; if (i < tour.steps.length - 1) setI(i + 1); else finish() }
  // portalled on <body> above the Control Center sheet (z 900), toasts (1500) and the PTT pill (1600), so CC steps are visible
  if (tour && step) return createPortal(
    <>
      <Spotlight sel={step.sel} />
      <motion.div key={i} className="glass" role="dialog" aria-label={`${tour.title}: ${step.title}`} initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} style={{ position: 'fixed', left: '50%', bottom: 'calc(var(--bar-bottom-h) + 16px)', x: '-50%', width: 'min(520px, 92vw)', zIndex: 1651, padding: 16 }}>
        <div className="row"><GraduationCap size={16} className="accent" aria-hidden /><span className="t-card grow">{step.title}</span><span className="label">Step {i + 1} of {tour.steps.length}</span><Button size="sm" variant="ghost" iconOnly icon={<X size={14} />} aria-label="End tour" tip="End tour (Esc)" onClick={() => setTour(null)} /></div>
        <div className="t-body" style={{ margin: '8px 0 12px' }}>{step.text}</div>
        <div className="row"><Button size="sm" icon={<ChevronLeft size={13} />} disabled={!i} onClick={() => setI(i - 1)}>Back</Button><div className="grow" /><Button size="sm" variant="primary" onClick={next}>{i === tour.steps.length - 1 ? 'Finish' : <>Next <ChevronRight size={13} /></>}</Button></div>
      </motion.div>
    </>,
    document.body,
  )
  return (
    <Modal title="Training mode" icon={<GraduationCap size={18} />} width={640} onClose={close}>
      <div className="col" style={{ gap: 8 }}>
        <div className="t-small" style={{ marginBottom: 4 }}>Guided tours highlight each part of the interface. For hands-on practice use the built-in simulator — nothing can be damaged.</div>
        {TOURS.map((t) => (
          <button key={t.id} className="card row tilt" style={{ textAlign: 'left', cursor: 'pointer', color: 'var(--text)', gap: 12 }} onClick={() => { setTour(t); setI(0) }}>
            {done.includes(t.id) ? <CheckCircle2 size={20} className="ok" aria-hidden /> : <GraduationCap size={20} className="accent" aria-hidden />}
            <div className="grow"><div className="row" style={{ gap: 6 }}><span className="t-card">{t.title}</span>{done.includes(t.id) && <span className="badge ok">done</span>}</div><div className="t-small">{t.desc} · {t.steps.length} steps</div></div><ChevronRight size={16} className="dim" aria-hidden />
          </button>
        ))}
        <div className="row wrap" style={{ marginTop: 4, gap: 16 }}><Button icon={<Cpu size={14} />} onClick={() => { close(); useApp.getState().open('connect') }}>Connect via USB</Button><span className="badge warn">Built-in SITL Simulator: App only</span><Toggle on={showOnStart} onChange={(x) => useSettings.getState().setPath('training.showOnStart', x)} label="Offer the tour on start" /></div>
      </div>
    </Modal>
  )
}
void cls
