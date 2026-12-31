import { useEffect, useState } from 'react'
import { Plug, RefreshCw, Usb, Network, Bluetooth, History, Play, Unplug, FileVideo, Cpu, Radio, CheckCircle2, XCircle } from 'lucide-react'
import { Modal, Button, Field, Select, Tabs, Progress, Toggle, NumberInput, Empty, cls } from '../components/ui'
import { AppOnlyBadge, AppOnlyNotice } from '../components/AppOnly'
import { useApp, toast, gcs } from '../state/app'
import { useSettings } from '../state/settings'
import { autoConnect, connect, connectFailedKey, disconnect, isConnectCancelled, listPorts, portLabel, probe, requestPort, useConn } from '../services/connection'
import { isWebSerialSupported } from '../platform/webSerial'
import { openFile } from '../platform/bridge'
import { registerReplayData } from '../platform/transports'
import { BAUD_CANDIDATES, lookupUsb } from '../../core/data/usbIds'
import type { LinkConfig } from '../../core/link/Connection'
import { takeConnectTab, onConnectTab, type ConnectTab } from './openConnect'

type Tab = ConnectTab

function SitlPanel({ onJumpUsb }: { onJumpUsb: () => void }) {
  return (
    <AppOnlyNotice
      title="Built-in Simulator (SITL)"
      description="Running local ArduPilot / PX4 SITL simulator binaries requires the physical Skynox GCS Desktop App."
      webAlternative="Only USB / Serial, Bluetooth LE, WebSocket, and .tlog flight replay are available right now in the browser beta."
      actions={
        <>
          <Button variant="primary" size="sm" icon={<Usb size={14} />} onClick={onJumpUsb}>Connect via USB</Button>
          <Button size="sm" icon={<FileVideo size={14} />} onClick={async () => {
            const f = await openFile([{ name: 'Telemetry log', extensions: ['tlog'] }])
            if (!f) return
            const path = f.path ?? `webfile:replay-${Date.now()}-${f.name}`
            registerReplayData(path, f.data)
            try {
              await connect({ type: 'replay', path, speed: 1, label: `Replay ${f.name}` })
              useApp.setState({ replayActive: true })
              useApp.getState().open('connect', false)
            } catch (e) { if (!isConnectCancelled(e)) toast('crit', 'Replay', (e as Error).message) }
          }}>Replay a .tlog file…</Button>
        </>
      }
    />
  )
}

