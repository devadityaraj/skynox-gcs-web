// Shared state for the Radio tab: channel mapping / calibration from the vehicle's parameters, one live channel, and
// the calibration wizard's capture (read by the channel bars for their min/max markers).
import { create } from 'zustand'
import { useActiveVehicle, useV } from '../../hooks/useVehicle'
import { useParamsRev } from '../paramUi'
import { chanCal, rcMap, type Capture } from './rcLogic'

/** Mapping and calibration of the active vehicle; re-renders only when parameters change. */
export function useRcConfig() {
  const v = useActiveVehicle()!
  useParamsRev()
  const px4 = v.isPx4
  const get = (n: string) => v.params.get(n)
  return { px4, get, has: (n: string) => v.params.has(n), map: rcMap(get, px4), cal: (ch: number) => chanCal(get, ch, px4) }
}

/** Live PWM of one channel (1-based), throttled to ~30 fps so only the component showing it re-renders. */
export const useChannel = (ch: number) => useV((s) => (ch > 0 ? s.rc.channels[ch - 1] : undefined), { hz: 30 })
/** Something derived from one channel (a switch position, "has data"): re-renders only when that result changes, not on
 *  every PWM sample. */
export const useChannelAs = <T,>(ch: number, f: (pwm: number | undefined) => T) => useV((s) => f(ch > 0 ? s.rc.channels[ch - 1] : undefined), { hz: 30 })

/** Calibration wizard: step 0 = idle, 1 centre, 2 extremes, 3 switches, 4 save. */
export const useRcCal = create<{ step: number; cap: Capture | null }>(() => ({ step: 0, cap: null }))
