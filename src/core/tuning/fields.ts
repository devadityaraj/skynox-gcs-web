// Tuning field metadata (Betaflight 4.4/4.5 CLI, ArduPilot Copter 4.5 params) and input value helpers. Pure.
import { BF_RATE_LIMITS, type BfRatesType } from './rates'

/** Snap v to the nearest multiple of step (0 = no snapping), clamp to [min,max], and strip float noise.
 *  NaN gives min. For number inputs driven by arrows, scroll or typing. */
export function clampStep(v: number, min: number, max: number, step = 0): number {
  if (Number.isNaN(v)) return min
  if (step > 0) v = Math.round(v / step) * step
  v = Math.min(max, Math.max(min, v))
  const dec = step > 0 ? (String(step).split('.')[1] ?? '').length : 10
  return +v.toFixed(Math.min(dec, 10))
}

/** One editable field. min/max/step are in the units the firmware stores (CLI / param value). `step` is an input hint
 *  for arrows/scroll: apply clampStep to what the user enters, never to values read from a board. `div`: show value/div
 *  (e.g. 100 for the simplified_* sliders, so 100 shows as 1.00). `options`: enum names, index = stored value. */
export interface FieldMeta { name: string; label: string; min: number; max: number; step: number; unit?: string; div?: number; options?: readonly string[]; tip: string }

const AX = [['roll', 'Roll'], ['pitch', 'Pitch'], ['yaw', 'Yaw']] as const
const field = (name: string, label: string, min: number, max: number, step: number, tip: string, x: Partial<FieldMeta> = {}): FieldMeta => ({ name, label, min, max, step, tip, ...x })
const perAxis = (mk: (a: string, L: string) => FieldMeta[]) => AX.flatMap(([a, L]) => mk(a, L))
const LPF = ['PT1', 'BIQUAD', 'PT2', 'PT3'] as const, OFFON = ['OFF', 'ON'] as const
const slider = (k: string, label: string, tip: string, min = 0) => field(`simplified_${k}`, label, min, 200, 1, tip, { div: 100 })

