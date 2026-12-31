import { E, MSG_ID, type MavPacket } from '../mavlink'
import { Emitter, sleep } from '../util/emitter'
import { ACCEL_POSITIONS, CALIBRATIONS, type CalDef, type CalKind } from '../data/calibrations'
import type { Vehicle } from './Vehicle'
import { addSample, AXES, captureValues, centredThrottle, mapParam, maxChannels, newCapture, rcMap, requiredAxes, setCentre, validateCapture } from './rcCal'

export type CalStatus = 'idle' | 'running' | 'waiting' | 'success' | 'failed' | 'cancelled'

export interface CalPrompt { text: string; accelPos?: number; actions: string[]; input?: { label: string; unit?: string; value?: number } }

export interface CalState {
  kind: CalKind | null
  status: CalStatus
  message: string
  progress: number // 0..100
  prompt?: CalPrompt
  log: string[]
  result?: Record<string, any>
}

export interface CalResult { kind: CalKind; ok: boolean; message: string; data?: Record<string, any>; time: number }

const CMD = E.MAV_CMD

/** Calibration engine. Each routine reports progress via `state` and resolves with a result. */
export class CalibrationManager extends Emitter<{ state: CalState }> {
  state: CalState = { kind: null, status: 'idle', message: '', progress: 0, log: [] }
  history: CalResult[] = []
  private abort?: AbortController
  private userResolve?: (action: string, value?: number) => void

  constructor(private v: Vehicle) { super() }

  /** Calibrations relevant to the connected vehicle, filtered by fitted hardware. */
  available(): CalDef[] {
    const list = CALIBRATIONS[this.v.vclass] ?? CALIBRATIONS.generic
    return list.filter((c) => !c.requiresParam || !this.v.params.has(c.requiresParam) || (this.v.params.get(c.requiresParam) ?? 0) !== 0)
  }

  private set(p: Partial<CalState>) {
    this.state = { ...this.state, ...p }
    if (p.message) this.state.log = [...this.state.log, `${new Date().toLocaleTimeString()}  ${p.message}`].slice(-200)
    this.emit('state', this.state)
    this.v.touch()
  }

  /** UI answers a prompt (e.g. "Done", "Cancel", or an input value). */
  respond(action: string, value?: number) { this.userResolve?.(action, value) }

  private ask(prompt: CalPrompt): Promise<{ action: string; value?: number }> {
    this.set({ status: 'waiting', prompt })
    return new Promise((resolve, reject) => {
      this.userResolve = (action, value) => {
        this.userResolve = undefined
        this.set({ status: 'running', prompt: undefined })
        if (action === 'Cancel') reject(new Error('Cancelled'))
        else resolve({ action, value })
      }
      this.abort?.signal.addEventListener('abort', () => reject(new Error('Cancelled')))
    })
  }

  cancel() {
    if (this.state.kind === 'compass') this.v.cmd.send(CMD.DO_CANCEL_MAG_CAL, [0], { retries: 1 }).catch(() => {})
    if (this.state.kind === 'compassmot') this.v.send('COMMAND_ACK', { command: CMD.PREFLIGHT_CALIBRATION, result: 0 })
    this.abort?.abort()
    this.userResolve?.('Cancel')
  }

  get running() { return this.state.status === 'running' || this.state.status === 'waiting' }

  /** Run one calibration by kind. */
  async run(kind: CalKind, opts: Record<string, any> = {}): Promise<CalResult> {
    if (this.running) throw new Error('A calibration is already running')
    if (this.v.state.armed) throw new Error('Calibration is blocked while the vehicle is armed')
    this.abort = new AbortController()
    const signal = this.abort.signal
    this.set({ kind, status: 'running', message: `Starting ${kind} calibration`, progress: 0, prompt: undefined, result: undefined, log: [] })
    let res: CalResult
    try {
      const data = await this.dispatch(kind, signal, opts)
      res = { kind, ok: true, message: data?.message ?? 'Calibration complete', data, time: Date.now() }
      this.set({ status: 'success', message: res.message, progress: 100, result: data })
    } catch (e) {
      const msg = (e as Error).message
      const cancelled = signal.aborted || msg === 'Cancelled'
      res = { kind, ok: false, message: cancelled ? 'Cancelled' : msg, time: Date.now() }
      this.set({ status: cancelled ? 'cancelled' : 'failed', message: res.message, prompt: undefined })
    }
    this.history.push(res)
    return res
  }

