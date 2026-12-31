// Flight log store, analysis & export commands for Skynox GCS Web App.
import { create } from 'zustand'
import { zipSync, strToU8 } from 'fflate'
import { parseDataflash, type LogData } from '../../core/logs/dataflash'
import { analyze, type LogAnalysis } from '../../core/logs/analysis'
import { detectLog, seriesCsv, logKml, logGpx, logMat } from '../../core/logs/export'
import { parseTlog } from '../../core/mavlink'
import { bus } from '../state/commands'
import { toast, useApp, gcs } from '../state/app'
import { openFile, saveAs, files } from '../platform/bridge'
import { connect } from '../services/connection'
import { registerReplayData } from '../platform/transports'

export interface LoadedLog {
  name: string
  path?: string
  raw: Uint8Array
  data: LogData
  summary: LogAnalysis['summary']
  analysis: LogAnalysis
}

interface LogStore {
  loaded: LoadedLog | null
  busy: boolean
  error: string
}

export const useLogs = create<LogStore>(() => ({ loaded: null, busy: false, error: '' }))

function tlogToLogData(name: string, raw: Uint8Array): LogData {
  const pkts = parseTlog(raw)
  const types = new Map<string, any>()
  const start = pkts[0]?.time ?? 0
  const end = pkts[pkts.length - 1]?.time ?? start
  const messages: { time: number; text: string }[] = []
  for (const p of pkts) {
    const t = (p.time - start) / 1000
    let s = types.get(p.name)
    if (!s) { s = { name: p.name, cols: [], time: [], num: {}, str: {}, length: 0 }; types.set(p.name, s) }
    s.time.push(t)
    const msg = p.msg as Record<string, any>
    for (const [k, v] of Object.entries(msg)) {
      if (typeof v === 'number') (s.num[k] ??= []).push(v)
      else if (typeof v === 'string') (s.str[k] ??= []).push(v)
    }
    s.length++
    if (p.name === 'STATUSTEXT' && typeof msg.text === 'string') messages.push({ time: t, text: msg.text })
  }
  return { kind: 'tlog', name, duration: Math.max(0, (end - start) / 1000), startUtc: start, types, messages, modes: [] }
}

export async function openLocalLog() {
  const f = await openFile([{ name: 'Flight logs', extensions: ['bin', 'BIN', 'log', 'tlog'] }])
  if (!f) return null
  useLogs.setState({ busy: true, error: '' })
  try {
    const kind = detectLog(f.name, f.data)
    const data = kind === 'tlog' ? tlogToLogData(f.name, f.data) : parseDataflash(f.data)
    data.name = f.name
    const analysis = analyze(data)
    const loaded: LoadedLog = { name: f.name, path: f.path, raw: f.data, data, summary: analysis.summary, analysis }
    useLogs.setState({ loaded, busy: false })
    toast('ok', 'Log loaded', `${f.name} · ${data.types.size} message types`)
    return loaded
  } catch (e) {
    const msg = (e as Error).message
    useLogs.setState({ busy: false, error: msg })
    toast('crit', 'Could not open log', msg)
    return null
  }
}

export async function replayLoadedLog() {
  const l = useLogs.getState().loaded
  if (!l || l.data.kind !== 'tlog') {
    toast('warn', 'Open a .tlog file', 'Live flight replay requires a telemetry log (.tlog).')
    return
  }
  const key = l.path ?? `webfile:replay-${Date.now().toString(36)}-${l.name}`
  registerReplayData(key, l.raw)
  await connect({ type: 'replay', path: key, speed: 1, label: `Replay ${l.name}` })
  useApp.setState({ replayActive: true })
  useApp.getState().open('replay')
}

export async function exportLoaded(fmt: 'csv' | 'kml' | 'gpx' | 'mat', seriesName?: string) {
  const l = useLogs.getState().loaded
  if (!l) return toast('warn', 'No log open')
  const base = l.name.replace(/\.\w+$/, '')
  if (fmt === 'kml') return saveAs(`${base}.kml`, logKml(l.data, l.name))
  if (fmt === 'gpx') return saveAs(`${base}.gpx`, logGpx(l.data, l.name))
  if (fmt === 'mat') return saveAs(`${base}.mat`, logMat(l.data, seriesName ? [seriesName] : undefined))
  const s = seriesName ? l.data.types.get(seriesName) : [...l.data.types.values()][0]
  if (!s) return toast('warn', 'Series not found')
  return saveAs(`${base}_${s.name}.csv`, seriesCsv(s))
}