/** Betaflight 4.4/4.5 PID, rates and filter fields (ranges from src/main/cli/settings.c). */
export const BF_FIELDS: FieldMeta[] = [
  ...perAxis((a, L) => [
    field(`p_${a}`, `${L} P`, 0, 250, 1, 'Proportional: how hard the quad pushes back against error. Too high gives fast oscillation, too low feels soft.'),
    field(`i_${a}`, `${L} I`, 0, 250, 1, 'Integral: holds attitude against steady pushes (wind, off-centre CG). Too high gives slow wobble after moves.'),
    field(`d_${a}`, `${L} D Max`, 0, 250, 1, 'On 4.4/4.5: peak D reached during fast moves and prop wash (shown as D Max). On 2025.12+ this is the base D.'),
    field(`d_min_${a}`, `${L} D`, 0, 250, 1, 'On 4.4/4.5: D during normal flight (shown as Derivative). Damps overshoot; too high runs motors hot.'),
    field(`d_max_${a}`, `${L} D Max`, 0, 250, 1, 'Betaflight 2025.12+ name for peak D. Not present on 4.4/4.5 (use d_ there).'),
    field(`f_${a}`, `${L} Feedforward`, 0, 1000, 1, 'Feedforward: reacts to stick speed for sharper response. Too high gives overshoot on quick flicks.'),
  ]),
  field('d_max_gain', 'D Max gain', 0, 100, 1, 'How strongly fast gyro movement (prop wash, flips) raises D from its base towards D Max.'),
  field('d_max_advance', 'D Max advance', 0, 200, 1, 'How strongly fast stick movement raises D ahead of the move.'),
  field('simplified_pids_mode', 'Slider mode', 0, 2, 1, 'Which axes the PID sliders control: off, roll+pitch, or roll+pitch+yaw.', { options: ['OFF', 'RP', 'RPY'] }),
  slider('master_multiplier', 'Master multiplier', 'Scales P, I, D, D Max and feedforward together.'),
  slider('pi_gain', 'PI gain', 'Scales P and I together: tracking and attitude hold.'),
  slider('i_gain', 'I gain', 'Scales I on its own: drift and attitude hold.'),
  slider('d_gain', 'Damping (D gain)', 'Scales D and D Max: less overshoot and bounce-back, more motor heat and noise.'),
  slider('dmax_gain', 'Dynamic damping (D Max)', 'How far D can rise above its base during fast moves and prop wash.'),
  slider('feedforward_gain', 'Stick response (FF)', 'Scales feedforward: snappier response to stick movement.'),
  slider('pitch_d_gain', 'Pitch damping (pitch:roll D)', 'Pitch D (and D Max) relative to roll. Raise for more pitch damping.'),
  slider('pitch_pi_gain', 'Pitch tracking', 'Extra multiplier on pitch P, I and feedforward.'),
  field('simplified_gyro_filter', 'Gyro filter slider', 0, 1, 1, 'Lets the gyro filter slider set the gyro low-pass cutoffs.', { options: OFFON }),
  slider('gyro_filter_multiplier', 'Gyro filter multiplier', 'Scales gyro low-pass cutoffs. Higher = less delay, more noise.', 10),
  field('simplified_dterm_filter', 'D-term filter slider', 0, 1, 1, 'Lets the D-term filter slider set the D-term low-pass cutoffs.', { options: OFFON }),
  slider('dterm_filter_multiplier', 'D-term filter multiplier', 'Scales D-term low-pass cutoffs. Higher = less delay, hotter motors.', 10),
  field('rates_type', 'Rates type', 0, 4, 1, 'Formula that turns stick position into rotation rate. The meaning of the three rate numbers depends on it.', { options: ['BETAFLIGHT', 'RACEFLIGHT', 'KISS', 'ACTUAL', 'QUICK'] }),
  ...perAxis((a, L) => [
    field(`${a}_rc_rate`, `${L} RC rate`, 1, 255, 1, 'Centre sensitivity. Betaflight/KISS/Quick: 100 shows as 1.00. Actual/RaceFlight: value x10 = deg/s. Max depends on rates_type.'),
    field(`${a}_srate`, `${L} super rate`, 0, 255, 1, 'Extra rate towards full stick. Betaflight/KISS: 70 shows as 0.70. Actual/Quick: value x10 = max deg/s. Max depends on rates_type.'),
    field(`${a}_expo`, `${L} expo`, 0, 100, 1, 'Softens the curve near centre for finer control. 0..100 shows as 0.00..1.00. Max depends on rates_type.'),
    field(`${a}_rate_limit`, `${L} rate limit`, 200, 1998, 1, 'Hard cap on the rotation rate this axis can request.', { unit: 'deg/s' }),
  ]),
  field('quickrates_rc_expo', 'Quick rates RC expo', 0, 1, 1, 'Quick rates only: apply expo to the stick before the super factor.', { options: OFFON }),
  field('gyro_lpf1_type', 'Gyro LPF1 type', 0, 3, 1, 'Filter shape. PT1 has least delay; BIQUAD/PT2/PT3 cut more noise above the cutoff.', { options: LPF }),
  field('gyro_lpf1_static_hz', 'Gyro LPF1 cutoff', 0, 1000, 1, 'Fixed cutoff when dynamic mode is off (dyn min = 0). 0 disables.', { unit: 'Hz' }),
  field('gyro_lpf1_dyn_min_hz', 'Gyro LPF1 dynamic min', 0, 1000, 1, 'Cutoff at low throttle. Above 0 turns on dynamic mode.', { unit: 'Hz' }),
  field('gyro_lpf1_dyn_max_hz', 'Gyro LPF1 dynamic max', 0, 1000, 1, 'Cutoff at full throttle, where motor noise is higher in frequency.', { unit: 'Hz' }),
  field('gyro_lpf1_dyn_expo', 'Gyro LPF1 dynamic expo', 0, 10, 1, 'How quickly the dynamic cutoff rises with throttle.'),
  field('gyro_lpf2_type', 'Gyro LPF2 type', 0, 3, 1, 'Shape of the second gyro low-pass.', { options: LPF }),
  field('gyro_lpf2_static_hz', 'Gyro LPF2 cutoff', 0, 1000, 1, 'Second gyro low-pass cutoff. 0 disables.', { unit: 'Hz' }),
  ...[1, 2].flatMap((k) => [
    field(`gyro_notch${k}_hz`, `Gyro notch ${k} centre`, 0, 1000, 1, 'Centre of a fixed notch for a known noise peak (e.g. frame resonance). 0 disables.', { unit: 'Hz' }),
    field(`gyro_notch${k}_cutoff`, `Gyro notch ${k} cutoff`, 0, 1000, 1, 'Lower edge of the notch; must be below the centre. Closer to the centre = narrower notch.', { unit: 'Hz' }),
  ]),
  field('dyn_notch_count', 'Dynamic notch count', 0, 5, 1, 'Number of notches that follow the strongest motor noise peaks. 0 disables. Use 1 with RPM filtering.'),
  field('dyn_notch_q', 'Dynamic notch Q', 1, 1000, 1, 'Notch sharpness x100 (300 = Q 3.0). Higher is narrower with less delay.', { div: 100 }),
  field('dyn_notch_min_hz', 'Dynamic notch min', 20, 250, 1, 'Lowest frequency the dynamic notches may move to.', { unit: 'Hz' }),
  field('dyn_notch_max_hz', 'Dynamic notch max', 200, 1000, 1, 'Highest frequency the dynamic notches may move to.', { unit: 'Hz' }),
  field('dterm_lpf1_type', 'D-term LPF1 type', 0, 3, 1, 'Shape of the first D-term low-pass.', { options: LPF }),
  field('dterm_lpf1_static_hz', 'D-term LPF1 cutoff', 0, 1000, 1, 'Fixed cutoff when dynamic mode is off. 0 disables.', { unit: 'Hz' }),
  field('dterm_lpf1_dyn_min_hz', 'D-term LPF1 dynamic min', 0, 1000, 1, 'Cutoff at low throttle. Above 0 turns on dynamic mode.', { unit: 'Hz' }),
  field('dterm_lpf1_dyn_max_hz', 'D-term LPF1 dynamic max', 0, 1000, 1, 'Cutoff at full throttle.', { unit: 'Hz' }),
  field('dterm_lpf1_dyn_expo', 'D-term LPF1 dynamic expo', 0, 10, 1, 'How quickly the dynamic cutoff rises with throttle.'),
  field('dterm_lpf2_type', 'D-term LPF2 type', 0, 3, 1, 'Shape of the second D-term low-pass.', { options: LPF }),
  field('dterm_lpf2_static_hz', 'D-term LPF2 cutoff', 0, 1000, 1, 'Second D-term low-pass cutoff. 0 disables.', { unit: 'Hz' }),
  field('dterm_notch_hz', 'D-term notch centre', 0, 1000, 1, 'Centre of a fixed D-term notch. 0 disables.', { unit: 'Hz' }),
  field('dterm_notch_cutoff', 'D-term notch cutoff', 0, 1000, 1, 'Lower edge of the D-term notch; must be below the centre.', { unit: 'Hz' }),
]

