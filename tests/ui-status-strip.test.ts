import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { STATUS_GROUPS, isQuiet, gpsChip, ekfChip, radioChip, batteryChip, prearmChip, shortPrearm, chipAria } from '../src/ui/flight/statusModel'

describe('status strip: quiet when normal, prominent when not', () => {
  it('ok and idle are quiet; warn and crit stand out', () => {
    expect([isQuiet('ok'), isQuiet('idle'), isQuiet('warn'), isQuiet('crit')]).toEqual([true, true, false, false])
  })
  it('groups: [link · FC] [GPS · EKF · radio] [battery] [pre-arm] … [timer · clock · alerts]; nothing left out', () => {
    expect(STATUS_GROUPS.left).toEqual([['link', 'fc'], ['gps', 'ekf', 'radio'], ['battery'], ['prearm']])
    expect(STATUS_GROUPS.right).toEqual([['timer', 'clock', 'alerts']])
    const all = [...STATUS_GROUPS.left, ...STATUS_GROUPS.right].flat()
    expect(all.sort()).toEqual(['alerts', 'battery', 'clock', 'ekf', 'fc', 'gps', 'link', 'prearm', 'radio', 'timer'])
  })
})

describe('chip values', () => {
  it('GPS: "10 sats" (+ RTK / DGPS) when healthy; fix state and HDOP when not; HDOP, GPS2 and RTK accuracy in the tooltip', () => {
    expect(gpsChip({ fix: 3, sats: 10, hdop: 0.8 })).toMatchObject({ tone: 'ok', value: '10 sats' })
    expect(gpsChip({ fix: 6, sats: 18, hdop: 0.6, rtk: 0.02 }).value).toBe('18 sats RTK')
    expect(gpsChip({ fix: 3, sats: 6, hdop: 2.7 })).toMatchObject({ tone: 'warn', value: '3D fix · 6 sats · HDOP 2.7' })
    expect(gpsChip({ fix: 1, sats: 2, hdop: 99 })).toMatchObject({ tone: 'crit', value: 'No fix · 2 sats' })
    expect(gpsChip({ fix: 0, sats: 0, hdop: 99 })).toMatchObject({ tone: 'idle', value: 'No GPS' })
    const t = gpsChip({ fix: 6, sats: 18, hdop: 0.6, rtk: 0.02, g2: 3 }).tip
    expect(t).toMatch(/HDOP 0\.60/); expect(t).toMatch(/GPS2: 3D fix/); expect(t).toMatch(/RTK accuracy 0\.02 m/)
  })
  it('radio: "RC 92%" when good; "No RC" is a compact state with the full text in the tooltip; the weak side is named', () => {
    expect(radioChip({ rc: 234, tel: -1, rem: -1, hasRc: true })).toMatchObject({ tone: 'ok', value: 'RC 92%' })
    const lost = radioChip({ rc: 0, tel: -1, rem: -1, hasRc: false })
    expect(lost).toMatchObject({ tone: 'warn', value: 'No RC' })
    expect(lost.tip).toMatch(/RC receiver: no signal/)
    expect(radioChip({ rc: 234, tel: 100, rem: 120, hasRc: true })).toMatchObject({ tone: 'warn', value: 'TLM 39%' })
    expect(radioChip({ rc: 255, tel: -1, rem: -1, hasRc: true }).value).toBe('RC OK')
  })
  it('EKF: OK / Warning / Bad; the variances and vibration only in the tooltip', () => {
    const base = { v: 0.1, ph: 0.2, pv: 0.1, c: 0.05, t: 1, vibe: 12 }
    expect(ekfChip(base)).toMatchObject({ tone: 'ok', value: 'OK' })
    expect(ekfChip({ ...base, c: 0.6 })).toMatchObject({ tone: 'warn', value: 'Warning' })
    expect(ekfChip({ ...base, ph: 0.9 })).toMatchObject({ tone: 'crit', value: 'Bad' })
    expect(ekfChip({ ...base, t: 0 })).toMatchObject({ tone: 'idle', value: '—' })
    expect(ekfChip(base).tip).toMatch(/compass 0\.05[\s\S]*vibration 12\.0/)
  })
  it('battery: "87% · 16.2 V"; current, time left and the return-home reserve in the tooltip; reserve warn/crit raise the tone', () => {
    const b = { v: 16.24, a: 12.3, pct: 87, tr: 900, n: 1 }
    expect(batteryChip(b, 30, 15)).toMatchObject({ tone: 'ok', value: '87% · 16.2 V' })
    expect(batteryChip({ ...b, pct: 22 }, 30, 15).tone).toBe('warn')
    expect(batteryChip({ ...b, pct: 10 }, 30, 15).tone).toBe('crit')
    const r = { state: 'warn', needMah: 1200, marginMah: 300, timeHome: 240 }
    const m = batteryChip(b, 30, 15, r)
    expect(m.tone).toBe('warn')
    expect(m.tip).toMatch(/12\.3 A[\s\S]*≈ 15 min left[\s\S]*Return home needs ≈ 1200 mAh/)
    expect(batteryChip({ ...b, pct: -1, v: 0 }, 30, 15)).toMatchObject({ tone: 'idle', value: 'No reading' })
  })
  it('pre-arm: "Ready" when passed; the first issue (shortened) and the count when not; every issue in the tooltip', () => {
    expect(prearmChip({ ok: true, all: [] })).toMatchObject({ tone: 'ok', value: 'Ready', label: 'Pre-arm' })
    const p = prearmChip({ ok: false, msg: 'PreArm: Compass not calibrated', all: ['PreArm: Compass not calibrated', 'PreArm: GPS: Bad fix (3D required)'] })
    expect(p).toMatchObject({ tone: 'warn', value: 'Compass not calibrated', label: 'Pre-arm · 2 issues' })
    expect(p.tip).toMatch(/Compass not calibrated\nGPS: Bad fix/)
    expect(shortPrearm('Arm: throttle too high (5%)')).toBe('Throttle too high')
  })
  it('the aria-label always carries the label and the value', () => {
    expect(chipAria(gpsChip({ fix: 3, sats: 10, hdop: 0.8 }))).toBe('GPS: 10 sats')
  })
})

