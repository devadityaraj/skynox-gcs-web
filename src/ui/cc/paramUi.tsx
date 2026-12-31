// Metadata-driven parameter editors shared by every Control Center tab.
import { useEffect, useMemo, useState } from 'react'
import { Info, Save, RotateCcw, Sparkles, HelpCircle } from 'lucide-react'
import { useV, useActiveVehicle } from '../hooks/useVehicle'
import { loadMeta, validate, type ParamMeta } from '../services/paramMeta'
import { bus } from '../state/commands'
import { toast, useApp } from '../state/app'
import { Button, Empty, NumberInput, Progress, cls } from '../components/ui'
import { resolveAlias } from '../../core/data/paramAliases'

export function useMeta(): Map<string, ParamMeta> {
  const v = useActiveVehicle()
  const vclass = useV((s) => s.vclass) ?? 'copter'
  const [meta, setMeta] = useState<Map<string, ParamMeta>>(new Map())
  useEffect(() => { loadMeta(vclass).then(setMeta) }, [vclass, v])
  return meta
}

/** Parameter states in which a missing parameter does not prove the firmware lacks it (still downloading, failed,
 *  never downloaded, or some never arrived), as opposed to "this firmware has none of these". */
export const paramsPending = (state: string | undefined) => state === 'loading' || state === 'error' || state === 'idle' || state === 'partial'

/** Why the active vehicle's parameters are not available, with the next action: downloading (with %), failed
 *  (Retry) or never downloaded (Download). Renders nothing once they are in. One pattern for every tab. */
export function ParamsStatus() {
  const s = useV((_s, v) => `${v.params.state}:${Math.round(v.params.progress * 100)}`, { hz: 4 })
  if (!s) return null
  const [st, p] = s.split(':'), pct = Number(p)
  const fetch = () => bus.run('params.refresh').catch((e: Error) => { if (!/cancelled/i.test(e.message)) toast('crit', 'Parameters', e.message) })
  if (st === 'loading') return <div className="col" style={{ gap: 6 }} aria-busy="true"><span className="dim small">Parameters are downloading{pct > 0 ? ` (${pct} %)` : '…'}</span><Progress value={pct} indet={!pct} /></div>
  if (st === 'error') return <div className="row wrap small" role="alert" style={{ gap: 'var(--space-2)' }}><span className="crit">Failed to read parameters: the vehicle did not answer the request.</span><Button size="sm" onClick={fetch}>Retry</Button></div>
  if (st === 'partial') return <div className="row wrap small" role="alert" style={{ gap: 'var(--space-2)' }}><span className="warn">Some parameters did not arrive ({pct} % received), so these may be among the missing ones.</span><Button size="sm" onClick={fetch}>Retry</Button></div>
  if (st === 'idle') return <div className="row wrap small" style={{ gap: 'var(--space-2)' }}><span className="dim">Parameters have not been downloaded yet.</span><Button size="sm" onClick={fetch}>Download parameters</Button></div>
  return null
}

/** Re-render when parameters change (count/revision). */
export function useParamsRev() {
  return useV((_s, v) => `${v.params.state}:${v.params.count}:${v.params.list.length}`, { hz: 4 })
}

export function useParam(name: string | undefined): number | undefined {
  return useV((_s, v) => (name ? v.params.get(name) : undefined), { hz: 4 })
}

/** Resolve the first existing name among candidates / alias keys. */
export function usePick(...keys: string[]): string | undefined {
  return useV((_s, v) => {
    for (const k of keys) { const a = resolveAlias(k, (n) => v.params.has(n)); if (a) return a.name }
    return undefined
  }, { hz: 2 })
}

export async function writeParam(name: string, value: number, quiet = false) {
  try {
    const r = await bus.run('params.set', { name, value }, { confirmed: true })
    if (!quiet) toast('ok', `${name} = ${r.value}`, undefined, 1800)
    return true
  } catch (e) { toast('crit', `Failed to write ${name}`, (e as Error).message); return false }
}

export function ParamEditor({ name, meta, value, onChange, compact }: { name: string; meta?: ParamMeta; value: number | undefined; onChange: (v: number) => void; compact?: boolean }) {
  if (value === undefined) return <span className="faint small">not available</span>
  if (meta?.Bitmask) {
    const bits = Object.entries(meta.Bitmask)
    return (
      <div className={cls('row wrap', compact && 'small')} style={{ gap: 6 }}>
        {bits.map(([bit, label]) => {
          const b = 1 << Number(bit)
          const on = (value & b) !== 0
          return <label key={bit} className="row small" style={{ gap: 4, cursor: 'pointer' }}><input type="checkbox" checked={on} onChange={() => onChange(on ? value & ~b : value | b)} />{label}</label>
        })}
        <span className="mono faint tiny">= {value}</span>
      </div>
    )
  }
  if (meta?.Values && Object.keys(meta.Values).length) {
    const entries = Object.entries(meta.Values)
    const known = entries.some(([k]) => Number(k) === value)
    return (
      <select className="input sm" value={String(value)} onChange={(e) => onChange(Number(e.target.value))}>
        {!known && <option value={String(value)}>{value} (custom)</option>}
        {entries.map(([k, l]) => <option key={k} value={k}>{k}: {l}</option>)}
      </select>
    )
  }
  const err = validate(meta, value)
  // compact = the Full Parameters table, which has its own Units column
  return <NumberInput value={value} unit={compact ? undefined : meta?.Units} onCommit={onChange} className={err ? 'invalid' : ''} />
}