const AP_AX = [['RLL', 'Roll'], ['PIT', 'Pitch'], ['YAW', 'Yaw']] as const
const hntch = (pre: string, n: string): FieldMeta[] => [
  field(`${pre}ENABLE`, `Harmonic notch ${n} enable`, 0, 1, 1, 'Turns this harmonic notch on. Reboot after enabling to see the other settings.', { options: ['Disabled', 'Enabled'] }),
  field(`${pre}MODE`, `Harmonic notch ${n} mode`, 0, 5, 1, 'What the notch frequency follows.', { options: ['Fixed', 'Throttle', 'RPM sensor', 'ESC telemetry', 'In-flight FFT', 'Second RPM sensor'] }),
  field(`${pre}FREQ`, `Harmonic notch ${n} base frequency`, 10, 495, 1, 'Fundamental motor noise frequency at hover (or the minimum when tracking).', { unit: 'Hz' }),
  field(`${pre}BW`, `Harmonic notch ${n} bandwidth`, 5, 250, 1, 'Notch width at the base frequency; usually half the base frequency.', { unit: 'Hz' }),
  field(`${pre}ATT`, `Harmonic notch ${n} attenuation`, 5, 50, 1, 'Notch depth at its centre.', { unit: 'dB' }),
  field(`${pre}REF`, `Harmonic notch ${n} reference`, 0, 1, 0.001, 'Throttle mode: hover throttle. RPM modes: scale factor. 0 disables tracking.'),
  field(`${pre}HMNCS`, `Harmonic notch ${n} harmonics`, 1, 65535, 1, 'Bitmask of harmonics to notch: bit 0 = fundamental, bit 1 = 2nd ... bit 15 = 16th.'),
  field(`${pre}OPTS`, `Harmonic notch ${n} options`, 0, 127, 1, 'Bitmask: 1 double notch, 2 multi-source (one notch per motor), 4 update at loop rate, 8 all IMUs, 16 triple notch, 32 use min frequency on RPM source failure, 64 quintuple notch.'),
  field(`${pre}FM_RAT`, `Harmonic notch ${n} min ratio`, 0.1, 1, 0.01, 'Lowest frequency the notch may track to, as a fraction of the base frequency.'),
]

