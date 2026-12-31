// My Screen widget renderers. Every widget is live-bound to the Vehicle Model and animated per §19:
// spring-smoothed numbers and needles, threshold colour transitions with pulse, staleness dimming.
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as maplibregl from 'maplibre-gl'
import { useV, onVehicleFrame } from '../hooks/useVehicle'
import { useSpringApply } from '../anim/engine'
import { useSettings } from '../state/settings'
import { gcs, useApp, toast } from '../state/app'
import { bus } from '../state/commands'
import { SIGNALS, textSignals, readBinding, signalList } from './signals'
import { CATALOG_MAP, type CatalogEntry } from './catalog'
import { myscreen, type WidgetInst, type WidgetCfg } from './store'
import { conv, fmtDuration, type UnitSystem } from '../../core/units'
import { compileExpr } from '../../core/expr'
import { modeTable } from '../../core/data/modes'
import { registry } from '../../core/mavlink'
import { usePlan } from '../mission/planStore'
import { commandName, hasPosition } from '../../core/missionPlan'
import { tileUrl } from '../map/mapRef'
import { basePaint } from '../map/engine/style'
import { writeParam } from '../cc/paramUi'
import { openFile } from '../platform/bridge'
import { axisToken, axisVar, token, useThemeVersion } from '../theme/themes'
import { cls, Empty } from '../components/ui'
import { CloudOff, MapPinOff, Sun } from 'lucide-react'
import { useAi, ask } from '../ai/assistant'

const VehicleModel3D = lazy(() => import('../three/VehicleModel'))
const R2D = 180 / Math.PI

// ---------------- shared helpers ----------------
function useSystem(cfg: WidgetCfg): UnitSystem { const s = useSettings((x) => x.units); return cfg.units && cfg.units !== 'auto' ? cfg.units : s }

/** Value of the widget's binding (signal / MAVLink field / parameter / expression) converted to display units. */
function useValue(cfg: WidgetCfg, fallbackSignal?: string): { v: number; unit: string; decimals: number; label: string; min: number; max: number } {
  const sys = useSystem(cfg)
  const sig = SIGNALS.get(cfg.signal ?? fallbackSignal ?? '')
  const expr = useMemo(() => { try { return cfg.expr ? compileExpr(cfg.expr) : null } catch { return null } }, [cfg.expr])
  const raw = useV((s, v) => {
    if (expr) return expr((id) => { const x = SIGNALS.get(id); if (x) return x.get(s, v); const p = v.params.get(id); if (p !== undefined) return p; const [m, f] = id.split('.'); const mv = v.messages.get(m)?.msg?.[f]; return typeof mv === 'number' ? mv : NaN })
    const r = cfg.message || cfg.param ? readBinding(cfg, v) : sig ? sig.get(s, v) : NaN
    return typeof r === 'number' ? r : NaN
  }, { hz: cfg.refreshHz ?? 15 }) ?? NaN
  const c = sig ? conv(sig.q, sys) : null
  const v = c ? c.f(raw) : raw
  const unit = sig ? (sig.unit ?? c?.unit ?? '') : ''
  const lo = sig?.min !== undefined && c ? c.f(sig.min) : sig?.min, hi = sig?.max !== undefined && c ? c.f(sig.max) : sig?.max
  return { v, unit, decimals: cfg.decimals ?? sig?.decimals ?? 1, label: sig?.label ?? cfg.expr ?? cfg.field ?? cfg.param ?? '', min: cfg.min ?? lo ?? 0, max: cfg.max ?? hi ?? 100 }
}

function level(v: number, cfg: WidgetCfg): '' | 'warn' | 'crit' {
  if (!Number.isFinite(v)) return ''
  const below = cfg.below
  if (cfg.crit !== undefined && (below ? v <= cfg.crit : v >= cfg.crit)) return 'crit'
  if (cfg.warn !== undefined && (below ? v <= cfg.warn : v >= cfg.warn)) return 'warn'
  return ''
}
const lvlColor = (l: string, fallback = 'var(--accent)') => (l === 'crit' ? 'var(--crit)' : l === 'warn' ? 'var(--warn)' : fallback)

/** Odometer-style number driven by a spring; colour follows thresholds. */
function Num({ v, decimals, className, style }: { v: number; decimals: number; className?: string; style?: React.CSSProperties }) {
  const ref = useRef<HTMLSpanElement>(null)
  useSpringApply(v, (x) => { if (ref.current) ref.current.textContent = Number.isFinite(x) ? x.toFixed(decimals) : '—' })
  return <span ref={ref} className={cls('mono', className)} style={style}>{Number.isFinite(v) ? v.toFixed(decimals) : '—'}</span>
}

/** Ring buffer of a value sampled every vehicle frame. */
function useHistory<T = number>(get: () => T, len = 300, hz = 20): T[] {
  const buf = useRef<T[]>([])
  const [, force] = useState(0)
  const getRef = useRef(get); getRef.current = get
  useEffect(() => {
    let last = 0
    const off = onVehicleFrame(() => { const t = performance.now(); if (t - last < 1000 / hz) return; last = t; buf.current.push(getRef.current()); if (buf.current.length > len) buf.current.shift(); force((x) => (x + 1) % 1e6) })
    return off
  }, [len, hz])
  return buf.current
}

function Spark({ data, color = 'var(--accent)', min, max, h = 40 }: { data: number[]; color?: string; min?: number; max?: number; h?: number }) {
  const d = data.filter(Number.isFinite)
  if (d.length < 2) return <svg width="100%" height={h} />
  const lo = min ?? Math.min(...d), hi = max ?? Math.max(...d), r = hi - lo || 1
  const pts = data.map((x, i) => `${(i / (data.length - 1)) * 100},${Number.isFinite(x) ? h - ((x - lo) / r) * (h - 4) - 2 : h}`).join(' ')
  return <svg viewBox={`0 0 100 ${h}`} preserveAspectRatio="none" width="100%" height={h}><polyline points={pts} fill="none" stroke={color} strokeWidth={1.6} vectorEffect="non-scaling-stroke" /></svg>
}

/** Rotating needle (spring, optionally angular wrap). */
function Needle({ angle, len = 38, color = 'var(--accent)', width = 3, angular }: { angle: number; len?: number; color?: string; width?: number; angular?: boolean }) {
  const ref = useRef<SVGGElement>(null)
  useSpringApply(angle, (a) => ref.current?.setAttribute('transform', `rotate(${Number.isFinite(a) ? a : 0})`), { angular })
  return <g ref={ref}><line x1={0} y1={6} x2={0} y2={-len} stroke={color} strokeWidth={width} strokeLinecap="round" /><circle r={4} fill={color} /></g>
}

function Dial({ v, min, max, label, unit, decimals, cfg, ticks = 10, sweep = 270 }: { v: number; min: number; max: number; label: string; unit: string; decimals: number; cfg: WidgetCfg; ticks?: number; sweep?: number }) {
  const a0 = -sweep / 2
  const ang = a0 + (Math.max(min, Math.min(max, Number.isFinite(v) ? v : min)) - min) / (max - min || 1) * sweep
  const l = level(v, cfg)
  const warnA = cfg.warn !== undefined ? a0 + ((cfg.warn - min) / (max - min || 1)) * sweep : undefined
  const arc = (from: number, to: number, r: number) => { const p = (a: number) => [Math.sin((a * Math.PI) / 180) * r, -Math.cos((a * Math.PI) / 180) * r]; const [x1, y1] = p(from), [x2, y2] = p(to); return `M ${x1} ${y1} A ${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x2} ${y2}` }
  return (
    <svg viewBox="-50 -50 100 100" style={{ width: '100%', height: '100%' }}>
      <path d={arc(a0, a0 + sweep, 44)} stroke="var(--border-strong)" strokeWidth={4} fill="none" />
      {warnA !== undefined && <path d={cfg.below ? arc(a0, Math.max(a0, Math.min(a0 + sweep, warnA)), 44) : arc(Math.max(a0, Math.min(a0 + sweep, warnA)), a0 + sweep, 44)} stroke="var(--warn)" strokeWidth={4} fill="none" opacity={0.7} />}
      {Array.from({ length: ticks + 1 }, (_, i) => { const a = ((a0 + (i / ticks) * sweep) * Math.PI) / 180; return <line key={i} x1={Math.sin(a) * 38} y1={-Math.cos(a) * 38} x2={Math.sin(a) * 44} y2={-Math.cos(a) * 44} stroke="var(--text-dim)" strokeWidth={i % 5 === 0 ? 1.6 : 0.8} /> })}
      {[0, 0.5, 1].map((f) => { const a = ((a0 + f * sweep) * Math.PI) / 180; return <text key={f} x={Math.sin(a) * 30} y={-Math.cos(a) * 30 + 3} fontSize={7} textAnchor="middle" fill="var(--text-dim)">{+(min + f * (max - min)).toFixed(0)}</text> })}
      <Needle angle={ang} color={lvlColor(l)} />
      <text y={22} textAnchor="middle" fontSize={11} fontWeight={700} fill="var(--text)" className="mono">{Number.isFinite(v) ? v.toFixed(decimals) : '—'}</text>
      <text y={31} textAnchor="middle" fontSize={6} fill="var(--text-dim)">{unit} {label}</text>
    </svg>
  )
}

