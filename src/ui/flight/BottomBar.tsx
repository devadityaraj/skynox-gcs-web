import { LayoutDashboard, Cpu, Video, FileDown, Route, HeartPulse } from 'lucide-react'
import { useApp } from '../state/app'
import MessageConsole from './MessageConsole'
import { usePlan } from '../mission/planStore'
import { useMyScreens } from '../myscreen/store'
import { cls } from '../components/ui'
import { StatusStrip } from './TopBar'

export default function BottomBar() {
  const open = useApp((s) => s.open)
  const panels = useApp((s) => s.panels)
  const editing = usePlan((s) => s.editing)
  const hasScreens = useMyScreens((s) => s.screens.length > 0)
  return (
    <div className="bottombar">
      <StatusStrip />
      <div className="bb-main">
        <MessageConsole />
        <div className="bb-buttons">
          <button className={cls('btn', panels.myScreen && 'active')} onClick={() => open(hasScreens ? 'myScreen' : 'myScreenEdit')} data-tip={hasScreens ? 'Your custom dashboard' : 'Create your custom dashboard'}><LayoutDashboard size={18} />My Screen</button>
          <button className="btn" onClick={() => open('firmware')}><Cpu size={18} />Firmware</button>
          <button className={cls('btn', panels.video && 'active')} onClick={() => useApp.getState().toggle('video')}><Video size={18} />Video</button>
          <button className="btn" onClick={() => open('logs')}><FileDown size={18} />Logs</button>
          <button className={cls('btn', editing && 'active')} onClick={() => { usePlan.setState({ editing: !editing }); if (!editing) useApp.getState().openCC('mission') }} data-tip="Plan missions on the map"><Route size={18} />Plan</button>
          <button className="btn" onClick={() => open('identity')} data-tip="FC identity, health score & authenticity"><HeartPulse size={18} />Health</button>
        </div>
      </div>
    </div>
  )
}