/** ArduPilot Copter 4.5 rate-controller, ACRO and gyro filter params (ranges from the ArduPilot parameter docs). */
export const AP_FIELDS: FieldMeta[] = [
  ...AP_AX.flatMap(([a, L]) => {
    const yaw = a === 'YAW', k = `ATC_RAT_${a}_`
    return [
      field(k + 'P', `${L} rate P`, yaw ? 0.1 : 0.01, yaw ? 2.5 : 0.5, 0.001, 'Proportional: correction for rate error. Too high gives fast oscillation.'),
      field(k + 'I', `${L} rate I`, 0.01, yaw ? 1 : 2, 0.001, 'Integral: removes steady rate error. Usually equal to P on roll and pitch.'),
      field(k + 'D', `${L} rate D`, 0, yaw ? 0.02 : 0.05, 0.0001, 'Derivative: damps overshoot. Too high gives high-frequency oscillation and hot motors.'),
      field(k + 'FF', `${L} rate FF`, 0, 0.5, 0.001, 'Feedforward from the requested rate, independent of error.'),
      field(k + 'IMAX', `${L} rate I max`, 0, 1, 0.01, 'Largest output the I term may build up to.'),
      field(k + 'FLTT', `${L} target filter`, 0, 100, 0.1, 'Low-pass on the requested rate. 0 disables.', { unit: 'Hz' }),
      field(k + 'FLTE', `${L} error filter`, 0, 100, 0.1, 'Low-pass on the rate error feeding P and I. 0 disables.', { unit: 'Hz' }),
      field(k + 'FLTD', `${L} D filter`, 0, 100, 0.1, 'Low-pass on the D term. 0 disables.', { unit: 'Hz' }),
      field(k + 'SMAX', `${L} slew limit`, 0, 200, 0.5, 'Cuts P and D when output changes too fast (oscillation guard). 0 disables.'),
    ]
  }),
  field('ACRO_RP_RATE', 'Acro roll/pitch rate', 1, 1080, 1, 'Roll and pitch rate at full stick in Acro.', { unit: 'deg/s' }),
  field('ACRO_RP_EXPO', 'Acro roll/pitch expo', -0.5, 0.95, 0.01, 'Softens roll/pitch near centre stick in Acro. 0 = linear.'),
  field('ACRO_Y_RATE', 'Acro yaw rate', 1, 360, 0.5, 'Yaw rate at full stick in Acro.', { unit: 'deg/s' }),
  field('ACRO_Y_EXPO', 'Acro yaw expo', -0.5, 0.95, 0.01, 'Softens yaw near centre stick in Acro. 0 = linear.'),
  field('INS_GYRO_FILTER', 'Gyro filter', 0, 256, 1, 'Gyro low-pass (2-pole) cutoff. 0 disables.', { unit: 'Hz' }),
  ...hntch('INS_HNTCH_', '1'),
  ...hntch('INS_HNTC2_', '2'),
]

/** Metadata for a Betaflight or ArduPilot field by its exact name. */
export const findField = (name: string) => BF_FIELDS.find((x) => x.name === name) ?? AP_FIELDS.find((x) => x.name === name)

/** Max of a Betaflight rate field for the active rates_type (BF_RATE_LIMITS for *_rc_rate / *_srate / *_expo), else the field max. */
export function bfRateFieldMax(type: BfRatesType, name: string): number {
  const m = /^(?:roll|pitch|yaw)_(rc_rate|srate|expo)$/.exec(name)?.[1]
  if (!m) return findField(name)?.max ?? Infinity
  return BF_RATE_LIMITS[type][m === 'rc_rate' ? 'rcRate' : m === 'srate' ? 'rate' : 'expo']
}
