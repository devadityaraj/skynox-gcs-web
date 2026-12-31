// PID Tuning for Betaflight boards in the FPV panel, over the MSP session's CLI. The page stays in the CLI while open
// (MSP polling pauses; the board cannot arm in the CLI). Profile switches and copies happen in the CLI session; only
// Save (`set …`, then `save`, which reboots the board) makes anything permanent. Leaving the page without saving exits
// the CLI; if the session changed anything, Betaflight restarts the board and the changes are discarded.
import { useEffect, useRef, useState } from 'react'
import { Gauge, Copy, RotateCcw, RefreshCw, AlertTriangle, Zap } from 'lucide-react'
import { BF_BASE_PIDS, BF_SLIDER_DEFAULTS } from '../../core/tuning/sliders'
import { useMsp, closeMsp } from '../fpv/mspSession'
import { useSettings } from '../state/settings'
import { confirmDialog, promptDialog, toast } from '../state/app'
import { Button, Empty, Section, Select, Skeleton } from '../components/ui'
import { AXES, BF_PID_NAMES, BF_RATE_NAMES, BF_SLIDER_NAMES, bfNaming, bfPidsFrom, bfSaveCommands, bfSliderPreview, bfSlidersOff, bfSupport, bfTable, bfValuesOf, diffEdits, fieldMeta, knownDefaults, mergeEdits, type TableSpec } from './model'
import { bfRead, bfSave, bfSwitch, guardCli, holdsCli, type BfRead, type Cli } from './bfSession'
import { PidTable } from './PidTable'
import { BfSlidersPanel } from './Sliders'
import { ActionBar, TuningShell } from './Shell'
import { RatesPanel } from './RatesPanel'
import { FiltersPanel } from './FiltersPanel'
import { BF_FILTER_GROUPS, BF_FILTER_SLIDERS, bfLoopRates } from './filterModel'

const EXTRA = ['d_max_gain', 'd_max_advance'] // PID-profile fields without a known default (a reset leaves them)
// pid_process_denom: with the MSP cycle time it gives the gyro and PID loop rates the filter graph needs
const READ = [...BF_PID_NAMES, ...BF_SLIDER_NAMES, ...EXTRA, ...BF_RATE_NAMES, ...BF_FILTER_GROUPS.flatMap((g) => g.names), ...BF_FILTER_SLIDERS, 'pid_process_denom']
const PROFILES = [0, 1, 2, 3].map((i) => ({ value: i, label: `Profile ${i + 1}` })) // Betaflight 4.3+: 4 PID and 4 rate profiles
const cells = (t: TableSpec) => AXES.flatMap((a) => t.cols.map((c) => t.name(a, c)).filter((n): n is string => !!n))

