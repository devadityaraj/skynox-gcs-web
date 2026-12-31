import { describe, it, expect } from 'vitest'
import { proposeTune, cellCandidates, type Proposal } from '../src/core/autotune/rules'
import { validateProfile, parseProfileJson, questionsFor, profileSchemaForPrompt, PURPOSES, VEHICLES, ISSUES, CHEMISTRIES, type DroneProfile } from '../src/core/autotune/profile'
import { bfSliderPids, BF_BASE_PIDS } from '../src/core/tuning/sliders'
import { restoreRisk, restoreProblem, snapshotMatchesProposal, LIMITS, allowList, isForbidden, canApply, takeSnapshot, diffToRestore, parseSnapshot, enforceLimits, paramNumber, type Firmware, type ParamSnapshot } from '../src/core/autotune/safety'

// ---- board snapshots: firmware defaults plus parameters Auto PID must never touch
const AP: ParamSnapshot = {
  ...Object.fromEntries(['RLL', 'PIT'].flatMap((a) => [[`ATC_RAT_${a}_P`, 0.135], [`ATC_RAT_${a}_I`, 0.135], [`ATC_RAT_${a}_D`, 0.0036], [`ATC_RAT_${a}_FF`, 0], [`ATC_RAT_${a}_FLTT`, 20], [`ATC_RAT_${a}_FLTD`, 20], [`ATC_RAT_${a}_FLTE`, 0], [`ATC_ANG_${a}_P`, 4.5]])),
  ATC_RAT_YAW_P: 0.18, ATC_RAT_YAW_I: 0.018, ATC_RAT_YAW_D: 0, ATC_RAT_YAW_FF: 0, ATC_RAT_YAW_FLTT: 20, ATC_RAT_YAW_FLTE: 2.5, ATC_RAT_YAW_FLTD: 0, ATC_ANG_YAW_P: 4.5,
  ATC_ACCEL_R_MAX: 110000, ATC_ACCEL_P_MAX: 110000, ATC_ACCEL_Y_MAX: 27000, ATC_INPUT_TC: 0.15, MOT_THST_EXPO: 0.65, MOT_THST_HOVER: 0.35, INS_GYRO_FILTER: 20, INS_ACCEL_FILTER: 20,
  ACRO_RP_RATE: 360, ACRO_RP_EXPO: 0.3, ACRO_Y_RATE: 202.5, ACRO_Y_EXPO: 0, BATT_ARM_VOLT: 0, BATT_LOW_VOLT: 10.5, BATT_CRT_VOLT: 0, MOT_BAT_VOLT_MAX: 0, MOT_BAT_VOLT_MIN: 0, INS_HNTCH_ENABLE: 0,
  ARMING_CHECK: 1, FS_THR_ENABLE: 1, BATT_FS_LOW_ACT: 2, GPS_TYPE: 1, COMPASS_USE: 1, EK3_ENABLE: 1, SERIAL1_PROTOCOL: 2, RCMAP_ROLL: 1, RC1_MIN: 1000, SERVO1_FUNCTION: 33, MOT_PWM_TYPE: 0, FENCE_ENABLE: 0,
}
const PX4: ParamSnapshot = {
  ...Object.fromEntries(['ROLL', 'PITCH'].flatMap((a) => [[`MC_${a}RATE_P`, 0.15], [`MC_${a}RATE_I`, 0.2], [`MC_${a}RATE_D`, 0.003], [`MC_${a}RATE_FF`, 0], [`MC_${a}_P`, 6.5]])),
  MC_YAWRATE_P: 0.2, MC_YAWRATE_I: 0.1, MC_YAWRATE_D: 0, MC_YAWRATE_FF: 0, MC_YAW_P: 2.8, IMU_GYRO_CUTOFF: 40, IMU_DGYRO_CUTOFF: 30,
  MPC_TILTMAX_AIR: 45, MPC_ACC_HOR: 3, MPC_XY_VEL_MAX: 12, MC_ACRO_R_MAX: 720, MC_ACRO_P_MAX: 720, MC_ACRO_Y_MAX: 540, BAT1_N_CELLS: 3, BAT1_V_CHARGED: 4.05, BAT1_V_EMPTY: 3.6,
  COM_ARM_WO_GPS: 1, NAV_RCL_ACT: 2, EKF2_GPS_CTRL: 7, SENS_BOARD_ROT: 0, PWM_MAIN_FUNC1: 101, RC_MAP_ROLL: 1, CBRK_SUPPLY_CHK: 0,
}
const BF: ParamSnapshot = {
  ...Object.fromEntries(['roll', 'pitch', 'yaw'].flatMap((a, i) => [[`p_${a}`, [45, 47, 45][i]], [`i_${a}`, [80, 84, 80][i]], [`d_min_${a}`, [30, 34, 0][i]], [`d_${a}`, [40, 46, 0][i]], [`f_${a}`, [120, 125, 120][i]], [`${a}_rc_rate`, 7], [`${a}_srate`, 67], [`${a}_expo`, 0], [`${a}_rate_limit`, 1998]])),
  simplified_pids_mode: 'RPY', simplified_master_multiplier: 100, simplified_pi_gain: 100, simplified_i_gain: 100, simplified_d_gain: 100, simplified_dmax_gain: 100, simplified_feedforward_gain: 100, simplified_pitch_d_gain: 100, simplified_pitch_pi_gain: 100,
  simplified_gyro_filter: 'ON', simplified_gyro_filter_multiplier: 100, simplified_dterm_filter: 'ON', simplified_dterm_filter_multiplier: 100,
  gyro_lpf1_static_hz: 250, gyro_lpf1_dyn_min_hz: 250, gyro_lpf1_dyn_max_hz: 500, gyro_lpf2_static_hz: 500, dterm_lpf1_static_hz: 75, dterm_lpf1_dyn_min_hz: 75, dterm_lpf1_dyn_max_hz: 150, dterm_lpf2_static_hz: 150,
  rates_type: 'ACTUAL', dshot_idle_value: 550, motor_output_limit: 100, vbat_min_cell_voltage: 330, vbat_warning_cell_voltage: 350, vbat_max_cell_voltage: 430,
  feature: 'TELEMETRY', serialrx_provider: 'CRSF', failsafe_procedure: 'DROP', small_angle: 25, motor_pwm_protocol: 'DSHOT600', dshot_bidir: 'ON', mixer_type: 'LEGACY',
}
const BOARD: Record<Firmware, ParamSnapshot> = { ardupilot: AP, px4: PX4, betaflight: BF }