function Bar({ value, max = 100, color, label, right }: { value: number; max?: number; color?: string; label?: ReactNode; right?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useSpringApply(value, (x) => { if (ref.current) ref.current.style.width = `${Math.max(0, Math.min(100, (x / max) * 100))}%` })
  return <div className="bar-row" style={{ gridTemplateColumns: label ? '56px 1fr 52px' : '1fr 52px' }}>{label && <span className="tiny">{label}</span>}<div className="chbar"><div ref={ref} className="fill" style={color ? { background: color } : undefined} /></div><span className="mono tiny">{right}</span></div>
}

// ---------------- widget kinds ----------------
type WP = { w: WidgetInst; c: CatalogEntry; edit: boolean }

function ValueW({ w, c }: WP) {
  const cfg = w.cfg
  const { v, unit, decimals, min, max } = useValue(cfg, c.signal)
  const l = level(v, cfg)
  const hist = useHistory(() => v, 120, 5)
  const display = cfg.display && cfg.display !== 'auto' ? cfg.display : c.anim === 'bar' || c.anim === 'battery' || c.anim === 'link' ? 'bar' : 'number'
  if (display === 'dial') return <Dial v={v} min={min} max={max} label="" unit={unit} decimals={decimals} cfg={cfg} />
  const big = (cfg.fontScale ?? 1) * Math.max(18, Math.min(w.h * 16, w.w * 9))
  return (
    <div className="col" style={{ height: '100%', justifyContent: 'center', gap: 2 }}>
      <div className="row" style={{ alignItems: 'baseline', gap: 4 }}>
        <Num v={v} decimals={decimals} className={cls(l, l === 'crit' && 'pulse')} style={{ fontSize: big, fontWeight: 700, color: lvlColor(l, cfg.color ?? 'var(--text)'), transition: 'color .4s' }} />
        <span className="dim small">{unit}</span>
      </div>
      {display === 'bar' && <Bar value={v - min} max={max - min} color={lvlColor(l)} right="" />}
      {display === 'sparkline' && <Spark data={hist} color={lvlColor(l)} />}
    </div>
  )
}

function TextW({ w, c }: WP) {
  const key = w.cfg.signal ?? c.signal ?? ''
  const txt = useV((s, v) => textSignals[key]?.(s, v) ?? String(readBinding({ signal: key }, v) ?? '—'), { hz: 4 }) ?? '—'
  const bad = /UNHEALTHY|DISARMED|No GPS|No fix|Not ready|LOST|CRITICAL|EMERGENCY/i.test(txt)
  const good = /^ARMED$|Ready|RTK FIXED|3D fix|Healthy/i.test(txt)
  return <div className="col" style={{ height: '100%', justifyContent: 'center' }}><b key={txt} className="ms-pop" style={{ fontSize: (w.cfg.fontScale ?? 1) * Math.min(26, 8 + w.h * 6), color: key === 'armed' && txt === 'ARMED' ? 'var(--warn-text)' : bad ? 'var(--crit-text)' : good ? 'var(--ok-text)' : w.cfg.color ?? 'var(--text)' }}>{txt}</b></div>
}

function Attitude3dW() {
  const vc = useV((s) => s.vclass) ?? 'copter'
  return <Suspense fallback={<div className="skeleton" style={{ height: '100%' }} />}><VehicleModel3D vclass={vc} withYaw attitude={() => { const s = gcs.active?.state; return { roll: s?.att.roll ?? 0, pitch: s?.att.pitch ?? 0, yaw: s?.att.yaw ?? 0 } }} camera={[0, 2.2, 4.2]} style={{ height: '100%' }} /></Suspense>
}

function HorizonW() {
  const g = useRef<SVGGElement>(null)
  const roll = useV((s) => s.att.roll * R2D, { hz: 30 }) ?? 0
  const pitch = useV((s) => s.att.pitch * R2D, { hz: 30 }) ?? 0
  const st = useRef({ r: 0, p: 0 })
  useSpringApply(roll, (r) => { st.current.r = r; g.current?.setAttribute('transform', `rotate(${-st.current.r}) translate(0 ${st.current.p * 1.2})`) }, { stiffness: 260 })
  useSpringApply(pitch, (p) => { st.current.p = p; g.current?.setAttribute('transform', `rotate(${-st.current.r}) translate(0 ${st.current.p * 1.2})`) }, { stiffness: 260 })
  return (
    <svg viewBox="-60 -45 120 90" style={{ width: '100%', height: '100%' }} preserveAspectRatio="xMidYMid slice">
      <defs><clipPath id="hz"><rect x={-60} y={-45} width={120} height={90} rx={8} /></clipPath></defs>
      <g clipPath="url(#hz)">
        <g ref={g}>
          <rect x={-200} y={-200} width={400} height={200} fill="var(--hud-sky)" /><rect x={-200} y={0} width={400} height={200} fill="var(--hud-ground)" />
          <line x1={-200} x2={200} y1={0} y2={0} stroke="var(--hud-line)" strokeWidth={1} />
          {[-20, -10, 10, 20].map((p) => <g key={p}><line x1={-12} x2={12} y1={-p * 1.2} y2={-p * 1.2} stroke="var(--hud-line)" strokeWidth={0.7} /><text x={15} y={-p * 1.2 + 2} fontSize={5} fill="var(--hud-line)">{p}</text></g>)}
        </g>
        <path d="M -30 0 L -10 0 L -5 5 M 30 0 L 10 0 L 5 5" stroke="var(--warn)" strokeWidth={2.5} fill="none" /><circle r={1.5} fill="var(--warn)" />
      </g>
    </svg>
  )
}

function CompassW({ hsi }: { hsi?: boolean }) {
  const hdg = useV((s) => s.vfr.heading, { hz: 20 }) ?? 0
  const brg = useV((s) => s.nav.targetBearing, { hz: 5 }) ?? 0
  const xt = useV((s) => s.nav.xtrackError, { hz: 5 }) ?? 0
  const rose = useRef<SVGGElement>(null)
  useSpringApply(-hdg, (a) => rose.current?.setAttribute('transform', `rotate(${a})`), { angular: true })
  return (
    <svg viewBox="-50 -50 100 100" style={{ width: '100%', height: '100%' }}>
      <circle r={46} fill="var(--input-bg)" stroke="var(--border-strong)" />
      <g ref={rose}>
        {Array.from({ length: 72 }, (_, i) => { const a = (i * 5 * Math.PI) / 180, L = i % 6 === 0 ? 7 : 3.5; return <line key={i} x1={Math.sin(a) * 44} y1={-Math.cos(a) * 44} x2={Math.sin(a) * (44 - L)} y2={-Math.cos(a) * (44 - L)} stroke="var(--text-dim)" strokeWidth={i % 6 === 0 ? 1.2 : 0.6} /> })}
        {['N', 'E', 'S', 'W'].map((d, i) => <text key={d} x={Math.sin((i * Math.PI) / 2) * 31} y={-Math.cos((i * Math.PI) / 2) * 31 + 3} fontSize={9} fontWeight={700} textAnchor="middle" fill={d === 'N' ? 'var(--crit)' : 'var(--text)'} transform={`rotate(${i * 90} ${Math.sin((i * Math.PI) / 2) * 31} ${-Math.cos((i * Math.PI) / 2) * 31})`}>{d}</text>)}
        {hsi && <g transform={`rotate(${brg})`}><line y1={-26} y2={26} stroke="var(--ok)" strokeWidth={2} /><polygon points="0,-30 -4,-22 4,-22" fill="var(--ok)" /><line x1={Math.max(-18, Math.min(18, xt))} x2={Math.max(-18, Math.min(18, xt))} y1={-12} y2={12} stroke="var(--warn)" strokeWidth={2.5} /></g>}
      </g>
      <polygon points="0,-46 -5,-38 5,-38" fill="var(--warn)" />
      <path d="M 0 -10 L 6 8 L 0 4 L -6 8 Z" fill="var(--accent)" />
      <text y={22} textAnchor="middle" fontSize={9} fontWeight={700} className="mono" fill="var(--text)">{Math.round(((hdg % 360) + 360) % 360)}°</text>
    </svg>
  )
}

function DialW({ w, c }: WP) {
  const sigFor: Record<string, string> = { altimeter: 'alt_rel', asi: 'airspeed', vario: 'vspeed', gmeter: 'g_load', tacho: 'rpm', gauge: c.signal ?? 'throttle' }
  const val = useValue(w.cfg, w.cfg.signal ?? sigFor[c.kind])
  const range: Record<string, [number, number]> = { vario: [-5, 5], gmeter: [0, 4], tacho: [0, 20000] }
  const [mn, mx] = w.cfg.min !== undefined || w.cfg.max !== undefined ? [val.min, val.max] : range[c.kind] ?? [val.min, val.max]
  return <Dial v={val.v} min={mn} max={mx} label={c.kind === 'altimeter' ? 'ALT' : c.kind === 'asi' ? 'IAS' : c.kind === 'vario' ? 'V/S' : c.kind === 'gmeter' ? 'G' : c.kind === 'tacho' ? 'RPM' : ''} unit={val.unit} decimals={val.decimals} cfg={w.cfg} />
}

function TurnW() {
  const rate = useV((s) => s.att.yawspeed * R2D, { hz: 20 }) ?? 0
  const slip = useV((s) => s.imu.yacc / 1000, { hz: 20 }) ?? 0
  const plane = useRef<SVGGElement>(null)
  const ball = useRef<SVGCircleElement>(null)
  useSpringApply(Math.max(-30, Math.min(30, rate * 5)), (a) => plane.current?.setAttribute('transform', `rotate(${a})`))
  useSpringApply(Math.max(-18, Math.min(18, -slip * 60)), (x) => ball.current?.setAttribute('cx', String(x)))
  return (
    <svg viewBox="-50 -50 100 100" style={{ width: '100%', height: '100%' }}>
      <circle r={46} fill="var(--input-bg)" stroke="var(--border-strong)" />
      <line x1={-44} y1={0} x2={-34} y2={0} stroke="var(--text)" strokeWidth={2} /><line x1={34} y1={0} x2={44} y2={0} stroke="var(--text)" strokeWidth={2} />
      <line x1={-40} y1={11} x2={-31} y2={8} stroke="var(--text)" strokeWidth={2} /><line x1={31} y1={8} x2={40} y2={11} stroke="var(--text)" strokeWidth={2} />
      <g ref={plane}><line x1={-28} x2={28} y1={0} y2={0} stroke="var(--accent)" strokeWidth={3} strokeLinecap="round" /><circle r={4} fill="var(--accent)" /><line y1={0} y2={-8} stroke="var(--accent)" strokeWidth={2} /></g>
      <rect x={-22} y={22} width={44} height={9} rx={4.5} fill="none" stroke="var(--text-dim)" /><line x1={-5} x2={-5} y1={21} y2={32} stroke="var(--text-dim)" /><line x1={5} x2={5} y1={21} y2={32} stroke="var(--text-dim)" />
      <circle ref={ball} cy={26.5} r={3.8} fill="var(--text)" />
      <text y={-22} textAnchor="middle" fontSize={6} fill="var(--text-dim)">TURN COORDINATOR</text>
    </svg>
  )
}

function SlipW() {
  const slip = useV((s) => s.imu.yacc / 1000, { hz: 20 }) ?? 0
  const ball = useRef<SVGCircleElement>(null)
  useSpringApply(Math.max(-40, Math.min(40, -slip * 120)), (x) => ball.current?.setAttribute('cx', String(x)))
  return <svg viewBox="-50 -12 100 24" style={{ width: '100%', height: '100%' }}><rect x={-46} y={-8} width={92} height={16} rx={8} fill="var(--input-bg)" stroke="var(--border-strong)" /><line x1={-8} x2={-8} y1={-9} y2={9} stroke="var(--text-dim)" /><line x1={8} x2={8} y1={-9} y2={9} stroke="var(--text-dim)" /><circle ref={ball} r={6.5} fill="var(--accent)" /></svg>
}

function CellsW({ second }: { second?: boolean }) {
  const b = useV((s) => { const x = s.battery[second ? 1 : 0]; return x ? { v: x.voltage, cells: [...x.cells], pct: x.remaining, a: x.current } : null }, { hz: 3 })
  if (!b) return <div className="dim small">No {second ? 'second ' : ''}battery data</div>
  const cells = b.cells.length ? b.cells : []
  const mn = cells.length ? Math.min(...cells) : 0, mx = cells.length ? Math.max(...cells) : 0
  return (
    <div className="col" style={{ height: '100%', gap: 4 }}>
      <div className="row"><b className="mono">{b.v.toFixed(2)} V</b><span className="dim small">{b.a >= 0 ? `${b.a.toFixed(1)} A` : ''}</span><div className="grow" /><span className={cls('mono', b.pct >= 0 && b.pct < 20 ? 'crit' : '')}>{b.pct >= 0 ? `${b.pct}%` : ''}</span></div>
      {b.pct >= 0 && <Bar value={b.pct} color={b.pct < 20 ? 'var(--crit)' : b.pct < 35 ? 'var(--warn)' : 'var(--ok)'} right="" />}
      {cells.length > 0 ? <div className="row" style={{ alignItems: 'flex-end', gap: 3, flex: 1 }}>{cells.map((c, i) => { const p = Math.max(0, Math.min(1, (c - 3.3) / 0.9)); return <div key={i} className="col" style={{ flex: 1, alignItems: 'center', gap: 2 }}><div style={{ width: '100%', height: 40, background: 'var(--input-bg)', borderRadius: 4, position: 'relative', overflow: 'hidden', border: '1px solid var(--border)' }}><div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: `${p * 100}%`, background: c === mn && mx - mn > 0.05 ? 'var(--warn)' : 'var(--ok)', transition: 'height .6s' }} /></div><span className="mono tiny">{c.toFixed(2)}</span></div> })}</div>
        : <div className="tiny dim">Cell voltages not reported (needs a smart battery or cell monitor).</div>}
    </div>
  )
}

