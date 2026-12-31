import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { explainLinkError } from '../state/console'
import { useReserve } from '../services/batteryReserve'
import { Bell, Mic, Settings, Search, Plug, Satellite, Radio, Activity, ShieldCheck, ShieldAlert, Timer, Clock, ChevronDown, Cpu, X, Plane, Route, Wrench, ChartLine, SlidersHorizontal, Keyboard, Info, Users, GraduationCap, Moon, Sun, LogOut, Sparkles } from 'lucide-react'
import { useAuth } from '../auth/authStore'
import '../auth/auth.css'
import { useV, useActiveVehicle } from '../hooks/useVehicle'
import { gcs, useApp } from '../state/app'
import { toggleTheme, useSettings } from '../state/settings'
import { batteryChip, chipAria, ekfChip, EMPTY_LINK_STATS, gpsChip, isQuiet, linkChip, nextLinkStats, prearmChip, radioChip, type LinkStats, type Tone } from './statusModel'
import { fmtDuration } from '../../core/units'
import { registry } from '../../core/mavlink'
import { Button, cls } from '../components/ui'
import { BrandMark } from '../components/Brand'
import { activeNav, navTab, shortLink, popoverEscape, focusStep, type NavId } from './nav'
import { toggleShortcuts } from '../components/Shortcuts'

/** Dropdown anchored to a control, rendered on <body> and kept fully inside the window; opens upward from the lower half (status strip). */
function Popover({ anchor, open, onClose, width, align = 'right', children }: { anchor: RefObject<HTMLElement | null>; open: boolean; onClose: () => void; width: number; align?: 'left' | 'right'; children: ReactNode }) {
  const pop = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; maxH: number; w: number } | null>(null)
  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const r = anchor.current?.getBoundingClientRect()
      if (!r) return
      const vw = window.innerWidth, vh = window.innerHeight, m = 8
      const w = Math.min(width, vw - 2 * m)
      const left = Math.min(Math.max(m, align === 'right' ? r.right - w : r.left), vw - w - m)
      if (r.top > vh / 2) { setPos({ left, bottom: vh - r.top + 6, w, maxH: Math.max(120, r.top - 6 - m) }); return }
      const top = Math.min(r.bottom + 6, vh - 120)
      setPos({ left, top, w, maxH: Math.max(120, vh - top - m) })
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [open, width, align])
  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => { const t = e.target as Node; if (!pop.current?.contains(t) && !anchor.current?.contains(t)) onClose() }
    const key = (e: KeyboardEvent) => popoverEscape(e, onClose, () => anchor.current?.querySelector<HTMLElement>('button')?.focus())
    document.addEventListener('pointerdown', down, true)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('pointerdown', down, true); document.removeEventListener('keydown', key) }
  }, [open, onClose])
  if (!open || !pos) return null
  return createPortal(<div ref={pop} className={cls('glass tb-pop', pos.bottom !== undefined && 'up')} style={{ left: pos.left, top: pos.top, bottom: pos.bottom, width: pos.w, maxHeight: pos.maxH }}>{children}</div>, document.body)
}

function SigBars({ level, color }: { level: number; color: string }) {
  return <span className="sigbars" style={{ color }}>{[0, 1, 2, 3].map((i) => <i key={i} className={i < level ? 'on' : ''} style={{ height: 4 + i * 3 }} />)}</span>
}

/** One status chip. Normal (ok / idle) is quiet: icon + short value; warn / crit add the label and a tinted background
 *  (statusModel). Every chip is focusable, so its tooltip (all the detail) is reachable by keyboard, and carries an
 *  aria-label with its label and value. Click / Enter opens the related screen. */
function Chip({ tone, icon, label, value, tip, onClick, className, children, aria }: { tone: Tone; icon: ReactNode; label: ReactNode; value: ReactNode; tip?: string; onClick?: () => void; className?: string; children?: ReactNode; aria: string }) {
  return (
    <div className={cls('tb-item chip', `tone-${tone}`, isQuiet(tone) && 'quiet', onClick && 'clickable', className)} onClick={onClick} data-tip={tip} role={onClick ? 'button' : 'group'} tabIndex={0} aria-label={aria}
      onKeyDown={onClick ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick() } } : undefined}>
      <span className="chip-ico">{icon}</span>
      <div className="tb-stack"><span className="k">{label}</span><span className="v">{value}</span></div>
      {children}
    </div>
  )
}

