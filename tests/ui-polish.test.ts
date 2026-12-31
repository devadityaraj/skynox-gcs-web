// P10: motion and render-cost guarantees that are easy to lose in a later edit.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { EMPTY_LINK_STATS, linkChip, linkQuality, nextLinkStats } from '../src/ui/flight/statusModel'
import { paintValues } from '../src/ui/cc/radio/rcLogic'

const read = (f: string) => readFileSync(f, 'utf8')

describe('P10 motion', () => {
  it('the system "reduce motion" setting is honoured by CSS and by framer-motion', () => {
    expect(read('src/ui/styles.css')).toMatch(/@media \(prefers-reduced-motion: reduce\) \{ \*, \*::before, \*::after \{ transition-duration: 1ms !important; animation-duration: 1ms !important;/)
    expect(read('src/ui/App.tsx')).toMatch(/<MotionConfig transition=\{fade\(\)\} reducedMotion="user">/)
  })
  it('popovers fade in 6 px from their anchor; the skeleton shimmer is transform-only', () => {
    const f = read('src/ui/flight/flight.css'), s = read('src/ui/styles.css')
    expect(f).toMatch(/\.tb-pop \{[^}]*animation: popin 160ms/)
    expect(f).toMatch(/@keyframes popin \{ from \{ opacity: 0; transform: translateY\(-6px\); \}/)
    expect(s).toMatch(/@keyframes shimmer \{ to \{ transform: translateX\(100%\); \} \}/)
  })
})

describe('P10 render cost under telemetry', () => {
  it('Radio: channel rows paint the live PWM directly; switches and "no data" re-render only when their result changes', () => {
    const bars = read('src/ui/cc/radio/ChannelBars.tsx'), tx = read('src/ui/cc/radio/Transmitter.tsx')
    expect(bars).toMatch(/const live = useChannelAs\(ch, validPwm\)/)
    expect(bars).toMatch(/return onVehicleFrame\(paint\)/)
    expect(bars).not.toMatch(/useChannel\(ch\)/)
    expect(tx).toMatch(/const pos = useChannelAs\(ch, kind === 'sw2' \? switch2 : switch3\)/)
    expect(tx).toMatch(/const live = useChannelAs\(ch, validPwm\)/)
  })
  it('top bar: the heartbeat blink toggles a class; link stats re-render only when what is shown changes', () => {
    const t = read('src/ui/flight/TopBar.tsx')
    expect(t).not.toMatch(/setBeat/)
    expect(t).toMatch(/d\.classList\.add\('beat'\)/)
    expect(t).toMatch(/setStats\(\(s\) => nextLinkStats\(s, /)
    // the heartbeat state is subscribed, so "Link lost" never waits for another re-render
    expect(t).toMatch(/const vConnected = useV\(\(s\) => s\.connected\)/)
    expect(t).toMatch(/linkChip\(\{ connected, vConnected: v \? vConnected : undefined, retrying, stats \}\)/)
  })
  it('link chip: link open but heartbeat lost is crit "Link lost · No heartbeat", whatever the last quality', () => {
    const ok = { ...EMPTY_LINK_STATS }
    expect(linkChip({ connected: true, vConnected: false, retrying: false, stats: ok })).toMatchObject({ tone: 'crit', label: 'Link lost', value: 'No heartbeat', hbLost: true })
    expect(linkChip({ connected: true, vConnected: true, retrying: false, stats: ok })).toMatchObject({ tone: 'ok', label: 'Link', value: '100%', q: 4, hbLost: false })
    expect(linkChip({ connected: true, vConnected: undefined, retrying: false, stats: ok })).toMatchObject({ tone: 'ok', hbLost: false }) // no vehicle yet
    expect(linkChip({ connected: false, vConnected: undefined, retrying: true, stats: { ...ok, retry: 3 } })).toMatchObject({ tone: 'crit', label: 'Reconnecting', value: 'Retry in 3s' })
    expect(linkChip({ connected: false, vConnected: undefined, retrying: false, stats: ok })).toMatchObject({ tone: 'idle', label: 'Disconnected', value: 'Connect', q: 0 })
    expect(linkChip({ connected: true, vConnected: true, retrying: false, stats: { ...ok, loss: 9.6, lossShown: 9.6 } })).toMatchObject({ tone: 'warn', value: '90% · 10% loss', q: 2 })
    expect(linkChip({ connected: true, vConnected: true, retrying: false, stats: { ...ok, loss: 25, lossShown: 25 } })).toMatchObject({ tone: 'crit', q: 1 })
  })
  it('link stats: the raw loss drives the bars; unchanged shown values keep the same object; retry / error always update', () => {
    const raw = { lossPct: 0, rxRate: 5000, nextRetryAt: 0, lastError: '', now: 1000 }
    const a = nextLinkStats(EMPTY_LINK_STATS, raw)
    expect(a).toMatchObject({ loss: 0, lossShown: 0, retry: 0, err: '' })
    expect(a.rate).toBeCloseTo(5017.6, 6) // 4.9 kB/s on the 0.1 kB/s grid
    expect(nextLinkStats(a, { ...raw, rxRate: 4990 })).toBe(a) // the same shown kB/s
    expect(nextLinkStats(a, { ...raw, lossPct: 0.02 })).toBe(a) // shows 0.0 %, still 4 bars
    const b = nextLinkStats(a, { ...raw, lossPct: 2.04 }) // shows 2.0 % but the raw 2.04 % is over the 2 % threshold
    expect(b).not.toBe(a)
    expect(linkQuality(true, b.loss)).toBe(3)
    expect(b.lossShown).toBe(2)
    expect(nextLinkStats(a, { ...raw, nextRetryAt: 4000 }).retry).toBe(3)
    expect(nextLinkStats(a, { ...raw, lastError: 'ECONNREFUSED' })).not.toBe(a)
  })
  it('radio row painting: bar from trim to the value, readout and aria value; invalid samples are skipped', () => {
    expect(paintValues(1500, 1500)).toEqual({ left: '50%', width: '0%', text: '1500', ariaNow: '1500' })
    expect(paintValues(2100, 1500)).toEqual({ left: '50%', width: '50%', text: '2100', ariaNow: '2100' })
    expect(paintValues(1200, 1500)).toEqual({ left: '25%', width: '25%', text: '1200', ariaNow: '1200' })
    expect(paintValues(65535, 1500)).toBeNull()
    expect(paintValues(undefined, 1500)).toBeNull()
    expect(paintValues(0, 1500)).toBeNull()
  })
  it('Telemetry: the live message rates are their own component; Control Center tabs prefetch their chunks', () => {
    expect(read('src/ui/cc/tabs/TelemetryTab.tsx')).toMatch(/function MessageRates\(\)/)
    const cc = read('src/ui/cc/ControlCenter.tsx')
    expect(cc.match(/\.\.\.lazyTab\(\(\) => import\(/g)!.length).toBeGreaterThanOrEqual(18)
    expect(cc).toMatch(/onPointerEnter=\{t\.load\} onFocus=\{t\.load\}/)
    expect(cc).toMatch(/requestIdleCallback\(f, \{ timeout: 300 \}\)/)
    expect(cc).toMatch(/void TABS\[i\+\+\]\.load\(\)\.finally\(\(\) => idle\(next\)\)/) // one chunk at a time
  })
})