  private async dispatch(kind: CalKind, signal: AbortSignal, opts: Record<string, any>): Promise<Record<string, any> | undefined> {
    switch (kind) {
      case 'gyro': return this.simple([1, 0, 0, 0, 0, 0, 0], 'Gyro calibrated', 15000)
      case 'level': {
        await this.ask({ text: 'Place the vehicle in its level flying attitude and keep it still.', accelPos: 1, actions: ['Done', 'Cancel'] })
        return this.simple([0, 0, 0, 0, 2, 0, 0], 'Level calibration saved (AHRS trims updated)', 15000)
      }
      case 'baro': case 'depth': return this.simple([0, 0, 1, 0, 0, 0, 0], kind === 'depth' ? 'Depth sensor zeroed' : 'Ground pressure calibrated', 10000)
      case 'airspeed': return this.simple([0, 0, 0, 0, 0, 2, 0], 'Airspeed offset calibrated', 15000)
      case 'accel': return this.accel(signal)
      case 'compass': return this.compass(signal)
      case 'compass-large': return this.compassLarge(signal, opts)
      case 'compassmot': return this.compassMot(signal)
      case 'radio': return this.radio(signal)
      case 'esc': return this.esc(signal)
      case 'vibration': return this.vibration(signal)
      case 'battery': return this.battery(signal, opts)
      case 'transition': return this.transitionCheck()
      case 'motor-test': case 'thruster':
        return this.motorSequence(signal, opts)
      case 'leak': return this.leak(signal)
      case 'tracker-servo': {
        await this.ask({ text: 'Tracker will be put in SERVO_TEST then SCAN mode to sweep the servos. Watch that yaw/pitch move through their full range.', actions: ['Start', 'Cancel'] })
        await this.v.cmd.run(CMD.DO_SET_MODE, [1, 2]) // SCAN
        await sleep(8000, signal)
        await this.v.cmd.run(CMD.DO_SET_MODE, [1, 1]) // STOP
        const ok = await this.ask({ text: 'Did both servos sweep smoothly through their full range?', actions: ['Yes', 'No'] })
        if (ok.action !== 'Yes') throw new Error('Servo sweep not confirmed — adjust SERVO_YAW/PITCH ranges')
        return { message: 'Tracker servo sweep confirmed' }
      }
      default: {
        // guided manual checks (surface-check, servo, rangefinder, flow, gimbal, steering, wheel-encoder)
        const prompts: Partial<Record<CalKind, string>> = {
          'surface-check': 'Switch to MANUAL, move each stick and confirm the matching surface deflects correctly. Then switch to FBWA, tilt the plane and confirm the surfaces counter-act.',
          servo: 'Use the Servo panel (Motors & ESC tab) to set SERVOx_MIN / TRIM / MAX for each output, then confirm.',
          rangefinder: `Hold a known distance under the sensor. Live reading: ${this.v.state.rangefinder?.distance?.toFixed(2) ?? '—'} m.`,
          flow: 'Hold the vehicle 1 m above ground and roll/pitch it. Flow and gyro rates should match; adjust FLOW_FXSCALER/FLOW_FYSCALER if not.',
          gimbal: 'Centre the gimbal using the gimbal pad and verify it reaches its angle limits.',
          steering: 'Drive straight at a steady speed in MANUAL and toggle the "Learn Cruise" aux switch, or set CRUISE_SPEED/CRUISE_THROTTLE manually.',
          'wheel-encoder': 'Drive exactly 10 m in a straight line, then confirm. WENC_CPR will be calculated from counts.',
        }
        const r = await this.ask({ text: prompts[kind] ?? 'Follow the on-screen guidance and confirm.', actions: ['Passed', 'Failed', 'Cancel'] })
        if (r.action !== 'Passed') throw new Error('Check reported as failed by the user')
        return { message: 'Check confirmed by user' }
      }
    }
  }

