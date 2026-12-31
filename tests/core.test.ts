import { describe, it, expect } from 'vitest'
import { compileExpr } from '../src/core/expr'
import { parseParamPck } from '../src/core/formats/parampck'
import { isDataflash, parseDataflash } from '../src/core/logs/dataflash'
import { analyze } from '../src/core/logs/analysis'
import { detectLog, seriesCsv, logKml, logGpx, logMat } from '../src/core/logs/export'
import { parseIntelHex, parseMemoryLayout } from '../src/core/firmware/dfu'
import { regionChanges, SIK_REGIONS } from '../src/core/link/sik'
import { actionValue } from '../src/core/data/failsafe'
import { runDiagnostics, diagScore } from '../src/core/health/diagnostics'
import { createVehicleState } from '../src/core/vehicle/types'
import { parseIntent } from '../src/ui/ai/intents'
import { estimateReserve } from '../src/core/health/reserve'

describe('expression evaluator', () => {
  const vars: Record<string, number> = { alt: 12.5, 'bat.v': 15.2, x: 3, y: 4 }
  const run = (s: string) => compileExpr(s)((id) => vars[id] ?? NaN)
  it('handles precedence, functions and identifiers', () => {
    expect(run('1 + 2 * 3')).toBe(7)
    expect(run('(1 + 2) * 3')).toBe(9)
    expect(run('2 ^ 3')).toBe(8)
    expect(run('hypot(x, y)')).toBe(5)
    expect(run('round(bat.v / 4, 2)')).toBe(3.8)
    expect(run('alt > 10 ? 1 : 0')).toBe(1)
    expect(run('clamp(alt, 0, 10)')).toBe(10)
    expect(run('-x + 1')).toBe(-2)
  })
  it('rejects code injection', () => {
    expect(() => compileExpr('alert("x")')).toThrow()
    expect(() => compileExpr('a; b')).toThrow()
  })
})

describe('param.pck', () => {
  function pck(entries: { name: string; type: number; value: number; def?: number }[], withDefaults: boolean) {
    const out: number[] = []
    const u16 = (v: number) => out.push(v & 0xff, v >> 8)
    u16(withDefaults ? 0x671c : 0x671b); u16(entries.length); u16(entries.length)
    let last = ''
    for (const e of entries) {
      let common = 0
      while (common < Math.min(15, last.length, e.name.length) && last[common] === e.name[common]) common++
      const suffix = e.name.slice(common)
      const hasDef = withDefaults && e.def !== undefined && e.def !== e.value
      out.push(e.type | ((hasDef ? 1 : 0) << 4), common | ((suffix.length - 1) << 4))
      for (const c of suffix) out.push(c.charCodeAt(0))
      const val = (v: number) => {
        const b = new DataView(new ArrayBuffer(4))
        if (e.type === 1) { b.setInt8(0, v); out.push(b.getUint8(0)) }
        else if (e.type === 2) { b.setInt16(0, v, true); out.push(b.getUint8(0), b.getUint8(1)) }
        else if (e.type === 3) { b.setInt32(0, v, true); for (let i = 0; i < 4; i++) out.push(b.getUint8(i)) }
        else { b.setFloat32(0, v, true); for (let i = 0; i < 4; i++) out.push(b.getUint8(i)) }
      }
      val(e.value)
      if (hasDef) val(e.def!)
      out.push(0) // padding is allowed between entries
      last = e.name
    }
    return new Uint8Array(out)
  }
  it('decodes prefix-compressed names, types and defaults', () => {
    const list = [
      { name: 'BATT_CAPACITY', type: 3, value: 5200, def: 3300 },
      { name: 'BATT_MONITOR', type: 1, value: 4, def: 4 },
      { name: 'RTL_ALT', type: 2, value: 1500, def: 1500 },
      { name: 'WPNAV_SPEED', type: 4, value: 750.5, def: 1000 },
    ]
    const r = parseParamPck(pck(list, true))
    expect(r.map((p) => p.name)).toEqual(list.map((p) => p.name))
    expect(r[0]).toMatchObject({ value: 5200, default: 3300, type: 3 })
    expect(r[1]).toMatchObject({ value: 4, default: 4 })
    expect(r[3].value).toBeCloseTo(750.5)
    expect(r[3].default).toBeCloseTo(1000)
    const nd = parseParamPck(pck(list, false))
    expect(nd[0].default).toBeUndefined()
  })
  it('rejects bad magic', () => { expect(() => parseParamPck(new Uint8Array([1, 2, 3, 4, 5, 6]))).toThrow(/magic/) })
})