const FPV5: DroneProfile = { vehicle: 'fpv-betaflight', frame: 'quad', propIn: 5, cells: 6, purpose: 'freestyle', weightG: 650, motorSize: '2207', motorKv: 1850 }
const LR7: DroneProfile = { vehicle: 'fpv-betaflight', frame: 'quad', propIn: 7, cells: 4, chemistry: 'liion', purpose: 'long-range', weightG: 900 }
const CINE3: DroneProfile = { vehicle: 'fpv-betaflight', frame: 'quad', propIn: 3, cells: 4, purpose: 'cinematic', weightG: 320, payloadG: 120, issues: ['prop-wash'] }
const HEX10: DroneProfile = { vehicle: 'copter', frame: 'hex', propIn: 10, cells: 12, purpose: 'heavy-lift', weightG: 9000, payloadG: 3000 }
const AC450: DroneProfile = { vehicle: 'copter', frame: 'quad', propIn: 10, cells: 4, purpose: 'survey', weightG: 1500 }
const AP5: DroneProfile = { vehicle: 'copter', frame: 'quad', propIn: 5, cells: 6, purpose: 'freestyle', weightG: 700 }

const ok = (r: ReturnType<typeof proposeTune>): Proposal => { if (!r.ok) throw new Error(r.reasons.join(' ')); return r }
const after = (p: Proposal, n: string) => p.changes.find((c) => c.name === n)?.after
const V = (voltage: number, confirmedCells?: number) => ({ battery: { voltage, ...(confirmedCells ? { confirmedCells } : {}) } }) // live pack voltage (+ the count the user confirmed)
const CITES = /guide|wiki|\bdocs?\b|Mission Planner|parameter values|ardupilot\.org/i
/** Every change is allow-listed, not forbidden, inside min/max and the per-step cap, and reported the board's value as before. */
function checkSafe(p: Proposal, params: ParamSnapshot) {
  for (const c of p.changes) {
    const lim = LIMITS[p.firmware][c.name]
    expect(lim, c.name).toBeDefined()
    expect(isForbidden(c.name), c.name).toBe(false)
    expect(c.after, c.name).toBeGreaterThanOrEqual(lim.min)
    expect(c.after, c.name).toBeLessThanOrEqual(lim.max)
    expect(c.before, c.name).toBe(params[c.name])
    const b = paramNumber(c.before, c.name, p.firmware)!
    if (lim.rel && b > 0) { expect(c.after / b, c.name).toBeGreaterThanOrEqual(lim.rel[0] - 1e-9); expect(c.after / b, c.name).toBeLessThanOrEqual(lim.rel[1] + 1e-9) }
    expect(['low', 'medium', 'high']).toContain(c.risk)
    expect(c.reason.length, c.name).toBeGreaterThan(10)
    if (lim.off !== undefined) expect(c.after, `${c.name} set to its "disabled" value`).not.toBe(lim.off)
    expect(['documented', 'heuristic', 'derived'], c.name).toContain(c.source)
    if (c.source === 'heuristic') expect(c.reason, c.name).not.toMatch(CITES)
    if (c.source === 'documented') expect(c.ref, c.name).toBeTruthy()
  }
  const names = p.changes.map((c) => c.name)
  expect(new Set(names).size).toBe(names.length)
  const fin = (n: string) => p.changes.find((c) => c.name === n)?.after ?? paramNumber(params[n], n, p.firmware)
  if (p.changes.some((c) => /^BATT_(ARM|LOW|CRT)_VOLT$/.test(c.name))) { expect(fin('BATT_CRT_VOLT')!).toBeLessThan(fin('BATT_LOW_VOLT')!); expect(fin('BATT_LOW_VOLT')!).toBeLessThan(fin('BATT_ARM_VOLT')!) }
  if (p.changes.some((c) => c.name.startsWith('MOT_BAT_VOLT'))) expect(fin('MOT_BAT_VOLT_MIN')!).toBeLessThan(fin('MOT_BAT_VOLT_MAX')!)
}

