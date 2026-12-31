// Stick channel mapping (RCMAP_* / RC_MAP_*), per-channel reversal (RCx_REVERSED / RCx_REV) and deadband (RCx_DZ),
// staged and written together like ParamSection (Discard / Write N, diff confirmed by params.setMany).
import { useState } from 'react'
import { Save, RotateCcw, ArrowLeftRight } from 'lucide-react'
import { bus } from '../../state/commands'
import { confirmDialog, gcs, toast } from '../../state/app'
import { Button, NumberInput, Section, Select, Toggle, cls } from '../../components/ui'
import { axisVar } from '../../theme/themes'
import { AXES, AXIS_LABEL, mapParam, maxChannels, revParam, revValue } from './rcLogic'
import { useRcConfig } from './useRc'
import { useActiveVehicle, useV } from '../../hooks/useVehicle'
import { ParamsStatus, paramsPending } from '../paramUi'

export function MappingCard() {
  const { px4, get, has, map } = useRcConfig()
  const v = useActiveVehicle()
  const pending = paramsPending(v?.params.state) // useRcConfig re-renders on parameter changes
  const armed = useV((s) => s.armed) ?? false
  const [edits, setEdits] = useState<Record<string, number>>({})
  const [busy, setBusy] = useState(false)
  const val = (n: string) => edits[n] ?? get(n)
  const set = (n: string, x: number) => setEdits((e) => { const o = { ...e }; if (get(n) === x) delete o[n]; else o[n] = x; return o })
  const dirty = Object.keys(edits).length
  const write = async () => {
    const values = edits
    if (!(await confirmDialog({ title: `Write ${dirty} RC mapping parameter(s)?`, message: Object.entries(values).map(([k, x]) => `${k}: ${get(k) ?? '?'} → ${x}`).join('\n'), risk: 'risky', actor: 'user', confirmLabel: 'Write' }))) return
    // the active vehicle may have changed or armed while the dialog was open
    if (!v || gcs.active !== v) { toast('warn', 'RC mapping not written', 'The active vehicle changed while the dialog was open.'); return }
    if (v.state.armed) { toast('warn', 'RC mapping not written', 'The vehicle armed: disarm first.'); return }
    setBusy(true)
    try { await bus.run('params.setMany', { values }, { confirmed: true }); setEdits({}); toast('ok', `RC mapping: ${dirty} parameter(s) written`) }
    catch (e) { if (!/cancelled/i.test((e as Error).message)) toast('crit', 'RC mapping', (e as Error).message) }
    finally { setBusy(false) }
  }
  const chans = Array.from({ length: maxChannels(px4) }, (_, i) => i + 1).filter((ch) => has(`RC${ch}_MIN`))
  // function of each channel with the staged mapping applied
  const fn: Record<number, string> = {}
  for (const a of AXES) { const c = val(mapParam(a, px4)) ?? map[a]; if (c) fn[c] = AXIS_LABEL[a] }
  // PX4 RC_MAP_* = 0 means unassigned and may point at CH1–CH18; the raw value is shown as it is
  const chOptions = [...(px4 ? [{ value: 0, label: 'Unassigned' }] : []), ...Array.from({ length: maxChannels(px4) }, (_, i) => ({ value: i + 1, label: `CH${i + 1}` }))]
  return (
    <Section title={<><ArrowLeftRight size={16} />Channel mapping, reversal & deadband</>} sub={px4 ? 'RC_MAP_*, RCx_REV, RCx_DZ' : 'RCMAP_*, RCx_REVERSED, RCx_DZ'}
      right={dirty > 0 && <><Button size="sm" variant="ghost" icon={<RotateCcw size={16} />} onClick={() => setEdits({})}>Discard</Button><Button size="sm" variant="primary" busy={busy} disabled={armed} tip={armed ? 'Disarm first' : undefined} icon={<Save size={16} />} onClick={write}>Write {dirty}</Button></>}>
      <div className="grid4" style={{ marginBottom: 'var(--space-4)' }}>
        {AXES.map((a) => { const p = mapParam(a, px4); return has(p) ? (
          <label key={a} className="field" data-param={p}><span className={cls(edits[p] !== undefined && 'warn')}>{AXIS_LABEL[a]} channel</span>
            <Select value={val(p) ?? map[a]} ariaLabel={`${AXIS_LABEL[a]} channel (${p})`} onChange={(x) => set(p, Number(x))} options={chOptions} /></label>
        ) : null })}
      </div>
      {!chans.length ? (pending ? <ParamsStatus /> : <div className="dim small">This firmware does not expose RC channel parameters.</div>) : (
        <div className="cc-table-scroll"><table className="tbl">
          <thead><tr><th>Channel</th><th>Function</th><th>Reversed</th><th className="num">Deadband</th></tr></thead>
          <tbody>{chans.map((ch) => {
            const rp = revParam(ch, px4), dz = `RC${ch}_DZ`, rv = val(rp)
            const edited = edits[rp] !== undefined || edits[dz] !== undefined
            return (
              <tr key={ch} className={cls(edited && 'mod')}>
                <td className="mono">CH{ch}</td>
                <td>{fn[ch] ? <span className="row" style={{ gap: 6 }}><span className="dot" style={{ color: axisVar(fn[ch]) ?? 'var(--text-dim)' }} />{fn[ch]}</span> : <span className="dim">—</span>}</td>
                <td data-param={rp}>{rv === undefined ? <span className="dim">—</span> : <Toggle on={px4 ? rv === -1 : rv === 1} onChange={(on) => set(rp, revValue(on, px4))} ariaLabel={`Reverse channel ${ch}`} />}</td>
                <td className="num" data-param={dz} style={{ width: 150 }}>{has(dz) ? <NumberInput value={val(dz)!} unit="µs" min={0} max={px4 ? 100 : 200} ariaLabel={`Deadband channel ${ch}`} onCommit={(x) => set(dz, x)} /> : <span className="dim">—</span>}</td>
              </tr>
            )
          })}</tbody>
        </table></div>
      )}
    </Section>
  )
}