function MapW({ w, c }: WP) {
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<maplibregl.Map | null>(null)
  const provider = useSettings((s) => s.map.provider)
  const three = c.kind === 'map3d'
  const theme = useThemeVersion() // rebuilt on a Light / Night switch: base paint and trail colour come from the theme
  useEffect(() => {
    if (!el.current) return
    const m = new maplibregl.Map({ container: el.current, attributionControl: false, interactive: true, pitch: three ? 60 : 0, zoom: 16, center: [0, 0],
      style: { version: 8, sources: { base: { type: 'raster', tiles: [tileUrl(provider)], tileSize: 256, maxzoom: 19 }, trail: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } }, veh: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } } },
        layers: [{ id: 'base', type: 'raster', source: 'base', paint: basePaint(provider) }, { id: 'trail', type: 'line', source: 'trail', paint: { 'line-color': token('map-trail'), 'line-width': 2.5 } }, { id: 'veh', type: 'circle', source: 'veh', paint: { 'circle-radius': 7, 'circle-color': token('map-vehicle'), 'circle-stroke-color': token('panel'), 'circle-stroke-width': 2 } }] } })
    map.current = m
    let follow = true
    m.on('dragstart', () => { follow = false })
    m.on('dblclick', () => { follow = true })
    const off = onVehicleFrame(() => {
      const s = gcs.active?.state
      if (!s?.pos.valid || !m.isStyleLoaded()) return
      ;(m.getSource('veh') as maplibregl.GeoJSONSource).setData({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [s.pos.lon, s.pos.lat] } })
      ;(m.getSource('trail') as maplibregl.GeoJSONSource).setData({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: s.trail.slice(-1500).map((p) => [p[0], p[1]]) } })
      if (follow) m.jumpTo({ center: [s.pos.lon, s.pos.lat], bearing: three ? s.vfr.heading : 0 })
    })
    const ro = new ResizeObserver(() => m.resize()); ro.observe(el.current)
    return () => { off(); ro.disconnect(); m.remove() }
  }, [provider, three, theme])
  return <div ref={el} style={{ width: '100%', height: '100%', borderRadius: 8, overflow: 'hidden' }} title="Drag to pan, double-click to follow the vehicle" data-w={w.id} />
}

