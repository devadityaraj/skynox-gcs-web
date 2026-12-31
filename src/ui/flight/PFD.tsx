import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Pin, PinOff, Box, Circle, Square } from 'lucide-react'
import { gcs } from '../state/app'
import { useSettings } from '../state/settings'
import { engine, Spring, PRESETS, animConfig } from '../anim/engine'
import { conv } from '../../core/units'
import { themeTokens } from '../theme/themes'
import { LABEL_X, MAJOR, MINOR, ROLL_TICKS, WING, headingText, headingTicks, labelFits, pitchLadder, rollTickAngle } from './pfdGeometry'
import { useV } from '../hooks/useVehicle'
import { cls } from '../components/ui'

const VehicleModel3D = lazy(() => import('../three/VehicleModel'))
const D2R = Math.PI / 180

/** Primary flight display drawn on canvas at 60 fps with spring smoothing between telemetry packets. */
export function drawPfd(ctx: CanvasRenderingContext2D, w: number, h: number, s: { roll: number; pitch: number; hdg: number; spd: number; alt: number; vs: number; mode: string; armed: boolean; windDir: number; windSpd: number; navBearing: number; altTarget: number; spdLabel: string; altLabel: string; vsLabel: string; spdUnit: string; altUnit: string; connected: boolean }) {
  // the active theme's token table (no getComputedStyle() per frame); follows a Light / Night switch on the next frame
  const T = themeTokens()
  const sky = T['hud-sky'], ground = T['hud-ground'], line = T['hud-line'], accent = T.accent, panel = T.panel, text = T.text, dim = T['text-dim']
  const font = T.font, mono = T.mono
  // tapes and boxes sit on --panel at 90%
  const box = (x: number, y: number, bw: number, bh: number, a = 0.9) => { ctx.globalAlpha = a; ctx.fillStyle = panel; ctx.fillRect(x, y, bw, bh); ctx.globalAlpha = 1 }
  const cx = w / 2, cy = h / 2 + 8
  const ppd = h / 70 // pixels per degree of pitch
  ctx.clearRect(0, 0, w, h)
  // every HUD line and number gets a dark halo (a wider dark stroke underneath), so it reads over sky and ground alike
  const halo = T['hud-halo']
  const haloStroke = (path: () => void, lw: number, color = line) => {
    ctx.beginPath(); path()
    ctx.strokeStyle = halo; ctx.lineWidth = lw + 3; ctx.stroke()
    ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.stroke()
  }
  const haloText = (t: string, x: number, y: number, color = line) => { ctx.lineJoin = 'round'; ctx.strokeStyle = halo; ctx.lineWidth = 4; ctx.strokeText(t, x, y); ctx.fillStyle = color; ctx.fillText(t, x, y) }
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'
  // horizon: deep sky over deep ground, split by a strong light line with a dark outline
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate(-s.roll)
  const off = (s.pitch / D2R) * ppd
  ctx.fillStyle = sky
  ctx.fillRect(-w * 1.5, -h * 3 + off, w * 3, h * 3)
  ctx.fillStyle = ground
  ctx.fillRect(-w * 1.5, off, w * 3, h * 3)
  haloStroke(() => { ctx.moveTo(-w * 1.5, off); ctx.lineTo(w * 1.5, off) }, 3)
  // pitch ladder (pfdGeometry.pitchLadder): solid rungs above the horizon, dashed below, numbers both sides; clipped
  // inside the roll arc so the two scales never overlap. Rungs are shorter than the aircraft wings and a number is
  // drawn only where it is whole inside the clip and clear of the wings (pfdGeometry.labelFits)
  const R = h * 0.38
  ctx.beginPath(); ctx.arc(0, 0, R - 8, 0, Math.PI * 2); ctx.clip()
  ctx.font = `700 13px ${mono}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  for (const r of pitchLadder(s.pitch / D2R, ppd)) {
    const y = off + r.y, L = r.major ? MAJOR : MINOR
    ctx.setLineDash(r.deg < 0 ? [9, 6] : [])
    haloStroke(() => { ctx.moveTo(-L, y); ctx.lineTo(L, y) }, r.major ? 2.5 : 2)
    ctx.setLineDash([])
    if (r.major) for (const x of [-LABEL_X, LABEL_X]) if (labelFits(x, y, R, s.roll)) haloText(String(Math.abs(r.deg)), x, y)
  }
  ctx.restore()
  // roll scale: arc with 10/20/30/45/60 ticks (30/60 long) and a pointer that turns with the vehicle
  ctx.save(); ctx.translate(cx, cy)
  haloStroke(() => ctx.arc(0, 0, R, rollTickAngle(-60), rollTickAngle(60)), 2)
  for (const t of ROLL_TICKS) {
    const a = rollTickAngle(t.deg), r2 = R + (t.major ? 14 : 8)
    haloStroke(() => { ctx.moveTo(Math.cos(a) * R, Math.sin(a) * R); ctx.lineTo(Math.cos(a) * r2, Math.sin(a) * r2) }, t.major ? 3 : 2)
  }
  ctx.rotate(-s.roll)
  ctx.beginPath(); ctx.moveTo(0, -R + 2); ctx.lineTo(-10, -R + 19); ctx.lineTo(10, -R + 19); ctx.closePath()
  ctx.fillStyle = T.warn; ctx.fill(); ctx.strokeStyle = halo; ctx.lineWidth = 2; ctx.stroke()
  ctx.restore()
  // aircraft symbol: fixed, larger, warn-coloured with a dark outline
  ctx.save(); ctx.translate(cx, cy)
  haloStroke(() => { ctx.moveTo(-WING, 0); ctx.lineTo(-20, 0); ctx.lineTo(-10, 10); ctx.moveTo(WING, 0); ctx.lineTo(20, 0); ctx.lineTo(10, 10) }, 5, T.warn)
  ctx.beginPath(); ctx.arc(0, 0, 4.5, 0, Math.PI * 2); ctx.fillStyle = T.warn; ctx.fill(); ctx.strokeStyle = halo; ctx.lineWidth = 2; ctx.stroke()
  ctx.restore()
  // heading tape (pfdGeometry.headingTicks): taller, cardinals N/E/S/W larger and in the accent colour
  const HT = 30
  ctx.save()
  box(0, 0, w, HT)
  ctx.beginPath(); ctx.rect(60, 0, w - 120, HT); ctx.clip()
  ctx.strokeStyle = text; ctx.lineWidth = 1.5; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  const ppdH = 3.2
  for (const t of headingTicks(s.hdg, ppdH)) {
    const x = cx + t.x
    ctx.beginPath(); ctx.moveTo(x, HT); ctx.lineTo(x, t.major ? HT - 9 : HT - 5); ctx.stroke()
    if (t.label) { ctx.font = t.cardinal ? `800 15px ${font}` : `600 12px ${font}`; ctx.fillStyle = t.cardinal ? accent : text; ctx.fillText(t.label, x, 11) }
  }
  // nav bearing bug
  const nb = ((s.navBearing - s.hdg + 540) % 360) - 180
  if (Math.abs(nb) < 60 && s.navBearing) { ctx.fillStyle = accent; const x = cx + nb * ppdH; ctx.fillRect(x - 5, HT - 6, 10, 6) }
  ctx.restore()
  ctx.font = `700 14px ${mono}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  box(cx - 31, HT - 2, 62, 22, 1); ctx.strokeStyle = accent; ctx.lineWidth = 1.5; ctx.strokeRect(cx - 31, HT - 2, 62, 22)
  ctx.fillStyle = text; ctx.fillText(headingText(s.hdg), cx, HT + 9)
  ctx.textBaseline = 'alphabetic'; ctx.lineCap = 'butt'
  // tapes
  const tape = (x: number, val: number, step: number, label: string, unit: string, right: boolean) => {
    const tw = 54, th = h - 70, ty = 44
    ctx.save()
    box(x, ty, tw, th)
    ctx.beginPath(); ctx.rect(x, ty, tw, th); ctx.clip()
    ctx.strokeStyle = text; ctx.fillStyle = text; ctx.font = `600 10px ${mono}`; ctx.textAlign = right ? 'left' : 'right'
    const ppu = 34 / step
    const mid = ty + th / 2
    const start = Math.floor((val - (th / 2) / ppu) / step) * step
    for (let v = start; v <= val + (th / 2) / ppu; v += step) {
      const y = mid - (v - val) * ppu
      ctx.beginPath(); ctx.moveTo(right ? x : x + tw, y); ctx.lineTo(right ? x + 8 : x + tw - 8, y); ctx.stroke()
      ctx.fillText(String(Math.round(v)), right ? x + 12 : x + tw - 12, y + 3)
    }
    ctx.restore()
    ctx.fillStyle = panel; ctx.strokeStyle = accent; ctx.lineWidth = 1.5
    const by = ty + th / 2 - 12
    ctx.beginPath(); ctx.rect(x - 2, by, tw + 4, 24); ctx.fill(); ctx.stroke()
    ctx.fillStyle = text; ctx.font = `600 13px ${mono}`; ctx.textAlign = 'center'
    ctx.fillText(Number.isFinite(val) ? (Math.abs(val) < 100 ? val.toFixed(1) : val.toFixed(0)) : '—', x + tw / 2, by + 16)
    ctx.font = `600 9px ${font}`; ctx.fillStyle = text
    ctx.fillText(`${label} ${unit}`, x + tw / 2, ty + th + 10)
  }
  tape(6, s.spd, 5, s.spdLabel, s.spdUnit, false)
  tape(w - 60 - 14, s.alt, 10, s.altLabel, s.altUnit, true)
  // VSI
  const vx = w - 12, vy = cy, vh = h * 0.32
  box(vx, vy - vh, 8, vh * 2)
  const vsc = Math.max(-1, Math.min(1, s.vs / 5))
  ctx.fillStyle = s.vs >= 0 ? T.ok : T.warn
  ctx.fillRect(vx + 1, vsc >= 0 ? vy - vsc * vh : vy, 6, Math.abs(vsc * vh))
  ctx.fillStyle = text; ctx.font = `600 10px ${mono}`; ctx.textAlign = 'right'
  // on its own line under the ALT label (they used to touch), in the bottom-right corner the 3D model no longer covers
  ctx.fillText(`${s.vs >= 0 ? '+' : ''}${s.vs.toFixed(1)} ${s.vsLabel}`, w - 16, h - 3)
  // altitude target marker
  if (Number.isFinite(s.altTarget) && s.altTarget) {
    const ppu = 34 / 10, mid = 44 + (h - 70) / 2
    const y = mid - (s.altTarget - s.alt) * ppu
    if (y > 44 && y < h - 26) { ctx.fillStyle = accent; ctx.fillRect(w - 74, y - 3, 6, 6) }
  }
  // wind
  if (s.windSpd > 0.3) {
    ctx.save(); ctx.translate(86, h - 30)
    ctx.rotate(((s.windDir + 180 - s.hdg) % 360) * D2R)
    ctx.strokeStyle = dim; ctx.lineWidth = 2
    ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(0, 10); ctx.moveTo(-5, 4); ctx.lineTo(0, 10); ctx.lineTo(5, 4); ctx.stroke()
    ctx.restore()
    ctx.fillStyle = dim; ctx.font = `600 10px ${mono}`; ctx.textAlign = 'left'
    ctx.fillText(`${s.windSpd.toFixed(1)}`, 98, h - 26)
  }
  // mode banner
  ctx.font = `600 12px ${font}`; ctx.textAlign = 'center'
  const label = `${s.mode}${s.armed ? ' · ARMED' : ''}`
  const tw = ctx.measureText(label).width + 18
  if (s.armed) { ctx.fillStyle = T.crit; ctx.fillRect(cx - tw / 2, h - 22, tw, 18) } else box(cx - tw / 2, h - 22, tw, 18)
  ctx.fillStyle = s.armed ? T['text-inverse'] : text; ctx.fillText(label, cx, h - 9)
  // no link: dim everything, then the label on a solid panel box with a crit border (crit-text is AA on --panel)
  if (!s.connected) {
    box(0, 0, w, h, 0.6); box(cx - 75, cy - 14, 150, 28, 1)
    ctx.strokeStyle = T.crit; ctx.lineWidth = 1.5; ctx.strokeRect(cx - 75, cy - 14, 150, 28)
    ctx.fillStyle = T['crit-text']; ctx.font = `600 16px ${font}`; ctx.textBaseline = 'middle'; ctx.fillText('NO TELEMETRY', cx, cy)
  }
}