/** Build a synthetic ArduPilot DataFlash log. */
class DfWriter {
  bytes: number[] = []
  private fmts = new Map<string, { type: number; format: string; len: number }>()
  private next = 129
  private str(s: string, n: number) { for (let i = 0; i < n; i++) this.bytes.push(i < s.length ? s.charCodeAt(i) : 0) }
  fmt(name: string, format: string, cols: string[]) {
    const size: Record<string, number> = { B: 1, H: 2, I: 4, f: 4, Q: 8, Z: 64, L: 4, h: 2, i: 4, n: 4 }
    const len = 3 + [...format].reduce((s, c) => s + size[c], 0)
    const type = this.next++
    this.fmts.set(name, { type, format, len })
    this.bytes.push(0xa3, 0x95, 128, type, len)
    this.str(name, 4); this.str(format, 16); this.str(cols.join(','), 64)
  }
  rec(name: string, vals: (number | string)[]) {
    const f = this.fmts.get(name)!
    this.bytes.push(0xa3, 0x95, f.type)
    const dv = new DataView(new ArrayBuffer(8))
    ;[...f.format].forEach((c, i) => {
      const v = vals[i]
      if (c === 'Z') return this.str(String(v), 64)
      if (c === 'n') return this.str(String(v), 4)
      const n = Number(v)
      if (c === 'B') this.bytes.push(n)
      else if (c === 'H') { dv.setUint16(0, n, true); this.bytes.push(...new Uint8Array(dv.buffer, 0, 2)) }
      else if (c === 'h') { dv.setInt16(0, n, true); this.bytes.push(...new Uint8Array(dv.buffer, 0, 2)) }
      else if (c === 'I') { dv.setUint32(0, n, true); this.bytes.push(...new Uint8Array(dv.buffer, 0, 4)) }
      else if (c === 'i') { dv.setInt32(0, n, true); this.bytes.push(...new Uint8Array(dv.buffer, 0, 4)) }
      else if (c === 'L') { dv.setInt32(0, Math.round(n * 1e7), true); this.bytes.push(...new Uint8Array(dv.buffer, 0, 4)) }
      else if (c === 'f') { dv.setFloat32(0, n, true); this.bytes.push(...new Uint8Array(dv.buffer, 0, 4)) }
      else if (c === 'Q') { dv.setBigUint64(0, BigInt(Math.round(n)), true); this.bytes.push(...new Uint8Array(dv.buffer, 0, 8)) }
    })
  }
  get data() { return new Uint8Array(this.bytes) }
}

function buildFlight(vibe: number) {
  const w = new DfWriter()
  w.fmt('MSG', 'QZ', ['TimeUS', 'Message'])
  w.fmt('MODE', 'QBB', ['TimeUS', 'Mode', 'ModeNum'])
  w.fmt('GPS', 'QBIHLLff', ['TimeUS', 'Status', 'GMS', 'GWk', 'Lat', 'Lng', 'Alt', 'Spd'])
  w.fmt('VIBE', 'Qfff', ['TimeUS', 'VibeX', 'VibeY', 'VibeZ'])
  w.fmt('CTUN', 'Qf', ['TimeUS', 'Alt'])
  w.fmt('BAT', 'Qfff', ['TimeUS', 'Volt', 'Curr', 'CurrTot'])
  w.rec('MSG', [1_000_000, 'ArduCopter V4.7.2'])
  w.rec('MODE', [1_000_000, 5, 5])
  for (let i = 0; i <= 120; i++) {
    const t = 1_000_000 + i * 500_000
    w.rec('GPS', [t, 3, 100000 + i * 500, 2300, 18.5 + i * 1e-5, 73.8 + i * 1e-5, 560 + i * 0.1, 4])
    w.rec('VIBE', [t, vibe, vibe * 0.9, vibe * 1.1])
    w.rec('CTUN', [t, Math.min(30, i * 0.5)])
    w.rec('BAT', [t, 16.8 - i * 0.01, 12, i * 10])
  }
  w.rec('MODE', [40_000_000, 6, 6])
  return w.data
}

