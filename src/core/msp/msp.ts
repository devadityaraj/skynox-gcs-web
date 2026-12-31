// MSP v1 / v2 protocol (Betaflight, iNav, EmuFlight, Rotorflight) + CLI access.
import { Emitter } from '../util/emitter'

export const MSP = {
  API_VERSION: 1, FC_VARIANT: 2, FC_VERSION: 3, BOARD_INFO: 4, BUILD_INFO: 5, NAME: 10, SET_NAME: 11,
  BATTERY_CONFIG: 32, SET_BATTERY_CONFIG: 33, MODE_RANGES: 34, SET_MODE_RANGE: 35, FEATURE_CONFIG: 36, SET_FEATURE_CONFIG: 37,
  BOARD_ALIGNMENT_CONFIG: 38, MIXER_CONFIG: 42, RX_CONFIG: 44, ADJUSTMENT_RANGES: 52, CF_SERIAL_CONFIG: 54, VOLTAGE_METER_CONFIG: 56,
  ARMING_CONFIG: 61, RX_MAP: 64, REBOOT: 68, DATAFLASH_SUMMARY: 70, DATAFLASH_READ: 71, DATAFLASH_ERASE: 72, FAILSAFE_CONFIG: 75,
  BLACKBOX_CONFIG: 80, OSD_CONFIG: 84, VTX_CONFIG: 88, ADVANCED_CONFIG: 90, FILTER_CONFIG: 92, PID_ADVANCED: 94, SENSOR_CONFIG: 96,
  STATUS: 101, RAW_IMU: 102, SERVO: 103, MOTOR: 104, RC: 105, RAW_GPS: 106, COMP_GPS: 107, ATTITUDE: 108, ALTITUDE: 109, ANALOG: 110,
  RC_TUNING: 111, PID: 112, BOXNAMES: 116, PIDNAMES: 117, BOXIDS: 119, BATTERY_STATE: 130, MOTOR_CONFIG: 131, STATUS_EX: 150, UID: 160,
  SET_RAW_RC: 200, SET_PID: 202, SET_RC_TUNING: 204, ACC_CALIBRATION: 205, MAG_CALIBRATION: 206, RESET_CONF: 208, SET_MOTOR: 214,
  SET_4WAY_IF: 245, EEPROM_WRITE: 250, DEBUG: 254,
} as const

export interface MspFrame { cmd: number; payload: Uint8Array; error: boolean; v2: boolean }

export function crc8DvbS2(data: Uint8Array, start = 0, end = data.length, crc = 0) {
  for (let i = start; i < end; i++) {
    crc ^= data[i]
    for (let k = 0; k < 8; k++) crc = crc & 0x80 ? ((crc << 1) ^ 0xd5) & 0xff : (crc << 1) & 0xff
  }
  return crc
}

export function encodeMsp(cmd: number, payload: Uint8Array = new Uint8Array(), v2 = cmd > 254): Uint8Array {
  if (!v2) {
    const f = new Uint8Array(6 + payload.length)
    f.set([0x24, 0x4d, 0x3c, payload.length, cmd])
    f.set(payload, 5)
    let cs = payload.length ^ cmd
    for (const b of payload) cs ^= b
    f[5 + payload.length] = cs
    return f
  }
  const f = new Uint8Array(9 + payload.length)
  f.set([0x24, 0x58, 0x3c, 0, cmd & 0xff, cmd >> 8, payload.length & 0xff, payload.length >> 8])
  f.set(payload, 8)
  f[8 + payload.length] = crc8DvbS2(f, 3, 8 + payload.length)
  return f
}

