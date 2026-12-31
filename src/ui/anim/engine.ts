// Central Animation Engine (spec 19.5): one shared requestAnimationFrame loop, shared springs,
// quality presets, adaptive frame-rate for heavy widgets. Widgets subscribe instead of running timers,
// and write directly to DOM refs so one widget's update never re-renders another.
import { useEffect, useRef } from 'react'
import { useSettings, type AnimPreset, type AnimQuality } from '../state/settings'

export interface SpringCfg { stiffness: number; damping: number; mass: number }
export const PRESETS: Record<AnimPreset, { spring: SpringCfg; glow: number; trails: boolean; tilt: boolean; overshoot: boolean; smoothing: number; label: string }> = {
  cinematic: { spring: { stiffness: 120, damping: 14, mass: 1 }, glow: 1.6, trails: true, tilt: true, overshoot: true, smoothing: 0.8, label: 'Cinematic' },
  pro: { spring: { stiffness: 220, damping: 28, mass: 1 }, glow: 0.8, trails: true, tilt: false, overshoot: false, smoothing: 0.5, label: 'Pro Pilot' },
  racing: { spring: { stiffness: 600, damping: 45, mass: 1 }, glow: 1.2, trails: false, tilt: false, overshoot: false, smoothing: 0.15, label: 'Racing / FPV' },
  minimal: { spring: { stiffness: 1000, damping: 80, mass: 1 }, glow: 0, trails: false, tilt: false, overshoot: false, smoothing: 0, label: 'Minimal' },
  night: { spring: { stiffness: 200, damping: 30, mass: 1 }, glow: 0.3, trails: false, tilt: false, overshoot: false, smoothing: 0.5, label: 'Night' },
}

type Task = { step: (dt: number, t: number) => boolean | void; heavy: boolean; visible: boolean }
const tasks = new Set<Task>()
let last = 0
let running = false
let fps = 60
let frameAcc = 0, frameCount = 0
let heavySkip = 0

function frame(t: number) {
  const dt = Math.min(0.05, last ? (t - last) / 1000 : 0.016)
  last = t
  frameAcc += dt; frameCount++
  if (frameAcc >= 0.5) { fps = frameCount / frameAcc; frameAcc = 0; frameCount = 0 }
  heavySkip = (heavySkip + 1) % (fps < 30 ? 3 : fps < 45 ? 2 : 1)
  for (const task of tasks) {
    if (!task.visible) continue
    if (task.heavy && heavySkip !== 0) continue
    task.step(dt, t)
  }
  requestAnimationFrame(frame)
}

export const engine = {
  get fps() { return fps },
  add(step: Task['step'], heavy = false): Task {
    const task: Task = { step, heavy, visible: true }
    tasks.add(task)
    if (!running) { running = true; requestAnimationFrame(frame) }
    return task
  },
  remove(task: Task) { tasks.delete(task) },
}

export function animConfig() {
  const s = useSettings.getState()
  const quality: AnimQuality = s.reduceMotion ? 'off' : s.animQuality
  const preset = PRESETS[s.animPreset]
  return { quality, preset, off: quality === 'off', low: quality === 'low' }
}

/** Critically-damped (or springy) follower toward a target. */
export class Spring {
  v = 0
  x: number
  target: number
  constructor(x = 0, public cfg: SpringCfg = PRESETS.pro.spring, public angular = false) { this.x = x; this.target = x }
  set(t: number) {
    if (!Number.isFinite(t)) return
    if (this.angular) {
      let d = ((t - this.x + 540) % 360) - 180
      this.target = this.x + d
    } else this.target = t
  }
  step(dt: number) {
    const { stiffness, damping, mass } = this.cfg
    const steps = Math.max(1, Math.ceil(dt / 0.008))
    const h = dt / steps
    for (let i = 0; i < steps; i++) {
      const f = -stiffness * (this.x - this.target) - damping * this.v
      this.v += (f / mass) * h
      this.x += this.v * h
    }
    if (Math.abs(this.x - this.target) < 1e-4 && Math.abs(this.v) < 1e-4) { this.x = this.target; this.v = 0; return false }
    return true
  }
  snap() { this.x = this.target; this.v = 0 }
}

/**
 * Animate a numeric value and apply it imperatively via `apply(x)` each frame.
 * Respects Animation Quality / Reduce Motion (Off => apply final value immediately).
 */
export function useSpringApply(target: number, apply: (x: number) => void, opts: { angular?: boolean; heavy?: boolean; stiffness?: number; damping?: number } = {}) {
  const spring = useRef<Spring | null>(null)
  const applyRef = useRef(apply)
  applyRef.current = apply
  const preset = useSettings((s) => s.animPreset)
  if (!spring.current) spring.current = new Spring(Number.isFinite(target) ? target : 0, PRESETS[preset].spring, opts.angular)
  useEffect(() => {
    const sp = spring.current!
    sp.cfg = { ...PRESETS[preset].spring, ...(opts.stiffness ? { stiffness: opts.stiffness } : {}), ...(opts.damping ? { damping: opts.damping } : {}) }
  }, [preset, opts.stiffness, opts.damping])
  useEffect(() => {
    const sp = spring.current!
    sp.set(target)
    const cfg = animConfig()
    if (cfg.off || !Number.isFinite(target)) { sp.snap(); applyRef.current(Number.isFinite(target) ? sp.x : NaN); return }
    let task: ReturnType<typeof engine.add> | null = engine.add((dt) => {
      const moving = sp.step(dt)
      applyRef.current(sp.x)
      if (!moving && task) { engine.remove(task); task = null }
    }, opts.heavy)
    return () => { if (task) engine.remove(task) }
  }, [target])
}
