// PID Settings for MAVLink vehicles (ArduPilot Copter / Plane / QuadPlane, PX4): the rate tables from params, the
// firmware-neutral sliders and the sticky Save / Revert / Reset bar. Save shows its own diff confirmation, re-checks
// armed after it, then writes through params.setMany (Observer and other Command Bus rules still apply).
import { useRef, useState } from 'react'
import { Activity, Gauge, Wand2 } from 'lucide-react'
import type { Scale } from '../../core/tuning/sliders'
import { useActiveVehicle, useV } from '../hooks/useVehicle'
import { bus } from '../state/commands'
import { confirmDialog, gcs, toast } from '../state/app'
import { Empty, Section } from '../components/ui'
import { paramsPending, useMeta, useParamsRev } from '../cc/paramUi'
import { AXES, apSliderPreview, diffEdits, fieldMeta, paramRange, knownDefaults, mavDefaults, mavTables, mergeEdits, presentColumns, type TableSpec } from './model'
import { PidTable } from './PidTable'
import { ApSlidersPanel } from './Sliders'
import { ActionBar, LoadingCard, TuningShell } from './Shell'
import { RatesPanel } from './RatesPanel'
import { FiltersPanel } from './FiltersPanel'
import { apLoopRates, px4LoopRates } from './filterModel'

const cellNames = (ts: TableSpec[]) => ts.flatMap((t) => AXES.flatMap((a) => t.cols.map((c) => t.name(a, c)).filter((n): n is string => !!n)))

/** The whole MAVLink tuning page: PID / Rateprofile / Filter sub-tabs (plus `more`) sharing one edit model and one
 *  sticky action bar. `extra` renders under the PID sliders (the CC puts the live PID scope there). */