  private async simple(params: number[], okMsg: string, timeoutMs: number) {
    this.set({ message: 'Command sent, waiting for vehicle…', progress: 20 })
    const r = await this.v.cmd.send(CMD.PREFLIGHT_CALIBRATION, params, { timeoutMs, retries: 1, onProgress: (p) => this.set({ progress: p }) })
    if (!r.ok) throw new Error(`Vehicle rejected calibration: ${r.resultName}`)
    return { message: okMsg }
  }

  private async accel(signal: AbortSignal) {
    let lastPos = 0
    let final: 'success' | 'failed' | null = null
    const positions = new Set<number>()
    const off = this.v.on('accelCalPos', (pos) => {
      if (pos === E.ACCELCAL_VEHICLE_POS.SUCCESS) final = 'success'
      else if (pos === E.ACCELCAL_VEHICLE_POS.FAILED) final = 'failed'
      else lastPos = pos
    })
    const offTxt = this.v.on('statustext', (t) => {
      if (/calibration successful/i.test(t.text)) final = 'success'
      if (/calibration failed/i.test(t.text)) final = 'failed'
    })
    try {
      const r = await this.v.cmd.send(CMD.PREFLIGHT_CALIBRATION, [0, 0, 0, 0, 1, 0, 0], { timeoutMs: 3000 })
      if (!r.ok) throw new Error(`Vehicle rejected accelerometer calibration: ${r.resultName}`)
      const t0 = Date.now()
      while (!final) {
        if (lastPos && !positions.has(lastPos)) {
          const pos = lastPos
          positions.add(pos)
          const info = ACCEL_POSITIONS[pos]
          this.set({ message: `Place vehicle: ${info.label}`, progress: ((pos - 1) / 6) * 100 })
          await this.ask({ text: info.hint + ' Hold it still, then press Done.', accelPos: pos, actions: ['Done', 'Cancel'] })
          this.v.cmd.send(CMD.ACCELCAL_VEHICLE_POS, [pos], { retries: 1, timeoutMs: 1000 }).catch(() => {})
          this.set({ message: `Sampling ${info.label}…` })
        }
        await sleep(100, signal)
        if (Date.now() - t0 > 600000) throw new Error('Accelerometer calibration timed out')
      }
      if (final === 'failed') throw new Error('Accelerometer calibration failed — keep the vehicle very still in each position and retry')
      return { message: 'Accelerometer calibrated. Reboot the flight controller to apply.', reboot: true }
    } finally { off(); offTxt() }
  }

  private async compass(signal: AbortSignal) {
    const reports = new Map<number, Record<string, any>>()
    const off = this.v.onMsg('MAG_CAL_REPORT', (p: MavPacket) => { reports.set(p.msg.compass_id, p.msg) })
    this.v.state.magCal = []
    try {
      const r = await this.v.cmd.send(CMD.DO_START_MAG_CAL, [0, 1, 1, 0, 0, 0, 0], { timeoutMs: 3000 })
      if (!r.ok) throw new Error(`Vehicle rejected compass calibration: ${r.resultName}`)
      this.set({ message: 'Rotate the vehicle: point each side (nose, tail, left, right, top, bottom) toward the ground in turn.', progress: 0 })
      const t0 = Date.now()
      while (true) {
        await sleep(200, signal)
        const prog = this.v.state.magCal
        const n = Math.max(prog.length, 1)
        const pct = prog.reduce((a, b) => a + b.pct, 0) / n
        this.set({ progress: Math.round(pct) })
        if (prog.length && reports.size >= prog.length) break
        if (Date.now() - t0 > 300000) throw new Error('Compass calibration timed out')
      }
      const results = [...reports.values()].map((m) => ({
        compass: m.compass_id, status: m.cal_status, fitness: m.fitness,
        offsets: [m.ofs_x, m.ofs_y, m.ofs_z], diag: [m.diag_x, m.diag_y, m.diag_z], offdiag: [m.offdiag_x, m.offdiag_y, m.offdiag_z],
        orientationConfidence: m.orientation_confidence, scale: m.scale_factor,
      }))
      const failed = results.filter((x) => x.status !== E.MAG_CAL_STATUS.MAG_CAL_SUCCESS)
      if (failed.length) throw new Error(`Compass ${failed.map((f) => f.compass + 1).join(', ')} failed (status ${failed.map((f) => f.status).join(',')})`)
      return { message: 'Compass calibration successful. Reboot to apply new offsets.', results, reboot: true }
    } finally { off() }
  }