export default function ConnectDialog() {
  const close = () => useApp.getState().open('connect', false)
  const links = useApp((s) => s.links)
  const { ports, scanning, scanLog, history } = useConn()
  const [tab, setTab] = useState<Tab>(() => takeConnectTab() ?? 'auto')
  useEffect(() => { onConnectTab(setTab); return () => onConnectTab(null) }, [])
  const baudDefault = useSettings((s) => s.connection.baud)
  const autoOn = useSettings((s) => s.connection.auto)
  const setPath = useSettings((s) => s.setPath)
  const [port, setPort] = useState('')
  const [baud, setBaud] = useState(baudDefault)
  const [ws, setWs] = useState(() => (typeof location !== 'undefined' && location.protocol === 'https:' ? 'wss://' : 'ws://') + 'localhost:8080/mavlink')
  const [busy, setBusy] = useState(false)
  const serialOk = isWebSerialSupported()
  const btOk = typeof navigator !== 'undefined' && !!(navigator as any).bluetooth

  useEffect(() => { listPorts().then((p) => { if (p[0] && !port) setPort(p[0].path) }) }, [])

  const go = async (cfg: LinkConfig) => {
    setBusy(true)
    try { await connect(cfg); close() } catch (e) { if (!isConnectCancelled(e)) toast('crit', 'Connection failed', (e as Error).message, undefined, undefined, connectFailedKey(cfg)) } finally { setBusy(false) }
  }

  const pairSerial = async () => {
    try {
      const p = await requestPort()
      setPort(p.path)
      toast('ok', 'USB device paired', portLabel(p))
    } catch (e) {
      const msg = (e as Error).message
      if (!/cancel|No port selected/i.test(msg)) toast('crit', 'Web Serial', msg)
    }
  }

  return (
    <Modal title="Connections" icon={<Plug size={18} />} onClose={close} width={860} glass>
      <div className="col" style={{ gap: 14 }}>
        {links.length > 0 && (
          <div className="card col" style={{ gap: 8 }}>
            <div className="label">Active links</div>
            {links.map((l) => {
              const link = gcs.links.find((x) => x.id === l.id)!
              const tone = l.state === 'connected' ? 'ok' : l.state === 'lost' ? 'warn' : 'crit'
              return (
                <div key={l.id} className="row">
                  <span className={cls('dot', tone, l.state === 'connected' && 'live')} aria-hidden />
                  <span className="grow ellipsis">{l.label}</span>
                  <span className={cls('badge', tone)}>{l.state}</span>
                  <span className="mono small dim">{(link.stats.rxRate / 1024).toFixed(1)} kB/s · loss {link.stats.lossPct.toFixed(1)}%</span>
                  <Button size="sm" icon={<Unplug size={14} />} onClick={() => disconnect(link)}>Disconnect</Button>
                </div>
              )
            })}
          </div>
        )}
        <Tabs value={tab} onChange={setTab} tabs={[
          { id: 'auto', label: <span className="row"><Cpu size={14} />Auto (USB)</span> },
          { id: 'serial', label: <span className="row"><Usb size={14} />USB / Serial</span> },
          { id: 'other', label: <span className="row"><Network size={14} />WebSocket · BLE · Replay</span> },
          { id: 'network', label: <span className="row"><Radio size={14} />UDP / TCP <AppOnlyBadge /></span> },
          { id: 'sitl', label: <span className="row"><Play size={14} />Simulator <AppOnlyBadge /></span> },
          { id: 'history', label: <span className="row"><History size={14} />History</span> },
        ]} />
        {tab === 'auto' && (
          <div className="col">
            <div className="row wrap" style={{ gap: 8 }}>
              <span className="badge ok">USB Available Now</span>
              <span className="small dim">Direct USB / Serial works in Chrome & Edge over HTTPS.</span>
            </div>
            <div className="small dim">
              Grant browser access to your USB flight controller or telemetry radio via Web Serial, then Skynox GCS probes baud rates for MAVLink, MSP or CRSF automatically.
            </div>
            {!serialOk && <div className="small warn">Web Serial is not supported in this browser. Use Chrome/Edge over HTTPS, or connect via WebSocket / Replay.</div>}
            <div className="row wrap">
              <Button variant="primary" size="lg" icon={<Usb size={16} />} disabled={!serialOk} onClick={pairSerial}>Select USB / Serial device…</Button>
              <Button size="lg" icon={<RefreshCw size={16} className={scanning ? 'pulse' : ''} />} disabled={scanning || !serialOk || !ports.length} onClick={async () => { const l = await autoConnect(); if (l) close() }}>{scanning ? 'Scanning…' : 'Auto-detect & connect'}</Button>
              <Toggle on={autoOn} onChange={(v) => setPath('connection.auto', v)} label="Auto-connect paired devices" />
            </div>
            {scanning && <Progress indet />}
            <div className="card" style={{ maxHeight: 180, overflow: 'auto' }}>
              {ports.length === 0 && <div className="row t-small"><Usb size={14} aria-hidden />No paired serial devices yet. Click "Select USB / Serial device…" above.</div>}
              {ports.map((p) => { const u = lookupUsb(p.vendorId, p.productId); return <div key={p.path} className="row small" style={{ padding: '3px 0' }}><Usb size={13} className="dim" /><span className="mono">{p.path}</span><span className="grow">{u?.name ?? p.friendlyName ?? p.manufacturer}</span>{p.vendorId && <span className="mono faint">{p.vendorId}:{p.productId}</span>}{u && <span className="badge">{u.kind}</span>}</div> })}
            </div>
            {scanLog.length > 0 && <pre className="console" style={{ height: 110, margin: 0 }}>{scanLog.join('\n')}</pre>}
          </div>
        )}
        {tab === 'serial' && (
          <div className="col">
            <div className="row wrap" style={{ gap: 8 }}>
              <span className="badge ok">USB Available Now</span>
              <span className="small dim">Direct USB / Serial connection via Web Serial (Chrome / Edge).</span>
            </div>
            {!serialOk && <div className="small warn">Web Serial requires Chrome or Edge over HTTPS (or localhost).</div>}
            <div className="grid3">
              <Field label="Paired device"><Select value={port} onChange={setPort} options={[{ value: '', label: ports.length ? 'Choose device…' : 'No paired devices' }, ...ports.map((p) => ({ value: p.path, label: portLabel(p) }))]} /></Field>
              <Field label="Baud rate"><Select value={baud} onChange={setBaud} options={BAUD_CANDIDATES.map((b) => ({ value: b, label: String(b) }))} /></Field>
              <Field label=" "><div className="row wrap"><Button icon={<Usb size={14} />} disabled={!serialOk} onClick={pairSerial}>Pair device…</Button><Button icon={<RefreshCw size={14} />} disabled={!serialOk} onClick={() => listPorts()}>Refresh</Button></div></Field>
            </div>
            <div className="row">
              <Button onClick={async () => { const r = await probe(port, baud); toast(r.protocol === 'none' ? 'warn' : 'ok', `${port} @ ${baud}`, r.protocol === 'none' ? 'No recognised protocol' : `${r.protocol.toUpperCase()} ${r.detail ?? ''}`) }} disabled={!port}>Test port</Button>
              <div className="grow" />
              <Button variant="primary" busy={busy} disabled={!port || busy} onClick={() => go({ type: 'serial', path: port, baud })}>Connect</Button>
            </div>
            <div className="tiny faint">Telemetry radios (SiK/RFD900/Holybro) usually run at 57600; USB flight controllers ignore the baud rate.</div>
          </div>
        )}
        {tab === 'other' && (
          <div className="col">
            <div className="card col">
              <div className="section-title"><Network size={15} />WebSocket MAVLink</div>
              <div className="small dim">Connect directly to a WebSocket MAVLink server or bridge (use <span className="mono">wss://</span> when this site is served over HTTPS).</div>
              <div className="row"><input className="input sm grow" value={ws} onChange={(e) => setWs(e.target.value)} placeholder="wss://your-drone-bridge.example.com/mavlink" /><Button variant="primary" busy={busy} onClick={() => go({ type: 'websocket', url: ws })}>Connect</Button></div>
            </div>
            <div className="card col">
              <div className="section-title"><Bluetooth size={15} />Bluetooth LE</div>
              <div className="small dim">Nordic UART / HM-10 style BLE MAVLink bridges (ESP32, HM-10, SiK BLE). {!btOk && '(Requires Chrome/Edge over HTTPS.)'}</div>
              <div><Button variant="primary" disabled={!btOk} onClick={() => go({ type: 'ble' })}>Scan & connect</Button></div>
            </div>
            <div className="card col">
              <div className="section-title"><FileVideo size={15} />Log replay (virtual link)</div>
              <div className="small dim">Replay a local telemetry log (.tlog) directly in the browser — map, instruments and widgets all work.</div>
              <div className="row"><Button onClick={async () => {
                const f = await openFile([{ name: 'Telemetry log', extensions: ['tlog'] }])
                if (!f) return
                const path = f.path ?? `webfile:replay-${Date.now()}-${f.name}`
                registerReplayData(path, f.data)
                await go({ type: 'replay', path, speed: 1, label: `Replay ${f.name}` })
                useApp.setState({ replayActive: true })
              }}>Open .tlog…</Button></div>
            </div>
            <div className="card col"><div className="section-title"><Radio size={15} />MAVLink 2 signing</div><SigningSettings /></div>
          </div>
        )}
        {tab === 'network' && (
          <AppOnlyNotice
            title="UDP / TCP Direct Links"
            description="Direct UDP (e.g. 14550) and TCP (e.g. 5760) network connections are not supported in web browsers and are only available on the physical Skynox GCS Desktop App."
            webAlternative="Only USB / Serial is available directly for hardware links right now (plus Bluetooth LE, WebSocket, and .tlog replay)."
            actions={
              <>
                <Button variant="primary" size="sm" icon={<Usb size={14} />} onClick={() => setTab('serial')}>Use USB / Serial</Button>
                <Button size="sm" icon={<Network size={14} />} onClick={() => setTab('other')}>WebSocket · BLE · Replay</Button>
              </>
            }
          />
        )}
        {tab === 'sitl' && <SitlPanel onJumpUsb={() => setTab('serial')} />}
        {tab === 'history' && (
          <div className="col">
            {!history.length && <Empty icon={<History size={30} />} title="No previous connections">Links you connect to are listed here for one-click reconnect.</Empty>}
            {history.map((h, i) => <div key={i} className="row">{h.ok ? <CheckCircle2 size={14} className="ok" aria-label="connected" /> : <XCircle size={14} className="crit" aria-label="failed" />}<span className="grow ellipsis">{h.label}</span><span className="dim small">{new Date(h.time).toLocaleString()}</span><Button size="sm" onClick={() => go(h.cfg)}>Reconnect</Button></div>)}
          </div>
        )}
      </div>
    </Modal>
  )
}

function SigningSettings() {
  const c = useSettings((s) => s.connection)
  const setPath = useSettings((s) => s.setPath)
  return (
    <div className="col">
      <div className="small dim">A shared passphrase (SHA-256 → 32-byte key) signs every outgoing MAVLink 2 packet. Configure the same key on the vehicle (SETUP_SIGNING).</div>
      <div className="row"><input className="input sm grow mono" type="password" placeholder="Signing passphrase (empty = off)" value={c.signingKey} onChange={(e) => setPath('connection.signingKey', e.target.value)} /><Toggle on={c.requireSigned} onChange={(v) => setPath('connection.requireSigned', v)} label="Reject unsigned" /></div>
      <div><Button size="sm" disabled={!c.signingKey || !gcs.active} onClick={async () => {
        const { sha256 } = await import('../../core/mavlink/sha256')
        const key = sha256(new TextEncoder().encode(c.signingKey))
        const v = gcs.active!
        v.send('SETUP_SIGNING', { secret_key: Array.from(key), initial_timestamp: Math.floor((Date.now() - Date.UTC(2015, 0, 1)) * 100) })
        v.conn.setSigning(key, 0, c.requireSigned)
        toast('ok', 'Signing key sent to vehicle', 'Outgoing packets are now signed.')
      }}>Send key to vehicle & enable</Button></div>
    </div>
  )
}
void NumberInput