const NO_VEHICLE = <div className="dim small">No vehicle</div>

function EkfW() {
  const e = useV((s) => ({ ...s.ekf }), { hz: 4 })
  if (!e) return NO_VEHICLE
  const rows: [string, number][] = [['Velocity', e.velVar], ['Pos horiz', e.posHVar], ['Pos vert', e.posVVar], ['Compass', e.compassVar], ['Terrain', e.terrainVar], ['Airspeed', e.airspeedVar]]
  return <div className="col" style={{ gap: 3 }}>{rows.map(([k, x]) => <Bar key={k} label={k} value={x} max={1} color={x > 0.8 ? 'var(--crit)' : x > 0.5 ? 'var(--warn)' : 'var(--ok)'} right={x.toFixed(2)} />)}</div>
}

function VibeW() {
  const v = useV((s) => ({ ...s.vibe }), { hz: 4 })
  if (!v) return NO_VEHICLE
  return <div className="col" style={{ gap: 3 }}>{(['x', 'y', 'z'] as const).map((k) => <Bar key={k} label={k.toUpperCase()} value={v[k]} max={60} color={v[k] > 60 ? 'var(--crit)' : v[k] > 30 ? 'var(--warn)' : 'var(--ok)'} right={v[k].toFixed(1)} />)}<div className="tiny dim">clipping {v.clip.join(' / ')}</div></div>
}

function CompassHealthW() {
  const d = useV((s, v) => ({ field: Math.hypot(s.imu.xmag, s.imu.ymag, s.imu.zmag), ofs: [1, 2, 3].map((i) => { const sfx = i === 1 ? '' : String(i); const x = ['X', 'Y', 'Z'].map((a) => v.params.get(`COMPASS_OFS${sfx}_${a}`) ?? NaN); return Math.hypot(...x) }), unhealthy: v.sensorsUnhealthy.some((n) => /mag|compass/i.test(n)) }), { hz: 2 })
  if (!d) return NO_VEHICLE
  return (
    <div className="col" style={{ gap: 3 }}>
      <div className="row"><span className={cls('badge', d.unhealthy ? 'crit' : 'ok')}>{d.unhealthy ? 'UNHEALTHY' : 'healthy'}</span><span className="small">field <b className="mono">{d.field.toFixed(0)}</b> mG</span></div>
      {d.ofs.map((o, i) => (Number.isFinite(o) ? <Bar key={i} label={`Mag ${i + 1}`} value={o} max={1000} color={o > 600 ? 'var(--crit)' : o > 300 ? 'var(--warn)' : 'var(--ok)'} right={`${o.toFixed(0)}`} /> : null))}
      <div className="tiny dim">offset length (warn &gt;300, bad &gt;600); field 200–700 mG typical</div>
    </div>
  )
}

function SensorMatrixW() {
  const sys = useV((s) => ({ ...s.sys }), { hz: 2 })
  if (!sys) return NO_VEHICLE
  const names = registry.enums.get('MAV_SYS_STATUS_SENSOR')?.entries ?? []
  const shown = names.filter((e) => sys.present & e.value)
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(92px, 1fr))', gap: 4 }}>
      {shown.map((e) => { const en = !!(sys.enabled & e.value), ok = !!(sys.health & e.value); return <div key={e.value} className={cls('tiny', !ok && en && 'pulse')} style={{ padding: '3px 5px', borderRadius: 6, background: !en ? 'var(--btn-bg)' : ok ? 'color-mix(in srgb, var(--ok) 20%, transparent)' : 'color-mix(in srgb, var(--crit) 30%, transparent)', color: !en ? 'var(--text-dim)' : undefined, transition: 'background .5s' }}>{e.name.replace(/^MAV_SYS_STATUS_(SENSOR_)?/, '').replace(/_/g, ' ').toLowerCase()}</div> })}
      {!shown.length && <div className="dim small">No sensor status received.</div>}
    </div>
  )
}

function RcBarsW() {
  const rc = useV((s) => s.rc.channels, { hz: 15 }) ?? []
  return <div className="col" style={{ gap: 2 }}>{rc.slice(0, 16).map((p, i) => <Bar key={i} label={`CH${i + 1}`} value={p - 800} max={1400} right={p} />)}{!rc.length && <div className="dim small">No RC input</div>}</div>
}

function SticksW() {
  const rc = useV((s) => s.rc.channels.slice(0, 4), { hz: 20 }) ?? []
  const n = (x?: number) => (x ? Math.max(-1, Math.min(1, (x - 1500) / 500)) : 0)
  const Stick = ({ x, y }: { x: number; y: number }) => <svg viewBox="-30 -30 60 60" style={{ width: '100%', height: '100%' }}><rect x={-28} y={-28} width={56} height={56} rx={10} fill="var(--input-bg)" stroke="var(--border-strong)" /><line x1={-28} x2={28} y1={0} y2={0} stroke="var(--border)" /><line y1={-28} y2={28} x1={0} x2={0} stroke="var(--border)" /><circle cx={x * 22} cy={-y * 22} r={6} fill="var(--accent)" style={{ transition: 'cx .06s, cy .06s' }} /></svg>
  return <div className="row" style={{ height: '100%', gap: 6 }}><div className="grow" style={{ height: '100%' }}><Stick x={n(rc[3])} y={n(rc[2])} /></div><div className="grow" style={{ height: '100%' }}><Stick x={n(rc[0])} y={-n(rc[1])} /></div></div>
}