describe('strip markup', () => {
  it('every chip passes an aria-label and is focusable; no chip is hidden by compaction except the clock', () => {
    const tsx = readFileSync('src/ui/flight/TopBar.tsx', 'utf8')
    // each <Chip …> up to the next one (props contain arrow functions, so no simple tag regex)
    const chips = tsx.split('<Chip ').slice(1)
    expect(chips.length).toBeGreaterThanOrEqual(8)
    for (const c of chips) expect(c).toMatch(/aria=\{/)
    expect(tsx).toMatch(/tabIndex=\{0\} aria-label=\{aria\}/)
    const css = readFileSync('src/ui/flight/flight.css', 'utf8')
    const hidden = [...css.matchAll(/\.status-strip\.c\d ([^{]+)\{ display: none/g)].map((m) => m[1].trim())
    expect(hidden).toEqual(['.chip .k', '.tb-clock'])
  })
  it('only the left groups can clip: timer, clock and the alerts bell (unread count) stay outside the clipping box', () => {
    const tsx = readFileSync('src/ui/flight/TopBar.tsx', 'utf8')
    const strip = tsx.slice(tsx.indexOf('<div className="status-strip"'), tsx.indexOf('</div>\n  )\n}', tsx.indexOf('<div className="status-strip"')))
    const left = strip.slice(strip.indexOf('<div className="ss-left">'), strip.indexOf('<div className="ss-group"><Timers />'))
    expect(left).toMatch(/<LinkStatus \/>[\s\S]*<Prearm \/>/)
    expect(left).not.toMatch(/<Alerts|<Timers/)
    expect(strip).toMatch(/<\/div>\s*<div className="ss-group"><Timers \/><Alerts \/><\/div>/)
    const css = readFileSync('src/ui/flight/flight.css', 'utf8')
    expect(css).toMatch(/\.status-strip > \.ss-left \{[^}]*flex: 1 1 auto; min-width: 0; overflow: hidden;/)
    expect(tsx).toMatch(/over\(el\.querySelector\(':scope > \.ss-left'\)\)/) // compaction also reacts to the left box overflowing
  })
  it('a warn chip icon uses --warn-text, at least 3:1 on its tint in Light and Night', async () => {
    const { LIGHT, NIGHT } = await import('../src/ui/theme/themes')
    const css = readFileSync('src/ui/flight/flight.css', 'utf8')
    expect(css).toMatch(/\.chip\.tone-warn \.chip-ico \{ color: var\(--warn-text\); \}/)
    const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
    const mix = (a: number[], b: number[], p: number) => a.map((v, i) => v * p + b[i] * (1 - p))
    const lum = (c: number[]) => { const [r, g, b] = c.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
    const cr = (a: number[], b: number[]) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
    for (const T of [LIGHT, NIGHT]) {
      const t = T.tokens, warn = hex(t.warn)
      // icon tile: warn 14 % over the chip (warn 7 %) over the opaque panel
      const tile = mix(warn, mix(warn, hex(t.panel), 0.07), 0.14)
      expect(cr(hex(t['warn-text']), tile), T.name).toBeGreaterThanOrEqual(3)
    }
  })
})