export class MspParser {
  private buf: number[] = []
  constructor(private onFrame: (f: MspFrame) => void, private onOther?: (b: number[]) => void) {}
  push(d: Uint8Array) {
    for (const b of d) this.buf.push(b)
    let progressed = true
    while (progressed) {
      progressed = false
      const i = this.buf.indexOf(0x24)
      if (i < 0) { if (this.buf.length) this.onOther?.(this.buf.splice(0)); return }
      if (i > 0) this.onOther?.(this.buf.splice(0, i))
      if (this.buf.length < 3) return
      const t = this.buf[1], dir = this.buf[2]
      if ((t !== 0x4d && t !== 0x58) || (dir !== 0x3e && dir !== 0x21 && dir !== 0x3c)) { this.onOther?.(this.buf.splice(0, 1)); progressed = true; continue }
      if (t === 0x4d) {
        // $ M dir len cmd payload cs; a jumbo frame has len 255 then a 16-bit length, all covered by the XOR checksum
        if (this.buf.length < 6) return
        const jumbo = this.buf[3] === 0xff, at = jumbo ? 7 : 5, cmd = this.buf[4]
        if (jumbo && this.buf.length < 8) return
        const len = jumbo ? this.buf[5] | (this.buf[6] << 8) : this.buf[3]
        // only FC replies are jumbo, and none is near this size: anything else is noise that would stall the parser
        if (jumbo && (dir === 0x3c || len > 16384)) { this.onOther?.(this.buf.splice(0, 1)); progressed = true; continue }
        if (this.buf.length < at + len + 1) return
        let cs = 0
        for (let k = 3; k < at + len; k++) cs ^= this.buf[k]
        const frame = this.buf.splice(0, at + len + 1)
        if (cs === frame[at + len]) this.onFrame({ cmd, payload: Uint8Array.from(frame.slice(at, at + len)), error: dir === 0x21, v2: false })
        progressed = true
      } else {
        if (this.buf.length < 9) return
        const cmd = this.buf[4] | (this.buf[5] << 8), len = this.buf[6] | (this.buf[7] << 8)
        if (this.buf.length < 9 + len) return
        const frame = Uint8Array.from(this.buf.splice(0, 9 + len))
        if (crc8DvbS2(frame, 3, 8 + len) === frame[8 + len]) this.onFrame({ cmd, payload: frame.slice(8, 8 + len), error: dir === 0x21, v2: true })
        progressed = true
      }
    }
  }
}

export class Reader {
  o = 0
  dv: DataView
  constructor(public b: Uint8Array) { this.dv = new DataView(b.buffer, b.byteOffset, b.byteLength) }
  get left() { return this.b.length - this.o }
  u8() { return this.left >= 1 ? this.dv.getUint8(this.o++) : 0 }
  i8() { return this.left >= 1 ? this.dv.getInt8(this.o++) : 0 }
  u16() { const v = this.left >= 2 ? this.dv.getUint16(this.o, true) : 0; this.o += 2; return v }
  i16() { const v = this.left >= 2 ? this.dv.getInt16(this.o, true) : 0; this.o += 2; return v }
  u32() { const v = this.left >= 4 ? this.dv.getUint32(this.o, true) : 0; this.o += 4; return v }
  i32() { const v = this.left >= 4 ? this.dv.getInt32(this.o, true) : 0; this.o += 4; return v }
  str(n: number) { const s = String.fromCharCode(...this.b.subarray(this.o, this.o + n)); this.o += n; return s }
}

export interface MspTransport { write(d: Uint8Array): void; onData?: (d: Uint8Array) => void }

/** A CLI command (or entering the CLI) got no prompt back in time. `partial` is the output received so far. */
export class CliTimeoutError extends Error { constructor(message: string, public partial: string) { super(message) } }

interface Job { cmd: number; payload?: Uint8Array; timeout: number; resolve: (p: Uint8Array) => void; reject: (e: Error) => void; sends: number; timer?: ReturnType<typeof setTimeout> }
/** CLI commands that change nothing, so leaving the CLI after them needs no reboot. */
const READONLY_CLI = /^(get|dump|diff|status|version|help|tasks)\b|^(profile|rateprofile)\s*$/i
const enc = (s: string) => new TextEncoder().encode(s)

