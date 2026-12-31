// Live "battery to get home" monitor for the active vehicle. Warns by voice and toast when the
// margin gets tight and offers a one-click Return-to-Launch when it runs out. It never commands
// RTL by itself — the autopilot's own battery failsafe stays in charge of automatic action.
import { create } from 'zustand'
import { gcs, useApp } from '../state/app'
import { say } from './startup'
import { estimateReserve, type ReserveResult } from '../../core/health/reserve'

export const useReserve = create<{ r: ReserveResult | null; avgA: number }>(() => ({ r: null, avgA: 0 }))

const hav = (lat1: number, lon1: number, lat2: number, lon2: number) => {
  const R = 6371000, d = Math.PI / 180, a = Math.sin(((lat2 - lat1) * d) / 2) ** 2 + Math.cos(lat1 * d) * Math.cos(lat2 * d) * Math.sin(((lon2 - lon1) * d) / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(a))
}

let started = false
export function startBatteryReserve() {
  if (started) return
  started = true
  let avgA = 0, lastState: ReserveResult['state'] = 'unknown', lastSysid = -1
  setInterval(() => {
    const v = gcs.active
    if (!v) { useReserve.setState({ r: null }); return }
    if (v.sysid !== lastSysid) { avgA = 0; lastState = 'unknown'; lastSysid = v.sysid }
    const s = v.state, b = s.battery[0]
    const flying = s.armed && s.flightStart !== null
    if (!b || !s.home || !s.pos.valid || !flying) { useReserve.setState({ r: null, avgA }); lastState = 'unknown'; return }
    // exponential average of the current while flying (~30 s time constant)
    if (b.current > 0) avgA = avgA === 0 ? b.current : avgA + (b.current - avgA) / 30
    const p = v.params
    const r = estimateReserve({
      distHome: hav(s.pos.lat, s.pos.lon, s.home.lat, s.home.lon), relAlt: Math.max(0, s.pos.relAlt), rtlAlt: p.getAlias('rtlAlt'),
      cruise: p.getAlias('wpSpeed') ?? 5, climb: p.getAlias('wpSpeedUp') ?? 2.5, descent: Math.max(p.getAlias('landSpeed') ?? 0.5, (p.getAlias('wpSpeedDn') ?? 1.5) * 0.7),
      avgCurrent: avgA, capacityMah: p.getAlias('battCapacity') ?? 0, remainingPct: b.remaining, consumedMah: b.consumed,
    })
    useReserve.setState({ r, avgA })
    if (r.state !== lastState) {
      if (r.state === 'warn') { say('reserve-warn', 'Battery margin to return home is getting low', 'high'); useApp.getState().toast('warn', 'Return home soon', `About ${Math.round(r.needMah)} mAh is needed to fly home and land; the margin is only ${Math.round(r.marginMah)} mAh.`, 9000) }
      if (r.state === 'crit') { say('reserve-crit', 'Battery is at the minimum needed to return home. Return now.', 'critical'); useApp.getState().toast('crit', 'Battery needed to return home', `Only enough charge left to fly home with the reserve (${Math.round(r.remainMah)} mAh left, ${Math.round(r.needMah)} mAh needed).`, 20000, { label: 'Return home now', cmd: 'vehicle.rtl' }) }
      lastState = r.state
    }
  }, 1000)
}
