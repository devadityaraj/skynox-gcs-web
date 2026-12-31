import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { Play, Pause, X, Rewind, FastForward, FolderOpen, History } from 'lucide-react'
import { replayControl, registerReplayData } from '../platform/transports'
import { useApp, gcs, toast } from '../state/app'
import { Button, Select } from '../components/ui'
import { connect, disconnect, isConnectCancelled } from '../services/connection'
import { openFile } from '../platform/bridge'
import { fmtDuration } from '../../core/units'

/** Floating replay transport bar (tlog replay through a virtual link: map, PFD and widgets all work). */
export default function ReplayBar() {
  const [, tick] = useState(0)
  const active = useApp((s) => s.replayActive)
  useEffect(() => { const f = () => tick((x) => x + 1); replayControl.listeners.add(f); const t = setInterval(f, 250); return () => { replayControl.listeners.delete(f); clearInterval(t) } }, [])
  const rc = replayControl
  const link = gcs.links.find((l) => l.config.type === 'replay')
  const open = async () => {
    const f = await openFile([{ name: 'Telemetry log', extensions: ['tlog'] }])
    if (!f) return
    const path = f.path ?? `webfile:replay-${Date.now()}-${f.name}`
    registerReplayData(path, f.data)
    if (link) await disconnect(link)
    try { await connect({ type: 'replay', path, speed: 1, label: `Replay ${f.name}` }); useApp.setState({ replayActive: true }) } catch (e) { if (!isConnectCancelled(e)) toast('crit', 'Replay', (e as Error).message) }
  }
  const stop = async () => { if (link) await disconnect(link); useApp.setState({ replayActive: false }); useApp.getState().open('replay', false) }
  const cur = rc.packets.length ? (rc.packets[Math.min(rc.index, rc.packets.length - 1)].time - rc.packets[0].time) / 1000 : 0
  return (
    <motion.div className="glass" initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 30, opacity: 0 }}
      role="region" aria-label="Log replay"
      style={{ position: 'absolute', left: '50%', transform: 'translateX(-50%)', bottom: 16, zIndex: 55, width: 'min(760px, 92vw)', padding: '8px 12px', display: 'flex', alignItems: 'center', gap: 8 }}>
      <History size={18} className="accent" aria-hidden />
      {!active || !link ? (
        <><span className="grow">Replay a telemetry log as if the vehicle were live.</span><Button variant="primary" icon={<FolderOpen size={14} />} onClick={open}>Open .tlog…</Button><Button iconOnly variant="ghost" icon={<X size={15} />} aria-label="Close replay" onClick={() => useApp.getState().open('replay', false)} /></>
      ) : (
        <>
          <Button size="sm" iconOnly icon={<Rewind size={14} />} aria-label="Back 5 %" tip="Back 5 %" onClick={() => rc.seek(Math.max(0, rc.progress - 0.05))} />
          <Button size="sm" iconOnly variant="primary" icon={rc.paused ? <Play size={14} /> : <Pause size={14} />} aria-label={rc.paused ? 'Play' : 'Pause'} onClick={() => { if (rc.index >= rc.packets.length) rc.seek(0); rc.paused = !rc.paused }} />
          <Button size="sm" iconOnly icon={<FastForward size={14} />} aria-label="Forward 5 %" tip="Forward 5 %" onClick={() => rc.seek(Math.min(1, rc.progress + 0.05))} />
          <span className="mono small" style={{ width: 54 }}>{fmtDuration(cur)}</span>
          <input type="range" min={0} max={1000} value={Math.round(rc.progress * 1000)} onChange={(e) => rc.seek(+e.target.value / 1000)} className="grow" aria-label="Replay position" />
          <span className="mono small dim" style={{ width: 54 }}>{fmtDuration(rc.duration / 1000)}</span>
          <Select value={rc.speed} ariaLabel="Replay speed" onChange={(x) => { rc.speed = Number(x); rc.startWall = performance.now(); rc.startLog = rc.packets[rc.index]?.time ?? rc.startLog }} options={[0.25, 0.5, 1, 2, 4, 8, 16].map((x) => ({ value: x, label: `${x}×` }))} />
          <Button size="sm" iconOnly variant="ghost" icon={<X size={15} />} aria-label="Stop replay" onClick={stop} tip="Stop replay" />
        </>
      )}
    </motion.div>
  )
}