function MotorsW() {
  const out = useV((s) => s.servo.slice(0, 8), { hz: 10 }) ?? []
  const armed = useV((s) => s.armed)
  const n = Math.max(4, out.filter((x) => x > 0).length)
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(4, n)}, 1fr)`, gap: 6, height: '100%' }}>
      {Array.from({ length: n }, (_, i) => { const p = Math.max(0, Math.min(1, ((out[i] ?? 1000) - 1000) / 1000)); return (
        <div key={i} className="col" style={{ alignItems: 'center', gap: 2 }}>
          <svg viewBox="-20 -20 40 40" style={{ width: '100%', maxHeight: 60 }}><circle r={17} fill="none" stroke="var(--border-strong)" /><g className={armed && p > 0.05 ? 'ms-spin' : ''} style={{ animationDuration: `${Math.max(0.08, 1.2 - p)}s` }}><line x1={-15} x2={15} stroke="var(--accent)" strokeWidth={3} strokeLinecap="round" /><line y1={-15} y2={15} stroke="var(--accent)" strokeWidth={3} strokeLinecap="round" opacity={0.5} /></g></svg>
          <Bar value={p * 100} right={out[i] ?? '—'} />
        </div>
      ) })}
    </div>
  )
}

function ServosW() {
  const out = useV((s) => s.servo.slice(0, 16), { hz: 10 }) ?? []
  return <div className="col" style={{ gap: 2 }}>{out.map((p, i) => <Bar key={i} label={`S${i + 1}`} value={p - 800} max={1400} right={p} />)}{!out.length && <div className="dim small">No servo output data</div>}</div>
}

function ActionTiles({ items }: { items: { label: string; cmd: string; args?: any; on?: boolean }[] }) {
  return <div className="row wrap" style={{ gap: 4 }}>{items.map((it, i) => <button key={i} className={cls('btn sm', it.on && 'active')} onClick={() => bus.run(it.cmd, it.args ?? {}).then(() => toast('ok', it.label)).catch((e) => !/cancelled/.test(e.message) && toast('crit', it.label, e.message))}>{it.label}</button>)}</div>
}

function RelaysW() {
  const [st, setSt] = useState<Record<number, boolean>>({})
  return <div className="row wrap" style={{ gap: 4 }}>{[0, 1, 2, 3, 4, 5].map((r) => <button key={r} className={cls('btn sm', st[r] && 'active')} onClick={() => bus.run('vehicle.relay', { relay: r, on: !st[r] }).then(() => setSt({ ...st, [r]: !st[r] })).catch((e) => toast('crit', 'Relay', e.message))}>Relay {r} {st[r] ? 'ON' : 'off'}</button>)}<div className="tiny dim">state shown is the last command sent</div></div>
}

function GimbalW() {
  const g = useV((s) => s.gimbal, { hz: 10 })
  return <div className="col" style={{ gap: 3 }}>{g ? <><Bar label="Pitch" color={axisVar('pitch')} value={g.pitch + 90} max={135} right={`${g.pitch.toFixed(0)}°`} /><Bar label="Yaw" color={axisVar('yaw')} value={g.yaw + 180} max={360} right={`${g.yaw.toFixed(0)}°`} /><Bar label="Roll" color={axisVar('roll')} value={g.roll + 45} max={90} right={`${g.roll.toFixed(0)}°`} /></> : <div className="dim small">No gimbal attitude</div>}<ActionTiles items={[{ label: 'Centre', cmd: 'vehicle.gimbal', args: { pitch: 0, yaw: 0 } }, { label: 'Down', cmd: 'vehicle.gimbal', args: { pitch: -90, yaw: 0 } }]} /></div>
}

function CameraW() {
  const c = useV((s) => s.camera, { hz: 2 })
  return <div className="col" style={{ gap: 4 }}><div className="row"><span className={cls('badge', c?.recording ? 'crit pulse' : '')}>{c?.recording ? <><span className="dot" />REC</> : 'idle'}</span><span className="small">{c?.imageCount ?? 0} photos</span></div><ActionTiles items={[{ label: 'Photo', cmd: 'vehicle.cameraTrigger' }, { label: 'Rec', cmd: 'vehicle.videoStart' }, { label: 'Stop', cmd: 'vehicle.videoStop' }]} /></div>
}

function ConsoleW({ alerts }: { alerts?: boolean }) {
  const msgs = useV((s) => s.statustext.slice(-60), { hz: 2, eq: (a, b) => a?.length === b?.length && a?.[a.length - 1] === b?.[b.length - 1] }) ?? []
  const pre = useV((s) => (s.armed ? [] : s.prearm.messages.slice(0, 4)), { hz: 1 }) ?? []
  const list = alerts ? [...pre.map((t) => ({ severity: 4, text: `PreArm: ${t}`, time: 0 })), ...msgs.filter((m) => m.severity <= 4).reverse()] : [...msgs].reverse()
  return <div className="col" style={{ gap: 2, height: '100%', overflow: 'auto' }}>{list.slice(0, 40).map((m, i) => <div key={`${m.time}-${i}`} className="tiny ms-slide" style={{ color: m.severity <= 2 ? 'var(--crit-text)' : m.severity <= 4 ? 'var(--warn-text)' : 'var(--text)' }}>{m.time ? <span className="faint">{new Date(m.time).toLocaleTimeString()} </span> : null}{m.text}</div>)}{!list.length && <div className="dim small">{alerts ? 'No active alerts' : 'No messages'}</div>}</div>
}

function MissionListW() {
  const items = usePlan((s) => s.items)
  const cur = useV((s) => s.mission.current) ?? 0
  return <div className="col" style={{ gap: 1, overflow: 'auto', height: '100%' }}>{items.map((it, i) => <div key={it.id} className={cls('tiny row', cur === i + 1 && 'warn')} style={{ padding: '2px 4px', borderRadius: 4, background: cur === i + 1 ? 'color-mix(in srgb, var(--accent) 18%, transparent)' : undefined }}><b className="mono">{i + 1}</b><span className="grow">{commandName(it.command)}</span>{hasPosition(it.command) && <span className="mono faint">{it.z.toFixed(0)} m</span>}</div>)}{!items.length && <div className="dim small">No mission planned</div>}</div>
}

function ParamEditW({ w }: WP) {
  const name = w.cfg.param ?? 'WPNAV_SPEED'
  const val = useV((_s, v) => v.params.get(name), { hz: 2 })
  const [txt, setTxt] = useState('')
  useEffect(() => setTxt(val !== undefined ? String(val) : ''), [val])
  return <div className="col" style={{ gap: 4 }}><input className="input sm mono" defaultValue={name} onBlur={(e) => myscreen.updateWidget(w.id, (x) => ({ ...x, cfg: { ...x.cfg, param: e.target.value.toUpperCase() } }))} /><div className="row"><input className="input sm mono grow" value={txt} onChange={(e) => setTxt(e.target.value)} /><button className="btn sm primary" disabled={val === undefined || txt === String(val)} onClick={() => writeParam(name, Number(txt))}>Write</button></div>{val === undefined && <div className="tiny dim">Parameter not found on this vehicle</div>}</div>
}

function ModeButtonsW() {
  const fw = useV((s) => s.firmware), vc = useV((s) => s.vclass), mode = useV((s) => s.mode)
  const modes = fw && vc ? modeTable(fw, vc).filter((m) => m.primary) : []
  return <div className="row wrap" style={{ gap: 4 }}>{modes.map((m) => <button key={m.key} className={cls('btn sm', m.name === mode && 'active')} onClick={() => bus.run('vehicle.setMode', { mode: m.key }).catch((e) => !/cancelled/.test(e.message) && toast('crit', 'Mode', e.message))}>{m.name}</button>)}{!modes.length && <div className="dim small">Connect a vehicle</div>}</div>
}

function CmdButtonsW({ w }: WP) {
  const list: string[] = w.cfg.extra?.commands ?? ['vehicle.arm', 'vehicle.takeoff', 'vehicle.rtl', 'vehicle.land', 'vehicle.pause', 'vehicle.disarm']
  return <ActionTiles items={list.map((id) => ({ label: bus.get(id)?.title ?? id, cmd: id }))} />
}

function TimelineW() {
  const msgs = useV((s) => s.statustext.slice(-80), { hz: 1, eq: (a, b) => a?.length === b?.length && a?.[a.length - 1] === b?.[b.length - 1] }) ?? []
  if (!msgs.length) return <div className="dim small">No events yet</div>
  const t0 = msgs[0].time, t1 = Math.max(t0 + 1, msgs[msgs.length - 1].time)
  return <svg viewBox="0 0 300 50" style={{ width: '100%', height: '100%' }} preserveAspectRatio="none"><line x1={0} x2={300} y1={25} y2={25} stroke="var(--border-strong)" />{msgs.map((m, i) => <circle key={i} cx={((m.time - t0) / (t1 - t0)) * 290 + 5} cy={25} r={m.severity <= 3 ? 5 : 3} fill={m.severity <= 3 ? 'var(--crit)' : m.severity <= 4 ? 'var(--warn)' : 'var(--accent)'}><title>{new Date(m.time).toLocaleTimeString()} {m.text}</title></circle>)}</svg>
}

function VideoW({ w }: WP) {
  const feeds = useSettings((s) => s.video.feeds)
  const idx = w.cfg.extra?.feed ?? 0
  const [mod, setMod] = useState<any>(null)
  useEffect(() => { import('../video/VideoPanel').then(setMod) }, [])
  const f = feeds[idx]
  // a disabled feed is never opened (a second FFmpeg on the same UDP port can't bind and would retry forever)
  if (!f || !f.enabled) return <div className="col dim small" style={{ justifyContent: 'center', height: '100%', alignItems: 'center' }}>{f ? 'Feed disabled — enable it in Video.' : `No video feed ${idx + 1}.`}<button className="btn sm" onClick={() => useApp.getState().open('video')}>Configure feeds</button></div>
  return mod ? <div style={{ height: '100%' }}><mod.FeedTile feed={f} big={false} onBig={() => useApp.getState().open('video')} /></div> : null
}

function NotesW({ w }: WP) {
  const [txt, setTxt] = useState<string>(w.cfg.extra?.text ?? '')
  return <textarea className="input" style={{ width: '100%', height: '100%', resize: 'none', fontSize: '.92em' }} value={txt} placeholder="Notes / checklist…" onChange={(e) => setTxt(e.target.value)} onBlur={() => myscreen.updateWidget(w.id, (x) => ({ ...x, cfg: { ...x.cfg, extra: { ...x.cfg.extra, text: txt } } }))} />
}

function ClockW() {
  const [, t] = useState(0)
  useEffect(() => { const i = setInterval(() => t((x) => x + 1), 1000); return () => clearInterval(i) }, [])
  const tf = useSettings((s) => s.timeFormat)
  const d = new Date()
  return <div className="col" style={{ justifyContent: 'center', height: '100%' }}><b className="mono" style={{ fontSize: '1.7em' }}>{d.toLocaleTimeString([], { hour12: tf === '12h' })}</b><span className="mono tiny dim">UTC {d.toISOString().slice(11, 19)}</span></div>
}

function TimerW() {
  const d = useV((s) => ({ t: s.flightTime, odo: s.odometer, armed: s.armed }), { hz: 2 })
  return <div className="col" style={{ justifyContent: 'center', height: '100%' }}><b className={cls('mono', d?.armed && 'warn')} style={{ fontSize: '1.7em' }}>{fmtDuration(d?.t ?? 0)}</b><span className="mono tiny dim">{((d?.odo ?? 0) / 1000).toFixed(2)} km flown</span></div>
}

function ExprW({ w }: WP) {
  const { v, decimals } = useValue(w.cfg)
  const [err, setErr] = useState('')
  useEffect(() => { try { if (w.cfg.expr) compileExpr(w.cfg.expr); setErr('') } catch (e) { setErr((e as Error).message) } }, [w.cfg.expr])
  if (!w.cfg.expr) return <div className="dim small">Set an expression in the widget settings, e.g. <span className="mono">battery_voltage / 4</span> or <span className="mono">groundspeed * 3.6</span></div>
  return <div className="col" style={{ justifyContent: 'center', height: '100%' }}><Num v={v} decimals={decimals} className={level(v, w.cfg)} style={{ fontSize: '1.85em', fontWeight: 700 }} /><span className="tiny dim mono ellipsis">{err || w.cfg.expr}</span></div>
}

function MavFieldW({ w }: WP) {
  const { v, decimals } = useValue(w.cfg)
  if (!w.cfg.message || !w.cfg.field) return <div className="dim small">Choose a MAVLink message and field in the widget settings (e.g. VFR_HUD · throttle).</div>
  return <div className="col" style={{ justifyContent: 'center', height: '100%' }}><Num v={v} decimals={decimals} className={level(v, w.cfg)} style={{ fontSize: '1.85em', fontWeight: 700 }} /><span className="tiny dim mono">{w.cfg.message}.{w.cfg.field}</span></div>
}

function ChartW({ w }: WP) {
  const sigs = (w.cfg.signals?.length ? w.cfg.signals : [w.cfg.signal ?? 'alt_rel']).slice(0, 4)
  // roll/pitch/yaw keep their axis colour whichever slot they're in; chart-1..3 equal the axis colours, so next to an
  // axis signal the other signals take chart-4..6 (at most 3 of them alongside one axis), else the series in order
  const axis = sigs.some((id) => axisToken(id))
  let next = axis ? 4 : 1
  const colors = sigs.map((id) => token(axisToken(id) ?? `chart-${next++}`))
  const sample = (i: number) => () => { const v = gcs.active; const s = SIGNALS.get(sigs[i] ?? ''); return v && s ? s.get(v.state, v) : NaN }
  const rate = w.cfg.refreshHz ?? 10
  const h0 = useHistory(sample(0), 300, rate), h1 = useHistory(sample(1), 300, rate), h2 = useHistory(sample(2), 300, rate), h3 = useHistory(sample(3), 300, rate)
  const hist = [h0, h1, h2, h3]
  return (
    <div className="col" style={{ height: '100%', gap: 2 }}>
      <div className="row wrap" style={{ gap: 8 }}>{sigs.map((id, i) => <span key={id} className="tiny row" style={{ gap: 4 }}><span className="dot" style={{ color: colors[i] }} />{SIGNALS.get(id)?.label ?? id} <b className="mono">{Number.isFinite(hist[i][hist[i].length - 1]) ? hist[i][hist[i].length - 1].toFixed(1) : '—'}</b></span>)}</div>
      <div className="grow" style={{ position: 'relative' }}>{sigs.map((id, i) => <div key={id} style={{ position: 'absolute', inset: 0 }}><Spark data={hist[i]} color={colors[i]} h={100} /></div>)}</div>
    </div>
  )
}

function HistogramW({ w }: WP) {
  const id = w.cfg.signal ?? 'vibe_z'
  const hist = useHistory(() => { const v = gcs.active; const s = SIGNALS.get(id); return v && s ? s.get(v.state, v) : NaN }, 600, 10)
  const d = hist.filter(Number.isFinite)
  if (d.length < 5) return <div className="dim small">Collecting {SIGNALS.get(id)?.label ?? id}…</div>
  const lo = Math.min(...d), hi = Math.max(...d), bins = 20, cnt = new Array(bins).fill(0)
  for (const x of d) cnt[Math.min(bins - 1, Math.floor(((x - lo) / (hi - lo || 1)) * bins))]++
  const mx = Math.max(...cnt)
  return <div className="col" style={{ height: '100%' }}><span className="tiny dim">{SIGNALS.get(id)?.label} · {lo.toFixed(1)}–{hi.toFixed(1)}</span><div className="row grow" style={{ alignItems: 'flex-end', gap: 1 }}>{cnt.map((c, i) => <div key={i} style={{ flex: 1, height: `${(c / mx) * 100}%`, background: 'var(--accent)', borderRadius: '2px 2px 0 0', transition: 'height .3s' }} />)}</div></div>
}

function fftMag(x: number[]): number[] {
  let N = 1; while (N * 2 <= x.length) N *= 2
  if (N < 16) return []
  const re = x.slice(-N).map((v, i, a) => (v - a.reduce((s, y) => s + y, 0) / N) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)))), im = new Array(N).fill(0)
  for (let i = 1, j = 0; i < N; i++) { let bit = N >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]] } }
  for (let len = 2; len <= N; len <<= 1) { const ang = (-2 * Math.PI) / len; for (let i = 0; i < N; i += len) for (let k = 0; k < len / 2; k++) { const wr = Math.cos(ang * k), wi = Math.sin(ang * k), a = i + k, b = a + len / 2; const vr = re[b] * wr - im[b] * wi, vi = re[b] * wi + im[b] * wr; re[b] = re[a] - vr; im[b] = im[a] - vi; re[a] += vr; im[a] += vi } }
  return re.slice(0, N / 2).map((r, i) => Math.hypot(r, im[i]))
}

function FftW({ w }: WP) {
  const id = w.cfg.signal ?? 'vibe_z'
  const hz = w.cfg.refreshHz ?? 25
  const hist = useHistory(() => { const v = gcs.active; if (!v) return NaN; if (id === 'imu_ax') return v.state.imu.xacc; const s = SIGNALS.get(id); return s ? s.get(v.state, v) : NaN }, 256, hz)
  const mag = fftMag(hist.map((x) => (Number.isFinite(x) ? x : 0)))
  if (!mag.length) return <div className="dim small">Collecting samples ({hist.length}/32)…</div>
  const mx = Math.max(...mag.slice(1)) || 1, peak = mag.slice(1).indexOf(mx) + 1
  return <div className="col" style={{ height: '100%' }}><span className="tiny dim">{SIGNALS.get(id)?.label ?? id} · sampled {hz} Hz · peak ≈ {((peak * hz) / (mag.length * 2)).toFixed(1)} Hz</span><div className="row grow" style={{ alignItems: 'flex-end', gap: 1 }}>{mag.slice(1).map((m, i) => <div key={i} style={{ flex: 1, height: `${(m / mx) * 100}%`, background: i + 1 === peak ? 'var(--warn)' : 'var(--accent-2)' }} />)}</div><span className="tiny faint">For high-frequency gyro noise use Logs → FFT / notch wizard (batch sampling).</span></div>
}

function XyW({ w }: WP) {
  const [xs, ys] = w.cfg.signals?.length === 2 ? w.cfg.signals : ['roll', 'pitch']
  const pts = useHistory<[number, number]>(() => { const v = gcs.active; const a = SIGNALS.get(xs), b = SIGNALS.get(ys); return v && a && b ? [a.get(v.state, v), b.get(v.state, v)] : [NaN, NaN] }, 200, 10)
  const xy = pts.filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))
  if (xy.length < 2) return <div className="dim small">{SIGNALS.get(xs)?.label} vs {SIGNALS.get(ys)?.label}</div>
  const xsV = xy.map((p) => p[0]), ysV = xy.map((p) => p[1])
  const x0 = Math.min(...xsV), x1 = Math.max(...xsV), y0 = Math.min(...ysV), y1 = Math.max(...ysV)
  return <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%' }}><rect width={100} height={100} fill="var(--input-bg)" rx={6} />{xy.map(([x, y], i) => <circle key={i} cx={5 + ((x - x0) / (x1 - x0 || 1)) * 90} cy={95 - ((y - y0) / (y1 - y0 || 1)) * 90} r={1.4} fill="var(--accent)" opacity={0.2 + (0.8 * i) / xy.length} />)}<text x={50} y={99} fontSize={4} textAnchor="middle" fill="var(--text-dim)">{SIGNALS.get(xs)?.label ?? xs}</text><text x={2} y={50} fontSize={4} fill="var(--text-dim)" transform="rotate(-90 2 50)">{SIGNALS.get(ys)?.label ?? ys}</text></svg>
}

function ImageW({ w, edit }: WP) {
  const src = w.cfg.extra?.src
  const pick = async () => { const f = await openFile([{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'svg', 'webp', 'gif'] }]); if (!f) return; if (f.data.length > 2_000_000) { toast('warn', 'Image too large', 'Use an image under 2 MB.'); return } const ext = f.name.split('.').pop()!.toLowerCase(); const b64 = btoa(Array.from(f.data, (c) => String.fromCharCode(c)).join('')); myscreen.updateWidget(w.id, (x) => ({ ...x, cfg: { ...x.cfg, extra: { ...x.cfg.extra, src: `data:image/${ext === 'svg' ? 'svg+xml' : ext === 'jpg' ? 'jpeg' : ext};base64,${b64}` } } })) }
  return src ? <img src={src} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} onDoubleClick={edit ? pick : undefined} /> : <div className="col" style={{ height: '100%', alignItems: 'center', justifyContent: 'center' }}><button className="btn sm" onClick={pick}>Choose image / logo</button></div>
}

function AiW() {
  const [txt, setTxt] = useState('')
  const all = useAi((s) => s.messages)
  const msgs = all.filter((m) => m.role !== 'tool').slice(-6)
  return <div className="col" style={{ height: '100%', gap: 4 }}><div className="grow col" style={{ overflow: 'auto', gap: 3 }}>{msgs.map((m) => <div key={m.id} className={cls('tiny', m.role === 'user' ? 'bold' : 'dim')}>{m.role === 'user' ? '› ' : ''}{m.content.slice(0, 300)}</div>)}{!msgs.length && <div className="tiny dim">Ask Skynox AI anything…</div>}</div><form className="row" onSubmit={(e) => { e.preventDefault(); if (txt.trim()) { ask(txt.trim()); setTxt('') } }}><input className="input sm grow" value={txt} onChange={(e) => setTxt(e.target.value)} placeholder="Ask…" /></form></div>
}

async function getJson(url: string): Promise<any> {
  const r = await fetch(url); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json()
}
function usePos() { return useV((s) => (s.pos.valid ? { lat: +s.pos.lat.toFixed(2), lon: +s.pos.lon.toFixed(2) } : s.home ? { lat: +s.home.lat.toFixed(2), lon: +s.home.lon.toFixed(2) } : null), { hz: 0.2 }) }

function WeatherW() {
  const pos = usePos()
  const [d, setD] = useState<any>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    if (!pos) return
    getJson(`https://api.open-meteo.com/v1/forecast?latitude=${pos.lat}&longitude=${pos.lon}&current=temperature_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation,cloud_cover&hourly=wind_speed_10m,precipitation_probability&forecast_hours=6&wind_speed_unit=ms`).then(setD).catch((e) => setErr(e.message))
    const t = setInterval(() => getJson(`https://api.open-meteo.com/v1/forecast?latitude=${pos.lat}&longitude=${pos.lon}&current=temperature_2m,wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation,cloud_cover&wind_speed_unit=ms`).then(setD).catch(() => {}), 15 * 60e3)
    return () => clearInterval(t)
  }, [pos?.lat, pos?.lon])
  if (!pos) return <Empty icon={<MapPinOff size={18} />} title="No position"><span className="tiny">Needs a vehicle or home position</span></Empty>
  if (err) return <Empty icon={<CloudOff size={18} />} title="Weather unavailable"><span className="tiny">Offline or service unreachable ({err})</span></Empty>
  if (!d) return <div className="dim small">Loading forecast…</div>
  const c = d.current
  return <div className="col" style={{ gap: 2 }}><div className="row"><b className="mono" style={{ fontSize: '1.54em' }}>{c.temperature_2m?.toFixed(0)}°C</b><span className="small">wind <b>{c.wind_speed_10m?.toFixed(1)}</b> m/s ({Math.round(c.wind_direction_10m)}°) gusts {c.wind_gusts_10m?.toFixed(1)}</span></div><span className="tiny dim">clouds {c.cloud_cover}% · rain {c.precipitation} mm · Open-Meteo</span>{d.hourly && <Spark data={d.hourly.wind_speed_10m} h={26} />}</div>
}

