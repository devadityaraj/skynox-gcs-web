import { useEffect, useRef, useState } from 'react'
import { Camera, Video, Crosshair, Move3d } from 'lucide-react'
import { useActiveVehicle, useV } from '../../hooks/useVehicle'
import { NeedVehicle, ParamSection } from '../paramUi'
import { Button, CmdButton, NumberInput, Section } from '../../components/ui'
import { bus } from '../../state/commands'
import { toast, useApp } from '../../state/app'
import { CAMERAS, cameraFootprint } from '../../../core/survey'
import { E } from '../../../core/mavlink'

function GimbalControl() {
  const g = useV((s) => s.gimbal, { hz: 10 })
  const [pitch, setPitch] = useState(0)
  const [yaw, setYaw] = useState(0)
  const last = useRef(0), timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const send = (p = pitch, y = yaw) => { clearTimeout(timer.current); last.current = Date.now(); bus.run('vehicle.gimbal', { pitch: p, yaw: y }).catch((e) => toast('crit', 'Gimbal', e.message)) }
  // live while dragging / arrow keys: at most 5 Hz, trailing send keeps the final value
  const live = (p: number, y: number) => { const wait = 200 - (Date.now() - last.current); clearTimeout(timer.current); if (wait <= 0) send(p, y); else timer.current = setTimeout(() => send(p, y), wait) }
  // keyboard: only the keys that move a range input (Tab, Shift, etc. must not re-send)
  const commit = { onPointerUp: () => send(), onKeyUp: (e: React.KeyboardEvent) => { if (/^(Arrow(Up|Down|Left|Right)|Home|End|PageUp|PageDown)$/.test(e.key)) send() } }
  return (
    <Section title={<><Move3d size={16} />Gimbal control</>} sub={g ? `attitude roll ${g.roll.toFixed(1)}° pitch ${g.pitch.toFixed(1)}° yaw ${g.yaw.toFixed(1)}°` : 'no gimbal attitude received'}>
      <div className="row wrap" style={{ alignItems: 'flex-start', gap: 24 }}>
        <svg viewBox="-60 -60 120 120" width={140} height={140} role="img" aria-label="Gimbal yaw and pitch" style={{ flex: 'none' }}>
          <circle r={55} fill="var(--input-bg)" stroke="var(--border)" />
          <line x1={0} y1={0} x2={Math.sin(((g?.yaw ?? yaw) * Math.PI) / 180) * 50} y2={-Math.cos(((g?.yaw ?? yaw) * Math.PI) / 180) * 50} stroke="var(--axis-yaw)" strokeWidth={3} />
          <path d={`M -40 0 A 40 40 0 0 0 ${Math.cos(((g?.pitch ?? pitch) * Math.PI) / 180) * -40 + 0} ${-Math.sin(((g?.pitch ?? pitch) * Math.PI) / 180) * -40}`} stroke="var(--axis-pitch)" strokeWidth={3} fill="none" />
          <text y={58} textAnchor="middle" fontSize={8} fill="var(--text-dim)">yaw / pitch</text>
        </svg>
        <div className="col grow" style={{ minWidth: 'min(100%, 300px)' }}>
          <div className="row"><span style={{ width: 50, gap: 4 }} className="dim row"><span className="dot" style={{ color: 'var(--axis-pitch)' }} />Pitch</span><input type="range" min={-90} max={30} value={pitch} onChange={(e) => { setPitch(+e.target.value); live(+e.target.value, yaw) }} {...commit} className="grow" aria-label="Gimbal pitch" /><span className="mono" style={{ width: 48 }}>{pitch}°</span></div>
          <div className="row"><span style={{ width: 50, gap: 4 }} className="dim row"><span className="dot" style={{ color: 'var(--axis-yaw)' }} />Yaw</span><input type="range" min={-180} max={180} value={yaw} onChange={(e) => { setYaw(+e.target.value); live(pitch, +e.target.value) }} {...commit} className="grow" aria-label="Gimbal yaw" /><span className="mono" style={{ width: 48 }}>{yaw}°</span></div>
          <div className="row wrap">
            <Button size="sm" onClick={() => { setPitch(0); setYaw(0); send(0, 0) }}>Centre</Button>
            <Button size="sm" onClick={() => { setPitch(-90); setYaw(0); send(-90, 0) }}>Look down</Button>
            <Button size="sm" onClick={() => { setPitch(-45); send(-45, yaw) }}>45° down</Button>
            <Button size="sm" icon={<Crosshair size={13} />} onClick={() => { useApp.getState().open('controlCenter', false); useApp.setState({ mapAction: { kind: 'pick-point', hint: 'Click the point the camera should look at', cb: (p: any) => bus.run('vehicle.setRoi', p).catch((e) => toast('crit', 'ROI', e.message)) } }) }}>Point at map location</Button>
            <CmdButton cmd="vehicle.clearRoi" size="sm" />
          </div>
        </div>
      </div>
    </Section>
  )
}

