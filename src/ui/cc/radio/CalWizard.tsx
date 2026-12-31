// Step-by-step RC calibration: centre sticks → move sticks to their extremes → set switches → save RCx_MIN / MAX / TRIM.
// Capture and validation are the pure functions in rcLogic.ts; the values go through the usual params.setMany write
// (confirmation with the diff, same names on ArduPilot and PX4).
import { useEffect } from 'react'
import { Check, Crosshair, Move, ToggleLeft, Save, X, AlertTriangle, SlidersHorizontal } from 'lucide-react'
import { useV } from '../../hooks/useVehicle'
import { bus } from '../../state/commands'
import { confirmDialog, gcs, toast, useApp } from '../../state/app'
import { Button, Progress, Section, cls } from '../../components/ui'
import { useSettings } from '../../state/settings'
import { AXIS_LABEL, MIN_STICK_RANGE, RC_LIMITS, addSample, captureValues, centredThrottle, newCapture, range, rcLive, requiredAxes, setCentre, splitCalValues, validateCapture } from './rcLogic'
import { useRcCal, useRcConfig } from './useRc'

/** Step 1 text: throttle low, or at neutral for vehicles whose throttle self-centres (rover / boat, core centredThrottle). */
const centreText = (neutral: boolean) => `Centre the roll, pitch and yaw sticks, ${neutral ? 'leave the throttle / trigger at neutral' : 'pull the throttle stick fully down'}, and leave every switch in its normal position. Then capture the centre.`
const STEPS = [
  { title: 'Centre sticks', icon: Crosshair, text: centreText(false) },
  { title: 'Move sticks to extremes', icon: Move, text: 'Move both sticks slowly around their full circle and into every corner, a few times. Each stick bar fills once it has travelled far enough.' },
  { title: 'Set switches', icon: ToggleLeft, text: 'Flip every switch through all of its positions and turn every knob and slider from one end to the other.' },
  { title: 'Save', icon: Save, text: 'Check the captured ranges, then save. Nothing is written until you confirm.' },
]

const reset = () => useRcCal.setState({ step: 0, cap: null })

