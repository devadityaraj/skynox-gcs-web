// The decision behind the shared vehicle ticker (useVehicle.ts), pure for tests/ui-ticker.test.ts.

export type TickSub = { fn: () => void; hz: number; last: number; dirty?: boolean }

/** One animation frame. `changed` = the vehicle's state revision or the active vehicle changed since the last frame;
 *  `switched` = the active vehicle itself changed (another vehicle, or none). Every change marks all subscribers dirty;
 *  a dirty subscriber is called once its `hz` interval has passed, so a skipped one still gets the last update later
 *  (never left showing stale data when the stream stops). A vehicle switch or disappearance calls every subscriber
 *  at once, whatever its `hz`. */
export function tickSubscribers(subs: Iterable<TickSub>, t: number, changed: boolean, switched: boolean) {
  for (const s of subs) {
    if (changed) s.dirty = true
    if (!s.dirty) continue
    if (!switched && s.hz && t - s.last < 1000 / s.hz) continue
    s.dirty = false
    s.last = t
    s.fn()
  }
}
