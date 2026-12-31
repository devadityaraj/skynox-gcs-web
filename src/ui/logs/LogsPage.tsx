import { useState } from 'react'
import { FileDown, FolderOpen, Play, FileArchive, FileText, CheckCircle2, AlertTriangle, XCircle } from 'lucide-react'
import { Button, Empty, Kv, Section, cls } from '../components/ui'
import { useLogs, openLocalLog, exportLoaded, flightDataPackage, replayLoadedLog } from './logService'
import { bus } from '../state/commands'
import { toast } from '../state/app'
import { fmtDuration } from '../../core/units'

const SEV = {
  ok: { icon: CheckCircle2, cls: 'ok' },
  info: { icon: CheckCircle2, cls: 'info' },
  warning: { icon: AlertTriangle, cls: 'warn' },
  critical: { icon: XCircle, cls: 'crit' },
} as const

export default function LogsPage() {
  const { loaded, busy, error } = useLogs()
  const [selected, setSelected] = useState('')

  const types = loaded ? [...loaded.data.types.values()].sort((a, b) => a.name.localeCompare(b.name)) : []
  const activeSeries = loaded ? loaded.data.types.get(selected) ?? types[0] : undefined

  return (
    <div className="col" style={{ gap: 12 }}>
      <Section
        title={<><FileDown size={16} />Logs & Analysis</>}
        sub="Open local DataFlash (.BIN / .log) or telemetry (.tlog) files directly in your browser — nothing is uploaded."
        right={
          <div className="row wrap">
            <Button variant="primary" size="sm" icon={<FolderOpen size={14} />} busy={busy} onClick={() => openLocalLog()}>Open log file…</Button>
            {loaded?.data.kind === 'tlog' && <Button size="sm" icon={<Play size={14} />} onClick={() => replayLoadedLog()}>Replay</Button>}
            {loaded && <Button size="sm" icon={<FileText size={14} />} onClick={() => bus.run('logs.flightReport').catch((e) => toast('crit', 'Report', e.message))}>PDF report</Button>}
            {loaded && <Button size="sm" icon={<FileArchive size={14} />} onClick={() => flightDataPackage().then((m) => toast('ok', 'Package saved', m)).catch((e) => toast('crit', 'Package', e.message))}>Export zip</Button>}
          </div>
        }
      >
        {error && <div className="small crit" style={{ marginBottom: 8 }}>{error}</div>}
        {!loaded ? (
          <Empty icon={<FileDown size={30} />} title="No flight log open">
            Choose a <b>.BIN</b>, <b>.log</b>, or <b>.tlog</b> file from your computer to analyze vibration, battery, GPS, modes, and export CSV / KML / GPX / MAT.
          </Empty>
        ) : (
          <div className="col" style={{ gap: 12 }}>
            <div className="grid4">
              <div className="card"><div className="label">File</div><div className="t-card ellipsis">{loaded.name}</div><div className="tiny dim">{loaded.data.kind.toUpperCase()}</div></div>
              <div className="card"><div className="label">Duration</div><div className="t-card mono">{fmtDuration(loaded.analysis.summary.duration)}</div></div>
              <div className="card"><div className="label">Max altitude / speed</div><div className="t-card mono">{loaded.analysis.summary.maxAlt.toFixed(1)} m · {loaded.analysis.summary.maxSpeed.toFixed(1)} m/s</div></div>
              <div className="card"><div className="label">Distance</div><div className="t-card mono">{loaded.analysis.summary.distance.toFixed(0)} m</div></div>
            </div>
            <div className="row wrap">
              <Button size="sm" onClick={() => exportLoaded('kml')}>Export KML</Button>
              <Button size="sm" onClick={() => exportLoaded('gpx')}>Export GPX</Button>
              <Button size="sm" onClick={() => exportLoaded('mat')}>Export MAT</Button>
              {activeSeries && <Button size="sm" onClick={() => exportLoaded('csv', activeSeries.name)}>Export {activeSeries.name} CSV</Button>}
            </div>
            {loaded.analysis.findings.length > 0 && (
              <div className="col" style={{ gap: 6 }}>
                <div className="label">Findings</div>
                {loaded.analysis.findings.map((f, i) => {
                  const S = SEV[f.severity]
                  return (
                    <div key={i} className="card row" style={{ marginTop: 0, alignItems: 'flex-start' }}>
                      <S.icon size={16} className={S.cls} style={{ flex: 'none', marginTop: 2 }} />
                      <div className="grow">
                        <div className="row"><b className="small">{f.title}</b><span className={cls('badge', S.cls)}>{f.area}</span></div>
                        <div className="tiny dim">{f.detail}</div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
            <div className="grid2">
              <div className="card col" style={{ maxHeight: 280, overflow: 'auto', gap: 4 }}>
                <div className="label">Message types ({types.length})</div>
                {types.map((s) => (
                  <button key={s.name} className={cls('btn sm ghost', activeSeries?.name === s.name && 'active')} style={{ justifyContent: 'space-between' }} onClick={() => setSelected(s.name)}>
                    <span className="mono">{s.name}</span><span className="tiny dim">{s.length.toLocaleString()} rows</span>
                  </button>
                ))}
              </div>
              <div className="card col" style={{ maxHeight: 280, overflow: 'auto', gap: 4 }}>
                <div className="label">{activeSeries ? `${activeSeries.name} summary` : 'Details'}</div>
                <Kv k="Modes" v={loaded.analysis.summary.modes.join(', ') || '—'} />
                <Kv k="Messages" v={loaded.analysis.summary.messageCount} />
                <Kv k="Min voltage" v={loaded.analysis.summary.minVolt !== null ? `${loaded.analysis.summary.minVolt.toFixed(2)} V` : '—'} />
                <Kv k="Peak vibration" v={loaded.analysis.summary.maxVibe !== null ? `${loaded.analysis.summary.maxVibe.toFixed(1)} m/s²` : '—'} />
                {activeSeries && <Kv k="Columns" v={Object.keys(activeSeries.num).concat(Object.keys(activeSeries.str)).join(', ') || '—'} mono={false} />}
              </div>
            </div>
          </div>
        )}
      </Section>
    </div>
  )
}