  private async compassLarge(signal: AbortSignal, opts: Record<string, any>) {
    let yaw = opts.yaw
    if (yaw === undefined) {
      const r = await this.ask({ text: 'Point the vehicle to a known true heading and enter it (degrees).', actions: ['Calibrate', 'Cancel'], input: { label: 'Heading', unit: '°', value: 0 } })
      yaw = r.value ?? 0
    }
    if (signal.aborted) throw new Error('Cancelled')
    const r = await this.v.cmd.send(CMD.FIXED_MAG_CAL_YAW, [yaw, 0, 0, 0], { timeoutMs: 5000 })
    if (!r.ok) throw new Error(`Large-vehicle mag cal rejected: ${r.resultName} (needs GPS lock)`)
    return { message: `Compass calibrated using heading ${yaw}°` }
  }

  private async compassMot(signal: AbortSignal) {
    let last: Record<string, any> | null = null
    const off = this.v.onMsg('COMPASSMOT_STATUS', (p) => { last = p.msg; this.set({ progress: Math.min(100, p.msg.throttle / 10), message: `Throttle ${(p.msg.throttle / 10).toFixed(0)}%  current ${p.msg.current.toFixed(1)} A  interference ${p.msg.interference}%` }) })
    try {
      this.v.cmd.send(CMD.PREFLIGHT_CALIBRATION, [0, 0, 0, 0, 0, 1, 0], { timeoutMs: 120000, retries: 0 }).catch(() => {})
      await this.ask({ text: 'Raise the throttle slowly to 50–75% for 5–10 s, then lower it to zero and press Finish.', actions: ['Finish', 'Cancel'] })
      this.v.send('COMMAND_ACK', { command: CMD.PREFLIGHT_CALIBRATION, result: 0 })
      await sleep(500, signal)
      if (!last) throw new Error('No CompassMot data received (check throttle / battery current sensor)')
      const l = last as Record<string, any>
      return { message: `CompassMot done: interference ${l.interference}%`, interference: l.interference, compensation: [l.CompensationX, l.CompensationY, l.CompensationZ] }
    } finally { off() }
  }

  private async radio(signal: AbortSignal) {
    if (!this.v.isArdupilot && !this.v.isPx4) throw new Error('Radio calibration is supported on ArduPilot and PX4 only.')
    if (!this.v.state.rc.count && !this.v.state.rc.channels.some((c) => c > 0 && c !== 65535)) throw new Error('No RC input detected. Bind and power on your transmitter.')
    if (this.v.isPx4) {
      const unset = AXES.map((a) => mapParam(a, true)).filter((p) => this.v.params.has(p) && !this.v.params.get(p))
      if (unset.length) throw new Error(`Assign ${unset.join(', ')} first (Radio tab → Channel mapping). PX4 leaves them unassigned until the sticks are mapped.`)
    }
    const ground = centredThrottle(this.v.vclass, this.v.isArdupilot)
    await this.ask({ text: 'Remove the propellers. Turn on your transmitter and centre all sticks. Then press Start and move EVERY stick and switch to its full extents.', actions: ['Start', 'Cancel'] })
    // 10 Hz RC_CHANNELS while capturing so short stick extremes are not missed (default stream is 2 Hz); a refusal is
    // harmless. Both requests share the SET_MESSAGE_INTERVAL queue, so the restore always goes out after the raise.
    const rcRate = (hz: number | 'default') => { this.v.setMessageRate(MSG_ID.RC_CHANNELS, hz).catch(() => {}) }
    rcRate(10)
    // stick sweeps can rudder-arm (throttle low + yaw right): stop at once if that happens, never rewrite RC ranges armed
    const ARMED = 'Vehicle armed during calibration — disarm and run it again; nothing was written'
    let armedMidSweep = false
    let cap = newCapture()
    const sample = setInterval(() => {
      if (this.v.state.armed) { armedMidSweep = true; clearInterval(sample); this.respond('Cancel'); return }
      cap = addSample(cap, this.v.state.rc.channels)
      this.set({ result: { min: cap.min, max: cap.max, live: [...this.v.state.rc.channels] } })
    }, 50)
    try {
      await this.ask({ text: `Keep moving all sticks and switches to their extremes. Press "Sticks centred" when done and sticks are back in the middle (${ground ? 'throttle/trigger at neutral' : 'throttle low'}).`, actions: ['Sticks centred', 'Cancel'] })
        .catch((e) => { throw armedMidSweep ? new Error(ARMED) : e })
      clearInterval(sample)
      cap = setCentre(cap, this.v.state.rc.channels) // trims from the sticks-centred position the user just confirmed
      const map = rcMap((name) => this.v.params.get(name), this.v.isPx4)
      const problems = validateCapture(cap, map, requiredAxes(this.v.vclass), { throttleCentre: ground })
      if (problems.length) throw new Error(problems.join(' '))
      const values = captureValues(cap, map, { throttleCentre: ground, channels: maxChannels(this.v.isPx4) }) // RCx_MIN / MAX / TRIM: same names on ArduPilot and PX4
      if (this.v.state.armed) throw new Error(ARMED)
      this.set({ message: `Writing ${Object.keys(values).length} RC parameters…` })
      const failed = await this.v.params.setMany(values, (d, t) => this.set({ progress: (100 * d) / t }), signal)
      if (failed.length) throw new Error(`Failed to write ${failed.map((f) => f.name).join(', ')}`)
      return { message: 'Radio calibration saved', values }
    } finally { clearInterval(sample); rcRate('default') }
  }

