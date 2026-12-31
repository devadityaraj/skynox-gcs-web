import { useId, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { cls } from '../components/ui'
import { useSidePanels, type SidePanelId } from './panelState'

/** A flight-screen side panel (Vehicle controls, Flight modes) with a collapsible body. Collapsed it is a slim header
 *  (icon, name, chevron) over a summary row: the badge and `pinned` (controls that must never hide behind the collapse,
 *  e.g. E-STOP). The body
 *  folds with the grid-rows transition (ease-out) and is inert while closed. The caller wraps it in its `.side left|right`
 *  region (the training tour and its selector test look for those class names in the source). */
export function SidePanel({ id, side, label, icon, badge, pinned, className, children }: { id: SidePanelId; side: 'left' | 'right'; label: string; icon?: ReactNode; badge: ReactNode; pinned?: ReactNode; className?: string; children: ReactNode }) {
  const open = !useSidePanels((s) => s.closed[id])
  const body = useId()
  const tip = `${open ? 'Collapse' : 'Expand'} ${label.toLowerCase()}`
  const toggle = () => useSidePanels.getState().toggle(id)
  return (
    <div className={cls('glass frosted panel sp', open ? 'open' : 'closed', className)}>
      <div className="sp-head" onClick={(e) => { if (!(e.target as HTMLElement).closest('button')) toggle() }}>
        {icon}<span className="sp-name">{label}</span>
        <button type="button" className="sp-toggle" onClick={toggle} aria-expanded={open} aria-controls={body} aria-label={tip} data-tip={tip} data-tip-pos={side === 'left' ? 'right' : 'left'}>
          <ChevronDown size={16} className="sp-chev" />
        </button>
      </div>
      {!open && <div className="sp-summary">{badge}{pinned}</div>}
      <div className="sp-body" id={body} inert={!open}><div className="sp-inner">{children}</div></div>
    </div>
  )
}
