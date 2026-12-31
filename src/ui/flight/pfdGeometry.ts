// Pure geometry for the PFD (PFD.tsx draws it on canvas). Angles in degrees; screen y grows downwards.

/** Pitch ladder rungs within ±range of the current pitch, every 5°, skipping 0 (the horizon line). y is the offset from
 *  the horizon line along the rotated vertical: a positive pitch rung sits above the horizon (negative y). */
export function pitchLadder(pitchDeg: number, ppd: number, range = 30): { deg: number; y: number; major: boolean }[] {
  const out: { deg: number; y: number; major: boolean }[] = []
  for (let p = -90; p <= 90; p += 5) {
    if (p === 0 || Math.abs(p - pitchDeg) > range) continue
    out.push({ deg: p, y: -p * ppd, major: p % 10 === 0 })
  }
  return out
}

/** Aircraft symbol half-span and the ladder geometry that keeps rung numbers clear of it: major rungs ±MAJOR, minor ±MINOR,
 *  numbers centred at ±LABEL_X from the centre line. */
export const WING = 48, MAJOR = 40, MINOR = 20, LABEL_X = 58
/** A two-digit rung number (700 13px mono plus its 2 px halo) fits in a box of ±LABEL_W × ±LABEL_H around its centre. */
export const LABEL_W = 10, LABEL_H = 8

/** Draw a rung number centred at (x, y) (pixels from the PFD centre in the ladder frame, which is rotated by the roll)
 *  only when its whole box sits inside the roll-arc clip (radius R - 8) and does not touch the fixed aircraft wings
 *  (plus their 5 px stroke and halo) at this roll. A PFD near its minimum size shows rungs without numbers rather than
 *  numbers cut in half. */
export function labelFits(x: number, y: number, R: number, roll = 0) {
  if (Math.hypot(Math.abs(x) + LABEL_W, Math.abs(y) + LABEL_H) > R - 8) return false
  // a screen point (t, 0) on a wing sits at (t cos roll, t sin roll) in the ladder frame; sample both wings every 2 px
  const c = Math.cos(roll), s = Math.sin(roll), mx = LABEL_W + 5, my = LABEL_H + 5
  for (let t = 20; t <= WING; t += 2) for (const k of [t, -t]) if (Math.abs(k * c - x) <= mx && Math.abs(k * s - y) <= my) return false
  return true
}

/** Roll scale ticks: 10, 20, 30, 45, 60 each side and the 0 index. major = 30 / 60 (long ticks) and the 0 index. */
export const ROLL_TICKS = [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60].map((deg) => ({ deg, major: deg % 30 === 0 }))

/** Canvas angle (radians, 0 = +x, clockwise positive as on screen) of a roll tick at `deg` on an arc centred at the top. */
export const rollTickAngle = (deg: number) => (-90 + deg) * (Math.PI / 180)

const CARDINAL: Record<number, string> = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }

/** Heading tape ticks every 5° within ±half of the heading (wrapping through north). x is the screen offset from the
 *  centre (pixels per degree ppd); label every 30° (cardinals as N/E/S/W, others as tens: 3, 6, 12…). */
export function headingTicks(hdg: number, ppd: number, half = 60): { deg: number; x: number; major: boolean; label?: string; cardinal: boolean }[] {
  const out: { deg: number; x: number; major: boolean; label?: string; cardinal: boolean }[] = []
  const start = Math.ceil((hdg - half) / 5) * 5
  for (let d = start; d <= hdg + half; d += 5) {
    const dd = ((d % 360) + 360) % 360
    const cardinal = dd in CARDINAL
    out.push({ deg: dd, x: (d - hdg) * ppd, major: dd % 10 === 0, label: dd % 30 === 0 ? (CARDINAL[dd] ?? String(dd / 10)) : undefined, cardinal })
  }
  return out
}

/** 0…359 heading readout ("005°"). */
export const headingText = (hdg: number) => `${String(Math.round(((hdg % 360) + 360) % 360) % 360).padStart(3, '0')}°`
