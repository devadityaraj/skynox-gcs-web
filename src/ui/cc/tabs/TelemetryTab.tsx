import { useEffect, useState } from 'react'
import { Radio, Gauge, Save, RotateCcw } from 'lucide-react'
import { useActiveVehicle, useV } from '../../hooks/useVehicle'
import { NeedVehicle, ParamSection, useParamsRev } from '../paramUi'
import { Button, NumberInput, Section, Select, Toggle, Progress, cls } from '../../components/ui'
import { gcs, toast, confirmDialog } from '../../state/app'
import { LinkHealth } from '../links/LinkHealth'
import { makeTransport } from '../../platform/transports'
import { listPorts, portLabel, requestPort, type PortInfo } from '../../services/connection'
import { SikSession, SIK_REGIONS, regionChanges, type SikInfo } from '../../../core/link/sik'
import { MSG_ID } from '../../../core/mavlink'
import { isWebSerialSupported } from '../../platform/webSerial'

const STREAMS: [string, string][] = [['RAW_SENSORS', 'IMU, baro, raw GPS'], ['EXTENDED_STATUS', 'SYS_STATUS, GPS, mission'], ['RC_CHANNELS', 'RC inputs, servo outputs'], ['POSITION', 'GLOBAL_POSITION_INT'], ['EXTRA1', 'ATTITUDE (PFD)'], ['EXTRA2', 'VFR_HUD'], ['EXTRA3', 'battery, vibration, EKF, wind'], ['RAW_CONTROLLER', 'nav controller']]

function StreamRates() {
  const v = useActiveVehicle()!
  const [rates, setRates] = useState({ ...v.streamRates })
  const [msg, setMsg] = useState('ATTITUDE')
  const [hz, setHz] = useState(10)
  return (
    <Section title={<><Gauge size={16} />Telemetry stream rates</>} sub="lower rates save bandwidth on long-range radios"
      right={<><Button size="sm" icon={<RotateCcw size={13} />} onClick={() => setRates({ RAW_SENSORS: 2, EXTENDED_STATUS: 2, RC_CHANNELS: 2, RAW_CONTROLLER: 2, POSITION: 5, EXTRA1: 10, EXTRA2: 5, EXTRA3: 2 })}>Defaults</Button><Button size="sm" onClick={() => setRates(Object.fromEntries(Object.keys(rates).map((k) => [k, k === 'EXTRA1' ? 4 : k === 'POSITION' ? 2 : 1])))}>Low bandwidth</Button><Button size="sm" variant="primary" icon={<Save size={13} />} onClick={() => { v.streamRates = rates; v.requestStreams(rates); toast('ok', 'Stream rates applied') }}>Apply</Button></>}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 280px), 1fr))', gap: '12px 24px' }}>
        {STREAMS.map(([k, d]) => (
          <div key={k} className="col" style={{ gap: 3, minWidth: 0 }}>
            <div className="row" style={{ gap: 8, alignItems: 'baseline' }}>
              <span className="small mono bold grow" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{k}</span>
              <span className="mono small" style={{ flex: 'none', minWidth: 52, textAlign: 'right' }}>{rates[k] ?? 0} Hz</span>
            </div>
            <div className="tiny dim" style={{ lineHeight: 1.35 }}>{d}</div>
            <input type="range" min={0} max={50} value={rates[k] ?? 0} onChange={(e) => setRates({ ...rates, [k]: +e.target.value })} aria-label={`${k} rate`} />
          </div>
        ))}
      </div>
      <div className="sep" />
      <div className="row wrap"><b className="small">Single message interval</b>
        <Select value={msg} onChange={setMsg} options={Object.keys(MSG_ID).sort().map((n) => ({ value: n, label: n }))} />
        <NumberInput value={hz} min={0} max={200} onChange={setHz} unit="Hz" />
        <Button size="sm" onClick={() => v.setMessageRate((MSG_ID as any)[msg], hz).then((r) => toast(r.ok ? 'ok' : 'warn', `${msg} @ ${hz} Hz`, r.resultName)).catch((e) => toast('crit', 'Set interval', e.message))}>Set</Button>
      </div>
      <MessageRates />
    </Section>
  )
}