export type PfdShape = 'square' | 'circle'

/** Circular aviation attitude indicator with an outer rotating compass bezel and full numeric readouts. */
export function drawPfdCircle(ctx: CanvasRenderingContext2D, w: number, h: number, s: { roll: number; pitch: number; hdg: number; spd: number; alt: number; vs: number; mode: string; armed: boolean; vsLabel: string; spdLabel: string; altLabel: string; spdUnit: string; altUnit: string; connected: boolean }) {
  const T = themeTokens()
  const sky = T['hud-sky'], ground = T['hud-ground'], line = T['hud-line'], accent = T.accent, panel = T.panel, text = T.text, halo = T['hud-halo']
  const font = T.font, mono = T.mono
  const cx = w / 2, cy = h / 2, R = Math.min(w, h) / 2 - 2
  const k = Math.max(0.8, Math.min(1.45, R / 125)) // scale typography & padding smoothly with diameter
  const ringW = 19 * k // outer rotating compass ring width
  const rInner = R - ringW // inner artificial horizon radius
  const ppd = (rInner * 2) / 70

  const haloStroke = (path: () => void, lw: number, color = line) => {
    ctx.beginPath(); path()
    ctx.strokeStyle = halo; ctx.lineWidth = lw + 2.5; ctx.stroke()
    ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.stroke()
  }
  const haloText = (t: string, x: number, y: number, color = line) => {
    ctx.lineJoin = 'round'; ctx.strokeStyle = halo; ctx.lineWidth = 3.2; ctx.strokeText(t, x, y); ctx.fillStyle = color; ctx.fillText(t, x, y)
  }

  ctx.clearRect(0, 0, w, h)
  ctx.save()
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip()

  // Outer compass ring backdrop (subtle smoked glass band that blends cleanly in both themes)
  ctx.fillStyle = 'rgba(10, 14, 24, 0.82)'
  ctx.fillRect(0, 0, w, h)

  // Rotating 360° compass rose along the outer bezel
  ctx.save()
  ctx.translate(cx, cy)
  const rTickOut = R - 2 * k
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  for (let deg = 0; deg < 360; deg += 5) {
    const a = ((deg - s.hdg) - 90) * D2R
    const isCard = deg % 90 === 0
    const isMaj = deg % 30 === 0
    const isMid = deg % 10 === 0
    const len = isCard ? 7 * k : isMaj ? 6 * k : isMid ? 4.2 * k : 2.6 * k
    ctx.beginPath()
    ctx.moveTo(Math.cos(a) * rTickOut, Math.sin(a) * rTickOut)
    ctx.lineTo(Math.cos(a) * (rTickOut - len), Math.sin(a) * (rTickOut - len))
    ctx.strokeStyle = deg === 0 ? '#f87171' : isMaj ? 'rgba(255,255,255,0.92)' : 'rgba(255,255,255,0.42)'
    ctx.lineWidth = isCard ? 2 : isMaj ? 1.4 : 1
    ctx.stroke()
    if (isMaj) {
      const rLab = R - ringW * 0.62
      const lx = Math.cos(a) * rLab, ly = Math.sin(a) * rLab
      const lbl = deg === 0 ? 'N' : deg === 90 ? 'E' : deg === 180 ? 'S' : deg === 270 ? 'W' : String(deg / 10)
      ctx.save()
      ctx.translate(lx, ly)
      ctx.rotate(a + Math.PI / 2)
      ctx.font = isCard ? `800 ${Math.round(9.5 * k)}px ${font}` : `600 ${Math.round(7.5 * k)}px ${mono}`
      ctx.fillStyle = deg === 0 ? '#f87171' : isCard ? '#93c5fd' : 'rgba(255,255,255,0.86)'
      ctx.fillText(lbl, 0, 0)
      ctx.restore()
    }
  }
  ctx.restore()

  // Fixed top lubber pointer triangle on the compass ring
  ctx.beginPath()
  ctx.moveTo(cx, cy - rInner + 1)
  ctx.lineTo(cx - 5 * k, cy - rInner - 6 * k)
  ctx.lineTo(cx + 5 * k, cy - rInner - 6 * k)
  ctx.closePath()
  ctx.fillStyle = T.warn
  ctx.fill()

  // Clip inner artificial horizon cleanly inside the compass bezel
  ctx.save()
  ctx.beginPath(); ctx.arc(cx, cy, rInner, 0, Math.PI * 2); ctx.clip()

  // Rotating sky/ground horizon + pitch ladder with numbers
  ctx.save()
  ctx.translate(cx, cy); ctx.rotate(-s.roll)
  const off = (s.pitch / D2R) * ppd
  ctx.fillStyle = sky; ctx.fillRect(-rInner * 2.5, -rInner * 4 + off, rInner * 5, rInner * 4)
  ctx.fillStyle = ground; ctx.fillRect(-rInner * 2.5, off, rInner * 5, rInner * 4)
  haloStroke(() => { ctx.moveTo(-rInner * 2, off); ctx.lineTo(rInner * 2, off) }, 2.4)
  ctx.save()
  ctx.beginPath(); ctx.arc(0, 0, rInner * 0.68, 0, Math.PI * 2); ctx.clip()
  ctx.lineCap = 'round'
  ctx.font = `700 ${Math.round(9.5 * k)}px ${mono}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  for (const r of pitchLadder(s.pitch / D2R, ppd)) {
    const y = off + r.y
    if (Math.abs(y) > rInner * 0.65) continue
    const L = r.major ? rInner * 0.24 : rInner * 0.13
    ctx.setLineDash(r.deg < 0 ? [6, 5] : [])
    haloStroke(() => { ctx.moveTo(-L, y); ctx.lineTo(L, y) }, r.major ? 2 : 1.4)
    ctx.setLineDash([])
    if (r.major) {
      const lx = L + 11 * k
      haloText(String(Math.abs(r.deg)), -lx, y)
      haloText(String(Math.abs(r.deg)), lx, y)
    }
  }
  ctx.restore()
  ctx.restore()

  // Roll arc ticks inside the compass bezel
  const rArc = rInner - 11 * k
  ctx.save(); ctx.translate(cx, cy)
  haloStroke(() => ctx.arc(0, 0, rArc, rollTickAngle(-60), rollTickAngle(60)), 1.4)
  for (const t of ROLL_TICKS) {
    const a = rollTickAngle(t.deg), r2 = rArc + (t.major ? 6.5 * k : 3.8 * k)
    haloStroke(() => { ctx.moveTo(Math.cos(a) * rArc, Math.sin(a) * rArc); ctx.lineTo(Math.cos(a) * r2, Math.sin(a) * r2) }, t.major ? 2 : 1.3)
  }
  ctx.rotate(-s.roll)
  ctx.beginPath(); ctx.moveTo(0, -rArc + 1.5); ctx.lineTo(-5.5 * k, -rArc + 10.5 * k); ctx.lineTo(5.5 * k, -rArc + 10.5 * k); ctx.closePath()
  ctx.fillStyle = T.warn; ctx.fill(); ctx.strokeStyle = halo; ctx.lineWidth = 1.4; ctx.stroke()
  ctx.restore()

  // Fixed aircraft wings symbol
  ctx.save(); ctx.translate(cx, cy)
  const wing = rInner * 0.34
  haloStroke(() => { ctx.moveTo(-wing, 0); ctx.lineTo(-11 * k, 0); ctx.lineTo(-5.5 * k, 5.5 * k); ctx.moveTo(wing, 0); ctx.lineTo(11 * k, 0); ctx.lineTo(5.5 * k, 5.5 * k) }, 3.5, T.warn)
  ctx.beginPath(); ctx.arc(0, 0, 3 * k, 0, Math.PI * 2); ctx.fillStyle = T.warn; ctx.fill(); ctx.strokeStyle = halo; ctx.lineWidth = 1.4; ctx.stroke()
  ctx.restore()

  // Helper for rounded glass pills
  const pill = (x: number, y: number, pw: number, ph: number, fill = panel, border = accent, alpha = 0.88) => {
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.fillStyle = fill
    ctx.beginPath(); ctx.roundRect(x - pw / 2, y - ph / 2, pw, ph, ph / 2); ctx.fill()
    ctx.globalAlpha = 1
    ctx.strokeStyle = border; ctx.lineWidth = 1.2; ctx.stroke()
    ctx.restore()
  }

  // Heading numeric readout tucked neatly below the top lubber triangle
  pill(cx, cy - rInner + 33 * k, 48 * k, 17 * k, panel, accent, 0.94)
  ctx.fillStyle = text; ctx.font = `700 ${Math.round(9.8 * k)}px ${mono}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  ctx.fillText(headingText(s.hdg), cx, cy - rInner + 33 * k)

  // Compact speed & altitude numeric tapes with live readout pills
  const drawMiniTape = (tx: number, val: number, step: number, label: string, unit: string, right: boolean) => {
    const tw = 38 * k, th = rInner * 0.84, mid = cy
    ctx.save()
    ctx.globalAlpha = 0.7; ctx.fillStyle = panel
    ctx.beginPath(); ctx.roundRect(tx - tw / 2, mid - th / 2, tw, th, 9 * k); ctx.fill()
    ctx.globalAlpha = 1
    ctx.beginPath(); ctx.roundRect(tx - tw / 2, mid - th / 2, tw, th, 9 * k); ctx.clip()
    const ppu = (20 * k) / step
    const start = Math.floor((val - (th / 2) / ppu) / step) * step
    ctx.fillStyle = text; ctx.strokeStyle = text; ctx.lineWidth = 1
    ctx.font = `600 ${Math.round(7.8 * k)}px ${mono}`; ctx.textAlign = right ? 'left' : 'right'; ctx.textBaseline = 'middle'
    for (let v = start; v <= val + (th / 2) / ppu; v += step) {
      const y = mid - (v - val) * ppu
      if (Math.abs(y - mid) < 10 * k) continue
      const ex = right ? tx - tw / 2 : tx + tw / 2
      ctx.beginPath(); ctx.moveTo(ex, y); ctx.lineTo(right ? ex + 4 * k : ex - 4 * k, y); ctx.stroke()
      ctx.fillText(String(Math.round(v)), right ? ex + 6 * k : ex - 6 * k, y)
    }
    ctx.restore()
    pill(tx, mid, tw + 4 * k, 19 * k, panel, accent, 0.96)
    ctx.fillStyle = text; ctx.font = `700 ${Math.round(9.5 * k)}px ${mono}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    ctx.fillText(Number.isFinite(val) ? (Math.abs(val) < 100 ? val.toFixed(1) : val.toFixed(0)) : '—', tx, mid)
    ctx.font = `700 ${Math.round(7 * k)}px ${font}`
    haloText(`${label} ${unit}`, tx, mid + th / 2 + 8.5 * k)
  }

  drawMiniTape(cx - rInner + 28 * k, s.spd, 5, s.spdLabel, s.spdUnit, false)
  drawMiniTape(cx + rInner - 28 * k, s.alt, 10, s.altLabel, s.altUnit, true)

  // VSI number tucked cleanly under altitude label
  ctx.font = `700 ${Math.round(8 * k)}px ${mono}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  haloText(`${s.vs >= 0 ? '+' : ''}${s.vs.toFixed(1)} ${s.vsLabel}`, cx + rInner - 35 * k, cy + rInner * 0.42 + 19 * k, s.vs >= 0 ? '#86efac' : '#fde68a')

  // Bottom mode pill
  const label = `${s.mode}${s.armed ? ' · ARMED' : ''}`
  ctx.font = `600 ${Math.round(9 * k)}px ${font}`
  const tw = Math.min(rInner * 1.32, ctx.measureText(label).width + 16 * k)
  pill(cx, cy + rInner - 20 * k, tw, 17 * k, s.armed ? T.crit : panel, s.armed ? T.crit : 'rgba(255,255,255,0.4)', 0.92)
  ctx.fillStyle = s.armed ? T['text-inverse'] : text; ctx.fillText(label, cx, cy + rInner - 20 * k)

  // No telemetry overlay (light dim so compass & numbers remain crisp)
  if (!s.connected) {
    ctx.globalAlpha = 0.28; ctx.fillStyle = panel; ctx.fillRect(0, 0, w, h); ctx.globalAlpha = 1
    pill(cx, cy, 110 * k, 22 * k, panel, T.crit, 0.98)
    ctx.fillStyle = T['crit-text']; ctx.font = `700 ${Math.round(9.8 * k)}px ${font}`; ctx.fillText('NO TELEMETRY', cx, cy)
  }

  ctx.restore() // end inner horizon clip

  // Hairline specular divider separating compass bezel and artificial horizon
  ctx.beginPath(); ctx.arc(cx, cy, rInner, 0, Math.PI * 2)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.34)'; ctx.lineWidth = 1.2; ctx.stroke()

  // Outer circular glass rim highlight
  const g = ctx.createLinearGradient(0, 0, 0, h)
  g.addColorStop(0, 'rgba(255,255,255,0.52)')
  g.addColorStop(0.5, 'rgba(255,255,255,0.10)')
  g.addColorStop(1, 'rgba(255,255,255,0.28)')
  ctx.beginPath(); ctx.arc(cx, cy, R - 1, 0, Math.PI * 2)
  ctx.strokeStyle = g; ctx.lineWidth = 2.4; ctx.stroke()
  ctx.restore()
}