function SunW() {
  const pos = usePos()
  if (!pos) return <div className="dim small">Needs a position</div>
  const now = new Date(), rad = Math.PI / 180
  const day = Math.floor((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(now.getFullYear(), 0, 0)) / 864e5)
  const decl = 23.44 * Math.sin(rad * (360 / 365) * (day - 81))
  const ha = Math.acos(Math.max(-1, Math.min(1, (Math.sin(-0.833 * rad) - Math.sin(pos.lat * rad) * Math.sin(decl * rad)) / (Math.cos(pos.lat * rad) * Math.cos(decl * rad))))) / rad
  const b = (360 / 365) * (day - 81) * rad, eot = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b)
  const noonUtc = 12 - pos.lon / 15 - eot / 60
  const toLocal = (h: number) => { const d = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) + h * 3600e3); return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }
  const moon = ((now.getTime() / 864e5 - 10956.3) % 29.530588 + 29.530588) % 29.530588
  return <div className="col" style={{ gap: 2 }}><span className="small row" style={{ gap: 4 }}><Sun size={14} aria-hidden />rise <b>{toLocal(noonUtc - ha / 15)}</b> · set <b>{toLocal(noonUtc + ha / 15)}</b></span><span className="tiny dim">civil dusk ≈ {toLocal(noonUtc + ha / 15 + 0.5)} · moon {moon < 1.8 || moon > 27.7 ? 'new' : moon < 14.8 && moon > 13 ? 'full' : moon < 14.8 ? 'waxing' : 'waning'} ({Math.round((moon / 29.53) * 100)}%)</span></div>
}

