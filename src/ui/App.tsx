import { Component, lazy, Suspense, useEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, MotionConfig } from 'framer-motion'
import TopBar from './flight/TopBar'
import BottomBar from './flight/BottomBar'
import LeftPanel from './flight/LeftPanel'
import ModesPanel from './flight/ModesPanel'
import PFD from './flight/PFD'
import { useRail } from './flight/rail'
import { cls, fade } from './components/ui'
import MapView from './map/MapView'
import { Toasts, ConfirmDialog, PromptDialog } from './components/overlays'
import { PushToTalkIndicator } from './ai/pushToTalkKey'
import { ShortcutsOverlay } from './components/Shortcuts'
import { useApp, toast, gcs } from './state/app'
import { useV } from './hooks/useVehicle'
import { PANELS } from './panels'

/** Keeps one failing panel from taking down the flight view. */
class PanelBoundary extends Component<{ name: string; children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) { return { error } }
  componentDidCatch(error: Error) { console.error(`panel ${this.props.name} crashed`, error) }
  render() {
    if (!this.state.error) return this.props.children
    // portalled above the (portalled) dialogs, so a crashed panel's message is never hidden behind one
    return createPortal(
      <div className="backdrop error-boundary" style={{ zIndex: 1000 }}><div className="modal" style={{ width: 480, padding: 20 }}>
        <b>This panel hit an error</b><div className="small dim" style={{ margin: '8px 0' }}>{this.state.error.message}</div>
        <div className="row"><button className="btn" onClick={() => this.setState({ error: null })}>Retry</button><button className="btn" onClick={() => useApp.getState().open(this.props.name as any, false)}>Close</button></div>
      </div></div>,
      document.body,
    )
  }
}

function LinkLostOverlay() {
  const lost = useV((s) => !s.connected)
  if (!lost) return null
  return <div className="link-lost"><div className="glass">LINK LOST — WAITING FOR HEARTBEAT</div></div>
}

/** Browser-specific safety guards while a vehicle is armed: prevent accidental tab close/reload,
 *  keep the screen awake via Wake Lock API, and warn if the tab was backgrounded (timer throttling). */
function FlightSafetyGuards() {
  useEffect(() => {
    let wakeLock: { release: () => Promise<void> } | null = null
    let hiddenAt: number | null = null
    const anyArmed = () => [...gcs.vehicles.values()].some((v) => v.state.armed)

    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!anyArmed()) return
      e.preventDefault()
      e.returnValue = ''
    }

    const syncWakeLock = async () => {
      const wl = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock
      if (!wl) return
      if (anyArmed() && !document.hidden) {
        if (!wakeLock) {
          try { wakeLock = await wl.request('screen') } catch { /* unsupported or denied */ }
        }
      } else if (wakeLock) {
        try { await wakeLock.release() } catch { /* ignore */ }
        wakeLock = null
      }
    }

    const onVisibility = () => {
      if (document.hidden) {
        if (anyArmed()) hiddenAt = Date.now()
      } else {
        if (hiddenAt !== null && anyArmed()) {
          const secs = Math.round((Date.now() - hiddenAt) / 1000)
          if (secs >= 5) {
            toast('warn', 'Tab was in background while armed', `Browser timers pause/throttle in background tabs (${secs}s hidden). Keep this tab active during flight.`, 7000)
          }
        }
        hiddenAt = null
        void syncWakeLock()
      }
    }

    window.addEventListener('beforeunload', onBeforeUnload)
    document.addEventListener('visibilitychange', onVisibility)
    const timer = setInterval(() => { void syncWakeLock() }, 4000)
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload)
      document.removeEventListener('visibilitychange', onVisibility)
      clearInterval(timer)
      if (wakeLock) wakeLock.release().catch(() => {})
    }
  }, [])
  return null
}

export default function App() {
  const panels = useApp((s) => s.panels)
  const rail = useRail()
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); useApp.getState().toggle('palette') }
      if (e.key === 'F11') { e.preventDefault(); import('./platform/bridge').then((b) => b.toggleFullscreen()) }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  return (
    // every framer-motion animation without its own transition (slides, layout moves) is an ease-out tween, never a spring
    <MotionConfig transition={fade()} reducedMotion="user">
    <div className="app">
      <TopBar />
      <div className={cls('stage', rail && 'rail')}>
        <MapView />
        <LinkLostOverlay />
        <div className="stage-ui">
          <LeftPanel />
          <div className="stage-mid"><PFD /></div>
          <ModesPanel />
        </div>
        <AnimatePresence>
          {Object.entries(PANELS).map(([key, C]) => (panels[key as keyof typeof panels] ? <PanelBoundary key={key} name={key}><Suspense fallback={null}><C /></Suspense></PanelBoundary> : null))}
        </AnimatePresence>
      </div>
      <BottomBar />
      <Toasts />
      <PushToTalkIndicator />
      <ShortcutsOverlay />
      <ConfirmDialog />
      <PromptDialog />
      <FlightSafetyGuards />
    </div>
    </MotionConfig>
  )
}
export { lazy }