function LinkStatus() {
  const links = useApp((s) => s.links)
  const [stats, setStats] = useState<LinkStats>(EMPTY_LINK_STATS)
  const v = useActiveVehicle()
  // the heartbeat state is subscribed explicitly: nothing else re-renders this chip when the vehicle goes quiet
  const vConnected = useV((s) => s.connected)
  useEffect(() => {
    const t = setInterval(() => {
      const l = gcs.active?.conn ?? gcs.links[0]
      if (!l) return
      // only what is shown changes the state (nextLinkStats returns the same object otherwise): no re-render for jitter
      setStats((s) => nextLinkStats(s, { lossPct: l.stats.lossPct, rxRate: l.stats.rxRate, nextRetryAt: l.nextRetryAt, lastError: l.lastError, now: Date.now() }))
    }, 500)
    return () => clearInterval(t)
  }, [])
  // the heartbeat blink is a class toggled on the dot itself: no React render per heartbeat
  const dot = useRef<HTMLSpanElement>(null)
  useEffect(() => v?.on('heartbeat', () => { const d = dot.current; if (!d) return; d.classList.add('beat'); setTimeout(() => d.classList.remove('beat'), 140) }), [v])
  const connected = links.some((l) => l.state === 'connected')
  const retrying = !connected && links.some((l) => l.state === 'lost' || l.state === 'error' || l.state === 'connecting')
  // quiet when healthy: link quality only (data rate in the tooltip)
  const { tone, label, value, q, hbLost } = linkChip({ connected, vConnected: v ? vConnected : undefined, retrying, stats })
  const tip = [...links.map((l) => `${l.label}: ${l.state}`), connected ? `Link quality ${(100 - stats.lossShown).toFixed(0)}% · ${(stats.rate / 1024).toFixed(1)} kB/s` : '', stats.err && !connected ? `Last error: ${explainLinkError(stats.err)}` : ''].filter(Boolean).join('\n') || 'Not connected — click to connect'
  return (
    <Chip tone={tone} className={cls(hbLost || retrying ? 'pulse-soft' : '')} onClick={() => useApp.getState().open('connect')} tip={tip} aria={`${label}: ${value}`}
      icon={connected && !hbLost ? <span className="chip-link"><span ref={dot} className="hb-dot" /><SigBars level={q} color="currentColor" /></span> : <Plug size={15} />}
      label={label} value={value} />
  )
}