function KpW() {
  const [kp, setKp] = useState<number | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => { getJson('https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json').then((d) => setKp(Number(d[d.length - 1][1]))).catch((e) => setErr(e.message)) }, [])
  if (err) return <Empty icon={<CloudOff size={18} />} title="Kp index unavailable"><span className="tiny">Offline or service unreachable ({err})</span></Empty>
  if (kp === null) return <div className="dim small">Loading…</div>
  return <div className="col"><b className={cls('mono', kp >= 6 ? 'crit' : kp >= 5 ? 'warn' : 'ok')} style={{ fontSize: '1.85em' }}>Kp {kp.toFixed(1)}</b><span className="tiny dim">{kp >= 6 ? 'Strong storm: GPS accuracy may degrade' : kp >= 5 ? 'Minor storm: watch GPS' : 'Quiet: GPS unaffected'} · NOAA SWPC</span></div>
}

function AdsbW() {
  const list = useV((s) => Object.values(s.adsb).map((a) => ({ ...a, d: s.pos.valid ? Math.hypot((a.lat - s.pos.lat) * 111320, (a.lon - s.pos.lon) * 111320 * Math.cos((s.pos.lat * Math.PI) / 180)) : NaN, dz: a.alt - s.pos.alt })).sort((a, b) => a.d - b.d).slice(0, 12), { hz: 1 }) ?? []
  return <div className="col" style={{ gap: 2, overflow: 'auto', height: '100%' }}>{list.map((a) => <div key={a.icao} className={cls('tiny row', a.d < 2000 && Math.abs(a.dz) < 300 && 'crit')}><b className="mono">{a.callsign || a.icao.toString(16)}</b><span className="grow mono">{Number.isFinite(a.d) ? `${(a.d / 1000).toFixed(1)} km` : ''}</span><span className="mono">{a.dz >= 0 ? '+' : ''}{a.dz.toFixed(0)} m</span><span className="mono faint">{a.speed.toFixed(0)} m/s</span></div>)}{!list.length && <div className="dim small">No ADS-B traffic</div>}</div>
}