export function CalWizard({ live }: { live: boolean }) {
  const { map, px4, has } = useRcConfig()
  const { step, cap } = useRcCal()
  const armed = useV((s) => s.armed) ?? false
  // sample at 20 Hz while sticks / switches are being moved; publish only when a min or max actually widened
  useEffect(() => {
    if (step !== 2 && step !== 3) return
    const t = setInterval(() => {
      const c = useRcCal.getState().cap, ch = gcs.active?.state.rc.channels
      if (!c || !ch) return
      const next = addSample(c, ch)
      if (next.min.some((x, i) => x !== c.min[i]) || next.max.some((x, i) => x !== c.max[i])) useRcCal.setState({ cap: next })
    }, 50)
    return () => clearInterval(t)
  }, [step])
  // leaving the tab, or another vehicle becoming active, cancels a calibration in progress
  const vehicleId = useApp((s) => s.activeId)
  useEffect(() => reset, [vehicleId])
  // rovers / boats: throttle (and steering) self-centre and only some axes are sticks; core rcCal decides per vehicle class
  const vclass = useV((s) => s.vclass) ?? 'copter'
  const fw = useV((s) => s.firmware)
  // centred throttle trim is ArduPilot Rover / boat only; PX4 keeps the minimum
  const required = requiredAxes(vclass), throttleCentre = centredThrottle(vclass, fw === 'ardupilot')
  const errors = cap ? validateCapture(cap, map, required, { throttleCentre }) : []
  // every channel with data that moved, up to CH18 (what MAVLink carries); only those this autopilot has RCx_MIN / MAX /
  // TRIM for are written (ArduPilot: CH1–CH16), the others are named in step 4 as skipped
  const { write: values, skipped } = cap ? splitCalValues(captureValues(cap, map, { throttleCentre, channels: RC_LIMITS.mavlink }), has) : { write: {}, skipped: [] as number[] }
  const extra = useSettings((s) => s.radio.extraChannels).filter((ch) => ch > RC_LIMITS.mavlink)
  const save = async () => {
    const vh = gcs.active
    if (!vh) return
    if (!(await confirmDialog({ title: `Save radio calibration (${Object.keys(values).length} parameters)?`, message: Object.entries(values).map(([k, x]) => `${k}: ${vh.params.get(k) ?? '?'} → ${x}`).join('\n'), risk: 'risky', actor: 'user', confirmLabel: 'Save calibration' }))) return
    // the vehicle may have armed (or lost RC) while the dialog was open: check again before writing
    if (vh !== gcs.active || vh.state.armed) { toast('crit', 'Radio calibration not saved', 'The vehicle is armed. Disarm and save again.'); return }
    if (!rcLive(vh.state.rc, Date.now())) { toast('crit', 'Radio calibration not saved', 'RC signal lost. Check the transmitter and save again.'); return }
    try {
      await bus.run('params.setMany', { values }, { confirmed: true })
      toast('ok', 'Radio calibrated', `${Object.keys(values).length} parameters written (RCx_MIN / MAX / TRIM).`)
      reset()
    } catch (e) { if (!/cancelled/i.test((e as Error).message)) toast('crit', 'Radio calibration not saved', (e as Error).message) }
  }
  if (step === 0) {
    const why = armed ? 'Disarm the vehicle to calibrate the radio.' : !live ? 'Waiting for RC signal: turn on your transmitter.' : ''
    return (
      <Section title={<><SlidersHorizontal size={16} />Radio calibration</>} sub="teaches the autopilot your transmitter's stick and switch ranges" right={<Button variant="primary" disabled={!!why} tip={why || undefined} onClick={() => useRcCal.setState({ step: 1, cap: null })}>Start calibration</Button>}>
        <div className="small dim">Four steps: centre the sticks, move them to their extremes, set the switches, then save RCx_MIN / MAX / TRIM ({px4 ? 'PX4' : 'ArduPilot'} names). Props off; the vehicle must stay disarmed.</div>
      </Section>
    )
  }
  const S = STEPS[step - 1]
  return (
    <Section title={<><SlidersHorizontal size={16} />Radio calibration</>} sub={`Step ${step} of ${STEPS.length}`} right={<Button variant="ghost" icon={<X size={16} />} onClick={reset}>Cancel</Button>}>
      <ol className="rc-steps" aria-label="Calibration steps">
        {STEPS.map((s, i) => <li key={s.title} className={cls('rc-step', i + 1 < step && 'done', i + 1 === step && 'on')} aria-current={i + 1 === step ? 'step' : undefined}><span className="n">{i + 1 < step ? <Check size={12} /> : i + 1}</span>{s.title}</li>)}
      </ol>
      <Progress value={((step - 1) / STEPS.length) * 100 + (step === 2 && cap ? Math.min(1, Math.min(...required.map((a) => range(cap, map[a]))) / MIN_STICK_RANGE) * (100 / STEPS.length) : 0)} />
      <div className="row" style={{ alignItems: 'flex-start', gap: 'var(--space-3)', margin: 'var(--space-4) 0' }}><S.icon size={20} className="accent" /><div className="grow">{step === 1 ? centreText(throttleCentre) : S.text}</div></div>
      {!live && <div className="row small warn" role="alert" style={{ marginBottom: 'var(--space-3)' }}><AlertTriangle size={14} />RC signal lost: values are not being captured.</div>}
      {(step === 2 || step === 4) && cap && (
        <div className="rc-cal-sticks">
          {required.map((a) => { const r = range(cap, map[a]); const ok = r >= MIN_STICK_RANGE; return (
            <div key={a} className="rc-row">
              <span>{AXIS_LABEL[a]} <span className="dim tiny">CH{map[a]}</span></span>
              <Progress value={(r / MIN_STICK_RANGE) * 100} color={ok ? 'var(--ok)' : undefined} />
              <span className={cls('mono small', ok ? 'ok' : 'dim')}>{ok ? <Check size={12} aria-label="enough travel" /> : null}{r} µs</span>
            </div>) })}
        </div>
      )}
      {step === 4 && (errors.length
        ? <div className="error-state card" role="alert" style={{ marginTop: 'var(--space-3)' }}><AlertTriangle size={18} className="crit" /><div className="col" style={{ gap: 4 }}><b>Can't save yet</b>{errors.map((e) => <span key={e} className="small">{e}</span>)}<span className="small dim">Go back and move that stick to both ends.</span></div></div>
        : <div className="small dim" style={{ marginTop: 'var(--space-3)' }}>{Object.keys(values).length} parameters will be written: {Object.keys(values).filter((k) => k.endsWith('_MIN')).length} channels (sticks plus every switch / knob that moved).</div>)}
      {step === 4 && skipped.length > 0 && <div className="small warn" style={{ marginTop: 'var(--space-2)' }}>Skipped {skipped.map((c) => `CH${c}`).join(', ')}: moved, but this autopilot has no RCx_MIN / MAX / TRIM parameters for {skipped.length > 1 ? 'them' : 'it'}.</div>}
      {step === 4 && extra.length > 0 && <div className="small dim" style={{ marginTop: 'var(--space-2)' }}>Not calibrated: {extra.map((c) => `CH${c}`).join(', ')} (no data: MAVLink carries at most {RC_LIMITS.mavlink} channels).</div>}
      {step === 4 && armed && <div className="row small crit" role="alert" style={{ marginTop: 'var(--space-2)' }}><AlertTriangle size={14} />Saving is disabled while the vehicle is armed.</div>}
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 'var(--space-4)' }}>
        {step > 1 && <Button onClick={() => useRcCal.setState({ step: step - 1 })}>Back</Button>}
        {step === 1 && <Button variant="primary" disabled={!live} onClick={() => useRcCal.setState({ step: 2, cap: setCentre(newCapture(), gcs.active?.state.rc.channels ?? []) })}>Capture centre</Button>}
        {(step === 2 || step === 3) && <Button variant="primary" onClick={() => useRcCal.setState({ step: step + 1 })}>Next</Button>}
        {step === 4 && <Button variant="primary" icon={<Save size={16} />} disabled={armed || errors.length > 0} tip={armed ? 'Disarm first' : errors.length ? 'A stick did not move far enough' : undefined} onClick={save}>Save calibration</Button>}
      </div>
    </Section>
  )
}
