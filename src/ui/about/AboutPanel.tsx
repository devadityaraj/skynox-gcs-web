import { Info, ExternalLink, Sparkles, LogOut } from 'lucide-react'
import { Modal, Button, Kv } from '../components/ui'
import { BrandLogo } from '../components/Brand'
import { useApp } from '../state/app'
import { useAuth } from '../auth/authStore'
import { files, getAppInfo } from '../platform/bridge'
import { registry } from '../../core/mavlink'
import { bus } from '../state/commands'

export default function AboutPanel() {
  const info = getAppInfo()
  const c = info.capabilities
  const userEmail = useAuth((s) => s.user?.email)
  const support = [
    c.webSerial ? 'Web Serial' : null,
    c.webUsb ? 'WebUSB' : null,
    c.webBluetooth ? 'Web Bluetooth' : null,
    c.geolocation ? 'Geolocation' : null,
    c.speechRecognition ? 'Voice Input' : null,
  ].filter(Boolean).join(' · ') || 'Standard web APIs'

  const connectionLabel =
    c.protocol === 'https:' ? 'HTTPS (secure context)' :
    c.secureContext ? 'HTTP localhost (secure context)' :
    'HTTP (not secure — hardware APIs restricted)'

  return (
    <Modal title="About Skynox GCS (Beta Version)" icon={<Info size={18} />} width={560} onClose={() => useApp.getState().open('about', false)}>
      <div className="col" style={{ gap: 10, alignItems: 'center', textAlign: 'center' }}>
        <BrandLogo width={240} />
        <div><div className="t-page" style={{ letterSpacing: '.12em' }}>SKYNOX GCS</div><div className="t-small">Beta Version · Ground Control Station by Skynox Sentinals</div></div>
      </div>
      <div className="col" style={{ marginTop: 16 }}>
        <Kv k="Edition" v={`${info.version} · Beta Version`} />
        {userEmail && <Kv k="Beta tester" v={userEmail} />}
        <Kv k="Browser" v={info.browser} />
        <Kv k="Platform" v={`${info.platform} · ${connectionLabel}`} />
        <Kv k="Browser capabilities" v={support} mono={false} />
        <Kv k="MAVLink dialect" v={`${registry.byName.size} messages · ${registry.enums.size} enums (MAVLink 2, signing)`} />
        <Kv k="Commands on the Command Bus" v={bus.list().length} />
        <div className="t-small" style={{ marginTop: 8 }}>Supports ArduPilot (Copter, Plane, QuadPlane, Rover, Boat, Sub, Tracker, Blimp), PX4, and Betaflight/INAV via MSP right from your browser. Built with React, MapLibre, three.js, Web Serial, WebUSB, Web Bluetooth, and IndexedDB.</div>
        <div className="row wrap" style={{ marginTop: 8 }}>
          <Button size="sm" icon={<ExternalLink size={13} />} onClick={() => files.external('https://ardupilot.org/copter/docs/common-safety-information.html')}>Flight safety guide</Button>
          <Button size="sm" onClick={() => { useApp.getState().open('about', false); useApp.getState().open('training') }}>Training</Button>
          <Button size="sm" icon={<Sparkles size={13} />} onClick={() => { useApp.getState().open('about', false); useAuth.getState().replayWelcome() }}>Replay beta intro</Button>
          <Button size="sm" variant="danger" icon={<LogOut size={13} />} onClick={() => { useApp.getState().open('about', false); useAuth.getState().signOut() }}>Sign out</Button>
        </div>
      </div>
    </Modal>
  )
}
