// Page frame of the PID Tuning page (Betaflight Configurator layout): optional profile bar, the sub-tabs, every panel
// kept mounted (hidden when inactive, so staged edits survive a tab switch) and the sticky action bar.
import { useState, type ReactNode } from 'react'
import { Save, Undo2, RotateCcw } from 'lucide-react'
import { Button, Skeleton, Tabs, cls } from '../components/ui'
import { ParamsStatus } from '../cc/paramUi'
import { useV } from '../hooks/useVehicle'
import './tuning.css'

export interface TunePanel { id: string; label: ReactNode; content: ReactNode }

export function TuningShell({ top, panels, initial }: { top?: ReactNode; panels: TunePanel[]; initial?: string }) {
  const [tab, setTab] = useState(initial ?? panels[0].id)
  return (
    <div className="col tune" style={{ gap: 'var(--space-3)' }}>
      {top}
      <Tabs value={tab} onChange={setTab} tabs={panels.map((p) => ({ id: p.id, label: p.label }))} />
      {panels.map((p) => <div key={p.id} role="tabpanel" hidden={p.id !== tab} className="col" style={{ gap: 'var(--space-3)' }}>{p.content}</div>)}
    </div>
  )
}

/** Placeholder while the vehicle's parameters are not in yet: downloading (with %), failed (Retry) or not downloaded. */
export function LoadingCard() {
  const loading = useV((_s, v) => v.params.state === 'loading', { hz: 4 })
  return <div className="card col"><ParamsStatus />{loading && <Skeleton h={120} />}</div>
}

/** Save / Revert / Reset PIDs to defaults, sticky at the bottom of the scrolling page. `lock` (armed, observer…) disables
 *  writing with that reason as the tooltip. */
export function ActionBar({ dirty, onSave, onRevert, onReset, lock, resetBlocked, saving, note }: { dirty: number; onSave: () => void; onRevert: () => void; onReset?: () => void; lock?: string; resetBlocked?: string; saving?: boolean; note?: ReactNode }) {
  return (
    <div className={cls('tune-actions', dirty > 0 && 'dirty')} role="region" aria-label="Tuning actions">
      <span className="tune-dirty" role="status">{dirty > 0 ? <><span className="dot" />Unsaved changes ({dirty})</> : 'No unsaved changes'}</span>
      {note && <span className="small dim ellipsis">{note}</span>}
      <div className="grow" />
      {onReset && <Button icon={<RotateCcw size={16} />} disabled={!!lock || !!resetBlocked} tip={lock ?? resetBlocked ?? 'PID gains (and PID sliders) only:\nrates and filters keep their values'} onClick={onReset}>Reset PIDs to defaults</Button>}
      <Button icon={<Undo2 size={16} />} disabled={!dirty} onClick={onRevert}>Revert</Button>
      <Button variant="primary" icon={<Save size={16} />} busy={saving} disabled={!dirty || !!lock} tip={lock} onClick={onSave}>Save</Button>
    </div>
  )
}