describe('DataFlash parsing and analysis', () => {
  const data = buildFlight(8)
  const log = parseDataflash(data, undefined, (n) => (n === 5 ? 'LOITER' : n === 6 ? 'RTL' : String(n)))
  it('detects and parses records', () => {
    expect(isDataflash(data)).toBe(true)
    expect(detectLog('00000001.BIN', data)).toBe('dataflash')
    expect(log.types.get('GPS')!.length).toBe(121)
    expect(log.duration).toBeCloseTo(60, 0)
    expect(log.messages[0].text).toBe('ArduCopter V4.7.2')
    expect(log.modes.map((m) => m.mode)).toEqual(['LOITER', 'RTL'])
    expect(log.types.get('GPS')!.num.Lat[0]).toBeCloseTo(18.5, 5)
    expect(log.startUtc).toBeGreaterThan(Date.UTC(2024, 0, 1))
  })
  it('summarises the flight and reports good vibration', () => {
    const { summary, findings } = analyze(log)
    expect(summary.maxAlt).toBeCloseTo(30)
    expect(summary.maxSpeed).toBeCloseTo(4)
    expect(summary.distance).toBeGreaterThan(100)
    expect(summary.modes).toEqual(['LOITER', 'RTL'])
    expect(findings.find((f) => f.area === 'Vibration')?.severity).toBe('ok')
  })
  it('flags very high vibration as critical', () => {
    const bad = analyze(parseDataflash(buildFlight(70)))
    expect(bad.findings.find((f) => f.area === 'Vibration')?.severity).toBe('critical')
  })
  it('exports CSV, KML, GPX and MAT', () => {
    const csv = seriesCsv(log.types.get('CTUN')!)
    expect(csv.split('\n')[0]).toContain('Alt')
    expect(csv.trim().split('\n').length).toBe(122)
    expect(logKml(log)).toContain('<coordinates>')
    expect(logGpx(log)).toContain('<trkpt')
    const mat = logMat(log, ['CTUN'])
    expect(new TextDecoder().decode(mat.subarray(0, 10))).toBe('MATLAB 5.0')
    expect(String.fromCharCode(mat[126], mat[127])).toBe('IM')
    expect(new DataView(mat.buffer).getUint32(128, true)).toBe(14) // miMATRIX
  })
})

describe('Intel HEX and DfuSe layout', () => {
  const rec = (len: number, addr: number, type: number, data: number[]) => {
    const b = [len, addr >> 8, addr & 0xff, type, ...data]
    const sum = (0x100 - (b.reduce((a, x) => a + x, 0) & 0xff)) & 0xff
    return ':' + [...b, sum].map((x) => x.toString(16).padStart(2, '0').toUpperCase()).join('')
  }
  it('merges contiguous records with extended linear address', () => {
    const hex = [rec(2, 0, 4, [0x08, 0x00]), rec(4, 0x0000, 0, [1, 2, 3, 4]), rec(4, 0x0004, 0, [5, 6, 7, 8]), rec(2, 0x1000, 0, [9, 9]), rec(0, 0, 1, [])].join('\n')
    const segs = parseIntelHex(hex)
    expect(segs).toHaveLength(2)
    expect(segs[0].address).toBe(0x08000000)
    expect([...segs[0].data]).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(segs[1].address).toBe(0x08001000)
  })
  it('rejects checksum errors', () => { expect(() => parseIntelHex(':0400000001020304FF')).toThrow(/checksum/) })
  it('parses STM32F4 sector map', () => {
    const s = parseMemoryLayout('@Internal Flash  /0x08000000/04*016Kg,01*064Kg,07*128Kg')
    expect(s).toHaveLength(12)
    expect(s[4]).toMatchObject({ start: 0x08010000, size: 65536, erasable: true })
    expect(s[11].start + s[11].size).toBe(0x08100000)
  })
})

describe('SiK region presets', () => {
  it('only changes parameters that differ and caps TX power', () => {
    const r = SIK_REGIONS[0]
    const params = [
      { index: 8, name: 'MIN_FREQ', value: r.minFreq },
      { index: 9, name: 'MAX_FREQ', value: 900000 },
      { index: 10, name: 'NUM_CHANNELS', value: r.numChannels },
      { index: 4, name: 'TXPOWER', value: 30 },
    ]
    const ch = regionChanges(params, r)
    expect(ch.map((c) => c.name).sort()).toEqual(['MAX_FREQ', 'TXPOWER'])
    expect(ch.find((c) => c.name === 'TXPOWER')!.value).toBe(r.maxTxPower)
  })
})

describe('failsafe action mapping', () => {
  const meta = { Values: { '0': 'Disabled', '1': 'RTL', '2': 'Continue with Mission in Auto Mode (Removed in 4.0+)', '3': 'Land', '4': 'SmartRTL or RTL', '5': 'SmartRTL or Land', '6': 'Auto DO_LAND_START or RTL' } }
  it('maps natural words to metadata values', () => {
    expect(actionValue(meta, 'disabled')).toBe(0)
    expect(actionValue(meta, 'rtl')).toBe(1)
    expect(actionValue(meta, 'land')).toBe(3)
    expect(actionValue(meta, 'smartrtl')).toBe(4)
    expect(actionValue(undefined, 'rtl')).toBeUndefined()
  })
})