export function MavTuning({ extra, more }: { extra?: React.ReactNode; more?: React.ReactNode }) {
  const v = useActiveVehicle()!
  useParamsRev()
  const vclass = useV((s) => s.vclass) ?? 'copter'
  const armed = useV((s) => s.armed) ?? false
  const avail = useV(() => bus.availability('params.setMany'), { hz: 2 }) ?? true
  const pmeta = useMeta()
  const [edits, setEdits] = useState<Record<string, number>>({})
  const [scale, setScale] = useState<Scale>({})
  const [saving, setSaving] = useState(false)
  const has = (n: string) => v.params.has(n)
  const tables = mavTables(v.isPx4 ? 'px4' : 'ardupilot', vclass).map((t) => presentColumns(t, has)).filter((t): t is TableSpec => !!t)
  const names = cellNames(tables)
  const defaults = mavDefaults(v.isPx4 ? 'px4' : 'ardupilot', vclass)
  // slider baseline: the table as shown when a slider first moves; cleared by save / revert / resets, so writes made
  // elsewhere meanwhile (AutoTune, the Controllers sub-tab) are never scaled from stale values or reverted
  const baseline = useRef<Record<string, number> | null>(null)
  const cur = (n: string) => v.params.get(n)
  const dirty = diffEdits(edits, cur)
  const meta = (n: string) => fieldMeta(n, paramRange(pmeta.get(n)))
  const val = (n: string) => dirty[n] ?? cur(n)
  const lock = armed ? 'Disarm to save tuning changes' : avail !== true ? String(avail) : undefined
  const clearSliders = () => { baseline.current = null; setScale({}) }
  const slide = (s: Scale) => {
    baseline.current ??= Object.fromEntries(names.flatMap((n) => (val(n) === undefined ? [] : [[n, val(n)!]])))
    const base = baseline.current
    setScale(s); setEdits((e) => mergeEdits(e, Object.assign({}, ...tables.map((t) => apSliderPreview(t, base, s, meta))), cur))
  }
  const resetSliders = () => { const base = baseline.current ?? {}; setEdits((e) => mergeEdits(e, base, cur)); clearSliders() }
  const save = async () => {
    const values = dirty, n = Object.keys(values).length
    if (!(await confirmDialog({ title: `Write ${n} tuning parameter(s)?`, message: Object.entries(values).map(([k, x]) => `${k}: ${cur(k) ?? '?'} → ${x}`).join('\n'), risk: 'risky', actor: 'user', confirmLabel: 'Write' }))) return
    // the active vehicle may have changed or armed while the dialog was open
    if (gcs.active !== v) { toast('warn', 'Tuning not saved', 'The active vehicle changed while the dialog was open.'); return }
    if (v.state.armed) { toast('warn', 'Tuning not saved', 'The vehicle armed: disarm first.'); return }
    setSaving(true)
    try { await bus.run('params.setMany', { values }, { confirmed: true }); setEdits({}); clearSliders(); toast('ok', 'Tuning saved', `${n} parameter(s) written`) }
    catch (e) { if (!/cancelled/i.test((e as Error).message)) toast('crit', 'Tuning not saved', (e as Error).message) }
    finally { setSaving(false) }
  }
  const reset = async () => {
    const { values, unknown } = knownDefaults(names, defaults)
    if (!Object.keys(values).length) return
    if (!(await confirmDialog({ title: 'Reset the rate PIDs to defaults?', message: `${Object.keys(values).length} gains are set to the firmware defaults (staged; nothing is written until you save).${unknown.length ? `\n\nNo known default, left unchanged: ${unknown.join(', ')}` : ''}`, risk: 'normal', actor: 'user', confirmLabel: 'Reset to defaults' }))) return
    setEdits((e) => mergeEdits(e, values, cur)); clearSliders()
  }
  const known = names.some((n) => n in defaults)
  const setOne = (n: string, x: number) => setEdits((e) => mergeEdits(e, { [n]: x }, cur))
  const kind = v.isPx4 ? 'px4' as const : 'ardupilot' as const
  const loading = paramsPending(v.params.state) && !names.length
  const pid = loading ? <LoadingCard />
    : !tables.length ? <div className="card"><Empty icon={<Gauge size={28} />} title={vclass === 'rover' || vclass === 'boat' ? 'No roll / pitch / yaw rate table' : 'No rate-controller parameters'}><div className="small">{vclass === 'rover' || vclass === 'boat' ? 'Rovers and boats use the steering and speed controllers: see “Controllers & AutoTune”.' : 'This firmware does not expose the rate PIDs this page edits. Use Full Parameters.'}</div></Empty></div>
    : <>
      {tables.map((t) => (
        <Section key={t.id} title={<><Gauge size={16} />{t.title}</>} sub={tables.length > 1 ? undefined : v.isPx4 ? 'MC_*RATE_*' : t.id === 'plane' ? 'RLL / PTCH / YAW_RATE_*' : t.id === 'quadplane' ? 'Q_A_RAT_*' : 'ATC_RAT_*'}>
          <PidTable spec={t} value={val} meta={meta} changed={(n) => n in dirty} disabled={avail !== true} onChange={setOne} />
        </Section>
      ))}
      <ApSlidersPanel scale={scale} onScale={slide} onReset={resetSliders} disabled={avail !== true} />
    </>
  // acro rates exist for multicopters (and QuadPlane / PX4 VTOL in hover); fixed-wing, rover and boat have none here
  const noRates = vclass === 'plane' || vclass === 'rover' || vclass === 'boat'
  const fields = { value: val, meta, changed: (n: string) => n in dirty, onChange: setOne, disabled: avail !== true, loading: paramsPending(v.params.state) }
  return (
    <>
      <TuningShell panels={[
        { id: 'pid', label: <><Activity size={16} />PID Settings</>, content: <>{pid}{extra}</> },
        { id: 'rates', label: 'Rateprofile Settings', content: noRates ? <div className="card"><Empty icon={<Gauge size={28} />} title="Rates don't apply"><div className="small">{vclass === 'plane' ? 'Fixed-wing aircraft fly to attitude limits, not stick-to-rate curves.' : 'Rovers and boats have no acro rate curves.'}</div></Empty></div> : <RatesPanel kind={kind} has={has} {...fields} /> },
        { id: 'filters', label: 'Filter Settings', content: <FiltersPanel kind={kind} rates={v.isPx4 ? px4LoopRates(cur) : apLoopRates(cur)} onPatch={(x) => setEdits((e) => mergeEdits(e, x, cur))} {...fields} /> },
        ...(more ? [{ id: 'more', label: <><Wand2 size={16} />Controllers & AutoTune</>, content: more }] : []),
      ]} />
      <ActionBar dirty={Object.keys(dirty).length} saving={saving} lock={lock} onSave={save} onRevert={() => { setEdits({}); clearSliders() }}
        onReset={reset} resetBlocked={known ? undefined : 'Firmware defaults for these gains are not known to the GCS'} />
    </>
  )
}