export async function flightDataPackage() {
  const l = useLogs.getState().loaded
  if (!l) throw new Error('Open a flight log first (Logs & Analysis).')
  const base = l.name.replace(/\.\w+$/, '')
  const entries: Record<string, Uint8Array> = {
    [l.name]: l.raw,
    'analysis.json': strToU8(JSON.stringify(l.analysis, null, 2)),
  }
  if (l.data.types.has('GPS')) {
    entries[`${base}.kml`] = strToU8(logKml(l.data, l.name))
    entries[`${base}.gpx`] = strToU8(logGpx(l.data, l.name))
  }
  const v = gcs.active
  if (v?.params.list.length) {
    entries['params.json'] = strToU8(JSON.stringify(Object.fromEntries(v.params.list.map((p) => [p.name, p.value])), null, 2))
  }
  const zip = zipSync(entries)
  await saveAs(`${base}_flight_package.zip`, zip)
  return `Saved ${base}_flight_package.zip`
}

function reportHtml(l: LoadedLog): string {
  const { summary: s, findings } = l.analysis
  const rows = findings.map((f) => `<tr><td><strong>${f.area}</strong></td><td>${f.severity.toUpperCase()}</td><td>${f.title}</td><td>${f.detail}</td></tr>`).join('')
  return `<!doctype html><html><head><meta charset="utf-8"><title>Flight Report — ${l.name}</title>
  <style>body{font-family:system-ui,sans-serif;padding:24px;color:#111}h1{margin:0 0 4px}table{width:100%;border-collapse:collapse;margin-top:16px}td,th{border:1px solid #ddd;padding:8px;text-align:left;font-size:13px}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin:16px 0}.card{border:1px solid #ddd;border-radius:8px;padding:10px}.val{font-size:18px;font-weight:700}</style>
  </head><body><h1>Skynox GCS Flight Report</h1><div>${l.name}</div>
  <div class="grid">
    <div class="card"><div>Duration</div><div class="val">${s.duration.toFixed(1)} s</div></div>
    <div class="card"><div>Max altitude</div><div class="val">${s.maxAlt.toFixed(1)} m</div></div>
    <div class="card"><div>Max speed</div><div class="val">${s.maxSpeed.toFixed(1)} m/s</div></div>
    <div class="card"><div>Distance</div><div class="val">${s.distance.toFixed(0)} m</div></div>
  </div>
  <table><thead><tr><th>Area</th><th>Severity</th><th>Finding</th><th>Detail</th></tr></thead><tbody>${rows}</tbody></table>
  </body></html>`
}

bus.registerAll([
  { id: 'logs.analyzeLatest', title: 'Analyze loaded flight log', description: 'Summarize and inspect the currently loaded flight log.', category: 'read', risk: 'safe',
    run: async () => {
      const l = useLogs.getState().loaded
      if (!l) { useApp.getState().openCC('logs'); return 'No log loaded yet — opened Logs & Analysis so you can pick a .BIN or .tlog file.' }
      return { name: l.name, summary: l.analysis.summary, findings: l.analysis.findings }
    } },
  { id: 'logs.downloadNew', title: 'Open flight logs', description: 'Open the Logs & Analysis page to load or analyze a flight log.', category: 'ui', risk: 'safe',
    run: async () => { useApp.getState().openCC('logs'); return 'Opened Logs & Analysis.' } },
  { id: 'logs.flightReport', title: 'Print flight report (PDF)', description: 'Open a printable flight report for the loaded log.', category: 'read', risk: 'safe',
    run: async () => {
      const l = useLogs.getState().loaded
      if (!l) throw new Error('Open a flight log first in Logs & Analysis.')
      await files.pdf(reportHtml(l), `${l.name}-report.pdf`)
      return 'Opened print preview for PDF report.'
    } },
  { id: 'logs.package', title: 'Export Flight Data Package', description: 'Bundle log, analysis, track, and params into a zip download.', category: 'read', risk: 'safe',
    run: () => flightDataPackage() },
])