  private async esc(signal: AbortSignal) {
    if (this.v.isPx4) {
      await this.ask({ text: 'Props OFF. Disconnect the battery now (keep USB). Press Continue, then connect the battery when told.', actions: ['Continue', 'Cancel'] })
      const r = await this.v.cmd.send(CMD.PREFLIGHT_CALIBRATION, [0, 0, 0, 0, 0, 0, 1], { timeoutMs: 60000 })
      if (!r.ok) throw new Error(`ESC calibration rejected: ${r.resultName}`)
      return { message: 'ESC calibration complete' }
    }
    const proto = this.v.params.getAlias('motPwmType') ?? 0
    if (proto >= 4) return { message: 'DShot ESCs do not require throttle calibration.' }
    await this.v.params.setAlias('escCalibration', 3, signal)
    await this.ask({ text: 'ESC_CALIBRATION set to 3. Disconnect USB and battery. Reconnect the battery: the FC will calibrate ESCs on boot (listen for the beeps), then disconnect and reconnect normally. Press Done afterwards.', actions: ['Done', 'Cancel'] })
    return { message: 'ESC calibration armed for next power-up (ESC_CALIBRATION=3)' }
  }

  private async motorSequence(signal: AbortSignal, opts: Record<string, any>) {
    const count = opts.count ?? motorCount(this.v)
    const throttle = opts.throttle ?? 8
    for (let m = 1; m <= count; m++) {
      this.set({ message: `Spinning motor ${String.fromCharCode(64 + m)} (output ${m}) at ${throttle}%`, progress: ((m - 1) / count) * 100 })
      const r = await this.v.cmd.send(CMD.DO_MOTOR_TEST, [m, E.MOTOR_TEST_THROTTLE_TYPE.MOTOR_TEST_THROTTLE_PERCENT, throttle, 2, 0, E.MOTOR_TEST_ORDER.SEQUENCE], { timeoutMs: 3000 })
      if (!r.ok) throw new Error(`Motor test rejected: ${r.resultName}`)
      await sleep(2500, signal)
    }
    const ok = await this.ask({ text: 'Did the motors spin in order A, B, C… (clockwise from front-right) with the directions shown on the frame diagram?', actions: ['Yes', 'No'] })
    if (ok.action !== 'Yes') throw new Error('Motor order/direction mismatch — swap motor wires or adjust SERVOx_FUNCTION')
    return { message: `All ${count} motors verified` }
  }