export function usePfdCanvas(canvas: React.RefObject<HTMLCanvasElement | null>, shapeRef: React.RefObject<PfdShape>) {
  useEffect(() => {
    const cv = canvas.current!
    const ctx = cv.getContext('2d')!
    const P = PRESETS[useSettings.getState().animPreset].spring
    const sp = { roll: new Spring(0, P), pitch: new Spring(0, P), hdg: new Spring(0, P, true), spd: new Spring(0, P), alt: new Spring(0, P), vs: new Spring(0, P) }
    const task = engine.add((dt) => {
      const v = gcs.active
      const s = v?.state
      const st = useSettings.getState()
      const air = s && (s.vclass === 'plane' || s.vclass === 'vtol')
      const cs = conv('speed', st.units), ca = conv('altitude', st.units), cv2 = conv('vspeed', st.units)
      if (s) {
        sp.roll.set(s.att.roll); sp.pitch.set(s.att.pitch); sp.hdg.set((s.att.yaw * 180) / Math.PI)
        sp.spd.set(cs.f(air ? s.vfr.airspeed : s.vfr.groundspeed)); sp.alt.set(ca.f(Number.isFinite(s.pos.relAlt) ? s.pos.relAlt : s.vfr.alt)); sp.vs.set(cv2.f(s.vfr.climb))
      }
      const off = animConfig().off
      for (const k of Object.values(sp)) { if (off) k.snap(); else k.step(dt) }
      const dpr = window.devicePixelRatio || 1
      const W = cv.clientWidth, H = cv.clientHeight
      if (cv.width !== W * dpr || cv.height !== H * dpr) { cv.width = W * dpr; cv.height = H * dpr }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      const data = {
        roll: sp.roll.x, pitch: sp.pitch.x, hdg: ((sp.hdg.x % 360) + 360) % 360, spd: sp.spd.x, alt: sp.alt.x, vs: sp.vs.x,
        mode: s?.mode ?? '—', armed: !!s?.armed, windDir: s?.wind.dir ?? 0, windSpd: s?.wind.speed ?? 0, navBearing: s?.nav.navBearing ?? 0,
        altTarget: s && s.nav.altError ? ca.f(s.pos.relAlt + s.nav.altError) : NaN,
        spdLabel: air ? 'AS' : 'GS', altLabel: 'ALT', vsLabel: cv2.unit, spdUnit: cs.unit, altUnit: ca.unit, connected: !!s?.connected,
      }
      if (shapeRef.current === 'circle') drawPfdCircle(ctx, W, H, data)
      else drawPfd(ctx, W, H, data)
    })
    return () => engine.remove(task)
  }, [])
}

