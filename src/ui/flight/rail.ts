// Below 1440 px of window width the flight screen's side panels collapse to icon rails (docs/UI_DESIGN_SYSTEM.md §6).
import { useSyncExternalStore } from 'react'

const Q = '(max-width: 1439px)'
const subscribe = (cb: () => void) => { const m = matchMedia(Q); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb) }

export const useRail = () => useSyncExternalStore(subscribe, () => matchMedia(Q).matches)