export function BfTuning() {
  const client = useMsp((s) => s.client)!
  const armed = useMsp((s) => !!s.live && (s.live.flags & 1) === 1) // MSP_STATUS flight-mode flags, bit 0 = ARM
  const observer = useSettings((s) => s.role === 'observer')
  // PID loop time from the last MSP_STATUS before the page entered the CLI (polling pauses in the CLI)
  const cycleTime = useMsp((s) => s.live?.cycleTime)
  const [data, setData] = useState<BfRead | null>(null)
  const [edits, setEdits] = useState<Record<string, number>>({})
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const support = bfSupport(useMsp((s) => s.info))
  // once the page is gone, a read or save still running must not send anything (it would re-enter the CLI)
  const alive = useRef(true)
  const cli: Cli = guardCli((c, ms) => client.cli(c, ms), () => alive.current)
  const run = async (what: string, fn: () => Promise<void>) => {
    setBusy(what); setError('')
    try { await fn() } catch (e) { setError((e as Error).message); toast('crit', 'PID tuning', (e as Error).message) } finally { setBusy('') }
  }
  const read = () => run('Reading PID settings over the CLI…', async () => { setData(await bfRead(cli, READ)); setEdits({}) })
  useEffect(() => { alive.current = true; return () => { alive.current = false; if (client.cliMode) client.exitCli(false).catch(() => {}) } }, [client])

  if (!support.ok) return <div className="card"><Empty icon={<Gauge size={28} />} title="PID Tuning is not available"><div className="small">{support.reason}</div></Empty></div>
  if (!data) {
    if (busy) return <div className="card col" aria-busy="true"><span className="dim small">{busy}</span><Skeleton h={120} /><Skeleton h={80} /></div>
    return (
      <div className="card">
        {error ? <div className="error-state" role="alert"><AlertTriangle size={20} className="crit" /><div className="col" style={{ gap: 4 }}><b>Couldn't read the PID settings</b><span className="small">{error}</span><div><Button size="sm" onClick={read}>Retry</Button></div></div></div>
          : <Empty icon={<Gauge size={28} />} title="PID tuning" action={<Button variant="primary" icon={<RefreshCw size={16} />} onClick={read}>Read PID settings</Button>}><div className="small">Reads the PIDs, sliders and profiles of this board over the CLI. The page stays in the CLI until you leave it.</div></Empty>}
      </div>
    )
  }
  const table = bfTable(bfNaming(data.present))
  const cur = (n: string) => data.values[n]
  const dirty = diffEdits(edits, cur)
  const val = (n: string) => dirty[n] ?? cur(n)
  const sliders = Object.fromEntries(BF_SLIDER_NAMES.flatMap((n) => (val(n) === undefined ? [] : [[n, val(n)!]])))
  const off = bfSlidersOff(table, sliders, Object.fromEntries(cells(table).map((n) => [n, val(n)])))
  const lock = armed ? 'Disarm first' : observer ? 'Observer role: changes are locked' : busy || undefined
  const confirmDiscard = async () => !Object.keys(dirty).length || confirmDialog({ title: `Discard ${Object.keys(dirty).length} unsaved change(s)?`, message: 'They are not on the board yet.', risk: 'normal', actor: 'user', confirmLabel: 'Discard' })

  const onSliders = (patch: Record<string, number>) => {
    const s = { ...sliders, ...patch }
    // axes the slider mode leaves alone keep what is shown (including manual edits), so preview from val, not the board
    setEdits((e) => mergeEdits(e, { ...patch, ...bfSliderPreview(table, s, bfPidsFrom(table, val)) }, cur))
  }
  const switchTo = async (kind: 'profile' | 'rateprofile', i: number) => {
    if (!(await confirmDiscard())) return
    run(`Switching to ${kind === 'profile' ? 'PID' : 'rate'} profile ${i + 1}…`, async () => { await bfSwitch(cli, kind, i); setData(await bfRead(cli, READ)); setEdits({}) })
  }
  const copy = async (kind: 'profile' | 'rateprofile') => {
    const from = kind === 'profile' ? data.profile : data.rateProfile
    const what = kind === 'profile' ? 'PID profile' : 'rate profile'
    const fields = kind === 'profile' ? 'the PID table (P, I, D, D Max, feedforward), the PID sliders and slider mode, d_max_gain and d_max_advance' : 'rates_type, quickrates_rc_expo and each axis\' RC rate, super rate, expo and rate limit'
    const r = await promptDialog({ title: `Copy ${what} ${from + 1}`, message: `Copies ${fields} as shown for ${what} ${from + 1} (including unsaved edits). They are staged in the target; nothing is written until you press Save.`, fields: [{ key: 'to', label: `To ${what}`, type: 'select', value: (from + 1) % 4, options: PROFILES.filter((p) => p.value !== from) }] })
    if (!r) return
    const names = kind === 'profile' ? [...cells(table), ...BF_SLIDER_NAMES, ...EXTRA] : BF_RATE_NAMES
    const src = Object.fromEntries(names.flatMap((n) => (val(n) === undefined ? [] : [[n, val(n)!]])))
    run(`Copying to ${what} ${Number(r.to) + 1}…`, async () => { await bfSwitch(cli, kind, Number(r.to)); const d = await bfRead(cli, READ); setData(d); setEdits(diffEdits(src, (n) => d.values[n])) })
  }
  const reset = async () => {
    if (support.resetBlocked) return
    const defaults: Record<string, number> = { ...bfValuesOf(table, BF_BASE_PIDS), ...BF_SLIDER_DEFAULTS }
    const { values, unknown } = knownDefaults([...cells(table), ...BF_SLIDER_NAMES, ...EXTRA].filter((n) => cur(n) !== undefined), defaults)
    if (!(await confirmDialog({ title: `Reset PID profile ${data.profile + 1} to defaults?`, message: `PIDs and sliders are set to the Betaflight 4.4/4.5 defaults (staged; nothing is written until you save).${unknown.length ? `\n\nNo known default, left unchanged: ${unknown.join(', ')}` : ''}`, risk: 'normal', actor: 'user', confirmLabel: 'Reset profile' }))) return
    setEdits((e) => mergeEdits(e, values, cur))
  }
  const save = async () => {
    const cmds = bfSaveCommands(dirty)
    const rates = Object.keys(dirty).some((n) => BF_RATE_NAMES.includes(n))
    const where = `PID profile ${data.profile + 1}${rates ? ` and rate profile ${data.rateProfile + 1}` : ''}`
    if (!(await confirmDialog({ title: `Save ${Object.keys(dirty).length} change(s) to ${where}?`, message: `${cmds.join('\n')}\nsave\n\nBoard will reboot: Betaflight saves and restarts. Reconnect afterwards.`, risk: 'risky', actor: 'user', confirmLabel: 'Save & reboot' }))) return
    setBusy('Writing…')
    try {
      // `save` (exitCli(true)) only if the page is still open and still in its CLI after the last `set`
      const live = holdsCli(() => alive.current, client)
      await bfSave(guardCli((c, ms) => client.cli(c, ms), live), cmds, live, () => client.exitCli(true))
      toast('ok', 'PID tuning saved', 'The board is rebooting.')
      setTimeout(() => closeMsp(), 300)
    } catch (e) {
      // a rejected `set` or a CLI timeout: never `save`; leaving the CLI restarts the board and discards what was set
      const inCli = client.cliMode
      if (inCli) await client.exitCli(false).catch(() => {})
      toast('crit', 'PID tuning not saved', `${(e as Error).message}. Nothing was saved${inCli ? '; the board restarts to discard the changes made so far' : ''}.`)
    } finally { setBusy('') }
  }
  const top = (
    <div className="card tune-profiles">
      <label className="field"><span>PID profile</span><div className="row"><Select value={data.profile} ariaLabel="PID profile" disabled={!!busy || observer} options={PROFILES} onChange={(i) => switchTo('profile', Number(i))} /><Button size="sm" icon={<Copy size={16} />} disabled={!!lock} tip={lock} onClick={() => copy('profile')}>Copy profile</Button></div></label>
      <label className="field"><span>Rate profile</span><div className="row"><Select value={data.rateProfile} ariaLabel="Rate profile" disabled={!!busy || observer} options={PROFILES} onChange={(i) => switchTo('rateprofile', Number(i))} /><Button size="sm" icon={<Copy size={16} />} disabled={!!lock} tip={lock} onClick={() => copy('rateprofile')}>Copy rate profile</Button></div></label>
      <Button size="sm" icon={<RotateCcw size={16} />} disabled={!!lock || !!support.resetBlocked} tip={lock ?? support.resetBlocked} onClick={reset}>Reset this profile</Button>
      <div className="grow" />
      <Button size="sm" variant="ghost" icon={<RefreshCw size={16} />} disabled={!!busy} onClick={async () => { if (await confirmDiscard()) read() }}>Re-read</Button>
      <span className="tiny dim" style={{ flexBasis: '100%' }}>Profile switches and copies take effect in this CLI session; Save makes them permanent (the saved profile becomes the active one). {busy}</span>
    </div>
  )
  // rate and filter fields share the page's edit model and action bar (rate fields belong to the rate profile)
  const fields = { value: val, meta: fieldMeta, changed: (n: string) => n in dirty, onChange: (n: string, x: number) => setEdits((e) => mergeEdits(e, { [n]: x }, cur)), disabled: observer || !!busy }
  return (
    <>
      <TuningShell top={top} panels={[
        { id: 'pid', label: <><Gauge size={16} />PID Settings</>, content: <>
          <Section title={<><Zap size={16} />PID settings</>} sub={`profile ${data.profile + 1} · ${table.cols.includes('dMax') ? (bfNaming(data.present) === '2025' ? 'd_ = D, d_max_ = D Max' : 'd_min_ = D, d_ = D Max') : 'd_ = D'}`}>
            <PidTable spec={table} value={val} meta={fieldMeta} changed={(n) => n in dirty} disabled={observer || !!busy} onChange={(n, x) => setEdits((e) => mergeEdits(e, { [n]: x }, cur))} />
          </Section>
          <BfSlidersPanel value={val} changed={(n) => n in dirty} onChange={onSliders} off={off} disabled={observer || !!busy} />
        </> },
        { id: 'rates', label: `Rateprofile Settings (${data.rateProfile + 1})`, content: <RatesPanel kind="betaflight" has={(n) => cur(n) !== undefined} {...fields} /> },
        { id: 'filters', label: 'Filter Settings', content: <FiltersPanel kind="betaflight" rates={bfLoopRates(cycleTime, cur('pid_process_denom'))} onPatch={(x) => setEdits((e) => mergeEdits(e, x, cur))} {...fields} /> },
      ]} />
      <ActionBar dirty={Object.keys(dirty).length} lock={lock} saving={busy === 'Writing…'} onSave={save} onRevert={() => setEdits({})} onReset={reset} resetBlocked={support.resetBlocked} note="Save writes the changes and reboots the board" />
    </>
  )
}