type PfdPos = { x: number; y: number; w: number; h: number; docked: boolean; shape?: PfdShape; locked?: boolean }
const PFD_MIN = { w: 260, h: 200 }
const PFD_MAX = { w: 520, h: 390 }
const CIRCLE_MIN = 220
const CIRCLE_MAX = 400
const DEFAULT_PFD: PfdPos = { x: 268, y: 10, w: 280, h: 280, docked: true, shape: 'circle', locked: false }
const stageMid = (el: HTMLElement | null) => el?.closest('.stage-ui')?.querySelector<HTMLElement>('.stage-mid') ?? null
/** The PFD stays inside the map column between the side panels (.stage-mid) and within min/max bounds. */
function fitPfd(p: PfdPos, el: HTMLElement | null): PfdPos {
  const isCircle = p.shape === 'circle'
  const mid = stageMid(el)
  const colW = mid?.offsetWidth || Infinity
  const colH = mid?.offsetHeight || Infinity
  if (isCircle) {
    const maxD = Math.max(CIRCLE_MIN, Math.min(CIRCLE_MAX, colW, colH))
    const d = Math.max(CIRCLE_MIN, Math.min(maxD, Math.min(p.w, p.h)))
    const x = p.docked || !mid ? p.x : Math.max(mid.offsetLeft, Math.min(p.x, mid.offsetLeft + mid.offsetWidth - d))
    const y = p.docked || !mid ? p.y : Math.max(mid.offsetTop, Math.min(p.y, mid.offsetTop + mid.offsetHeight - d))
    return x === p.x && y === p.y && d === p.w && d === p.h ? p : { ...p, x, y, w: d, h: d }
  }
  const maxW = Math.max(PFD_MIN.w, Math.min(PFD_MAX.w, colW))
  const maxH = Math.max(PFD_MIN.h, Math.min(PFD_MAX.h, colH))
  const w = Math.max(PFD_MIN.w, Math.min(maxW, p.w))
  const h = Math.max(PFD_MIN.h, Math.min(maxH, p.h))
  const x = p.docked || !mid ? p.x : Math.max(mid.offsetLeft, Math.min(p.x, mid.offsetLeft + mid.offsetWidth - w))
  const y = p.docked || !mid ? p.y : Math.max(mid.offsetTop, Math.min(p.y, mid.offsetTop + mid.offsetHeight - h))
  return x === p.x && y === p.y && w === p.w && h === p.h ? p : { ...p, x, y, w, h }
}
/** Largest size while resizing: capped by both hard limits and the column bounds. */
function pfdMax(p: PfdPos, el: HTMLElement | null) {
  const mid = stageMid(el)
  if (p.shape === 'circle') {
    const colD = mid?.offsetWidth && mid?.offsetHeight ? Math.min(mid.offsetWidth, mid.offsetHeight) : CIRCLE_MAX
    const d = Math.max(CIRCLE_MIN, Math.min(CIRCLE_MAX, colD))
    return { w: d, h: d }
  }
  if (!mid || !mid.offsetWidth || !mid.offsetHeight) return { w: PFD_MAX.w, h: PFD_MAX.h }
  return p.docked
    ? { w: Math.min(PFD_MAX.w, mid.offsetWidth), h: Math.min(PFD_MAX.h, mid.offsetHeight) }
    : { w: Math.min(PFD_MAX.w, mid.offsetLeft + mid.offsetWidth - p.x), h: Math.min(PFD_MAX.h, mid.offsetTop + mid.offsetHeight - p.y) }
}