  private async vibration(signal: AbortSignal) {
    const samples: { x: number; y: number; z: number }[] = []
    const clip0 = [...this.v.state.vibe.clip]
    for (let i = 0; i < 50; i++) {
      await sleep(200, signal)
      samples.push({ ...this.v.state.vibe })
      this.set({ progress: (i + 1) * 2, message: `Sampling vibration ${(i + 1) * 2}%` })
    }
    const avg = (k: 'x' | 'y' | 'z') => samples.reduce((a, s) => a + s[k], 0) / samples.length
    const peak = Math.max(...samples.map((s) => Math.max(s.x, s.y, s.z)))
    const clips = this.v.state.vibe.clip.map((c, i) => c - clip0[i])
    const level = peak < 30 ? 'good' : peak < 60 ? 'marginal' : 'bad'
    const data = { avg: { x: avg('x'), y: avg('y'), z: avg('z') }, peak, clipping: clips, level }
    if (level === 'bad' || clips.some((c) => c > 0)) throw Object.assign(new Error(`Vibration ${level}: peak ${peak.toFixed(1)} m/s², clipping ${clips.join('/')}`), { data })
    return { message: `Vibration ${level} (peak ${peak.toFixed(1)} m/s²)`, ...data }
  }

  private async battery(signal: AbortSignal, opts: Record<string, any>) {
    const b = this.v.state.battery[0]
    if (!b) throw new Error('No battery monitor data')
    const measured = opts.measuredVoltage ?? (await this.ask({ text: `Reported voltage: ${b.voltage.toFixed(2)} V. Measure the battery with a multimeter and enter the actual voltage.`, actions: ['Apply', 'Cancel'], input: { label: 'Measured voltage', unit: 'V', value: +b.voltage.toFixed(2) } })).value
    const mult = this.v.params.getAlias('battVoltMult')
    if (!measured || !mult || !b.voltage) throw new Error('Cannot compute voltage multiplier')
    const newMult = (mult * measured) / b.voltage
    await this.v.params.setAlias('battVoltMult', +newMult.toFixed(4), signal)
    const result: Record<string, any> = { message: `BATT_VOLT_MULT ${mult.toFixed(4)} → ${newMult.toFixed(4)}`, voltMult: newMult }
    if (opts.measuredCurrent && b.current > 0) {
      const apv = this.v.params.getAlias('battAmpPerVolt')
      if (apv) {
        const newApv = (apv * opts.measuredCurrent) / b.current
        await this.v.params.setAlias('battAmpPerVolt', +newApv.toFixed(3), signal)
        result.ampPerVolt = newApv
        result.message += `, BATT_AMP_PERVLT → ${newApv.toFixed(3)}`
      }
    }
    return result
  }

  private async transitionCheck() {
    const p = this.v.params
    const issues: string[] = []
    if (!p.get('Q_ENABLE')) issues.push('Q_ENABLE is 0 (QuadPlane disabled)')
    const arsp = p.get('ARSPD_FBW_MIN') ?? p.get('AIRSPEED_MIN') ?? 0
    const assist = p.get('Q_ASSIST_SPEED') ?? 0
    if (assist <= 0) issues.push('Q_ASSIST_SPEED not set — no VTOL assist if airspeed drops')
    if (arsp && assist > arsp) issues.push('Q_ASSIST_SPEED is above minimum airspeed')
    if ((p.get('Q_TRANSITION_MS') ?? 5000) < 2000) issues.push('Q_TRANSITION_MS very short')
    if (issues.length) throw new Error(issues.join('; '))
    return { message: 'Transition parameters look consistent' }
  }

  private async leak(signal: AbortSignal) {
    let detected = false
    const off = this.v.on('statustext', (t) => { if (/leak/i.test(t.text)) detected = true })
    try {
      this.set({ message: 'Touch the leak probe with a wet finger now…' })
      const t0 = Date.now()
      while (!detected && Date.now() - t0 < 30000) await sleep(200, signal)
      if (!detected) throw new Error('No leak report received in 30 s — check LEAK1_PIN / LEAK1_LOGIC')
      return { message: 'Leak detector working' }
    } finally { off() }
  }
}

export function motorCount(v: Vehicle): number {
  const t = v.state.mavType
  const T = E.MAV_TYPE
  if (t === T.HEXAROTOR) return 6
  if (t === T.OCTOROTOR) return 8
  if (t === T.TRICOPTER) return 3
  if (t === T.COAXIAL) return 2
  if (t === T.DECAROTOR) return 10
  if (t === T.DODECAROTOR) return 12
  if (v.vclass === 'sub') return v.params.get('FRAME_CONFIG') === 1 ? 6 : 8
  if (v.vclass === 'rover' || v.vclass === 'boat') return 2
  if (v.vclass === 'vtol') return 4
  return 4
}