describe('DroneProfile validation', () => {
  it('refuses missing essentials with a specific message', () => {
    expect(validateProfile({ vehicle: 'copter', purpose: 'survey' })).toMatchObject({ ok: false, missing: ['propIn', 'cells'], errors: ['I need the prop size and the battery cell count.'] })
    expect(validateProfile({}).errors[0]).toBe('I need the vehicle type, the prop size, the battery cell count and what you fly it for.')
  })
  it('flags units, ranges and inconsistent combinations', () => {
    expect(validateProfile({ ...FPV5, propIn: 3, cells: 12 }).errors).toEqual(['12S on 3" props does not make sense: small props run 1S–6S.'])
    expect(validateProfile({ ...FPV5, cells: 4.5 }).errors[0]).toMatch(/whole number/)
    expect(validateProfile({ ...FPV5, weightG: 5 }).errors[0]).toMatch(/between 15 and 30000/)
    expect(validateProfile({ ...CINE3, weightG: 2000 }).errors[0]).toMatch(/too heavy for 3" props/)
    expect(validateProfile({ ...AC450, payloadG: 1500 }).errors).toEqual(['The payload cannot weigh as much as the whole drone.'])
    expect(validateProfile({ ...FPV5, purpose: 'drifting' as never }).ok).toBe(false)
    expect(validateProfile({ ...LR7, motorKv: 2750, cells: 6 }).warnings[0]).toMatch(/very fast for 7" props/)
    expect(validateProfile(AC450)).toMatchObject({ ok: true, errors: [], missing: [] })
  })
})

describe('ArduPilot Copter rules', () => {
  it('450 mm 4S survey quad: tuning-guide values, sources and refs', () => {
    const p = ok(proposeTune(AC450, 'ardupilot', AP, V(16.4, 4)))
    checkSafe(p, AP)
    expect(after(p, 'MOT_THST_EXPO')).toBeUndefined() // 0.65 at 10" = already the default
    expect(p.changes.find((c) => c.name === 'INS_GYRO_FILTER')).toMatchObject({ after: 40, source: 'documented', ref: expect.stringMatching(/Setting the Aircraft Up for Tuning/) })
    expect(after(p, 'ATC_RAT_RLL_FLTD')).toBeUndefined() // 20 Hz = half of 40: unchanged
    expect(after(p, 'ATC_RAT_YAW_FLTE')).toBe(2)
    expect(after(p, 'INS_ACCEL_FILTER')).toBe(10)
    expect(after(p, 'ATC_ACCEL_R_MAX')).toBeUndefined() // estimate is above the current value: never raised
    expect(p.changes.find((c) => c.name === 'ATC_INPUT_TC')).toMatchObject({ after: 0.2, source: 'heuristic', reason: expect.stringMatching(/our choice by purpose/) })
    expect(ok(proposeTune({ ...AC450, propIn: 9 }, 'ardupilot', AP)).changes.find((c) => c.name === 'INS_GYRO_FILTER')).toMatchObject({ source: 'heuristic', reason: expect.stringMatching(/interpolated/) })
    expect(p.changes.find((c) => c.name === 'ACRO_RP_RATE')).toMatchObject({ after: 180, source: 'heuristic' })
    expect([after(p, 'BATT_ARM_VOLT'), after(p, 'BATT_LOW_VOLT'), after(p, 'BATT_CRT_VOLT'), after(p, 'MOT_BAT_VOLT_MAX'), after(p, 'MOT_BAT_VOLT_MIN')]).toEqual([14.8, 14, 13.2, 16.8, 13.2])
    expect(p.changes.find((c) => c.name === 'MOT_BAT_VOLT_MAX')).toMatchObject({ source: 'documented', risk: 'medium', group: 'motor-voltage' })
    expect(p.changes.find((c) => c.name === 'BATT_LOW_VOLT')).toMatchObject({ source: 'heuristic', group: 'battery-thresholds' })
    expect(p.changes.some((c) => /^ATC_RAT_..._[PID]$/.test(c.name))).toBe(false) // rate PIDs left to AutoTune
    expect(p.advice.join(' ')).toMatch(/Harmonic notch.*never enabled automatically/)
    expect(p.advice.join(' ')).toMatch(/BATT_FS_VOLTSRC = 1/)
  })
  it('10" 12S heavy-lift hex: 12S voltages, soft input, payload advice', () => {
    const p = ok(proposeTune(HEX10, 'ardupilot', AP, V(49, 12)))
    checkSafe(p, AP)
    expect(after(p, 'BATT_LOW_VOLT')).toBe(42)
    expect(after(p, 'MOT_BAT_VOLT_MAX')).toBe(50.4)
    expect(after(p, 'ATC_INPUT_TC')).toBe(0.2)
    expect(p.advice.join(' ')).toMatch(/payload fitted/)
  })
  it('the cell count must match the live pack voltage, or no cell-based setting is proposed', () => {
    const wrong = ok(proposeTune(HEX10, 'ardupilot', AP, V(25)))
    expect(wrong.changes.some((c) => /^(BATT_|MOT_BAT_)/.test(c.name))).toBe(false)
    expect(wrong.notes).toContain("Your pack reads 25.0 V, which doesn't match 12S LiPo; check the cell count.")
    expect(ok(proposeTune(HEX10, 'ardupilot', AP)).notes).toContain('No battery reading: cell-based settings were not changed.')
    expect(after(ok(proposeTune(AP5, 'ardupilot', AP, V(25, 6))), 'BATT_LOW_VOLT')).toBe(21) // 6S at 25 V, confirmed: fine
    const px4 = ok(proposeTune(AC450, 'px4', { ...PX4, BAT1_N_CELLS: 6 }, V(25)))
    expect(px4.changes.some((c) => c.name.startsWith('BAT1_'))).toBe(false)
    expect(ok(proposeTune({ ...AC450, chemistry: 'liion' }, 'ardupilot', AP, V(12, 4))).changes.some((c) => c.name === 'BATT_LOW_VOLT')).toBe(true) // 3.0 V/cell Li-ion rests there
  })
  it('an ambiguous cell count needs confirmation (from the user or the autopilot) before any cell-based change', () => {
    expect(cellCandidates(21, 'lipo')).toEqual([5, 6])
    expect(cellCandidates(12.6, 'lipo')).toEqual([3])
    const cellBased = (p: Proposal) => p.changes.filter((c) => /^(BATT_|MOT_BAT_|BAT1_)/.test(c.name))
    const six = { ...AP5, cells: 6 }
    const unconfirmed = ok(proposeTune(six, 'ardupilot', AP, V(21)))
    expect(cellBased(unconfirmed)).toEqual([])
    expect(unconfirmed.notes).toContain('Your pack reads 21.0 V: that is 5S at 4.20 V/cell or 6S at 3.50 V/cell. Confirm the cell count to set battery levels.')
    expect(cellBased(ok(proposeTune(six, 'ardupilot', AP, V(21, 6)))).length).toBeGreaterThan(0)
    const px4 = ok(proposeTune({ ...AC450, cells: 5 }, 'px4', { ...PX4, BAT1_N_CELLS: 6 }, V(21)))
    expect(cellBased(px4)).toEqual([])
    const full = ok(proposeTune(six, 'ardupilot', AP, V(25.2)))
    expect(cellBased(full)).toEqual([])
    expect(full.notes.join(' ')).toMatch(/25\.2 V: that is 6S at 4\.20 V\/cell or 7S at 3\.60 V\/cell/)
    expect(cellBased(ok(proposeTune(six, 'ardupilot', AP, { battery: { voltage: 25.2, cellCount: 6 } }))).length).toBeGreaterThan(0) // reported by the autopilot
    expect(cellBased(ok(proposeTune(six, 'ardupilot', AP, { battery: { voltage: 25.2, cellCount: 7 } })))).toEqual([]) // autopilot disagrees
    const three = ok(proposeTune(six, 'ardupilot', AP, V(12.6, 6))) // 6S typed on a 3S pack: not a candidate, even if "confirmed"
    expect(cellBased(three)).toEqual([])
    expect(three.notes.join(' ')).toMatch(/12\.6 V, which doesn't match 6S LiPo/)
    // a single candidate is not enough: a 4S pack at 3.15 V/cell also reads 12.6 V
    const only = ok(proposeTune({ ...AC450, cells: 3 }, 'ardupilot', AP, V(12.6)))
    expect(cellBased(only)).toEqual([])
    expect(only.notes).toContain('Your pack reads 12.6 V: that is 3S at 4.20 V/cell. Confirm the cell count to set battery levels.')
    expect(cellBased(ok(proposeTune({ ...AC450, cells: 3 }, 'ardupilot', AP, V(12.6, 3)))).length).toBeGreaterThan(0)
  })
  it('ignores confirmed/reported cell counts that are not whole numbers 1..14', () => {
    for (const bad of [0, NaN, -3, 2.5, 99]) {
      const r = ok(proposeTune({ ...AP5, cells: 6 }, 'ardupilot', AP, { battery: { voltage: 21, cellCount: bad, confirmedCells: bad } }))
      expect(r.changes.some((c) => /^(BATT_|MOT_BAT_)/.test(c.name)), String(bad)).toBe(false)
      expect(r.notes.join(' '), String(bad)).not.toMatch(/autopilot reports/)
      expect(r.notes.join(' '), String(bad)).toMatch(/Confirm the cell count/)
    }
  })
  it('a 1S pack skips MOT_BAT_VOLT_* (below the 6 V minimum)', () => {
    const p = ok(proposeTune({ vehicle: 'copter', propIn: 3, cells: 1, purpose: 'beginner' }, 'ardupilot', AP, V(4, 1)))
    expect(p.changes.some((c) => c.name.startsWith('MOT_BAT'))).toBe(false)
    expect(p.notes.join(' ')).toMatch(/1S pack is below the 6 V minimum/)
  })
  it('5" quad: a gyro-filter jump beyond 2x is capped, flagged high risk, and the PID filters follow the capped value', () => {
    const p = ok(proposeTune(AP5, 'ardupilot', AP))
    checkSafe(p, AP)
    expect(p.changes.find((c) => c.name === 'INS_GYRO_FILTER')).toMatchObject({ after: 40, capped: true, risk: 'high', reason: expect.stringMatching(/80 Hz at 5".*Capped/) })
    expect(after(p, 'ATC_RAT_RLL_FLTD')).toBeUndefined() // half of the capped 40 = the current 20
    expect(after(p, 'MOT_THST_EXPO')).toBe(0.55)
    expect(after(p, 'ACRO_RP_RATE')).toBe(540)
    const p7 = ok(proposeTune({ ...AP5, propIn: 7 }, 'ardupilot', AP))
    expect(p7.changes.find((c) => c.name === 'MOT_THST_EXPO')).toMatchObject({ source: 'heuristic', reason: expect.stringMatching(/interpolated/) })
    expect(ok(proposeTune({ ...AP5, propIn: 2 }, 'ardupilot', AP)).changes.find((c) => c.name === 'INS_GYRO_FILTER')?.source).toBe('heuristic')
  })
  it('issues combine into one change per gain (oscillation x0.75 and hot motors x0.8 = x0.6 on D)', () => {
    const p = ok(proposeTune({ ...AC450, issues: ['oscillation', 'hot-motors'] }, 'ardupilot', AP))
    checkSafe(p, AP)
    expect(after(p, 'ATC_RAT_RLL_P')).toBe(0.101)
    expect(after(p, 'ATC_RAT_PIT_D')).toBe(0.0022) // 0.0036 x 0.6
    expect(p.changes.find((c) => c.name === 'ATC_RAT_PIT_D')?.reason).toMatch(/oscillation.*and hot motors/)
    expect(after(p, 'ATC_RAT_YAW_P')).toBeUndefined()
  })
  it('repeated applications stay within x0.5 of the baseline gain', () => {
    let board: ParamSnapshot = { ...AP }
    const seen: number[] = []
    let last: Proposal | undefined
    for (let i = 0; i < 4; i++) {
      last = ok(proposeTune({ ...AC450, issues: ['oscillation'] }, 'ardupilot', board, { baseline: AP }))
      board = { ...board, ...Object.fromEntries(last.changes.map((c) => [c.name, c.after])) }
      seen.push(board.ATC_RAT_RLL_P as number)
    }
    expect(seen[0]).toBe(0.101)
    expect(Math.min(...seen)).toBeGreaterThanOrEqual(0.5 * 0.135)
    expect([last!.notes, last!.changes.map((c) => c.reason)].flat().join(' ')).toMatch(/Further changes need AutoTune/)
  })
  it('the caps never reverse a move: a value already outside the baseline window is left alone', () => {
    const base = { ...AP, ATC_RAT_RLL_P: 0.2 }
    const low = ok(proposeTune({ ...AC450, issues: ['oscillation'] }, 'ardupilot', { ...AP, ATC_RAT_RLL_P: 0.08 }, { baseline: base })) // hand-lowered below 0.5x
    expect(after(low, 'ATC_RAT_RLL_P')).toBeUndefined() // would otherwise be RAISED to 0.10 on an oscillating vehicle
    expect(low.notes.join(' ')).toMatch(/ATC_RAT_RLL_P is already outside the Auto PID range around its original value; use AutoTune/)
    // mirror: current 70 Hz is above 2x the 30 Hz baseline; the 5" rule wants to RAISE it to 80, the window [35, 60] would lower it
    const high = ok(proposeTune(AP5, 'ardupilot', { ...AP, INS_GYRO_FILTER: 70 }, { baseline: { ...AP, INS_GYRO_FILTER: 30 } }))
    expect(after(high, 'INS_GYRO_FILTER')).toBeUndefined()
    expect(high.notes.join(' ')).toMatch(/INS_GYRO_FILTER is already outside the Auto PID range/)
    // a cap that only shortens the move is still applied: 15 Hz, baseline 40, rule wants 80 -> window [20, 30] -> 30
    expect(after(ok(proposeTune(AP5, 'ardupilot', { ...AP, INS_GYRO_FILTER: 15 }, { baseline: { ...AP, INS_GYRO_FILTER: 40 } })), 'INS_GYRO_FILTER')).toBe(30)
  })
  it('acceleration limits are only ever lowered', () => {
    const big = ok(proposeTune({ ...HEX10, propIn: 20, frame: 'octo' }, 'ardupilot', AP))
    expect(big.changes.find((c) => c.name === 'ATC_ACCEL_R_MAX')).toMatchObject({ after: 50500, source: 'heuristic' })
    expect(after(ok(proposeTune(AP5, 'ardupilot', { ...AP, ATC_ACCEL_R_MAX: 60000 })), 'ATC_ACCEL_R_MAX')).toBeUndefined() // 5" estimate 110000 > 60000
  })
  it('never proposes the harmonic notch, a battery warning lower than now, or a parameter the board lacks', () => {
    expect(allowList('ardupilot').some((n) => n.startsWith('INS_HNTCH'))).toBe(false)
    const high = { ...AP, BATT_LOW_VOLT: 15 }
    const p = ok(proposeTune(AC450, 'ardupilot', high, V(16.4, 4)))
    expect(p.changes.some((c) => c.group === 'battery-thresholds')).toBe(false) // the three go together
    expect(p.notes.join(' ')).toMatch(/will not lower a battery warning/)
    const { MOT_BAT_VOLT_MAX: _, ...noMot } = AP
    const q = ok(proposeTune(AC450, 'ardupilot', noMot, V(16.4, 4)))
    expect(q.changes.some((c) => c.name.startsWith('MOT_BAT'))).toBe(false) // MIN is dropped with its pair
  })
})

describe('PX4 multicopter rules', () => {
  it('10" heavy-lift hex: gentler limits, battery, filters at the 10" default', () => {
    const p = ok(proposeTune(HEX10, 'px4', PX4, V(49, 12)))
    checkSafe(p, PX4)
    expect(after(p, 'IMU_GYRO_CUTOFF')).toBeUndefined()
    expect([after(p, 'MPC_TILTMAX_AIR'), after(p, 'MPC_ACC_HOR'), after(p, 'MPC_XY_VEL_MAX')]).toEqual([30, 2, 8])
    expect([after(p, 'BAT1_N_CELLS'), after(p, 'BAT1_V_CHARGED'), after(p, 'BAT1_V_EMPTY')]).toEqual([12, 4.2, undefined]) // 3.5 would lower 3.6
    const gentle = ok(proposeTune(HEX10, 'px4', { ...PX4, MPC_TILTMAX_AIR: 25, MPC_ACC_HOR: 1.5 }, V(49, 12)))
    expect([after(gentle, 'MPC_TILTMAX_AIR'), after(gentle, 'MPC_ACC_HOR')]).toEqual([undefined, undefined]) // never less gentle
  })
  it('5" freestyle quad: gyro cutoff at most x1.5 per step, D cutoff follows; oscillation scales the rate gains', () => {
    const p = ok(proposeTune({ ...AP5, issues: ['oscillation'] }, 'px4', PX4))
    checkSafe(p, PX4)
    expect(p.changes.find((c) => c.name === 'IMU_GYRO_CUTOFF')).toMatchObject({ after: 60, capped: true, risk: 'high' })
    expect(after(p, 'IMU_DGYRO_CUTOFF')).toBe(45)
    expect(after(p, 'MC_ROLLRATE_P')).toBeCloseTo(0.11, 6) // 0.1125 on the 0.005 step
    expect(after(p, 'MPC_TILTMAX_AIR')).toBeUndefined()
  })
  it('450 mm 4S survey quad', () => {
    const p = ok(proposeTune(AC450, 'px4', PX4, V(16.4, 4)))
    checkSafe(p, PX4)
    expect(p.changes.find((c) => c.name === 'BAT1_N_CELLS')).toMatchObject({ after: 4, source: 'documented', ref: expect.stringMatching(/Battery Estimation/) })
    expect(after(p, 'MC_ACRO_R_MAX')).toBe(180)
  })
})

describe('Betaflight rules', () => {
  it('5" freestyle 6S on defaults: rates only (sliders already right), nothing else touched', () => {
    const p = ok(proposeTune(FPV5, 'betaflight', BF))
    checkSafe(p, BF)
    expect(p.changes.some((c) => c.name.startsWith('simplified_'))).toBe(false)
    expect([after(p, 'roll_rc_rate'), after(p, 'roll_srate'), after(p, 'roll_expo'), after(p, 'yaw_srate')]).toEqual([15, 70, 45, 56])
    expect(after(p, 'rates_type')).toBeUndefined() // already ACTUAL
    expect(p.derived).toBeUndefined()
  })
  it('3" cinewhoop 4S with prop wash: more D and D Max, softer FF; the PIDs come from the sliders', () => {
    const p = ok(proposeTune(CINE3, 'betaflight', BF))
    checkSafe(p, BF)
    expect([after(p, 'simplified_d_gain'), after(p, 'simplified_dmax_gain'), after(p, 'simplified_feedforward_gain')]).toEqual([130, 130, 80])
    expect(p.derived?.pids?.roll).toEqual({ p: 45, i: 80, d: 39, dMax: 55, f: 96 })
    expect([after(p, 'd_min_roll'), after(p, 'd_roll'), after(p, 'f_roll')]).toEqual([39, 55, 96])
    expect(after(p, 'dshot_idle_value')).toBe(600)
  })
  it('7" long-range 4S Li-ion: lower master and filter sliders, filter cutoffs derived, battery warnings never lowered', () => {
    const p = ok(proposeTune(LR7, 'betaflight', BF))
    checkSafe(p, BF)
    expect(after(p, 'simplified_master_multiplier')).toBe(80)
    expect(after(p, 'simplified_gyro_filter_multiplier')).toBe(80)
    expect(p.derived?.filters).toMatchObject({ gyro_lpf1_dyn_min_hz: 200, gyro_lpf1_dyn_max_hz: 400, dterm_lpf1_dyn_min_hz: 60, dterm_lpf2_static_hz: 120 })
    expect(after(p, 'gyro_lpf2_static_hz')).toBe(400)
    expect(after(p, 'vbat_warning_cell_voltage')).toBeUndefined()
    expect(after(p, 'vbat_max_cell_voltage')).toBeUndefined() // stays 430 for Li-ion (cell-count detection)
    expect(after(p, 'dshot_idle_value')).toBe(450)
    expect(p.changes.filter((c) => c.source === 'derived').every((c) => c.group === 'bf-filters' || c.group === 'bf-sliders')).toBe(true)
  })
  it('caps a slider jump and flags it; PIDs follow the capped slider', () => {
    const low = { ...BF, simplified_master_multiplier: 60, p_roll: 27 }
    const p = ok(proposeTune(FPV5, 'betaflight', low))
    checkSafe(p, low)
    expect(p.changes.find((c) => c.name === 'simplified_master_multiplier')).toMatchObject({ after: 90, capped: true, risk: 'high' })
    expect(p.derived?.pids?.roll.p).toBe(40) // 45 x 0.9
  })
  it('sliders and PIDs always agree: slider targets are pulled back until every PID fits its window', () => {
    const base = { ...BF, d_roll: 36 } // baseline D Max 36: window up to 54, the full targets would give 55
    const p = ok(proposeTune(CINE3, 'betaflight', BF, { baseline: base }))
    checkSafe(p, BF)
    expect(p.notes.join(' ')).toMatch(/reduced so every resulting PID stays within/)
    const s = Object.fromEntries(Object.entries(BF).filter(([k]) => k.startsWith('simplified_')).map(([k, v]) => [k, p.changes.find((c) => c.name === k)?.after ?? paramNumber(v, k, 'betaflight')]))
    const curP = { roll: { p: 45, i: 80, d: 30, dMax: 40, f: 120 }, pitch: { p: 47, i: 84, d: 34, dMax: 46, f: 125 }, yaw: { p: 45, i: 80, d: 0, dMax: 0, f: 120 } }
    expect(p.derived?.pids).toEqual(bfSliderPids(s, BF_BASE_PIDS, curP))
    for (const [a, r] of Object.entries(p.derived!.pids!)) for (const [k, pre] of [['p', 'p_'], ['i', 'i_'], ['d', 'd_min_'], ['dMax', 'd_'], ['f', 'f_']] as const) expect(after(p, pre + a) ?? BF[pre + a], pre + a).toBe(r[k])
    expect(p.derived!.pids!.roll.dMax).toBeLessThanOrEqual(54)
    expect(p.changes.find((c) => c.name === 'd_min_roll')?.source).toBe('derived')
  })
  it('leaves PIDs alone when the sliders are off or the PIDs were hand-edited, and sets ACTUAL rates when another type is in use', () => {
    const p = ok(proposeTune(FPV5, 'betaflight', { ...BF, simplified_pids_mode: 'OFF', simplified_master_multiplier: 80, rates_type: 'BETAFLIGHT' }))
    expect(p.changes.some((c) => /^(simplified_master|p_|d_)/.test(c.name))).toBe(false)
    expect(p.notes.join(' ')).toMatch(/sliders are off/)
    expect(p.changes.filter((c) => c.group === 'bf-rates').map((c) => c.name)).toContain('rates_type')
    const hand = ok(proposeTune(CINE3, 'betaflight', { ...BF, d_min_roll: 10 }))
    expect(hand.changes.some((c) => c.group === 'bf-sliders')).toBe(false)
    expect(hand.notes.join(' ')).toMatch(/hand-edited/)
  })
  it('rates only when the board reports rates_type; 2025.12 naming leaves the PID sliders alone; never advises "simplified_tuning apply"', () => {
    const { rates_type: _, ...noType } = BF
    const p = ok(proposeTune(FPV5, 'betaflight', noType))
    expect(p.changes.some((c) => /_(rc_rate|srate|expo)$/.test(c.name))).toBe(false)
    expect(p.notes.join(' ')).toMatch(/did not report rates_type/)
    const b2025 = { ...BF, d_max_roll: 40, d_max_pitch: 46, d_max_yaw: 0 }
    const q = ok(proposeTune(CINE3, 'betaflight', b2025))
    expect(q.changes.some((c) => c.group === 'bf-sliders' || c.group === 'bf-filters')).toBe(false)
    expect(q.notes.join(' ')).toMatch(/2025\.12.*PID sliders alone.*2025\.12.*filter sliders alone/)
    expect(ok(proposeTune(LR7, 'betaflight', b2025)).changes.some((c) => c.group === 'bf-filters')).toBe(false)
    for (const r of [p, q, ok(proposeTune(CINE3, 'betaflight', BF))]) expect([...r.notes, ...r.advice].join(' ')).not.toMatch(/simplified_tuning apply/)
  })
})

describe('refusals and unsupported vehicles', () => {
  it('refuses an insufficient or inconsistent profile and a firmware mismatch', () => {
    expect(proposeTune({ vehicle: 'copter', purpose: 'survey' }, 'ardupilot', AP)).toEqual({ ok: false, reasons: ['I need the prop size and the battery cell count.'] })
    expect(proposeTune({ ...CINE3, cells: 12 }, 'betaflight', BF)).toMatchObject({ ok: false, reasons: [expect.stringMatching(/12S on 3"/)] })
    expect(proposeTune(FPV5, 'ardupilot', AP)).toMatchObject({ ok: false, reasons: [expect.stringMatching(/Betaflight FPV quad but the board runs ArduPilot/)] })
    expect(proposeTune(AC450, 'betaflight', BF)).toMatchObject({ ok: false, reasons: [expect.stringMatching(/board runs Betaflight/)] })
  })
  it('a hostile or malformed profile is refused, never thrown', () => {
    for (const bad of [{ ...AC450, issues: 5 }, { ...AC450, propIn: '5' }, { ...AC450, styleNotes: { x: 1 } }, { ...AC450, bigLowPitchProps: 'yes' }, null, [], 'copter', { ...AC450, vehicle: { toString: 1 } }]) {
      const r = proposeTune(bad as never, 'ardupilot', AP)
      expect(r.ok, JSON.stringify(bad)).toBe(false)
    }
    expect(validateProfile({ ...AC450, issues: 5 as never }).errors[0]).toMatch(/must be a list/)
  })
  it('plane / rover / quadplane: battery voltages only, with a clear note', () => {
    for (const vehicle of ['plane', 'rover', 'quadplane'] as const) for (const fw of ['ardupilot', 'px4'] as const) {
      const p = ok(proposeTune({ ...AC450, vehicle }, fw, BOARD[fw], V(16.4, 4)))
      checkSafe(p, BOARD[fw])
      expect(p.notes.join(' ')).toMatch(new RegExp(`doesn't support PID tuning for a ${vehicle} yet`))
      expect(p.changes.every((c) => /^(BATT_(ARM|LOW|CRT)_VOLT|BAT1_)/.test(c.name)), `${vehicle} ${fw}`).toBe(true)
      expect(p.changes.length).toBeGreaterThan(0)
    }
  })
})

describe('safety layer', () => {
  it('no allow-listed name is forbidden, and forbidden names are refused even if a rule asked', () => {
    for (const fw of ['ardupilot', 'px4', 'betaflight'] as const) expect(allowList(fw).filter(isForbidden), fw).toEqual([])
    for (const n of ['ARMING_CHECK', 'FS_THR_ENABLE', 'BATT_FS_LOW_ACT', 'GPS_TYPE', 'COMPASS_USE', 'EK3_ENABLE', 'SERIAL1_PROTOCOL', 'RCMAP_ROLL', 'RC1_MIN', 'SERVO1_FUNCTION', 'COM_ARM_WO_GPS', 'NAV_RCL_ACT', 'failsafe_procedure', 'serialrx_provider', 'small_angle', 'feature']) expect(isForbidden(n), n).toBe(true)
    const r = enforceLimits('ardupilot', [{ name: 'ARMING_CHECK', before: 1, after: 0, reason: 'x', risk: 'low', source: 'heuristic' }, { name: 'INS_HNTCH_ENABLE', before: 0, after: 1, reason: 'x', risk: 'low', source: 'heuristic' }], AP)
    expect(r.changes).toEqual([])
    expect(r.notes).toHaveLength(2)
  })
  it('one change per name; a non-finite value is skipped with a note; a group goes all or nothing', () => {
    const c = (name: string, after: number, group?: string) => ({ name, before: undefined, after, reason: 'test change', risk: 'low' as const, source: 'heuristic' as const, ...(group ? { group } : {}) })
    const r = enforceLimits('ardupilot', [c('ACRO_RP_RATE', 200), c('ACRO_RP_RATE', 300), c('ACRO_Y_RATE', NaN), c('INS_ACCEL_FILTER', 10, 'g'), c('NOT_ON_BOARD', 1, 'g')], AP)
    expect(r.changes.map((x) => [x.name, x.after])).toEqual([['ACRO_RP_RATE', 200]])
    expect(r.notes.join(' ')).toMatch(/proposed twice.*no valid value.*go together/)
  })
  it('canApply refuses while armed or disconnected', () => {
    expect(canApply({ armed: true, connected: true })).toEqual({ ok: false, reason: 'Disarm the vehicle before changing its tuning.' })
    expect(canApply({ armed: false, connected: false }).ok).toBe(false)
    expect(canApply({ armed: false })).toEqual({ ok: true })
  })
  it('property: random profiles never yield a forbidden, unlisted, out-of-range or over-cap change, and are deterministic', () => {
    let seed = 12345
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
    const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)]
    let proposals = 0, total = 0
    for (let k = 0; k < 1000; k++) {
      const vehicle = pick(VEHICLES), fw: Firmware = vehicle === 'fpv-betaflight' ? 'betaflight' : pick(['ardupilot', 'px4'] as const)
      const prof: Partial<DroneProfile> = { vehicle, propIn: +(1 + rnd() * 25).toFixed(1), cells: 1 + Math.floor(rnd() * 12), purpose: pick(PURPOSES), chemistry: pick(CHEMISTRIES), weightG: Math.round(50 + rnd() * 12000), issues: ISSUES.filter(() => rnd() < 0.3) }
      const board = Object.fromEntries(Object.entries(BOARD[fw]).map(([n, v]) => [n, typeof v === 'number' && v > 0 && rnd() < 0.3 ? +(v * (0.4 + rnd() * 1.4)).toPrecision(4) : v]))
      const baseline = rnd() < 0.5 ? BOARD[fw] : undefined
      const opts = { battery: { voltage: +(prof.cells! * (2.8 + rnd() * 1.6)).toFixed(2), ...(rnd() < 0.5 ? { confirmedCells: prof.cells } : {}) }, baseline }
      const a = proposeTune(prof, fw, board, opts), b = proposeTune(prof, fw, board, opts)
      expect(a).toEqual(b)
      if (a.ok) {
        proposals++; total += a.changes.length; checkSafe(a, board)
        if (baseline) for (const c of a.changes) { // cumulative cap vs the baseline
          const lim = LIMITS[fw][c.name], b0 = paramNumber(baseline[c.name], c.name, fw)
          if (lim.rel && b0 && b0 > 0) { expect(c.after / b0, c.name).toBeGreaterThanOrEqual(lim.rel[0] - 1e-9); expect(c.after / b0, c.name).toBeLessThanOrEqual(lim.rel[1] + 1e-9) }
        }
      }
    }
    expect(proposals).toBeGreaterThan(250)
    expect(total).toBeGreaterThan(5000)
  })
})

describe('undo snapshot', () => {
  it('round-trips through JSON and restores exactly the changed values', () => {
    const p = ok(proposeTune(CINE3, 'betaflight', BF, { takenAt: '2026-11-18T10:00:00Z' }))
    expect(Object.keys(p.snapshot.values).sort()).toEqual(p.changes.map((c) => c.name).sort())
    const snap = parseSnapshot(JSON.stringify(p.snapshot))
    expect(snap).toEqual(p.snapshot)
    const applied = { ...BF, ...Object.fromEntries(p.changes.map((c) => [c.name, c.after])) }
    expect(diffToRestore(snap, applied)).toEqual(Object.fromEntries(p.changes.map((c) => [c.name, BF[c.name]])))
    expect(diffToRestore(snap, BF)).toEqual({}) // nothing to restore on an untouched board
    expect(diffToRestore(takeSnapshot('betaflight', ['rates_type'], { rates_type: 'ACTUAL' }), { rates_type: 'actual' })).toEqual({})
  })
  it('rejects anything that is not a version-1 snapshot', () => {
    expect(() => parseSnapshot('{"version":2,"firmware":"px4","values":{}}')).toThrow(/version 1/)
    expect(() => parseSnapshot('{"version":1,"firmware":"px4","values":{"MC_ROLLRATE_P":[1]}}')).toThrow(/not a valid value/)
    expect(() => parseSnapshot('nope')).toThrow()
  })
  it('an undo can only write Auto PID parameters with valid values', () => {
    const snap = (fw: Firmware, values: Record<string, unknown>) => JSON.stringify({ version: 1, firmware: fw, values })
    expect(() => parseSnapshot(snap('ardupilot', { FS_THR_ENABLE: 0 }))).toThrow(/FS_THR_ENABLE is not an Auto PID parameter/)
    expect(() => parseSnapshot(snap('ardupilot', { ARMING_CHECK: 0 }))).toThrow(/not an Auto PID parameter/)
    expect(() => parseSnapshot(snap('ardupilot', { ATC_RAT_RLL_P: 99 }))).toThrow(/outside/)
    expect(() => parseSnapshot(snap('betaflight', { rates_type: 'TURBO' }))).toThrow(/not a valid value/)
    expect(() => parseSnapshot(snap('betaflight', { p_roll: 'ACTUAL' }))).toThrow(/not a valid value/)
    expect(parseSnapshot(snap('betaflight', { rates_type: 'ACTUAL', dshot_idle_value: 300 })).values).toEqual({ rates_type: 'ACTUAL', dshot_idle_value: 300 }) // firmware range, wider than what Auto PID proposes
    const mixed = { version: 1 as const, firmware: 'ardupilot' as const, values: { FS_THR_ENABLE: 0, ARMING_CHECK: 0, ATC_RAT_RLL_P: 0.135, MOT_BAT_VOLT_MAX: 0 } }
    expect(diffToRestore(mixed)).toEqual({ ATC_RAT_RLL_P: 0.135, MOT_BAT_VOLT_MAX: 0 }) // forbidden names filtered; 0 (off) restorable
    // inherited object keys are never parameters
    expect(() => parseSnapshot('{"version":1,"firmware":"px4","values":{"__proto__":1}}')).toThrow(/not an Auto PID parameter/)
    expect(() => parseSnapshot('{"version":1,"firmware":"px4","values":{"constructor":1}}')).toThrow(/not an Auto PID parameter/)
    expect(diffToRestore({ version: 1, firmware: 'px4', values: JSON.parse('{"__proto__": 1, "constructor": 1, "toString": 1}') })).toEqual({})
  })
  it('flags restore values outside the propose range, and matches a snapshot to its own proposal only', () => {
    expect(restoreRisk('betaflight', 'dshot_idle_value', 0)).toMatch(/outside the range Auto PID proposes \(450–1000\)/)
    // 0 is the documented "disabled" value of these (ArduPilot parameter docs): restoring it is not a risk; an odd value is
    for (const n of ['MOT_BAT_VOLT_MAX', 'MOT_BAT_VOLT_MIN', 'BATT_ARM_VOLT', 'BATT_LOW_VOLT', 'BATT_CRT_VOLT']) {
      expect(restoreRisk('ardupilot', n, 0), n).toBeNull()
      expect(restoreProblem('ardupilot', n, 0), n).toBeNull()
    }
    expect(restoreRisk('ardupilot', 'MOT_BAT_VOLT_MAX', 3)).toMatch(/outside the range Auto PID proposes \(6–53\)/)
    expect(restoreRisk('ardupilot', 'MOT_BAT_VOLT_MIN', 3)).toMatch(/\(6–42\)/)
    expect(restoreRisk('ardupilot', 'BATT_LOW_VOLT', 71)).toMatch(/outside/)
    expect(restoreRisk('ardupilot', 'INS_GYRO_FILTER', 0)).toMatch(/outside/) // 0 = no filtering ("not recommended!")
    expect(restoreRisk('ardupilot', 'INS_ACCEL_FILTER', 0)).toMatch(/outside/)
    expect(restoreRisk('ardupilot', 'ATC_RAT_RLL_P', 0.9)).toMatch(/outside/)
    // the pilot's own values beyond the (advisory) documented / propose ranges can always be restored, flagged for confirmation
    const own = parseSnapshot(JSON.stringify({ version: 1, firmware: 'ardupilot', values: { MOT_BAT_VOLT_MAX: 58.8, MOT_BAT_VOLT_MIN: 46.2, MOT_THST_EXPO: -0.8, ACRO_Y_EXPO: -0.9, ATC_RAT_RLL_P: 0.6, INS_ACCEL_FILTER: 0, BATT_LOW_VOLT: 0 } }))
    expect(diffToRestore(own)).toEqual(own.values)
    expect(Object.keys(own.values).filter((n) => restoreRisk('ardupilot', n, own.values[n]))).toEqual(['MOT_BAT_VOLT_MAX', 'MOT_BAT_VOLT_MIN', 'MOT_THST_EXPO', 'ACRO_Y_EXPO', 'ATC_RAT_RLL_P', 'INS_ACCEL_FILTER'])
    for (const [fw, lims] of Object.entries(LIMITS)) for (const [n, l] of Object.entries(lims)) { // restore never narrower than propose
      const [lo, hi] = l.fw ?? [Math.min(l.min, 0), 2 * l.max]
      expect(lo, `${fw} ${n}`).toBeLessThanOrEqual(l.min)
      expect(hi, `${fw} ${n}`).toBeGreaterThanOrEqual(l.max)
    }
    expect(restoreRisk('ardupilot', 'ATC_RAT_RLL_P', 0.135)).toBeNull()
    const p = ok(proposeTune(CINE3, 'betaflight', BF))
    expect(snapshotMatchesProposal(p.snapshot, p)).toBe(true)
    expect(snapshotMatchesProposal(parseSnapshot(JSON.stringify(p.snapshot)), p)).toBe(true)
    expect(snapshotMatchesProposal({ ...p.snapshot, values: { ...p.snapshot.values, p_roll: 99 } }, p)).toBe(false)
    expect(snapshotMatchesProposal(ok(proposeTune(LR7, 'betaflight', BF)).snapshot, p)).toBe(false)
    expect(snapshotMatchesProposal({ ...p.snapshot, firmware: 'px4' }, p)).toBe(false)
    for (const junk of [null, undefined, 'snap', [], { version: 1, firmware: 'betaflight', values: null }, { version: 1, firmware: 'betaflight', values: [1] }]) expect(snapshotMatchesProposal(junk as never, p)).toBe(false)
  })
})

describe('LLM boundary', () => {
  it('extracts a profile from a chatty reply with a code fence, trailing comma and unit strings', () => {
    const r = parseProfileJson('Sure! Here is the profile:\n```json\n{"vehicle":"FPV","propIn":"5 inch","cells":"6S","purpose":"Freestyle","weight":"0.65 kg","motor":"2207 1750KV",}\n```\nAnything else?')
    expect(r.profile).toMatchObject({ vehicle: 'fpv-betaflight', propIn: 5, cells: 6, purpose: 'freestyle', weightG: 650, motorSize: '2207', motorKv: 1750 })
    expect(r.missing).toEqual([])
  })
  it('fixes single quotes, unquoted keys, mm and volts; refuses an ambiguous bare weight', () => {
    const r = parseProfileJson("profile: {vehicle: 'multirotor', prop: '254mm', cells: '14.8V', purpose: 'mapping', weightG: 1.5, issues: 'wobble, hot motors, aliens'}")
    expect(r.partial).toMatchObject({ vehicle: 'copter', propIn: 10, cells: 4, purpose: 'survey', issues: ['oscillation', 'hot-motors'] })
    expect(r.partial.weightG).toBeUndefined()
    expect(r.warnings.join(' ')).toMatch(/looks like kilograms/)
    expect(r.warnings.join(' ')).toMatch(/not recognised/)
    expect(r.profile).not.toBeNull()
  })
  it('reports missing essentials and asks plain questions; survives no JSON at all', () => {
    const r = parseProfileJson('{"vehicle":"copter","purpose":"survey"}')
    expect(r.profile).toBeNull()
    expect(r.missing).toEqual(['propIn', 'cells'])
    expect(questionsFor(r.missing)).toEqual(['What prop size does it use, in inches (for example 5 or 10)?', 'How many battery cells in series (the "S" number, for example 4S or 6S)?'])
    const none = parseProfileJson('I could not work out the drone, sorry.')
    expect(none.missing).toEqual(['vehicle', 'propIn', 'cells', 'purpose'])
    expect(none.warnings[0]).toMatch(/did not contain a JSON object/)
    expect(parseProfileJson('{"vehicle":"copter","propIn":3,"cells":12,"purpose":"racing"}').errors[0]).toMatch(/12S on 3"/)
  })
  it('the prompt schema lists every enum', () => {
    const s = JSON.parse(profileSchemaForPrompt())
    expect(s.fields.vehicle.enum).toEqual([...VEHICLES])
    expect(s.fields.issues.items).toEqual([...ISSUES])
    expect(Object.keys(s.fields).filter((k) => s.fields[k].required)).toEqual(['vehicle', 'propIn', 'cells', 'purpose'])
  })
})