/** The measured rate of each incoming message, as shown (one decimal): its own component, so the live rates never
 *  re-render the stream-rate sliders or the message list of the interval picker. */
function MessageRates() {
  const msgs = useV((_s, x) => [...x.messages.entries()].map(([k, r]) => ({ k, hz: Math.round(r.hz * 10) / 10 })).sort((a, b) => b.hz - a.hz || a.k.localeCompare(b.k)).slice(0, 40), { hz: 1, eq: (a, b) => a.length === b.length && a.every((m, i) => m.k === b[i].k && m.hz === b[i].hz) }) ?? []
  return <div className="row wrap" style={{ gap: 4, marginTop: 8 }}>{msgs.map((m) => <span key={m.k} className="badge mono tiny">{m.k} {m.hz.toFixed(1)}</span>)}</div>
}

/** SiK radio configurator. Needs the radio's serial port free (disconnect the MAVLink link on it first). */
function SikConfig() {
  const [ports, setPorts] = useState<PortInfo[]>([])
  const [port, setPort] = useState('')
  const [baud, setBaud] = useState(57600)
  const [sess, setSess] = useState<{ s: SikSession; t: ReturnType<typeof makeTransport> } | null>(null)
  const [local, setLocal] = useState<SikInfo | null>(null)
  const [remote, setRemote] = useState<SikInfo | null>(null)
  const [edits, setEdits] = useState<Record<string, number>>({})
  const [busy, setBusy] = useState('')
  const [region, setRegion] = useState('')
  const [both, setBoth] = useState(true)
  useEffect(() => { listPorts().then((p) => { setPorts(p); if (p[0]) setPort(p[0].path) }) }, [])
  const serialOk = isWebSerialSupported()
  useEffect(() => () => { sess?.t.close() }, [sess])
  const inUse = gcs.links.some((l) => (l.config as any).path === port)
  const open = async () => {
    setBusy('Entering AT command mode…')
    try {
      const t = makeTransport({ type: 'serial', path: port, baud })
      await t.open()
      const s = new SikSession(t)
      await s.enter()
      setSess({ s, t })
      setLocal(await s.info())
      setRemote(await s.info(true).catch(() => null))
    } catch (e) { toast('crit', 'SiK radio', (e as Error).message) } finally { setBusy('') }
  }
  const close = async () => { if (sess) { await sess.s.exit().catch(() => {}); await sess.t.close() } setSess(null); setLocal(null); setRemote(null) }
  const write = async () => {
    if (!sess || !local) return
    const changes = Object.entries(edits).map(([name, value]) => ({ name, value, index: local.params.find((p) => p.name === name)!.index }))
    if (!(await confirmDialog({ title: 'Write radio settings?', message: changes.map((c) => `${c.name} = ${c.value}`).join('\n') + (both && remote ? '\n\nApplied to the remote radio first, then the local one, so they stay linked.' : ''), risk: 'risky', actor: 'user' }))) return
    setBusy('Writing…')
    try {
      if (both && remote) { for (const c of changes) await sess.s.set(c.index, c.value, true); await sess.s.save(true) }
      for (const c of changes) await sess.s.set(c.index, c.value)
      await sess.s.save()
      toast('ok', 'Radio settings saved', 'Radios rebooted with new settings.')
      setEdits({})
      await sess.s.enter(); setLocal(await sess.s.info()); setRemote(await sess.s.info(true).catch(() => null))
    } catch (e) { toast('crit', 'SiK write', (e as Error).message) } finally { setBusy('') }
  }
  const applyRegion = (id: string) => {
    setRegion(id)
    const r = SIK_REGIONS.find((x) => x.id === id)
    if (r && local) setEdits({ ...edits, ...Object.fromEntries(regionChanges(local.params, r).map((c) => [c.name, c.value])) })
  }
  return (
    <Section title={<><Radio size={16} />SiK telemetry radio</>} sub="3DR / RFD900 / HolyBro SiK firmware · hardware-verified: pending">
      {!serialOk ? <div className="dim small">Web Serial requires Chrome or Edge over HTTPS (or localhost).</div> : !sess ? (
        <div className="row wrap">
          <Button size="sm" onClick={() => requestPort().then((p) => { setPorts((prev) => [...prev.filter((x) => x.path !== p.path), p]); setPort(p.path) }).catch((e) => toast('warn', 'Web Serial', e.message))}>Select radio…</Button>
          <Select value={port} onChange={setPort} options={ports.map((p) => ({ value: p.path, label: portLabel(p) }))} />
          <Select value={baud} onChange={(x) => setBaud(Number(x))} options={[57600, 115200, 38400, 19200, 9600].map((b) => ({ value: b, label: `${b}` }))} />
          <Button variant="primary" disabled={!port || inUse || !!busy} onClick={open} tip={inUse ? 'Disconnect the MAVLink link on this port first' : undefined}>{busy || 'Read radio'}</Button>
          {inUse && <span className="tiny warn">Port is in use by a MAVLink link.</span>}
        </div>
      ) : (
        <div className="col">
          <div className="row"><b className="grow">{local?.version} <span className="dim small">{local?.board}</span></b>{remote ? <span className="badge ok">remote linked</span> : <span className="badge warn">no remote</span>}<Button size="sm" onClick={close}>Close</Button></div>
          <div className="row wrap"><span className="small dim">Region preset</span><Select value={region} onChange={applyRegion} options={[{ value: '', label: 'Choose region…' }, ...SIK_REGIONS.map((r) => ({ value: r.id, label: r.label }))]} />{region && <span className="tiny dim">{SIK_REGIONS.find((r) => r.id === region)?.note} Check local regulations.</span>}</div>
          <div className="cc-table-scroll"><table className="tbl"><thead><tr><th>Parameter</th><th>Local</th><th>Remote</th><th>New</th></tr></thead>
            <tbody>{local?.params.map((p) => {
              const r = remote?.params.find((x) => x.name === p.name)
              return <tr key={p.name}><td className="mono small">S{p.index} {p.name}</td><td className="mono">{p.value}</td><td className={cls('mono', r && r.value !== p.value && 'warn')}>{r?.value ?? '—'}</td><td><NumberInput value={edits[p.name] ?? p.value} onCommit={(x) => setEdits(x === p.value ? Object.fromEntries(Object.entries(edits).filter(([k]) => k !== p.name)) : { ...edits, [p.name]: x })} /></td></tr>
            })}</tbody></table></div>
          <div className="row"><Toggle on={both} onChange={setBoth} label="Apply to both radios" /><div className="grow" />{busy && <Progress indet />}<Button variant="primary" disabled={!Object.keys(edits).length || !!busy} onClick={write}>Write {Object.keys(edits).length} change(s)</Button></div>
        </div>
      )}
    </Section>
  )
}

export default function TelemetryTab() {
  const v = useActiveVehicle()
  useParamsRev()
  return (
    <div className="col" style={{ gap: 12 }}>
      <LinkHealth />
      {v && <StreamRates />}
      <SikConfig />
      {v && <ParamSection title="Telemetry ports (vehicle side)" params={['SERIAL1_PROTOCOL', 'SERIAL1_BAUD', 'SERIAL2_PROTOCOL', 'SERIAL2_BAUD', 'SR1_EXTRA1', 'SR1_POSITION', 'SR1_EXT_STAT', 'SR1_EXTRA3', 'SR1_RC_CHAN', 'SR1_RAW_SENS', 'SR2_EXTRA1', 'SR2_POSITION', 'TELEM_DELAY', 'MAV_OPTIONS', 'MAV_TELEM_DELAY', 'MAV_0_RATE', 'MAV_1_RATE', 'MAV_0_MODE', 'MAV_1_MODE']} />}
      {!v && <NeedVehicle what="vehicle telemetry settings">{null}</NeedVehicle>}
    </div>
  )
}
