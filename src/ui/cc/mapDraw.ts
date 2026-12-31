// Hand control to the map for drawing/picking, then reopen the Control Center on the same tab.
import { useApp } from '../state/app'
import type { LatLon } from '../../core/util/geo'

/** Close the Control Center, let the user draw on the map, then reopen this tab with the result. */
export function drawOnMap(kind: 'draw-survey' | 'draw-fence', hint: string): Promise<LatLon[] | null> {
  return new Promise((resolve) => {
    const app = useApp.getState()
    const tab = app.ccTab
    app.open('controlCenter', false)
    let done = false
    useApp.setState({ mapAction: { kind, hint, cb: (pts: LatLon[]) => { done = true; resolve(pts); useApp.getState().openCC(tab) } } })
    const unsub = useApp.subscribe((s) => { if (!s.mapAction.kind) { unsub(); setTimeout(() => { if (!done) { resolve(null); useApp.getState().openCC(tab) } }, 50) } })
  })
}

export function pickOnMap(hint: string): Promise<LatLon | null> {
  return new Promise((resolve) => {
    const app = useApp.getState()
    const tab = app.ccTab
    app.open('controlCenter', false)
    let done = false
    useApp.setState({ mapAction: { kind: 'pick-point', hint, cb: (p: LatLon) => { done = true; resolve(p); useApp.getState().openCC(tab) } } })
    const unsub = useApp.subscribe((s) => { if (!s.mapAction.kind) { unsub(); setTimeout(() => { if (!done) { resolve(null); useApp.getState().openCC(tab) } }, 50) } })
  })
}