function PrearmW() {
  const d = useV((s) => ({ armed: s.armed, ok: s.prearm.ok, msgs: s.prearm.messages.slice(0, 5) }), { hz: 1 })
  if (!d) return NO_VEHICLE
  return (
    <div className="col" style={{ gap: 3 }}>
      <div className="row" style={{ gap: 6 }}><span className={cls('badge', d.armed ? 'warn' : d.ok ? 'ok' : 'crit')}>{d.armed ? 'ARMED' : d.ok ? 'READY TO ARM' : 'NOT READY'}</span>
        {!d.armed && !d.ok && <button className="btn xs primary" style={{ marginLeft: 'auto' }} onPointerDown={(e) => e.stopPropagation()} onClick={() => useApp.getState().open('diagnostics')}>Fix issues</button>}</div>
      {!d.armed && d.msgs.map((m, i) => <div key={i} className="tiny warn">• {m}</div>)}
    </div>
  )
}

function GripperW() { return <ActionTiles items={[{ label: 'Grab', cmd: 'vehicle.gripper', args: { action: 'grab' } }, { label: 'Release', cmd: 'vehicle.gripper', args: { action: 'release' } }, { label: 'Payload drop', cmd: 'vehicle.payloadRelease' }]} /> }
function ParachuteW() { const en = useV((_s, v) => v.params.get('CHUTE_ENABLED')); return <div className="col"><span className={cls('badge', en ? 'ok' : '')}>{en === undefined ? 'not configured' : en ? 'enabled' : 'disabled'}</span><ActionTiles items={[{ label: 'Enable', cmd: 'vehicle.parachute', args: { action: 'enable' } }, { label: 'RELEASE', cmd: 'vehicle.parachute', args: { action: 'release' } }]} /></div> }
function GearW() {
  // output whose SERVOx_FUNCTION is 29 (landing gear); 0 = none configured / params not loaded
  const out = useV((_s, v) => { for (let i = 1; i <= 32; i++) if (v.params.get(`SERVO${i}_FUNCTION`) === 29) return i; return 0 }, { hz: 1 }) ?? 0
  if (!out) return <div className="dim small">No output set to landing gear (SERVOx_FUNCTION = 29)</div>
  return <div className="col"><span className="tiny dim">Landing gear on servo {out}</span><ActionTiles items={[{ label: 'Gear up', cmd: 'vehicle.servo', args: { servo: out, pwm: 1900 } }, { label: 'Gear down', cmd: 'vehicle.servo', args: { servo: out, pwm: 1100 } }]} /></div>
}

const RENDER: Record<string, (p: WP) => ReactNode> = {
  value: (p) => <ValueW {...p} />, text: (p) => <TextW {...p} />, attitude3d: () => <Attitude3dW />, horizon: () => <HorizonW />, compass: () => <CompassW />, hsi: () => <CompassW hsi />,
  altimeter: (p) => <DialW {...p} />, asi: (p) => <DialW {...p} />, vario: (p) => <DialW {...p} />, gmeter: (p) => <DialW {...p} />, tacho: (p) => <DialW {...p} />, gauge: (p) => <DialW {...p} />,
  turn: () => <TurnW />, slip: () => <SlipW />, cells: () => <CellsW />, battery2: () => <CellsW second />, map: (p) => <MapW {...p} />, map3d: (p) => <MapW {...p} />,
  ekf: () => <EkfW />, vibration: () => <VibeW />, compasshealth: () => <CompassHealthW />, sensormatrix: () => <SensorMatrixW />, rcbars: () => <RcBarsW />, sticks: () => <SticksW />,
  motors: () => <MotorsW />, servos: () => <ServosW />, relays: () => <RelaysW />, gripper: () => <GripperW />, gimbal: () => <GimbalW />, camera: () => <CameraW />, parachute: () => <ParachuteW />, gear: () => <GearW />,
  console: () => <ConsoleW />, alerts: () => <ConsoleW alerts />, missionlist: () => <MissionListW />, paramedit: (p) => <ParamEditW {...p} />, modebuttons: () => <ModeButtonsW />, cmdbuttons: (p) => <CmdButtonsW {...p} />,
  timeline: () => <TimelineW />, video: (p) => <VideoW {...p} />, notes: (p) => <NotesW {...p} />, clock: () => <ClockW />, timer: () => <TimerW />, expression: (p) => <ExprW {...p} />, mavfield: (p) => <MavFieldW {...p} />,
  chart: (p) => <ChartW {...p} />, histogram: (p) => <HistogramW {...p} />, fft: (p) => <FftW {...p} />, xy: (p) => <XyW {...p} />, image: (p) => <ImageW {...p} />, ai: () => <AiW />,
  weather: () => <WeatherW />, sun: () => <SunW />, kp: () => <KpW />, adsb: () => <AdsbW />, prearm: () => <PrearmW />,
}

/** Stale = no heartbeat for staleSec (default 5 s) — the widget dims and shows "STALE". */
function useStale(sec: number) { return useV((s) => !s.connected || (s.lastHeartbeat > 0 && Date.now() - s.lastHeartbeat > sec * 1000), { hz: 1 }) ?? false }

export function WidgetBody({ w, edit }: { w: WidgetInst; edit: boolean }) {
  const c = CATALOG_MAP.get(w.type)
  const stale = useStale(w.cfg.staleSec ?? 5)
  const hasVehicle = useV(() => true) ?? false
  if (!c) return <div className="crit small">Unknown widget {w.type}</div>
  const r = RENDER[c.kind]
  return (
    <div className={cls('ms-body', stale && 'stale')} style={{ height: '100%' }}>
      {r ? r({ w, c, edit }) : <div className="dim small">{c.name}</div>}
      {stale && hasVehicle && <span className="ms-stale">STALE</span>}
    </div>
  )
}

export { signalList }