function CameraControl() {
  const v = useActiveVehicle()!
  const cam = useV((s) => s.camera, { hz: 2 })
  const [dist, setDist] = useState(20)
  const [interval, setIntervalS] = useState(2)
  const trigDist = (m: number) => v.cmd.run(E.MAV_CMD.DO_SET_CAM_TRIGG_DIST, [m, 0, 1]).then(() => toast('ok', m ? `Triggering every ${m} m` : 'Distance triggering stopped')).catch((e) => toast('crit', 'Camera', e.message))
  const trigInterval = (s: number) => v.cmd.run(E.MAV_CMD.IMAGE_START_CAPTURE, [0, s, 0, 0], { targetComp: 0 }).then(() => toast('ok', `Capturing every ${s} s`)).catch((e) => toast('crit', 'Camera', e.message))
  return (
    <Section title={<><Camera size={16} />Camera</>} sub={cam ? `${cam.imageCount} images${cam.recording ? ' · recording' : ''}` : 'MAVLink camera / servo-relay trigger'}>
      <div className="row wrap">
        <CmdButton cmd="vehicle.cameraTrigger" variant="primary" icon={<Camera size={14} />} />
        <CmdButton cmd="vehicle.videoStart" icon={<Video size={14} />} />
        <CmdButton cmd="vehicle.videoStop" />
      </div>
      <div className="cc-grid" style={{ '--min': '340px', marginTop: 12 } as React.CSSProperties}>
        <div className="row"><span className="dim small nowrap">Trigger by distance</span><NumberInput value={dist} min={1} max={1000} onChange={setDist} unit="m" /><Button size="sm" onClick={() => trigDist(dist)}>Start</Button><Button size="sm" onClick={() => trigDist(0)}>Stop</Button></div>
        <div className="row"><span className="dim small nowrap">Interval capture</span><NumberInput value={interval} min={0.5} max={600} onChange={setIntervalS} unit="s" /><Button size="sm" onClick={() => trigInterval(interval)}>Start</Button><Button size="sm" onClick={() => v.cmd.run(E.MAV_CMD.IMAGE_STOP_CAPTURE, [0], { targetComp: 0 }).catch((e) => toast('crit', 'Camera', e.message))}>Stop</Button></div>
      </div>
    </Section>
  )
}

function CameraPresets() {
  const [alt, setAlt] = useState(60)
  return (
    <Section title="Survey camera presets" sub="footprint and ground sample distance at an altitude">
      <div className="row"><span className="dim small">Altitude</span><NumberInput value={alt} min={5} max={1000} onChange={setAlt} unit="m" /></div>
      <div className="cc-table-scroll" style={{ marginTop: 12 }}><table className="tbl"><thead><tr><th>Camera</th><th className="num">Sensor</th><th className="num">Image</th><th className="num">Focal</th><th className="num">Footprint</th><th className="num">GSD</th></tr></thead>
        <tbody>{CAMERAS.map((c) => { const f = cameraFootprint(c, alt); return <tr key={c.name}><td>{c.name}</td><td className="num">{c.sensorW}×{c.sensorH} mm</td><td className="num">{c.imageW}×{c.imageH}</td><td className="num">{c.focal} mm</td><td className="num">{f.w.toFixed(0)}×{f.h.toFixed(0)} m</td><td className="num">{f.gsd.toFixed(2)} cm/px</td></tr> })}</tbody></table></div>
    </Section>
  )
}

export default function CameraTab() {
  const v = useActiveVehicle()
  return (
    <div className="col" style={{ gap: 12 }}>
      {v ? <><CameraControl /><GimbalControl />
        <ParamSection title="Camera trigger" params={['CAM1_TYPE', 'CAM_TRIGG_TYPE', 'CAM1_DURATION', 'CAM_DURATION', 'CAM1_SERVO_ON', 'CAM1_SERVO_OFF', 'CAM_SERVO_ON', 'CAM_SERVO_OFF', 'CAM1_TRIGG_DIST', 'CAM_TRIGG_DIST', 'CAM1_INTRVAL_MIN', 'CAM1_FEEDBK_PIN', 'CAM1_OPTIONS', 'CAM_AUTO_ONLY', 'TRIG_MODE', 'TRIG_INTERFACE']} />
        <ParamSection title="Mount / gimbal" params={['MNT1_TYPE', 'MNT1_DEFLT_MODE', 'MNT1_PITCH_MIN', 'MNT1_PITCH_MAX', 'MNT1_YAW_MIN', 'MNT1_YAW_MAX', 'MNT1_RC_RATE', 'MNT1_OPTIONS', 'MNT_MODE_IN']} /></>
        : <NeedVehicle what="camera control">{null}</NeedVehicle>}
      <CameraPresets />
      <div className="card row"><Video size={16} /><b className="grow">Video feeds</b><Button size="sm" onClick={() => useApp.getState().open('video')}>Open video manager</Button></div>
    </div>
  )
}