describe('FC diagnostics', () => {
  const mk = (patch: (s: any) => void, params: Record<string, number> = {}) => {
    const state: any = createVehicleState(1, 1, 'test')
    state.att.t = Date.now()
    patch(state)
    const map = new Map(Object.entries(params))
    const v: any = {
      state, isArdupilot: true, isPx4: false, vclass: 'copter',
      params: { state: 'ready', list: [...map.keys()].map((name) => ({ name, value: map.get(name) })), get: (n: string) => map.get(n), has: (n: string) => map.has(n), getAlias: () => undefined, resolve: (n: string) => n },
    }
    return runDiagnostics(v)
  }
  it('turns pre-arm messages into fixes', () => {
    const r = mk((s) => { s.prearm.messages = ['PreArm: Gyros not healthy', 'PreArm: Logging failed', 'PreArm: Battery 1 unhealthy', 'PreArm: Compass not calibrated'] }, { BATT_MONITOR: 0 })
    const gyro = r.find((i) => i.title === 'Gyros not settled')!
    expect(gyro.fix).toMatchObject({ kind: 'command', id: 'calibration.run', args: { kind: 'gyro' } })
    expect(gyro.auto).toBe(true)
    expect(r.find((i) => i.title.startsWith('SD card'))?.fix).toMatchObject({ id: 'logs.eraseAll' })
    expect(r.find((i) => i.title === 'Battery monitor not configured')?.fix).toMatchObject({ kind: 'params', values: { BATT_MONITOR: 4 } })
    const compass = r.find((i) => i.title === 'Compass not calibrated')!
    expect(compass.auto).toBe(false)
    expect(compass.severity).toBe('critical')
    expect(r[0].severity).toBe('critical')
  })
  it('flags unhealthy sensors, power and vibration', () => {
    const r = mk((s) => { s.sys.present = s.sys.enabled = 0x1 | 0x8; s.sys.health = 0x8; s.power.vcc = 4.2; s.vibe = { x: 70, y: 10, z: 10, clip: [0, 0, 0] } })
    expect(r.find((i) => i.title === '3D gyro unhealthy')?.fix).toMatchObject({ id: 'calibration.run' })
    expect(r.find((i) => i.id === 'vcc')?.severity).toBe('critical')
    expect(r.find((i) => i.id === 'vibe')?.severity).toBe('critical')
    expect(diagScore(r)).toBeLessThan(60)
  })
  it('reports a healthy vehicle', () => {
    const r = mk(() => {})
    expect(r).toEqual([])
    expect(diagScore(r)).toBe(100)
  })
})

describe('voice command parsing', () => {
  const cmds = (t: string) => parseIntent(t)?.intents.map((i) => [i.command, i.args ?? {}])
  it('splits compound spoken commands and strips the wake word', () => {
    expect(cmds('Skynox, what is the battery voltage and switch to loiter mode?')).toEqual([['vehicle.read', { what: 'battery' }], ['vehicle.setMode', { mode: 'loiter' }]])
    expect(cmds('take off to 20 meters then switch to guided mode')).toEqual([['vehicle.takeoff', { altitude: 20 }], ['vehicle.setMode', { mode: 'guided' }]])
  })
  it('understands single commands and questions', () => {
    expect(cmds('switch to loiter mode')).toEqual([['vehicle.setMode', { mode: 'loiter' }]])
    expect(cmds('alt hold mode')).toEqual([['vehicle.setMode', { mode: 'alt hold' }]])
    expect(cmds('how high are we')).toEqual([['vehicle.read', { what: 'altitude' }]])
    expect(cmds('Hey Skynox, return to home')).toEqual([['vehicle.rtl', {}]])
  })
  it('never treats a whole sentence as a mode name and defers unclear requests to the AI', () => {
    expect(parseIntent('what is the weather like and switch to loiter mode')).toBeNull()
    expect(parseIntent('explain why my drone drifts in loiter')).toBeNull()
  })
})

describe('battery reserve to return home', () => {
  const base = { distHome: 600, relAlt: 40, rtlAlt: 30, cruise: 10, climb: 2.5, descent: 1, avgCurrent: 20, capacityMah: 5000, remainingPct: 60, consumedMah: 2000 }
  it('computes time and charge needed to fly home and land', () => {
    const r = estimateReserve(base)
    expect(r.timeHome).toBeCloseTo(600 / 10 + 40 / 1 + 10)       // 110 s
    expect(r.needMah).toBeCloseTo((20 * 110) / 3.6, 0)            // ≈ 611 mAh
    expect(r.remainMah).toBe(3000)
    expect(r.state).toBe('ok')
  })
  it('warns when the margin is tight and goes critical when it is gone', () => {
    expect(estimateReserve({ ...base, remainingPct: 30 }).state).toBe('warn')
    expect(estimateReserve({ ...base, remainingPct: 25, distHome: 2000 }).state).toBe('crit')
  })
  it('is unknown without capacity or a current reading', () => {
    expect(estimateReserve({ ...base, capacityMah: 0 }).state).toBe('unknown')
    expect(estimateReserve({ ...base, avgCurrent: 0 }).state).toBe('unknown')
  })
})
