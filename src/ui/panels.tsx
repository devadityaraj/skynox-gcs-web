// Lazily loaded full-screen panels / popups, keyed by app panel id.
import { lazy, type ComponentType, type LazyExoticComponent } from 'react'
import type { Panel } from './state/app'

export const PANELS: Partial<Record<Panel, LazyExoticComponent<ComponentType<any>>>> = {
  connect: lazy(() => import('./connect/ConnectDialog')),
  controlCenter: lazy(() => import('./cc/ControlCenter')),
  logs: lazy(() => import('./logs/LogsPanel')),
  identity: lazy(() => import('./health/IdentityPanel')),
  preflight: lazy(() => import('./health/PreflightPanel')),
  ai: lazy(() => import('./ai/AiPanel')),
  palette: lazy(() => import('./components/CommandPalette')),
  settings: lazy(() => import('./settings/SettingsPanel')),
  fleet: lazy(() => import('./fleet/FleetPanel')),
  replay: lazy(() => import('./replay/ReplayBar')),
  training: lazy(() => import('./training/TrainingPanel')),
  about: lazy(() => import('./about/AboutPanel')),
  video: lazy(() => import('./video/VideoPanel')),
  firmware: lazy(() => import('./firmware/FirmwarePanel')),
  fpv: lazy(() => import('./fpv/FpvPanel')),
  diagnostics: lazy(() => import('./health/DiagnosticsPanel')),
  myScreen: lazy(() => import('./myscreen/MyScreen')),
  myScreenEdit: lazy(() => import('./myscreen/MyScreenEdit')),
}
