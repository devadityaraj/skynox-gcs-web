import { useEffect } from 'react'

/** Eases values toward read() at 30 fps (an ease-out: 35 % of the remaining gap per frame, settled in ~150 ms) and
 *  hands them to apply(), which writes straight to the DOM. No React state, so no re-render per frame, and apply()
 *  is skipped while nothing moves. Used by the RC transmitter and the link-health bars. */
export function useEased(read: () => number[], apply: (v: number[]) => void, deps: unknown[]) {
  useEffect(() => {
    let raf = 0, last = 0, cur: number[] | null = null, shown: number[] | null = null
    const frame = (t: number) => {
      raf = requestAnimationFrame(frame)
      // document.hidden stays false in this app's window (backgroundThrottling: false keeps the page "visible", even
      // minimised); kept so a hidden page never does DOM work if that setting changes
      if (document.hidden || t - last < 1000 / 30) return
      last = t
      const want = read()
      cur = cur ? cur.map((c, i) => (Math.abs(want[i] - c) < 1e-3 ? want[i] : c + (want[i] - c) * 0.35)) : want
      // touch the DOM only when something moved (a still value costs nothing per frame)
      if (shown && cur.every((c, i) => Math.abs(c - shown![i]) < 1e-4)) return
      shown = cur
      apply(cur)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, deps)
}