/** Flight controller chip (firmware, version, vehicle type); the vehicle switcher lives in the top bar's connection popover. */
function Vehicle() {
  const multi = useApp((s) => s.vehicles.length > 1)
  const activeId = useApp((s) => s.activeId)
  const info = useV((s, v) => ({ fw: s.firmware, vc: s.vclass, ver: s.version?.versionString, type: registry.enumName('MAV_TYPE', s.mavType), name: v.name }))
  if (!info) return null
  const fwName = info.fw === 'ardupilot' ? 'ArduPilot' : info.fw === 'px4' ? 'PX4' : info.fw
  const typeName = info.type.toLowerCase().replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())
  const value = `${fwName} · ${typeName}${multi ? ` #${activeId}` : ''}`
  return <Chip tone="idle" icon={<Cpu size={15} />} label="Flight controller" value={value} aria={`Flight controller: ${value}${info.ver ? ` ${info.ver}` : ''}`} onClick={() => useApp.getState().open('identity')} tip={`${fwName} ${info.ver ?? ''}\n${typeName}${multi ? ` (vehicle #${activeId})` : ''}\nClick for identity & health`} />
}

function Gps() {
  const g = useV((s) => ({ fix: s.gps.fix, sats: s.gps.sats, hdop: s.gps.hdop, rtk: s.rtk?.accuracy, g2: s.gps2?.fix }), { hz: 4 })
  if (!g) return null
  const m = gpsChip(g)
  return <Chip tone={m.tone} icon={<Satellite size={15} />} label={m.label} value={m.value} aria={chipAria(m)} onClick={() => useApp.getState().openCC('sensors')} tip={`${m.tip}\nClick for sensors`} />
}

function Battery() {
  const b = useV((s, v) => {
    const x = s.battery[0]
    if (!x) return null
    const cap = v.params.getAlias('battCapacity') ?? 0
    let tr = x.timeRemaining
    if (!tr && cap > 0 && x.current > 0.5 && x.remaining >= 0) tr = ((cap * x.remaining) / 100 / (x.current * 1000)) * 3600
    return { v: x.voltage, a: x.current, pct: x.remaining, tr, cells: x.cells.length, n: s.battery.length }
  }, { hz: 3 })
  const warn = useSettings((s) => s.alerts)
  const rs = useReserve((s) => s.r)
  if (!b) return null
  const m = batteryChip(b, warn.batteryWarnPct, warn.batteryCritPct, rs ?? undefined, fmtDuration)
  // the return-home reserve badge shows only when it matters (warn / crit); its numbers are always in the tooltip
  const reserveBadge = rs && (rs.state === 'warn' || rs.state === 'crit')
  return (
    <Chip tone={m.tone} className={cls(m.tone === 'crit' && 'pulse-soft')} onClick={() => useApp.getState().openCC('power')} aria={`${chipAria(m)}${reserveBadge ? `, return-home margin ${rs!.marginMah > 0 ? `+${Math.round(rs!.marginPct)}%` : 'RTL now'}` : ''}`}
      icon={<span className="batt-ico"><i style={{ width: `${Math.max(0, Math.min(100, b.pct < 0 ? 0 : b.pct)) * 0.2}px` }} /></span>}
      label={m.label} value={m.value} tip={`${m.tip}\nClick for power settings`}>{reserveBadge && <span className={cls('chip-reserve', rs!.state)} title="Battery margin after flying home">{rs!.marginMah > 0 ? `+${Math.round(rs!.marginPct)}%` : 'RTL'}</span>}</Chip>
  )
}

function Rssi() {
  const r = useV((s) => ({ rc: s.rc.rssi, tel: s.link ? s.link.rssi : -1, rem: s.link ? s.link.remrssi : -1, hasRc: s.rc.count > 0 && s.rc.channels.some((c) => c > 900) }), { hz: 2 })
  if (!r) return null
  const m = radioChip(r)
  return <Chip tone={m.tone} icon={<Radio size={15} />} label={m.label} value={m.value} aria={chipAria(m)} onClick={() => useApp.getState().openCC('radio')} tip={`${m.tip}\nClick for radio setup`} />
}

function Ekf() {
  const e = useV((s) => ({ v: s.ekf.velVar, ph: s.ekf.posHVar, pv: s.ekf.posVVar, c: s.ekf.compassVar, flags: s.ekf.flags, t: s.ekf.t, vibe: Math.max(s.vibe.x, s.vibe.y, s.vibe.z) }), { hz: 2 })
  if (!e) return null
  const m = ekfChip(e)
  return <Chip tone={m.tone} icon={<Activity size={15} />} label={m.label} value={m.value} aria={chipAria(m)} onClick={() => useApp.getState().open('diagnostics')} tip={`${m.tip}\nClick to diagnose`} />
}

function Prearm() {
  const p = useV((s) => ({ ok: s.prearm.ok, msg: s.prearm.messages[0], all: s.prearm.messages, armed: s.armed }), { hz: 2 })
  if (!p || p.armed) return null
  const m = prearmChip(p)
  return (
    <Chip tone={m.tone} icon={p.ok ? <ShieldCheck size={15} /> : <ShieldAlert size={15} />} label={m.label} value={<span className="chip-ellipsis">{m.value}</span>} aria={chipAria(m)}
      onClick={() => useApp.getState().open(p.ok ? 'preflight' : 'diagnostics')} tip={m.tip} />
  )
}

function Timers() {
  const t = useV((s) => ({ ft: s.flightTime, armed: s.armed }), { hz: 1 })
  const [now, setNow] = useState(new Date())
  const fmt24 = useSettings((s) => s.timeFormat) === '24h'
  useEffect(() => { const i = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(i) }, [])
  return (
    <>
      {t && <Chip tone={t.armed ? 'ok' : 'idle'} icon={<Timer size={15} />} label="Flight" value={fmtDuration(t.ft)} aria={`Flight time: ${fmtDuration(t.ft)}`} tip={`Flight time while armed${t.armed ? ' (armed now)' : ''}`} />}
      <Chip tone="idle" className="tb-clock" icon={<Clock size={15} />} label={now.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} value={now.toLocaleTimeString(undefined, { hour12: !fmt24 })} aria={`Time: ${now.toLocaleTimeString(undefined, { hour12: !fmt24 })}`} tip={`${now.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}\nUTC ${now.toISOString().slice(11, 19)}`} />
    </>
  )
}

function Alerts() {
  const [open, setOpen] = useState(false)
  const [seen, setSeen] = useState(0)
  const list = useV((s) => s.statustext.filter((m) => m.severity <= 4).slice(-30), { hz: 1, eq: (a, b) => a?.length === b?.length && a?.[a.length - 1] === b?.[b.length - 1] }) ?? []
  const unread = Math.max(0, list.length - seen)
  const anchor = useRef<HTMLDivElement>(null)
  return (
    <div ref={anchor} style={{ position: 'relative' }}>
      <Button variant="ghost" size="sm" iconOnly tip={open ? undefined : 'Alerts'} tipPos="left" aria-label={`Alerts${unread ? `, ${unread} unread` : ''}`} onClick={() => { setOpen(!open); setSeen(list.length) }}>
        <Bell size={16} />{unread > 0 && <span className="badge crit" style={{ position: 'absolute', top: -2, right: -4, padding: '0 5px', fontSize: '.83em' }}>{unread > 99 ? '99+' : unread}</span>}
      </Button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} width={400}>
        <div className="row" style={{ marginBottom: 6 }}><div className="panel-title grow">Warnings & errors</div>
          <Button size="xs" variant="ghost" iconOnly tip="Close" onClick={() => setOpen(false)}><X size={14} /></Button></div>
        {!list.length && <div className="dim small">No warnings.</div>}
        {[...list].reverse().map((m, i) => <div key={i} className={`small sev-${m.severity}`} style={{ padding: '5px 0', borderBottom: '1px solid var(--border)', wordBreak: 'break-word' }}><span className="faint mono">{new Date(m.time).toLocaleTimeString()} </span>{m.text}</div>)}
      </Popover>
    </div>
  )
}

