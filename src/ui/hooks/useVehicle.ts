import { useEffect, useReducer, useRef } from 'react'
import { gcs, useApp } from '../state/app'
import type { Vehicle } from '../../core/vehicle/Vehicle'
import type { VehicleState } from '../../core/vehicle/types'
import { tickSubscribers, type TickSub } from './ticker'

// One shared rAF ticker: subscribers are notified at most once per frame when the vehicle changed (ticker.ts: an
// hz-limited subscriber that was skipped still gets the last update; a vehicle switch or disappearance reaches all at once).
type Sub = TickSub
const subs = new Set<Sub>()
let lastRev = -1
let lastVehicle: Vehicle | null = null
let running = false
function loop(t: number) {
  const v = gcs.active
  const rev = v ? v.rev : -1
  const switched = v !== lastVehicle, changed = switched || rev !== lastRev
  lastRev = rev
  lastVehicle = v
  tickSubscribers(subs, t, changed, switched)
  requestAnimationFrame(loop)
}
function ensureLoop() { if (!running) { running = true; requestAnimationFrame(loop) } }

export function shallowEqual(a: any, b: any): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const ka = Object.keys(a), kb = Object.keys(b)
  if (ka.length !== kb.length) return false
  for (const k of ka) if (!Object.is(a[k], b[k])) return false
  return true
}

/**
 * Select data from the active vehicle. Re-renders only when the selected value changes,
 * evaluated at most once per animation frame (or `hz` times per second).
 */
export function useV<T>(sel: (s: VehicleState, v: Vehicle) => T, opts: { hz?: number; eq?: (a: T, b: T) => boolean; vehicle?: Vehicle | null } = {}): T | undefined {
  const [, force] = useReducer((x: number) => x + 1, 0)
  const selRef = useRef(sel)
  selRef.current = sel
  const eq = opts.eq ?? shallowEqual
  const valRef = useRef<T | undefined>(undefined)
  const pick = () => {
    const v = opts.vehicle === undefined ? gcs.active : opts.vehicle
    return v ? selRef.current(v.state, v) : undefined
  }
  valRef.current = pick()
  useEffect(() => {
    ensureLoop()
    const s: Sub = {
      hz: opts.hz ?? 0, last: 0,
      fn: () => {
        const next = pick()
        if (!eq(valRef.current as T, next as T)) { valRef.current = next; force() }
      },
    }
    subs.add(s)
    return () => { subs.delete(s) }
  }, [opts.hz, opts.vehicle])
  return valRef.current
}

/** The active vehicle object (re-renders when the active vehicle changes). */
export function useActiveVehicle(): Vehicle | null {
  useApp((s) => s.activeId)
  return gcs.active
}

/** Subscribe imperatively (for canvas/three renderers that draw every frame). */
export function onVehicleFrame(fn: () => void) {
  ensureLoop()
  const s: Sub = { fn, hz: 0, last: 0 }
  subs.add(s)
  return () => { subs.delete(s) }
}
