import { useState, type ReactNode } from 'react'
import { motion } from 'framer-motion'
import { ChevronDown, ChevronUp, ToggleRight } from 'lucide-react'
import { useV } from '../hooks/useVehicle'
import { bus } from '../state/commands'
import { confirmDialog, toast } from '../state/app'
import { useSettings } from '../state/settings'
import { cls } from '../components/ui'
import { useRail } from './rail'
import { SidePanel } from './SidePanel'
import { modeBadge, useSidePanels } from './panelState'
import type { ModeDef } from '../../core/data/modes'

export default function ModesPanel() {
  const info = useV((s, v) => ({ modes: v.modes, current: s.customMode, fw: s.firmware, vc: s.vclass, gps: s.gps.fix >= 3 }), { eq: (a, b) => a?.current === b?.current && a?.modes === b?.modes && a?.gps === b?.gps })
  const mode = modeBadge(useV((s) => s.mode))
  const [more, setMore] = useState(false)
  const [pending, setPending] = useState<string | null>(null)
  const confirmModes = useSettings((s) => s.safety.confirmRisky)
  const rail = useRail()
  const collapsed = useSidePanels((s) => !!s.closed.modes)
  // the current mode lives only here since it left the top bar: a badge on the collapsed header, prominent on top when open
  const panel = (children: ReactNode) => (
    <div className="side right" role="region" aria-label="Flight modes">
    <SidePanel id="modes" side="right" label="Flight modes" icon={<ToggleRight size={16} />} badge={<span className="sp-badge mode" role="status" data-tip={rail ? `Flight mode: ${mode}` : undefined} data-tip-pos="left">{mode}</span>}>
      {/* one live region at a time: this block when open, the role=status badge when collapsed */}
      <div className="mode-now" aria-live={collapsed ? undefined : 'polite'}><span className="label rail-hide">Current mode</span><b>{mode}</b></div>
      {children}
    </SidePanel>
    </div>
  )
  if (!info || !info.modes.length) {
    const msg = info ? 'This firmware does not report standard flight modes.' : 'Connect a vehicle to see its flight modes.'
    return panel(<div className="dim small rail-hide">{msg}</div>)
  }
  const list = more ? info.modes : info.modes.filter((m) => m.primary || m.number === info.current)
  const change = async (m: ModeDef) => {
    if (m.number === info.current) return
    if (confirmModes && !(await confirmDialog({ title: `Switch to ${m.name}?`, message: m.desc + (m.needsGps && !info.gps ? '\n\nWarning: this mode needs a GPS fix, which the vehicle does not have.' : ''), risk: 'normal', actor: 'user', confirmLabel: `Switch to ${m.name}` }))) return
    setPending(m.key)
    try {
      await bus.run('vehicle.setMode', { mode: m.key }, { confirmed: true })
      toast('ok', `Mode ${m.name}`, 'Acknowledged by vehicle', 2000)
    } catch (e) { toast('crit', `Mode ${m.name} rejected`, (e as Error).message) } finally { setPending(null) }
  }
  return panel(
    <>
        <div className="mode-list">
          {list.map((m) => (
            <motion.button layout key={m.key} className={cls('btn mode-btn', m.number === info.current && 'current', pending === m.key && 'busy')} onClick={() => change(m)}
              data-tip={`${m.desc}${m.needsGps ? '\nRequires GPS' : ''}`} data-tip-pos="left" disabled={!!pending} style={m.needsGps && !info.gps ? { opacity: 0.7 } : undefined}>
              {m.name}
            </motion.button>
          ))}
        </div>
        {info.modes.some((m) => !m.primary) && <button className="btn sm ghost" onClick={() => setMore(!more)}>{more ? <><ChevronUp size={14} />Fewer modes</> : <><ChevronDown size={14} />All {info.modes.length} modes</>}</button>}
    </>,
  )
}