/** Top-bar connection indicator: status dot + active link name. Click opens the link list (and the vehicle switcher with
 *  several vehicles), or the Connect dialog when there is no link yet. */
function ConnIndicator() {
  const links = useApp((s) => s.links)
  const vehicles = useApp((s) => s.vehicles)
  const activeId = useApp((s) => s.activeId)
  const hb = useV((s) => s.connected)
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLDivElement>(null)
  const conn = gcs.active?.conn ?? gcs.links.find((l) => l.state === 'connected') ?? gcs.links[0]
  const state = conn && links.find((l) => l.id === conn.id)?.state
  const tone: Tone = !conn ? 'idle' : state === 'connected' ? (hb === false ? 'crit' : 'ok') : state === 'connecting' ? 'warn' : 'crit'
  // the state in words too, so colour is never the only signal
  const word = !conn ? '' : state === 'connected' ? (hb === false ? 'no heartbeat' : '') : state === 'connecting' ? 'connecting' : 'lost'
  const tip = [...links.map((l) => `${l.label}: ${l.state}`), conn?.lastError && state !== 'connected' ? `Last error: ${explainLinkError(conn.lastError)}` : ''].filter(Boolean).join('\n') || 'Not connected — click to connect'
  const close = () => setOpen(false)
  return (
    <div ref={anchor}>
      <button className={cls('tb-conn', `tone-${tone}`, (tone === 'crit' || tone === 'warn') && 'pulse-soft')} data-tip={open ? undefined : tip} data-tip-pos="bottom" aria-haspopup={links.length ? 'dialog' : undefined} aria-expanded={links.length ? open : undefined}
        onClick={() => (links.length ? setOpen(!open) : useApp.getState().open('connect'))}>
        <span className="dot" /><span className={cls('tb-conn-name', conn && 'mono')}>{conn ? shortLink(conn.config, conn.label) : 'Not connected'}</span>{word && <span className="tb-conn-state">{word}</span>}
        {links.length > 0 && <ChevronDown size={14} />}
      </button>
      <Popover anchor={anchor} open={open && links.length > 0} onClose={close} width={300}>
        <div className="panel-title" style={{ marginBottom: 6 }}>Links</div>
        {gcs.links.map((l) => { const st = links.find((x) => x.id === l.id)?.state; return <div key={l.id} className="row small" style={{ padding: '4px 0' }}><span className="grow ellipsis" title={l.label}>{l.label}</span><span className={cls('badge', st === 'connected' ? 'ok' : st === 'connecting' ? 'warn' : 'crit')}>{st}</span></div> })}
        {vehicles.length > 1 && <>
          <div className="panel-title" style={{ margin: '10px 0 6px' }}>Vehicle</div>
          {vehicles.map((x, i) => <button key={x.sysid} autoFocus={i === 0} className={cls('btn sm', x.sysid === activeId && 'active')} style={{ width: '100%', justifyContent: 'flex-start', marginBottom: 4 }} onClick={() => { gcs.setActive(x); close() }}>#{x.sysid} {x.state.vclass} · {x.state.mode}</button>)}
        </>}
        {/* keyboard: focus moves into the (portalled) popover; Escape returns it to the indicator */}
        <Button size="sm" autoFocus={vehicles.length < 2} icon={<Plug size={16} />} style={{ width: '100%', marginTop: 8 }} onClick={() => { close(); useApp.getState().open('connect') }}>Connections…</Button>
      </Popover>
    </div>
  )
}

/** Light / Night switch next to the settings gear. A toggle button: its name stays "Night theme" and aria-pressed says
 *  whether Night is on (a name that flipped with the state would read "Switch to Light theme, pressed"); the tooltip
 *  says what a click does. */
function ThemeButton() {
  const night = useSettings((s) => s.ui.theme === 'night')
  return (
    <Button variant="ghost" iconOnly tip={night ? 'Switch to Light theme' : 'Switch to Night theme'} tipPos="bottom" aria-label="Night theme" aria-pressed={night} onClick={toggleTheme}>
      {night ? <Sun size={18} /> : <Moon size={18} />}
    </Button>
  )
}

/** Settings / global actions menu (the actions the top bar used to show as separate buttons). */
function AppMenu() {
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLDivElement>(null)
  const a = () => useApp.getState()
  const mod = /Mac/i.test(navigator.platform) ? '⌘K' : 'Ctrl+K'
  const night = useSettings((s) => s.ui.theme === 'night')
  const userEmail = useAuth((s) => s.user?.email)
  const items: [ReactNode, string, () => void, string?][] = [
    [<Settings size={16} />, 'Settings', () => a().open('settings')],
    [<SlidersHorizontal size={16} />, 'Control Center', () => a().openCC(a().ccTab), 'C'],
    [night ? <Sun size={16} /> : <Moon size={16} />, night ? 'Switch to Light theme' : 'Switch to Night theme', toggleTheme],
    [<Plug size={16} />, 'Connections', () => a().open('connect')],
    [<Search size={16} />, 'Command palette', () => a().toggle('palette'), mod],
    [<Mic size={16} />, 'Skynox AI', () => a().toggle('ai')],
    [<Users size={16} />, 'Fleet', () => a().open('fleet')],
    [<Keyboard size={16} />, 'Keyboard shortcuts', toggleShortcuts, '?'],
    [<GraduationCap size={16} />, 'Training', () => a().open('training')],
    [<Sparkles size={16} />, 'Replay beta intro', () => useAuth.getState().replayWelcome()],
    [<Info size={16} />, 'About Skynox GCS (Beta)', () => a().open('about')],
    [<LogOut size={16} />, 'Sign out', () => { useAuth.getState().signOut() }],
  ]
  return (
    <div ref={anchor}>
      <Button variant="ghost" iconOnly tip={open ? undefined : 'Settings & more'} tipPos="left" aria-label="Settings and more" aria-haspopup="menu" aria-expanded={open} className={cls(open && 'active')} onClick={() => setOpen(!open)}><Settings size={18} /></Button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} width={260}>
        {userEmail && <div style={{ padding: '6px 10px 8px', borderBottom: '1px solid var(--border)', marginBottom: 4 }}>
          <div className="tiny dim upper" style={{ letterSpacing: '.08em' }}>Premium Beta Tester</div>
          <div className="small mono ellipsis" title={userEmail}>{userEmail}</div>
        </div>}
        <div role="menu" aria-label="Settings and more" className="tb-menu" onKeyDown={(e) => { const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0; if (d) { e.preventDefault(); focusStep(e.currentTarget, d) } }}>
          {items.map(([icon, label, run, hint], i) => <button key={label} role="menuitem" autoFocus={i === 0} onClick={() => { setOpen(false); run() }}>{icon}<span className="grow">{label}</span>{hint && <kbd>{hint}</kbd>}</button>)}
        </div>
      </Popover>
    </div>
  )
}

/** Progressively compacts the bar (c1..c4) until its content fits the window width. */
function useFitBar() {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const LEVELS = ['c1', 'c2', 'c3', 'c4']
    let raf = 0
    // the bar overflows, or its clipping box (.ss-left in the status strip) does
    const over = (x: Element | null) => !!x && x.scrollWidth > x.clientWidth + 1
    const fit = () => {
      raf = 0
      el.classList.remove(...LEVELS)
      for (const l of LEVELS) { if (!over(el) && !over(el.querySelector(':scope > .ss-left'))) break; el.classList.add(l) }
    }
    const schedule = () => { if (!raf) raf = requestAnimationFrame(fit) }
    fit()
    const ro = new ResizeObserver(schedule)
    ro.observe(el)
    // groups also change width without a DOM change (font metrics after a zoom / scale change)
    el.querySelectorAll(':scope .ss-group').forEach((g) => ro.observe(g))
    const mo = new MutationObserver(schedule)
    mo.observe(el, { childList: true, subtree: true, characterData: true })
    return () => { ro.disconnect(); mo.disconnect(); if (raf) cancelAnimationFrame(raf) }
  }, [])
  return ref
}