/** Request/response MSP client with timeouts and a CLI mode. One request is on the wire at a time, except a motor stop, which jumps the queue. */
export class MspClient extends Emitter<{ frame: MspFrame; cli: string }> {
  private parser: MspParser
  private jobs: Job[] = []
  private cur: Job | null = null
  private stop: Job | null = null
  /** cmd: late replies still owed to requests that timed out or were cancelled after being sent (one per send), dropped until `until`. */
  private stale = new Map<number, { n: number; until: number }>()
  cliMode = false
  private cliBuf = ''
  private _cliDirty = false
  /** true once this CLI session ran a command that may change settings; leaving then sends `exit` (reboot) */
  get cliDirty() { return this._cliDirty }
  constructor(public t: MspTransport) {
    super()
    this.parser = new MspParser((f) => this.onFrame(f), (bytes) => {
      if (this.cliMode) { const s = String.fromCharCode(...bytes); this.cliBuf += s; this.emit('cli', s) }
    })
    t.onData = (d) => {
      if (this.cliMode) { const s = new TextDecoder().decode(d); this.cliBuf += s; this.emit('cli', s); return }
      this.parser.push(d)
    }
  }

  request(cmd: number, payload?: Uint8Array, timeout = 1000): Promise<Uint8Array> {
    return new Promise((resolve, reject) => { this.jobs.push({ cmd, payload, timeout, resolve, reject, sends: 0 }); this.pump() })
  }
  private pump() {
    while (!this.cur && this.jobs.length) {
      const j = this.jobs.shift()!
      if (this.cliMode) j.reject(new Error('FC is in CLI mode'))
      else { this.cur = j; this.send(j) }
    }
  }
  private send(j: Job) {
    j.sends++
    this.t.write(encodeMsp(j.cmd, j.payload))
    j.timer = setTimeout(() => (j.sends < 3 ? this.send(j) : this.cancel(j, new Error(`MSP ${j.cmd} timeout`))), j.timeout)
  }
  private cancel(j: Job, e: Error) {
    const s = this.stale.get(j.cmd), now = Date.now()
    if (j.sends) this.stale.set(j.cmd, { n: (s && now < s.until ? s.n : 0) + j.sends, until: Math.max(now + j.timeout, s && now < s.until ? s.until : 0) })
    this.finish(j, e)
  }
  private finish(j: Job, e: Error | null, payload?: Uint8Array) {
    clearTimeout(j.timer)
    if (this.cur === j) this.cur = null
    if (this.stop === j) this.stop = null
    if (e) j.reject(e)
    else j.resolve(payload!)
    this.pump()
  }
  private onFrame(f: MspFrame) {
    this.emit('frame', f)
    const s = this.stale.get(f.cmd)
    if (s && Date.now() < s.until && s.n > 0) { if (--s.n === 0) this.stale.delete(f.cmd); return }
    if (s) this.stale.delete(f.cmd)
    const j = this.stop?.cmd === f.cmd ? this.stop : this.cur?.cmd === f.cmd ? this.cur : null
    if (j) this.finish(j, f.error ? new Error(`MSP ${f.cmd} not supported by firmware`) : null, f.payload)
  }
  /** Motor stop: reject queued motor commands, write the stop frame now (the very next frame), then cancel an in-flight motor command
   *  and any earlier stop. Frames are written whole, so nothing interleaves; the FC answers in order and replies are matched by command. */
  private stopMotors(p: Uint8Array) {
    if (this.cliMode) return Promise.reject(new Error('FC is in CLI mode'))
    const cancelled = new Error('Motor command cancelled by Stop')
    this.jobs = this.jobs.filter((j) => j.cmd !== MSP.SET_MOTOR || (j.reject(cancelled), false))
    const oldCur = this.cur?.cmd === MSP.SET_MOTOR ? this.cur : null, oldStop = this.stop
    const done = new Promise<Uint8Array>((resolve, reject) => { this.stop = { cmd: MSP.SET_MOTOR, payload: p, timeout: 1000, resolve, reject, sends: 0 }; this.send(this.stop) })
    if (oldCur) this.cancel(oldCur, cancelled)
    if (oldStop) this.cancel(oldStop, cancelled)
    return done
  }

