// "Battery to get home": how much charge the vehicle needs to fly back to home and land,
// from the live distance/altitude, the configured return/land speeds and the measured current draw.
export interface ReserveInput {
  distHome: number      // m, horizontal
  relAlt: number        // m above home
  rtlAlt?: number       // m, altitude the RTL climbs to (0/undefined = stay at current)
  cruise: number        // m/s horizontal return speed
  climb: number         // m/s
  descent: number       // m/s average descent/landing speed
  avgCurrent: number    // A, averaged while flying
  capacityMah: number   // battery capacity (0 = unknown)
  remainingPct: number  // % (-1 unknown)
  consumedMah: number   // mAh used so far (-1 unknown)
  reservePct?: number   // % of capacity to keep after landing (default 15)
}
export interface ReserveResult {
  timeHome: number      // s
  needMah: number
  remainMah: number     // usable now
  marginMah: number     // remaining − needed − reserve
  marginPct: number     // margin as % of capacity
  state: 'ok' | 'warn' | 'crit' | 'unknown'
}

export function estimateReserve(i: ReserveInput): ReserveResult {
  const cruise = Math.max(1, i.cruise), descent = Math.max(0.3, i.descent), climb = Math.max(0.5, i.climb)
  const climbM = i.rtlAlt && i.rtlAlt > i.relAlt ? i.rtlAlt - i.relAlt : 0
  const atAlt = Math.max(i.relAlt, i.rtlAlt ?? 0)
  // 10 s of slack for turning, braking and the final touchdown
  const timeHome = climbM / climb + i.distHome / cruise + Math.max(0, atAlt) / descent + 10
  const needMah = (Math.max(0, i.avgCurrent) * timeHome) / 3.6 // A·s → mAh
  let remainMah = -1
  if (i.capacityMah > 0 && i.remainingPct >= 0) remainMah = (i.capacityMah * i.remainingPct) / 100
  else if (i.capacityMah > 0 && i.consumedMah >= 0) remainMah = i.capacityMah - i.consumedMah
  if (remainMah < 0 || i.avgCurrent <= 0.3) return { timeHome, needMah, remainMah, marginMah: NaN, marginPct: NaN, state: 'unknown' }
  const reserve = (i.capacityMah * (i.reservePct ?? 15)) / 100
  const marginMah = remainMah - needMah - reserve
  const marginPct = (100 * marginMah) / i.capacityMah
  return { timeHome, needMah, remainMah, marginMah, marginPct, state: marginMah <= 0 ? 'crit' : marginPct < 10 ? 'warn' : 'ok' }
}