/** Vehicle status chips (link quality, FC, GPS, battery, radio, EKF, pre-arm, timers) and alerts: a strip along the top of the bottom bar. */
export function StatusStrip() {
  const ref = useFitBar()
  return (
    // groups (statusModel.STATUS_GROUPS) with subtle dividers: [link · FC] [GPS · EKF · radio] [battery] [pre-arm] …
    // [flight timer · clock · alerts]. The compaction levels (useFitBar) keep everything in view; past the last one only
    // the left groups (.ss-left clips) give way: the right group, with the unread-alerts count, is never clipped
    <div className="status-strip" ref={ref} role="group" aria-label="Vehicle status">
      <div className="ss-left">
        <div className="ss-group"><LinkStatus /><Vehicle /></div>
        <div className="ss-group"><Gps /><Ekf /><Rssi /></div>
        <div className="ss-group"><Battery /></div>
        <div className="ss-group"><Prearm /></div>
      </div>
      <div className="ss-group"><Timers /><Alerts /></div>
    </div>
  )
}

const NAV: { id: NavId; label: string; icon: typeof Plane; tip: string }[] = [
  { id: 'fly', label: 'Fly', icon: Plane, tip: 'Fly — the flight screen' },
  { id: 'plan', label: 'Plan', icon: Route, tip: 'Plan — missions and geofences' },
  { id: 'setup', label: 'Setup', icon: Wrench, tip: 'Setup — wizard, calibration, radio, motors, failsafes…' },
  { id: 'analyse', label: 'Analyse', icon: ChartLine, tip: 'Analyse — tuning, logs, telemetry, camera' },
  { id: 'expert', label: 'Expert', icon: SlidersHorizontal, tip: 'Expert — parameters, developer and Pro tools' },
]

export default function TopBar() {
  const active = useApp((s) => activeNav(!!s.panels.controlCenter, s.ccTab))
  const go = (id: NavId) => { const a = useApp.getState(); if (id === 'fly') a.open('controlCenter', false); else a.openCC(navTab(id, a.ccTab)) }
  // arrow keys move between the tabs (Tab also reaches each one)
  const arrows = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (d) { e.preventDefault(); focusStep(e.currentTarget.parentElement!, d) }
  }
  return (
    <div className="topbar frosted">
      <div className="brand"><BrandMark /><span className="brand-name">Skynox GCS</span><span className="tb-beta-badge">Beta</span></div>
      <nav className="tb-tabs" role="tablist" aria-label="Main navigation">
        {NAV.map((n) => <button key={n.id} role="tab" aria-selected={active === n.id} aria-label={n.label} className={cls('tb-tab', active === n.id && 'on')} data-tip={n.tip} data-tip-pos="bottom" onClick={() => go(n.id)} onKeyDown={arrows}><n.icon size={18} /><span className="tb-tab-label">{n.label}</span></button>)}
      </nav>
      <div className="grow" />
      <ConnIndicator />
      <ThemeButton />
      <AppMenu />
    </div>
  )
}