export interface ParamRowDef { name: string; label?: string; help?: string; scale?: number }

/** A card listing parameters with staged edits, validation and "Write changes". */
export function ParamSection({ title, params, sub, children, right }: { title: string; params: (string | ParamRowDef)[]; sub?: string; children?: React.ReactNode; right?: React.ReactNode }) {
  const v = useActiveVehicle()
  const meta = useMeta()
  useParamsRev()
  const [edits, setEdits] = useState<Record<string, number>>({})
  const [busy, setBusy] = useState(false)
  const rows = params.map((p) => (typeof p === 'string' ? { name: p } : p)).map((r) => {
    const resolved = v ? resolveAlias(r.name, (n) => v.params.has(n))?.name ?? r.name : r.name
    return { ...r, name: resolved }
  }).filter((r, i, a) => a.findIndex((x) => x.name === r.name) === i)
  const avail = rows.filter((r) => v?.params.has(r.name))
  const dirty = Object.keys(edits).length
  const write = async () => {
    setBusy(true)
    try { await bus.run('params.setMany', { values: edits }, { confirmed: false }); setEdits({}); toast('ok', `${title}: ${dirty} parameter(s) written`) } catch (e) { if (!/cancelled/.test((e as Error).message)) toast('crit', title, (e as Error).message) } finally { setBusy(false) }
  }
  return (
    <div className="card">
      <div className="section-title">{title}{sub && <span className="sub">{sub}</span>}<div className="grow" />{right}
        {dirty > 0 && <><Button size="sm" variant="ghost" icon={<RotateCcw size={13} />} onClick={() => setEdits({})}>Discard</Button><Button size="sm" variant="primary" busy={busy} icon={<Save size={13} />} onClick={write}>Write {dirty}</Button></>}
      </div>
      {children}
      {v && !meta.size && avail.length > 0 && <div className="tiny faint">Loading parameter descriptions…</div>}
      {!v && <div className="dim small">Connect a vehicle to edit these settings.</div>}
      {v && !avail.length && (paramsPending(v.params.state)
        ? <ParamsStatus />
        : <div className="dim small">None of these parameters exist on this firmware/vehicle.</div>)}
      <div className="col" style={{ gap: 4 }}>
        {avail.map((r) => {
          const m = meta.get(r.name)
          const cur = v!.params.get(r.name)!
          const val = edits[r.name] ?? cur
          const changed = edits[r.name] !== undefined && edits[r.name] !== cur
          const tip = (r.help ?? m?.Description ?? 'No description available').slice(0, 400) + (m?.Range ? `\nRange ${m.Range.low}…${m.Range.high}` : '')
          return (
            <div key={r.name} className="row" data-param={r.name} style={{ padding: '5px 0', borderBottom: '1px solid var(--border)', alignItems: 'flex-start' }}>
              <div style={{ width: '42%', minWidth: 140 }}>
                <div className={cls('small', changed && 'warn')}>{r.label ?? m?.DisplayName ?? r.name}{changed && <span className="badge warn" style={{ marginLeft: 6 }}>edited</span>}</div>
                <div className="mono tiny faint">{r.name}</div>
              </div>
              <div className="grow"><ParamEditor name={r.name} meta={m} value={val} onChange={(nv) => setEdits((e) => ({ ...e, [r.name]: nv }))} /></div>
              <span tabIndex={0} role="img" aria-label={tip} data-tip={tip} data-tip-pos="left" className="faint" style={{ paddingTop: 6 }}><HelpCircle size={14} /></span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function ExplainButton({ name }: { name: string }) {
  return <Button size="xs" variant="ghost" icon={<Sparkles size={12} />} tip="Ask Skynox AI to explain" onClick={() => { useApp.getState().open('ai'); import('../ai/assistant').then((a) => a.ask(`Explain parameter ${name}`)) }} />
}

export function NeedVehicle({ children, what = 'this tab' }: { children: React.ReactNode; what?: string }) {
  const v = useActiveVehicle()
  if (!v) return <div className="card"><Empty icon={<Info size={28} />} title="No vehicle connected" action={<Button variant="primary" onClick={() => useApp.getState().open('connect')}>Connect</Button>}><div className="small">Connect a flight controller (or start the simulator) to use {what}.</div></Empty></div>
  return <>{children}</>
}

export function useSortedParams(filter: (n: string) => boolean) {
  const v = useActiveVehicle()
  const rev = useParamsRev()
  return useMemo(() => (v ? v.params.list.filter((p) => filter(p.name)) : []), [v, rev])
}