  /** Throws CliTimeoutError (after leaving the CLI again) when no prompt appears. */
  async enterCli(): Promise<string> {
    this.cliMode = true
    this.cliBuf = ''
    this._cliDirty = false
    this.t.write(enc('#'))
    try { await this.waitPrompt(3000, 'The flight controller did not open its CLI') } catch (e) { await this.exitCli(false); throw e }
    const banner = this.cliBuf
    this.cliBuf = ''
    return banner
  }
  private async waitPrompt(ms: number, what: string) {
    const t0 = Date.now()
    while (Date.now() - t0 < ms) {
      if (/\r?\n# $|^# $/.test(this.cliBuf) || this.cliBuf.endsWith('# ')) return
      await new Promise((r) => setTimeout(r, 30))
    }
    throw new CliTimeoutError(`${what} (no prompt within ${ms / 1000} s)`, this.cliBuf)
  }
  private noteCli(s: string) { if (s.split(/\r?\n/).some((l) => l.trim() && !READONLY_CLI.test(l.trim()))) this._cliDirty = true }
  /** Run a CLI command and return its output (without the echoed command and prompt). Throws CliTimeoutError if the prompt doesn't return. */
  async cli(cmd: string, ms = 4000): Promise<string> {
    if (!this.cliMode) await this.enterCli()
    this.cliBuf = ''
    this.noteCli(cmd)
    this.t.write(enc(cmd + '\n'))
    await this.waitPrompt(ms, `CLI "${cmd}" did not finish`)
    const out = this.cliBuf.replace(/\r/g, '').split('\n')
    out.shift() // echoed command
    if (out[out.length - 1]?.startsWith('#')) out.pop()
    this.cliBuf = ''
    return out.join('\n').trim()
  }
  sendRawCli(s: string) { this.noteCli(s); this.t.write(enc(s)) }
  /** save: write and reboot. Otherwise "exit noreboot" if this session only read (Betaflight 4.x leaves the CLI without rebooting;
   *  firmware without the option ignores it and reboots, as plain "exit" did), and plain "exit" after anything that may have changed
   *  settings, so the reboot discards them instead of leaving them live and unsaved. */
  async exitCli(save: boolean) {
    this.t.write(enc(save ? 'save\n' : this._cliDirty ? 'exit\n' : 'exit noreboot\n'))
    this.cliMode = false
  }

  // ---- typed helpers
  async identify() {
    const api = new Reader(await this.request(MSP.API_VERSION))
    const apiV = `${(api.u8(), api.u8())}.${api.u8()}`
    const variant = new Reader(await this.request(MSP.FC_VARIANT)).str(4)
    const ver = new Reader(await this.request(MSP.FC_VERSION))
    const version = `${ver.u8()}.${ver.u8()}.${ver.u8()}`
    let board = '', target = '', uid = '', boardName = '', manufacturer = ''
    // MSP_BOARD_INFO: id[4] hwRev u16 boardType u8 | capabilities u8, targetName (MCU on unified targets), boardName, manufacturerId
    try {
      const b = new Reader(await this.request(MSP.BOARD_INFO)); board = b.str(4); b.u16(); b.u8()
      if (b.left > 1) { b.u8(); const tl = b.u8(); target = b.str(tl) }
      if (b.left > 0) { const bl = b.u8(); boardName = b.str(bl) }
      if (b.left > 0) { const ml = b.u8(); manufacturer = b.str(ml) }
    } catch { /* old fw */ }
    try { const u = new Reader(await this.request(MSP.UID)); uid = [u.u32(), u.u32(), u.u32()].map((x) => x.toString(16).padStart(8, '0')).join('') } catch { /* */ }
    let name = ''
    try { name = new TextDecoder().decode(await this.request(MSP.NAME)) } catch { /* */ }
    return { api: apiV, variant, version, board, target, uid, name, boardName: boardName.replace(/\0/g, '').trim(), manufacturer: manufacturer.replace(/\0/g, '').trim() }
  }
  async attitude() { const r = new Reader(await this.request(MSP.ATTITUDE)); return { roll: r.i16() / 10, pitch: r.i16() / 10, yaw: r.i16() } }
  async rc() { const p = await this.request(MSP.RC); const r = new Reader(p); return Array.from({ length: p.length / 2 }, () => r.u16()) }
  async motors() { const p = await this.request(MSP.MOTOR); const r = new Reader(p); return Array.from({ length: p.length / 2 }, () => r.u16()) }
  async analog() { const r = new Reader(await this.request(MSP.ANALOG)); return { vbat: r.u8() / 10, mah: r.u16(), rssi: r.u16(), amps: r.i16() / 100, vbatPrecise: r.left >= 2 ? r.u16() / 100 : 0 } }
  async status() {
    const r = new Reader(await this.request(MSP.STATUS_EX).catch(() => this.request(MSP.STATUS)))
    const cycleTime = r.u16(), i2cErr = r.u16(), sensors = r.u16(), flags = r.u32(), profile = r.u8()
    const load = r.u16()
    let armingDisable = 0
    if (r.left >= 7) { r.u8(); r.u8(); const fc = r.u8(); for (let i = 0; i < fc; i++) r.u8(); r.u8(); armingDisable = r.u32() }
    return { cycleTime, i2cErr, sensors, flags, profile, load, armingDisable }
  }
  async rawImu() { const r = new Reader(await this.request(MSP.RAW_IMU)); return { acc: [r.i16(), r.i16(), r.i16()], gyro: [r.i16(), r.i16(), r.i16()], mag: [r.i16(), r.i16(), r.i16()] } }
  async boxNames() { return new TextDecoder().decode(await this.request(MSP.BOXNAMES)).split(';').filter(Boolean) }
  async setMotors(values: number[]) {
    const p = new Uint8Array(16)
    const dv = new DataView(p.buffer)
    for (let i = 0; i < 8; i++) dv.setUint16(i * 2, values[i] ?? 1000, true)
    await (values.slice(0, 8).every((v) => v <= 1000) ? this.stopMotors(p) : this.request(MSP.SET_MOTOR, p))
  }
  async calibrateAcc() { await this.request(MSP.ACC_CALIBRATION) }
  async calibrateMag() { await this.request(MSP.MAG_CALIBRATION) }
  async save() { await this.request(MSP.EEPROM_WRITE) }
  async reboot() { this.t.write(encodeMsp(MSP.REBOOT)) }
  /** Betaflight MSP_SET_REBOOT types: 0 firmware, 1 ROM bootloader (STM32 DFU), 2 mass storage, 4 flash bootloader. */
  rebootTo(type: 0 | 1 | 2 | 3 | 4) { this.t.write(encodeMsp(MSP.REBOOT, Uint8Array.of(type))) }
  /** Fallbacks used when MSP reboot is ignored: 'R' outside an MSP frame reboots to the bootloader; CLI "bl" does the same. */
  forceBootloader(step: 'R' | 'cli') {
    const enc = new TextEncoder()
    if (step === 'R') this.t.write(enc.encode('R'))
    else { this.t.write(enc.encode('#')); setTimeout(() => this.t.write(enc.encode('\r\nbl\r\n')), 400) }
  }
  async resetConfig() { await this.request(MSP.RESET_CONF) }
  async dataflashSummary() { const r = new Reader(await this.request(MSP.DATAFLASH_SUMMARY)); return { ready: !!(r.u8() & 1), sectors: r.u32(), total: r.u32(), used: r.u32() } }
  async dataflashRead(addr: number, size = 4096): Promise<{ addr: number; data: Uint8Array }> {
    const p = new Uint8Array(7)
    const dv = new DataView(p.buffer)
    dv.setUint32(0, addr, true); dv.setUint16(4, size, true); p[6] = 0 // no compression
    const r = await this.request(MSP.DATAFLASH_READ, p, 3000)
    const rd = new Reader(r)
    const a = rd.u32()
    if (a !== addr) throw new Error(`Dataflash reply for 0x${a.toString(16)}, asked 0x${addr.toString(16)}`)
    const len = rd.u16()
    rd.u8() // compression type
    return { addr: a, data: r.slice(rd.o, rd.o + len) }
  }
  async dataflashErase() { await this.request(MSP.DATAFLASH_ERASE) }
}

/** Parse Betaflight-style "get" output: "name = value" lines (also "Allowed range"/"Allowed values"). */
export function parseCliGet(out: string): Record<string, { value: string; allowed?: string }> {
  const res: Record<string, { value: string; allowed?: string }> = {}
  let last: string | null = null
  for (const line of out.split('\n')) {
    const m = line.match(/^([a-z0-9_]+)\s*=\s*(.*)$/i)
    if (m) { last = m[1]; res[m[1]] = { value: m[2].trim() }; continue }
    const a = line.match(/^Allowed (?:range|values|array length)?:?\s*(.*)$/i)
    if (a && last) res[last].allowed = a[1].trim()
  }
  return res
}
