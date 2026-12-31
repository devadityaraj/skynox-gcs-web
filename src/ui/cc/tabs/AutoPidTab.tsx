// Auto PID (Control Center → Analyse): the user describes the drone, Skynox AI only turns the description into a
// DroneProfile (editable form = the source of truth), the tested rules engine (src/core/autotune) calculates, the user
// confirms a before/after table, and every apply can be undone. The contract rules live in src/ui/autopid/logic.ts
// (tests/ui-autopid.test.ts); nothing typed by the user or returned by the AI becomes a parameter name or value.
import { useEffect, useMemo, useRef, useState } from 'react'
import { WandSparkles, Send, X, Battery, ListChecks, ShieldCheck, History, Copy, Undo2, AlertTriangle, CheckCircle2, Info, RefreshCw } from 'lucide-react'
import { proposeTune, type Proposal, type Refusal } from '../../../core/autotune/rules'
import { canApply, allowList, type Change, type Firmware, type ParamSnapshot, type ParamValue } from '../../../core/autotune/safety'
import type { Chemistry } from '../../../core/autotune/profile'
import { useActiveVehicle, useV } from '../../hooks/useVehicle'
import { useSettings } from '../../state/settings'
import { useApp, confirmDialog, gcs, toast } from '../../state/app'
import { bus } from '../../state/commands'
import { db, webHttp } from '../../platform/bridge'
import { useMsp, closeMsp } from '../../fpv/mspSession'
import { Button, Empty, Section, Select, Toggle, cls } from '../../components/ui'
import { ParamsStatus, paramsPending, useParamsRev } from '../paramUi'
import { bfRead, guardCli, holdsCli, type Cli } from '../../tuning/bfSession'
import { ipcMessage } from '../../settings/settingsLogic'
import {
  AFTER_APPLY, AiUnavailable, BASELINE_NS, EMPTY_FORM, HEURISTIC_LABEL, HISTORY_NS, MAX_QUESTION_ROUNDS, NO_BATTERY_NOTE, OPTIONS, SOURCE_LABEL, STEPS,
  aiTarget, baselineKey, batteryOption, batteryReading, bfWriteAndSave, hardwareId, requestTracker, checkForm, chosenChanges, currentStep, extractProfile, formFrom, groupRows, makeRecord, mergeBaseline, needsAutoTune,
  packChoices, packQuestion, profileFrom, proposalFor, readBackMismatches, reportText, restorePlan, rollbackPlan, sessionOf, staleRows, toggleRow, undoAllowed, vehicleId, writeBlocked,
  type AutoPidRecord, type ProfileForm, type VehicleId,
} from '../../autopid/logic'

const EXAMPLES = [
  'A 10 inch quad, 4S LiPo 5000 mAh, about 1.6 kg with a small gimbal, used for mapping. It wobbles a bit in wind.',
  '5 inch freestyle quad on 6S, 2207 1850 KV motors, 650 g. Some prop wash on dives.',
  'Heavy-lift hexacopter, 18 inch props, 12S Li-ion, 9 kg with a 3 kg payload. Motors come down hot.',
]
const NUM_FIELDS: { k: keyof ProfileForm; label: string; unit: string }[] = [
  { k: 'propIn', label: 'Prop size', unit: 'in' }, { k: 'cells', label: 'Battery cells', unit: 'S' }, { k: 'weightG', label: 'All-up weight', unit: 'g' },
  { k: 'capacityMah', label: 'Battery capacity', unit: 'mAh' }, { k: 'payloadG', label: 'Camera / payload', unit: 'g' }, { k: 'motorKv', label: 'Motor KV', unit: 'KV' },
]
const OLLAMA_HELP = 'Start Ollama (ollama.com), then run "ollama pull qwen2.5:3b" once; or set another model in Skynox AI settings. You can also fill in the form yourself.'
const newId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
const fmt = (v: unknown) => (typeof v === 'number' ? String(+v.toPrecision(6)) : v === undefined ? '—' : String(v))

/** The board Auto PID talks to: a MAVLink vehicle (ArduPilot / PX4) or a Betaflight board over the FPV MSP session. */
interface Board { fw: Firmware | null; id: VehicleId; armed: boolean; connected: boolean; battery: { voltage?: number; cellCount?: number } }

export default function AutoPidTab() {
  const msp = useMsp((s) => s.info)
  if (msp?.variant === 'BTFL') return <AutoPid kind="betaflight" />
  return <AutoPid kind="mavlink" />
}