export default function PFD() {
  const cv = useRef<HTMLCanvasElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<PfdPos>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('pfd') ?? '')
      if (saved && typeof saved.w === 'number' && typeof saved.h === 'number') {
        return { ...DEFAULT_PFD, ...saved, shape: saved.shape === 'square' ? 'square' : 'circle' }
      }
    } catch { /* ignore */ }
    return DEFAULT_PFD
  })
  const shape: PfdShape = pos.shape === 'square' ? 'square' : 'circle'
  const locked = !!pos.locked
  const shapeRef = useRef<PfdShape>(shape); shapeRef.current = shape
  const [show3d, setShow3d] = useState(true)
  const vclass = useV((s) => s.vclass)
  useEffect(() => { try { localStorage.setItem('pfd', JSON.stringify(pos)) } catch { /* ignore */ } }, [pos])
  // a position saved on a bigger window (or before a resize) is pulled back into the map column
  useEffect(() => {
    const fit = () => setPos((p) => fitPfd(p, root.current))
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [pos.docked, shape])
  usePfdCanvas(cv, shapeRef)
  const startDrag = (e: React.PointerEvent, resize = false) => {
    if (locked || (e.target as HTMLElement).closest('button')) return
    e.preventDefault()
    // docked, the PFD sits in the layout: start floating from where it is on screen
    const el = root.current!
    const sx = e.clientX, sy = e.clientY
    const p0: PfdPos = pos.docked && !resize ? { ...pos, x: el.offsetLeft, y: el.offsetTop } : { ...pos }
    const max = pfdMax(p0, el)
    const dh = (ev: PointerEvent) => (p0.docked ? sy - ev.clientY : ev.clientY - sy)
    const move = (ev: PointerEvent) => {
      if (resize) {
        if (shape === 'circle') {
          const delta = Math.max(ev.clientX - sx, dh(ev))
          const d = Math.max(CIRCLE_MIN, Math.min(max.w, Math.min(p0.w, p0.h) + delta))
          setPos(fitPfd({ ...p0, w: d, h: d, shape: 'circle' }, el))
        } else {
          const w = Math.max(PFD_MIN.w, Math.min(max.w, p0.w + ev.clientX - sx))
          const h = Math.max(PFD_MIN.h, Math.min(max.h, p0.h + dh(ev)))
          setPos(fitPfd({ ...p0, w, h, shape: 'square' }, el))
        }
      } else {
        setPos(fitPfd({ ...p0, docked: false, x: p0.x + ev.clientX - sx, y: p0.y + ev.clientY - sy }, el))
      }
    }
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
  }
  const toggleShape = (e: React.MouseEvent) => {
    e.stopPropagation()
    const nextShape: PfdShape = shape === 'circle' ? 'square' : 'circle'
    setPos((p) => fitPfd(
      nextShape === 'circle'
        ? { ...p, shape: 'circle', w: Math.min(p.w, p.h), h: Math.min(p.w, p.h) }
        : { ...p, shape: 'square', w: Math.max(320, p.w), h: Math.max(230, p.h) },
      root.current,
    ))
  }
  const toggleLock = (e: React.MouseEvent) => {
    e.stopPropagation()
    setPos((p) => ({ ...p, locked: !p.locked }))
  }
  const dia = Math.max(CIRCLE_MIN, Math.min(CIRCLE_MAX, Math.min(pos.w, pos.h)))
  const style = shape === 'circle'
    ? (pos.docked ? { width: dia, height: dia } : { left: pos.x, top: pos.y, width: dia, height: dia })
    : (pos.docked ? { width: pos.w, height: pos.h } : { left: pos.x, top: pos.y, width: pos.w, height: pos.h })
  return (
    <div
      ref={root}
      className={cls('pfd glass', pos.docked && 'docked', shape === 'circle' && 'circle', locked && 'locked')}
      style={style}
      onPointerDown={(e) => startDrag(e)}
      onDoubleClick={() => { if (!locked) setPos({ ...pos, docked: true }) }}
      title={locked ? 'HUD is pinned (click Pin to unlock)' : 'Drag to move · double-click to dock'}
    >
      <canvas ref={cv} />
      <div className="pfd-tools" onPointerDown={(e) => e.stopPropagation()}>
        <button className="btn xs" onClick={toggleShape} data-tip={shape === 'circle' ? 'Square HUD' : 'Circle HUD'} aria-label={shape === 'circle' ? 'Switch to square HUD' : 'Switch to circle HUD'}>{shape === 'circle' ? <Square size={12} /> : <Circle size={12} />}</button>
        {shape === 'square' && <button className="btn xs" onClick={() => setShow3d(!show3d)} data-tip="3D model" aria-label="3D model" aria-pressed={show3d}><Box size={12} /></button>}
        <button className={cls('btn xs', locked && 'active')} onClick={toggleLock} data-tip={locked ? 'Unlock position & size' : 'Lock position & size'} aria-label={locked ? 'Unlock HUD' : 'Lock HUD'} aria-pressed={locked}>{locked ? <Pin size={12} /> : <PinOff size={12} />}</button>
      </div>
      {shape === 'square' && show3d && vclass && <div className="pfd-3d" onPointerDown={(e) => e.stopPropagation()}><Suspense fallback={null}><VehicleModel3D vclass={vclass} camera={[0, 1.4, 3.6]} /></Suspense></div>}
      {!locked && (
        <div
          className={cls('pfd-resize', pos.docked ? 'top' : 'bot', shape === 'circle' && 'on-circle')}
          onPointerDown={(e) => { e.stopPropagation(); startDrag(e, true) }}
          role="separator"
          aria-label="Resize HUD"
          data-tip="Drag to resize"
        />
      )}
    </div>
  )
}
