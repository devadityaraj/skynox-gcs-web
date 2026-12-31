import { createRoot } from 'react-dom/client'
// bundled fonts (latin subset, only the weights in use): no network, CSP font-src 'self'
import '@fontsource/inter/latin-400.css'
import '@fontsource/inter/latin-500.css'
import '@fontsource/inter/latin-600.css'
import '@fontsource/inter/latin-700.css'
import '@fontsource/jetbrains-mono/latin-400.css'
import '@fontsource/jetbrains-mono/latin-500.css'
import './styles.css'
import './flight/flight.css'
import './cc/cc.css'
import App from './App'
import AuthGate from './auth/AuthGate'
import { useSettings, takeGlassNotice, type Settings } from './state/settings'
import { applyTheme, storedTheme } from './theme/themes'
import { hideSplash, splashError } from './splash'
import { glassVars } from './theme/glass'
import { applyLanguage } from './i18n'
import './state/commands'
import './state/console'
import './mission/planStore'
import './state/configCommands'
import './logs/logService'
import './health/fcTools'
import { startPushToTalkKey } from './ai/pushToTalkKey'
import { startBatteryReserve } from './services/batteryReserve'
import { loadScreens } from './myscreen/store'
import { startGcsLocation } from './services/gcsLocation'
import { startAutoWatch } from './services/connection'
import { startServices } from './services/startup'
import { gcs, useApp, toast } from './state/app'
import { bus } from './state/commands'
import { connect } from './services/connection'
import { usePlan } from './mission/planStore'

async function loadCustomDialects() {
  const { db } = await import('./platform/bridge')
  const { registry, compileDialect } = await import('../core/mavlink')
  for (const d of await db.list<{ xml: string }>('dialects')) registry.merge(compileDialect(d.key, d.value.xml, { resolveInclude: () => '<mavlink></mavlink>' }))
}

async function boot() {
  applyTheme(storedTheme()) // last run's theme for the boot splash, before the settings database answers
  await useSettings.getState().load()
  const s = useSettings.getState()
  applyTheme(s.ui.theme)
  const transparency = (x: Settings) => {
    const root = document.documentElement, g = glassVars(x.ui.glassAlpha)
    root.dataset.transparency = x.ui.reduceTransparency ? 'reduced' : 'normal'
    root.style.setProperty('--glass-alpha', String(g.alpha)); root.style.setProperty('--glass-s', String(g.s))
  }
  transparency(s)
  applyLanguage(s.language)
  document.documentElement.style.setProperty('--text-scale', String(s.textScale))
  document.documentElement.dataset.motion = s.reduceMotion || s.animQuality === 'off' ? 'off' : s.animQuality
  useSettings.subscribe((n, p) => {
    if (n.ui.theme !== p.ui.theme) applyTheme(n.ui.theme) // live: CSS variables + the theme-change signal
    if (n.ui.reduceTransparency !== p.ui.reduceTransparency || n.ui.glassAlpha !== p.ui.glassAlpha) transparency(n)
    if (n.language !== p.language) applyLanguage(n.language)
    if (n.textScale !== p.textScale) document.documentElement.style.setProperty('--text-scale', String(n.textScale))
    if (n.reduceMotion !== p.reduceMotion || n.animQuality !== p.animQuality) document.documentElement.dataset.motion = n.reduceMotion || n.animQuality === 'off' ? 'off' : n.animQuality
  })
  createRoot(document.getElementById('root')!).render(<AuthGate><App /></AuthGate>)
  hideSplash() // settings loaded and the first render queued: fade the boot splash out immediately
  // Load custom screens & dialects in the background so they never block first paint
  void loadScreens().catch(() => {})
  void loadCustomDialects().catch(() => {})
  const notice = takeGlassNotice() // once, after the see-through migration
  if (notice) setTimeout(() => toast('info', 'See-through panels', notice, 12000), 1200)
  startGcsLocation()
  startPushToTalkKey()
  startBatteryReserve()
  startServices()
  startAutoWatch()
}
// Dev-only automation / E2E handle (never exposed in production builds)
if (import.meta.env.DEV) {
  ;(window as any).__skynox = { gcs, bus, useApp, connect, usePlan, useSettings }
}
boot().catch((e) => { splashError(e); throw e })