function AutoPid({ kind }: { kind: 'mavlink' | 'betaflight' }) {
  const v = useActiveVehicle()
  useParamsRev()
  const observer = useSettings((s) => s.role === 'observer')
  const ai = useSettings((s) => s.ai)
  const mavArmed = useV((s) => s.armed) ?? false
  const mavConnected = useV((s) => s.connected) ?? false
  const battery = useV((s) => s.battery.map((b) => ({ id: b.id, voltage: +b.voltage.toFixed(2), cells: b.cells })), { hz: 1 })
  const mspInfo = useMsp((s) => s.info), mspLive = useMsp((s) => s.live), client = useMsp((s) => s.client)
  const bfArmed = !!mspLive && (mspLive.flags & 1) === 1

  // ---- the board ----
  // identity: a hardware id when the board has one, else limited to this connection session (vehicleId)
  const board: Board | null = kind === 'betaflight'
    ? { fw: 'betaflight', id: vehicleId({ prefix: 'bf', hw: hardwareId(mspInfo?.uid), fallback: mspInfo?.boardName || 'board', session: sessionOf(client ?? mspInfo ?? {}), label: mspInfo?.boardName || 'Betaflight board' }), armed: bfArmed, connected: !!client, battery: mspLive?.vbat ? { voltage: mspLive.vbat } : {} }
    : v ? { fw: v.isPx4 ? 'px4' : v.isArdupilot ? 'ardupilot' : null, id: vehicleId({ prefix: v.isPx4 ? 'px4' : 'ap', hw: hardwareId(v.state.version?.uid2, v.state.version?.uid), fallback: `sys${v.sysid}`, session: sessionOf(v.conn), label: `${v.name} (${v.state.vclass ?? 'vehicle'})` }), armed: mavArmed, connected: mavConnected, battery: mavArmed ? {} : batteryReading(battery ?? []) } : null
  const mavParams = (): ParamSnapshot => Object.fromEntries((v?.params.list ?? []).map((p) => [p.name, p.value]))
  const [bfValues, setBfValues] = useState<ParamSnapshot | null>(null)
  const params = (): ParamSnapshot | null => (kind === 'betaflight' ? bfValues : v ? mavParams() : null)

  // ---- steps 1/2: describe, AI extraction, the editable profile ----
  const [text, setText] = useState('')
  const [form, setForm] = useState<ProfileForm>(EMPTY_FORM)
  const [described, setDescribed] = useState(false)
  const [aiBusy, setAiBusy] = useState(false)
  const [aiMsg, setAiMsg] = useState<{ tone: 'ok' | 'warn' | 'crit'; text: string; help?: string } | null>(null)
  const [questions, setQuestions] = useState<string[]>([])
  const [answers, setAnswers] = useState('')
  const [round, setRound] = useState(0)
  const requests = useMemo(requestTracker, [])
  const check = checkForm(form)

  const askAi = async (desc: string, nextRound: number) => {
    if (!desc.trim()) return
    const target = aiTarget(ai)
    // privacy: a remote endpoint is named before anything is sent (only the description and the schema are sent)
    if (!target.local && !(await confirmDialog({ title: 'Send the description to a remote AI?', message: `Your description will be sent to ${target.url}.\n\nOnly your text and the form schema are sent: no parameters, vehicle ids, serials, locations or keys.`, risk: 'normal', actor: 'user', confirmLabel: 'Send' }))) return
    const id = requests.start()
    setAiBusy(true); setAiMsg(null); setDescribed(true)
    try {
      const r = await extractProfile(desc, ai, (url, init) => webHttp(url, init), () => !requests.live(id))
      if (!requests.live(id)) return // cancelled, or a newer Ask replaced it: never apply this reply
      setForm((f) => formFrom(r.partial, f))
      setRound(nextRound)
      if (r.kind === 'garbage') { setQuestions([]); setAiMsg({ tone: 'warn', text: `Skynox AI's reply could not be read${r.attempts > 1 ? ', also after a stricter retry' : ''}.`, help: 'Fill in the form below, or rephrase and try again.' }); return }
      const qs = r.kind === 'partial' && nextRound < MAX_QUESTION_ROUNDS ? r.questions : []
      setQuestions(qs)
      setAiMsg(r.kind === 'ok'
        ? { tone: 'ok', text: 'Skynox understood your drone. Check the form below and correct anything that is wrong.', help: r.warnings.join(' ') || undefined }
        : { tone: 'warn', text: qs.length ? 'A few things are missing: answer below, or fill in the form.' : 'Some things are still missing: please complete the form below.', help: [...r.errors, ...r.warnings].join(' ') || undefined })
    } catch (e) {
      if (!requests.live(id)) return
      setAiMsg({ tone: 'crit', text: `Skynox AI is not available: ${ipcMessage((e as Error).message)}`, help: e instanceof AiUnavailable ? OLLAMA_HELP : undefined })
    } finally { if (requests.isLatest(id)) setAiBusy(false) } // an old request never ends a newer one's busy state
  }
  const cancelAi = () => { requests.cancel(); setAiBusy(false); setAiMsg({ tone: 'warn', text: 'Cancelled.' }) }

  // ---- step 3: the pack (never typed) ----
  const [packDone, setPackDone] = useState(false)
  const [confirmedCells, setConfirmedCells] = useState<number | undefined>()
  const chem = (form.chemistry || 'lipo') as Chemistry
  const choices = board?.battery.voltage ? packChoices(board.battery.voltage, chem) : []
  // editing the cell count or the chemistry after confirming asks the pack question again
  const resetPack = () => { setPackDone(false); setConfirmedCells(undefined) }
  const pickCells = (n: number | undefined) => { setConfirmedCells(n); if (n !== undefined) setForm((f) => ({ ...f, cells: String(n) })); setPackDone(true); setProposal(null) }

  // ---- step 4: the proposal ----
  const [proposal, setProposal] = useState<Proposal | Refusal | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [proposedFor, setProposedFor] = useState('')
  const propose = async () => {
    const p = params()
    if (!board?.fw || !p) return
    const base = await db.get<ParamSnapshot>(BASELINE_NS, baselineKey(board.id, board.fw)).catch(() => undefined)
    const prof = { ...profileFrom(form), ...(confirmedCells !== undefined ? { cells: confirmedCells } : {}) }
    const r = proposeTune(prof, board.fw, p, { battery: batteryOption(board.battery, confirmedCells), baseline: base ?? undefined, takenAt: new Date().toISOString() })
    setProposal(r); setSelected(new Set(r.ok ? r.changes.map((c) => c.name) : [])); setProposedFor(board.id.key); setResult(null)
  }

  // ---- step 5: apply ----
  const [busy, setBusy] = useState('')
  const [result, setResult] = useState<{ ok: boolean; text: string; mismatches: ReturnType<typeof readBackMismatches>; notes: string[] } | null>(null)
  const [history, setHistory] = useState<AutoPidRecord[]>([])
  const loadHistory = () => db.list<AutoPidRecord>(HISTORY_NS).then((l) => setHistory(l.map((x) => x.value).sort((a, b) => b.at.localeCompare(a.at)))).catch(() => {})
  useEffect(() => { loadHistory() }, [])
  const save = async (rec: AutoPidRecord) => { await db.set(HISTORY_NS, rec.id, rec); loadHistory() }

  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false; if (client?.cliMode) client.exitCli(false).catch(() => {}) } }, [client])
  const cli: Cli | null = client ? guardCli((c, ms) => client.cli(c, ms), () => alive.current) : null
  const bfNames = useMemo(() => [...new Set([...allowList('betaflight'), 'simplified_pids_mode', 'simplified_gyro_filter', 'simplified_dterm_filter', 'simplified_pitch_d_gain', 'simplified_pitch_pi_gain'])], [])
  const readBf = async () => { if (!cli) return; setBusy('Reading the board settings over the CLI…'); try { setBfValues((await bfRead(cli, bfNames)).values) } catch (e) { toast('crit', 'Auto PID', (e as Error).message) } finally { setBusy('') } }

  // another board (or firmware) is a fresh start: nothing proposed, confirmed or read for the previous one carries over
  const boardKey = board?.id.key
  useEffect(() => { setProposal(null); setSelected(new Set()); setPackDone(false); setConfirmedCells(undefined); setBfValues(null); setResult(null) }, [boardKey, board?.fw])
  const mine = proposalFor(boardKey, proposedFor, proposal?.ok ? proposal.firmware : undefined, board?.fw)
  const undoLock = !board ? 'No vehicle' : observer ? 'Observer role: changes are locked' : board.armed ? 'Disarm the vehicle first' : !board.connected ? 'The vehicle is not connected' : undefined
  const lock = undoLock ?? (!mine ? 'This proposal was made for another vehicle: propose again' : undefined)
  const rows = proposal?.ok ? chosenChanges(proposal.changes, selected) : []
  const fwOf = (x: typeof v): Firmware | null => (x?.isPx4 ? 'px4' : x?.isArdupilot ? 'ardupilot' : null)
  /** params.setMany to exactly `veh`: writeBlocked is checked in the same tick in which bus.run takes gcs.active (with
   *  confirmed: true it awaits nothing before writing), so a write never lands on another or an armed vehicle. */
  const writeTo = (veh: NonNullable<typeof v>, values: Record<string, ParamValue>) => {
    const why = writeBlocked(gcs.active, veh)
    return why ? Promise.reject(new Error(why)) : bus.run('params.setMany', { values }, { confirmed: true })
  }
  /** After a confirmation dialog (it can stay open a long time): still disarmed and connected, and still the vehicle
   *  (or Betaflight connection) and firmware this run is for. null = go on. */
  const stillSame = (firmware: Firmware): string | null => {
    const now = kind === 'betaflight' ? { armed: !!useMsp.getState().live && (useMsp.getState().live!.flags & 1) === 1, connected: !!useMsp.getState().client } : { armed: !!gcs.active?.state.armed, connected: !!gcs.active?.state.connected }
    const again = canApply(now)
    if (!again.ok) return again.reason
    // gcs.active / the MSP client are live; v / client are what this proposal or record was made with
    if (kind === 'mavlink' && (gcs.active !== v || fwOf(v) !== firmware)) return 'The active vehicle or its firmware changed.'
    if (kind === 'betaflight' && useMsp.getState().client !== client) return 'The Betaflight connection changed.'
    return null
  }

  const apply = async () => {
    if (!proposal?.ok || !board?.fw || !rows.length) return
    if (!proposalFor(board.id.key, proposedFor, proposal.firmware, board.fw)) { toast('warn', 'Auto PID not applied', 'This proposal was made for another vehicle or firmware. Propose again.'); return }
    const gate = canApply({ armed: board.armed, connected: board.connected })
    if (!gate.ok) { toast('warn', 'Auto PID', gate.reason); return }
    const fw = board.fw, bf = fw === 'betaflight'
    const lines = rows.map((c) => `${c.name}: ${fmt(c.before)} → ${fmt(c.after)}`).join('\n')
    if (!(await confirmDialog({ title: `Apply ${rows.length} Auto PID change(s)?`, message: `${lines}\n\nGroups are written whole or not at all. Your current values are saved first, so you can undo.${bf ? '\n\nBoard will reboot: Betaflight saves and restarts.' : ''}`, risk: 'risky', actor: 'user', confirmLabel: bf ? 'Write, save & reboot' : 'Write' }))) return
    // re-check after the dialog: still disarmed, same board and firmware (and below: the board still holds every `before`)
    const changed = stillSame(proposal.firmware)
    if (changed) { toast('warn', 'Auto PID not applied', `${changed} Propose again.`); return }
    setBusy('Writing…')
    let rec: AutoPidRecord | null = null
    try {
      const current = kind === 'betaflight' ? (await bfRead(cli!, rows.map((c) => c.name))).values : mavParams()
      const stale = staleRows(rows, current, fw)
      if (stale.length) { toast('warn', 'Auto PID not applied', `These values changed on the board since the proposal: ${stale.join(', ')}. Propose again.`); return }
      // the undo snapshot is stored with its proposal and the vehicle identity BEFORE anything is written
      rec = makeRecord({ id: newId(), at: new Date().toISOString(), vehicle: board.id, description: text, profile: profileFrom(form), proposal, written: rows })
      await save(rec)
      // the cumulative-cap baseline: this run's before values for names not seen before, written BEFORE the board
      const bk = baselineKey(board.id, fw)
      await db.set(BASELINE_NS, bk, mergeBaseline(await db.get<ParamSnapshot>(BASELINE_NS, bk).catch(() => undefined), proposal.snapshot.values))
      const values = Object.fromEntries(rows.map((c) => [c.name, c.after]))
      let mismatches: ReturnType<typeof readBackMismatches> = [], failed = ''
      const notes: string[] = []
      if (kind === 'mavlink') {
        try { await writeTo(v!, values) } catch (e) { failed = (e as Error).message }
        const read: Record<string, number | undefined> = {}
        for (const c of rows) read[c.name] = await v!.params.refresh(c.name).catch(() => undefined)
        mismatches = readBackMismatches(rows, read, fw)
        // a failed write or a read-back mismatch inside a group = a partly written group: put its written rows back
        const back = rollbackPlan(rows, read, fw)
        if (Object.keys(back).length) {
          await writeTo(v!, back).then(() => notes.push(`Rolled back the partly written group(s) to their previous values: ${Object.keys(back).join(', ')}.`), (e) => notes.push(`Rolling back ${Object.keys(back).join(', ')} failed: ${(e as Error).message}`))
          if (!failed) failed = 'A group was only partly written, so it was rolled back.'
        }
      } else {
        const live = holdsCli(() => alive.current, client!)
        const r = await bfWriteAndSave(guardCli((c, ms) => client!.cli(c, ms), live), (s) => client!.exitCli(s), values, live)
        mismatches = r.mismatches; failed = r.error ?? ''
        if (r.saved) setTimeout(() => closeMsp(), 300)
      }
      const ok = !failed && !mismatches.length
      // 'applied' whenever something reached the board (so undo is offered); Betaflight saves all or nothing
      const wrote = kind === 'betaflight' ? ok : mismatches.length < rows.length
      await save({ ...rec, status: wrote ? 'applied' : 'failed', mismatches, result: failed || (mismatches.length ? `${mismatches.length} value(s) read back differently` : 'all values read back') })
      setResult({ ok, text: failed || (mismatches.length ? 'Written, but some values read back differently:' : `${rows.length} value(s) written and read back.`), mismatches, notes })
      toast(ok ? 'ok' : 'warn', ok ? 'Auto PID applied' : 'Auto PID', ok ? AFTER_APPLY : failed || 'Some values read back differently.')
    } catch (e) {
      // a CLI read, the history or the baseline store failed: never leave the run 'pending'
      const msg = (e as Error).message
      toast('crit', 'Auto PID not applied', msg)
      if (rec) await save({ ...rec, status: 'failed', result: `error: ${msg}` }).catch(() => {})
      setResult({ ok: false, text: `${msg}${rec ? ' The run is marked failed; Undo restores anything that was written.' : ''}`, mismatches: [], notes: [] })
    } finally { setBusy('') }
  }

  // ---- step 6: undo ----
  const undo = async (rec: AutoPidRecord) => {
    if (!board?.fw) return
    const fw = board.fw, id = board.id
    try {
      const allowed = undoAllowed(rec, id, fw)
      if (!allowed.ok) { toast('warn', 'Undo', allowed.reason); return }
      const gate = canApply({ armed: board.armed, connected: board.connected })
      if (!gate.ok) { toast('warn', 'Undo', gate.reason); return }
      const current = kind === 'betaflight' ? (cli ? (await bfRead(cli, Object.keys(JSON.parse(rec.snapshotJson).values))).values : null) : mavParams()
      if (!current) { toast('warn', 'Undo', 'Read the board settings first.'); return }
      const plan = restorePlan(rec, current)
      if (!Object.keys(plan.values).length) { toast('info', 'Undo', 'The board already holds the values from before this Auto PID run.'); await save({ ...rec, status: 'undone' }); return }
      const list = Object.entries(plan.values).map(([k, x]) => `${k}: ${fmt(current[k])} → ${fmt(x)}`).join('\n')
      const reboot = kind === 'betaflight' ? '\n\nBoard will reboot: Betaflight saves and restarts.' : ''
      const pendingNote = allowed.note ? `${allowed.note}\n\n` : ''
      const ok = await confirmDialog(plan.risky.length
        ? { title: 'Restore values outside the Auto PID range?', message: `${pendingNote}${list}\n\nCheck these before restoring:\n${plan.risky.map((r) => `• ${r.why}`).join('\n')}${reboot}`, risk: 'critical', actor: 'user', typed: 'restore', confirmLabel: 'Restore anyway' }
        : { title: `Undo this Auto PID run (${Object.keys(plan.values).length} value(s))?`, message: `${pendingNote}${list}${reboot}`, risk: 'risky', actor: 'user', confirmLabel: 'Restore' })
      if (!ok) return
      // re-check after the dialog (the typed one can stay open): disarmed, same vehicle / connection / firmware, still undoable
      const changed = stillSame(rec.firmware)
      if (changed) { toast('warn', 'Undo not done', changed); return }
      const fresh = (await db.get<AutoPidRecord>(HISTORY_NS, rec.id).catch(() => undefined)) ?? rec
      const still = undoAllowed(fresh, id, fw)
      if (!still.ok) { toast('warn', 'Undo not done', still.reason); return }
      await restore(fresh, plan.values, current, fw)
    } catch (e) { toast('crit', 'Undo failed', (e as Error).message) }
  }
  const restore = async (rec: AutoPidRecord, values: Record<string, ParamValue>, current: ParamSnapshot, fw: Firmware) => {
    const plan = { values }
    setBusy('Restoring…')
    try {
      let mismatches: ReturnType<typeof readBackMismatches> = [], failed = ''
      const want = Object.entries(plan.values).flatMap(([name, x]) => (typeof x === 'number' ? [{ name, before: current[name], after: x, reason: '', risk: 'low' as const, source: 'derived' as const }] : []))
      if (kind === 'mavlink') {
        try { await writeTo(v!, plan.values) } catch (e) { failed = (e as Error).message }
        const read: Record<string, number | undefined> = {}
        for (const c of want) read[c.name] = await v!.params.refresh(c.name).catch(() => undefined)
        mismatches = readBackMismatches(want, read, fw)
      } else {
        const live = holdsCli(() => alive.current, client!)
        const r = await bfWriteAndSave(guardCli((c, ms) => client!.cli(c, ms), live), (s) => client!.exitCli(s), plan.values, live)
        mismatches = r.mismatches; failed = r.error ?? ''
        if (r.saved) setTimeout(() => closeMsp(), 300)
      }
      const done = !failed && !mismatches.length
      await save({ ...rec, status: done ? 'undone' : rec.status, result: done ? 'undone, all values read back' : `undo: ${failed || `${mismatches.length} value(s) read back differently`}`, ...(mismatches.length ? { mismatches } : {}) })
      setUndoResult({ id: rec.id, ok: done, text: done ? `${Object.keys(plan.values).length} value(s) restored and read back.` : failed || 'Some values read back differently after the undo:', mismatches })
      toast(done ? 'ok' : 'warn', done ? 'Auto PID undone' : 'Undo incomplete', done ? `${Object.keys(plan.values).length} value(s) restored.` : failed || 'Some values read back differently.')
    } catch (e) { toast('crit', 'Undo failed', (e as Error).message) } finally { setBusy('') }
  }
  const [undoResult, setUndoResult] = useState<{ id: string; ok: boolean; text: string; mismatches: ReturnType<typeof readBackMismatches> } | null>(null)

  // ---- states ----
  if (kind === 'mavlink' && !v) return <Empty icon={<WandSparkles size={28} />} title="No vehicle connected" action={<Button variant="primary" onClick={() => useApp.getState().open('connect')}>Connect</Button>}><div className="small">Connect a flight controller (ArduPilot or PX4), or a Betaflight board in the FPV panel, to use Auto PID.</div></Empty>
  const pending = kind === 'mavlink' && v && paramsPending(v.params.state)
  const step = currentStep({ described, profileOk: check.ok, batteryDone: packDone, proposed: !!proposal?.ok, applied: !!result })
  const stepIdx = STEPS.findIndex((s) => s.id === step)

  return (
    <div className="col autopid" style={{ gap: 'var(--space-4)' }}>
      <ol className="rc-steps ap-steps" aria-label="Auto PID steps">
        {STEPS.map((s, i) => <li key={s.id} className={cls('rc-step', i < stepIdx && 'done', i === stepIdx && 'on')} aria-current={i === stepIdx ? 'step' : undefined}><span className="n">{i < stepIdx ? <CheckCircle2 size={14} /> : i + 1}</span>{s.label}</li>)}
      </ol>
      {board && !board.fw && <div className="card error-state" role="alert"><AlertTriangle size={18} className="crit" /><div>Auto PID supports ArduPilot, PX4 and Betaflight. This vehicle reports another autopilot.</div></div>}
      {board?.armed && <div className="card error-state" role="alert"><AlertTriangle size={18} className="crit" /><div className="col" style={{ gap: 4 }}><b>The vehicle is armed</b><span className="small">Auto PID reads the battery and changes settings only while disarmed. Land and disarm first.</span></div></div>}
      {observer && <div className="card row small"><Info size={16} className="accent" />Observer role: you can describe the drone and review a proposal, but not apply it.</div>}

      <Section title={<><WandSparkles size={16} />1 · Describe your drone</>} sub="Skynox AI only reads the description; the tested rules calculate every value">
        <textarea className="input ap-text" rows={4} value={text} placeholder="Tell me about your drone: size, weight, motors, props, battery, what you use it for, any problems like oscillations or hot motors" aria-label="Describe your drone" onChange={(e) => setText(e.target.value)} />
        <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
          <span className="tiny dim">Examples:</span>
          {EXAMPLES.map((x, i) => <Button key={i} size="xs" variant="ghost" onClick={() => setText(x)}>{x.split(',')[0]}</Button>)}
          <div className="grow" />
          {aiBusy ? <Button size="sm" icon={<X size={14} />} onClick={cancelAi}>Cancel</Button>
            : <Button size="sm" variant="primary" icon={<Send size={14} />} disabled={!text.trim()} onClick={() => askAi(text, 0)}>Ask Skynox AI</Button>}
          <Button size="sm" onClick={() => { setDescribed(true); setAiMsg(null) }}>Fill in manually</Button>
        </div>
        <div className="tiny dim" style={{ marginTop: 6 }}>{aiTarget(ai).local ? `Runs on this PC (${ai.provider} · ${ai.model}).` : `Remote AI: ${aiTarget(ai).url}. You are asked before anything is sent.`}</div>
        {aiBusy && <div className="row small" style={{ marginTop: 8 }} aria-busy="true"><span className="ap-spin" />Skynox AI is reading your description…</div>}
        {aiMsg && <div className={cls('card small ap-msg', aiMsg.tone)} role={aiMsg.tone === 'crit' ? 'alert' : 'status'} style={{ marginTop: 8 }}><b>{aiMsg.text}</b>{aiMsg.help && <div className="dim">{aiMsg.help}</div>}</div>}
        {questions.length > 0 && !aiBusy && (
          <div className="col" style={{ gap: 6, marginTop: 8 }}>
            <b className="small">Skynox asks ({round + 1} of {MAX_QUESTION_ROUNDS}):</b>
            <ul className="small" style={{ margin: 0 }}>{questions.map((q) => <li key={q}>{q}</li>)}</ul>
            <div className="row"><input className="input" value={answers} aria-label="Your answers" placeholder="Your answers" onChange={(e) => setAnswers(e.target.value)} />
              <Button size="sm" variant="primary" disabled={!answers.trim()} onClick={() => { const t = `${text}\n${answers}`; setText(t); setAnswers(''); askAi(t, round + 1) }}>Answer</Button></div>
          </div>
        )}
      </Section>

      {described && (
        <Section title={<><ListChecks size={16} />2 · Check what Skynox understood</>} sub="this form, not the AI text, is what the calculation uses">
          <div className="ap-form">
            {(['vehicle', 'frame', 'purpose', 'chemistry'] as const).map((k) => (
              <label key={k} className="field"><span>{{ vehicle: 'Vehicle', frame: 'Frame', purpose: 'Used for', chemistry: 'Battery type' }[k]}</span>
                <Select value={form[k]} ariaLabel={k} onChange={(x) => { setForm({ ...form, [k]: String(x) }); setProposal(null); if (k === 'chemistry') resetPack() }} options={[{ value: '', label: '—' }, ...(OPTIONS[k] as readonly string[]).map((o) => ({ value: o, label: o }))]} /></label>
            ))}
            {NUM_FIELDS.map((f) => (
              <label key={f.k} className="field"><span>{f.label} <span className="dim">({f.unit})</span></span>
                <input className="input sm" inputMode="decimal" aria-label={`${f.label} in ${f.unit}`} value={form[f.k] as string} onChange={(e) => { setForm({ ...form, [f.k]: e.target.value }); setProposal(null); if (f.k === 'cells') resetPack() }} /></label>
            ))}
            <label className="field"><span>Motor size</span><input className="input sm" aria-label="Motor size" placeholder="e.g. 2207" value={form.motorSize} onChange={(e) => setForm({ ...form, motorSize: e.target.value })} /></label>
            <label className="field"><span>Flying style notes</span><input className="input sm" aria-label="Flying style notes" value={form.styleNotes} onChange={(e) => setForm({ ...form, styleNotes: e.target.value })} /></label>
          </div>
          <div className="row wrap" style={{ gap: 12, marginTop: 8 }}>
            <span className="small dim">Problems:</span>
            {OPTIONS.issues.map((i) => <label key={i} className="row small" style={{ gap: 4 }}><input type="checkbox" checked={form.issues.includes(i)} onChange={(e) => { setForm({ ...form, issues: e.target.checked ? [...form.issues, i] : form.issues.filter((x) => x !== i) }); setProposal(null) }} />{i}</label>)}
            <Toggle on={form.bigLowPitchProps} onChange={(x) => setForm({ ...form, bigLowPitchProps: x })} label="Props bigger / lower pitch than usual" />
          </div>
          {check.errors.length > 0 && <ul className="small crit ap-list" role="alert">{check.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
          {check.warnings.length > 0 && <ul className="small warn ap-list">{check.warnings.map((e) => <li key={e}>{e}</li>)}</ul>}
          {check.ok && <div className="small ok" style={{ marginTop: 6 }}><CheckCircle2 size={14} /> The description is complete.</div>}
        </Section>
      )}

      {described && check.ok && (
        <Section title={<><Battery size={16} />3 · Confirm your battery</>} sub="read from the live pack while disarmed; never typed">
          <div className="row wrap" style={{ gap: 8 }}>
            <span className="small">Battery type</span>
            <Select value={form.chemistry || 'lipo'} ariaLabel="Battery type" onChange={(x) => { setForm({ ...form, chemistry: String(x) }); setPackDone(false); setProposal(null) }} options={OPTIONS.chemistry.map((o) => ({ value: o, label: { lipo: 'LiPo', lihv: 'LiHV', liion: 'Li-ion' }[o] }))} />
          </div>
          {board?.battery.voltage ? (
            <div className="col" style={{ gap: 6, marginTop: 8 }}>
              <b>{packQuestion(board.battery.voltage)}{board.battery.cellCount ? ` (the autopilot reports ${board.battery.cellCount} cells)` : ''}</b>
              <div className="row wrap" style={{ gap: 6 }} role="group" aria-label="Cell count">
                {choices.map((c) => <Button key={c.cells} size="sm" active={packDone && confirmedCells === c.cells} aria-pressed={packDone && confirmedCells === c.cells} onClick={() => pickCells(c.cells)}>{c.label}</Button>)}
                <Button size="sm" variant="ghost" active={packDone && confirmedCells === undefined} onClick={() => pickCells(undefined)}>{choices.length ? 'None of these' : 'Continue'}</Button>
              </div>
              {!choices.length && <div className="small warn">{board.battery.voltage.toFixed(1)} V does not match any {chem} cell count: battery levels will not be changed.</div>}
              {packDone && confirmedCells === undefined && <div className="small dim">Battery levels will not be changed.</div>}
            </div>
          ) : (
            <div className="col" style={{ gap: 6, marginTop: 8 }}>
              <div className="small warn">{board?.armed ? 'The battery is read only while disarmed.' : NO_BATTERY_NOTE}</div>
              <div><Button size="sm" active={packDone} onClick={() => pickCells(undefined)}>Continue without battery levels</Button></div>
            </div>
          )}
        </Section>
      )}

      {described && check.ok && packDone && (
        <Section title={<><ShieldCheck size={16} />4 · Review the changes</>} sub={board?.fw ? `${board.fw} · ${board.id.label}` : undefined}
          right={<Button size="sm" variant="primary" icon={<RefreshCw size={14} />} disabled={!board?.fw || !!busy || (kind === 'betaflight' && !bfValues)} onClick={propose}>{proposal ? 'Propose again' : 'Propose changes'}</Button>}>
          {pending && <ParamsStatus />}
          {kind === 'betaflight' && !bfValues && (client ? <Button size="sm" onClick={readBf} disabled={!!busy}>Read the board settings (CLI)</Button> : <div className="small warn">Connect the Betaflight board in the FPV panel first; Auto PID reads and writes its settings over the CLI.</div>)}
          {busy && <div className="small dim" aria-busy="true">{busy}</div>}
          {proposal && !proposal.ok && <div className="card error-state" role="alert"><AlertTriangle size={18} className="crit" /><div className="col" style={{ gap: 4 }}><b>Auto PID can't propose a tune</b>{proposal.reasons.map((r) => <span key={r} className="small">{r}</span>)}</div></div>}
          {proposal?.ok && mine && <ProposalTable p={proposal} selected={selected} onToggle={(n) => setSelected(toggleRow(selected, proposal.changes, n))} />}
        </Section>
      )}

      {proposal?.ok && mine && proposal.changes.length > 0 && (
        <Section title={<><CheckCircle2 size={16} />5 · Apply</>} sub="disarmed only; your current values are saved first">
          <div className="row wrap" style={{ gap: 8 }}>
            <Button variant="primary" disabled={!!lock || !rows.length || !!busy} tip={lock} onClick={apply}>{busy === 'Writing…' ? 'Writing…' : `Apply ${rows.length} change(s)`}</Button>
            <span className="small dim">{rows.length} of {proposal.changes.length} selected · groups are written whole or not at all</span>
          </div>
          {result && (
            <div className={cls('card col ap-result', result.ok ? 'ok' : 'warn')} role="status" style={{ gap: 6, marginTop: 8 }}>
              <b>{result.text}</b>
              {result.mismatches.length > 0 && <table className="tbl"><thead><tr><th>Parameter</th><th className="num">Wrote</th><th className="num">Board has</th></tr></thead><tbody>{result.mismatches.map((m) => <tr key={m.name}><td className="mono">{m.name}</td><td className="num">{fmt(m.want)}</td><td className="num warn">{fmt(m.got)}</td></tr>)}</tbody></table>}
              {result.notes.map((n) => <span key={n} className="small">{n}</span>)}
              <span className="small">{AFTER_APPLY}</span>
              {needsAutoTune(proposal.notes) && <div className="row small"><Info size={14} className="accent" />Some values reached the Auto PID limit: further changes need AutoTune. <Button size="xs" onClick={() => useApp.getState().openCC('tuning')}>Open AutoTune</Button></div>}
            </div>
          )}
        </Section>
      )}

      <Section title={<><History size={16} />6 · Undo and history</>} sub="stored on this PC">
        {!history.length ? <div className="small dim">No Auto PID runs yet.</div> : (
          <div className="col" style={{ gap: 6 }}>
            {history.slice(0, 30).map((r) => {
              const u = undoAllowed(r, board?.id ?? null, board?.fw ?? null)
              return (
                <div key={r.id} className="ap-hist row wrap">
                  <span className={cls('badge', r.status === 'applied' ? 'ok' : r.status === 'undone' ? '' : r.status === 'failed' ? 'crit' : 'warn')}>{r.status === 'pending' ? 'may be partly written' : r.status}</span>
                  <span className="small mono">{new Date(r.at).toLocaleString()}</span>
                  <span className="small">{r.vehicle.label} · {r.firmware} · {r.written.length} change(s)</span>
                  <span className="small dim grow ellipsis" title={r.description}>{r.description}</span>
                  <Button size="xs" icon={<Copy size={12} />} onClick={() => navigator.clipboard.writeText(reportText(r)).then(() => toast('ok', 'Report copied'))}>Copy report</Button>
                  <Button size="xs" icon={<Undo2 size={12} />} disabled={!u.ok || !!undoLock || !!busy} tip={u.ok ? undoLock ?? 'Restore the values from before this run' : u.reason} onClick={() => undo(r)}>Undo</Button>
                  {undoResult?.id === r.id && (
                    <div className={cls('card col ap-result', undoResult.ok ? 'ok' : 'warn')} role="status" style={{ gap: 6, flexBasis: '100%' }}>
                      <b>{undoResult.text}</b>
                      {undoResult.mismatches.length > 0 && <table className="tbl"><thead><tr><th>Parameter</th><th className="num">Restored</th><th className="num">Board has</th></tr></thead><tbody>{undoResult.mismatches.map((m) => <tr key={m.name}><td className="mono">{m.name}</td><td className="num">{fmt(m.want)}</td><td className="num warn">{fmt(m.got)}</td></tr>)}</tbody></table>}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </Section>
    </div>
  )
}

/** The before/after table, grouped; a group's rows toggle together. */
function ProposalTable({ p, selected, onToggle }: { p: Proposal; selected: ReadonlySet<string>; onToggle: (name: string) => void }) {
  if (!p.changes.length) return <div className="small dim">Nothing to change: the board already matches what Auto PID would set.{p.notes.length ? ' See the notes below.' : ''}<Notes p={p} /></div>
  return (
    <>
      <div className="cc-table-scroll"><table className="tbl ap-table">
        <thead><tr><th aria-label="Apply" /><th>Parameter</th><th className="num">Before</th><th className="num">After</th><th>Why</th><th>Source</th><th>Risk</th></tr></thead>
        {groupRows(p.changes).map((g, i, all) => (
          <tbody key={g.key} className={cls(g.group && 'ap-group')}>
            {g.group && <tr className="ap-group-head"><td colSpan={7}><b>{g.group}</b> <span className="tiny dim">· {g.rows.length > 1 ? `${g.rows.length} values applied together, or none` : 'applied as one group'}</span></td></tr>}
            {/* a run of ungrouped rows gets its own header, so it never reads as part of the group above */}
            {!g.group && (i === 0 || all[i - 1].group) && <tr className="ap-group-head ind"><td colSpan={7}><b>Independent</b> <span className="tiny dim">· each change applies on its own</span></td></tr>}
            {g.rows.map((c: Change) => (
              <tr key={c.name} className={cls(!selected.has(c.name) && 'off')}>
                <td><input type="checkbox" checked={selected.has(c.name)} aria-label={`Apply ${c.name}${c.group ? ` (group ${c.group})` : ''}`} onChange={() => onToggle(c.name)} /></td>
                <td className="mono small">{c.name}</td>
                <td className="num">{fmt(c.before)}</td>
                <td className="num bold">{fmt(c.after)}</td>
                <td className="small">{c.reason}{c.ref && <div className="tiny dim">Ref: {c.ref}</div>}</td>
                <td><span className={cls('badge', c.source === 'documented' ? 'ok' : c.source === 'heuristic' ? 'warn' : 'info')} data-tip={c.source === 'heuristic' ? HEURISTIC_LABEL : undefined}>{SOURCE_LABEL[c.source]}</span>{c.source === 'heuristic' && <div className="tiny dim">{HEURISTIC_LABEL}</div>}</td>
                <td><span className={cls('badge', c.risk === 'high' ? 'crit' : c.risk === 'medium' ? 'warn' : '')}>{c.risk}</span>{c.capped && <div className="tiny warn">capped</div>}</td>
              </tr>
            ))}
          </tbody>
        ))}
      </table></div>
      {p.derived?.pids && <div className="small" style={{ marginTop: 8 }}><b>PIDs the sliders give</b>: {(['roll', 'pitch', 'yaw'] as const).map((a) => `${a} P${p.derived!.pids![a].p} I${p.derived!.pids![a].i} D${p.derived!.pids![a].d} F${p.derived!.pids![a].f}`).join(' · ')}</div>}
      {p.derived?.filters && <div className="small"><b>Filter cutoffs the sliders give</b>: {Object.entries(p.derived.filters).map(([k, x]) => `${k} ${x} Hz`).join(' · ')}</div>}
      <Notes p={p} />
    </>
  )
}

function Notes({ p }: { p: Proposal }) {
  return (
    <div className="grid2" style={{ marginTop: 8 }}>
      {p.notes.length > 0 && <div className="col" style={{ gap: 4 }}><b className="small">Notes</b><ul className="small ap-list">{p.notes.map((n) => <li key={n}>{n}</li>)}</ul></div>}
      {p.advice.length > 0 && <div className="col" style={{ gap: 4 }}><b className="small">Advice (not changed automatically)</b><ul className="small ap-list">{p.advice.map((n) => <li key={n}>{n}</li>)}</ul></div>}
    </div>
  )
}
