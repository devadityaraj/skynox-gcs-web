import { useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { Video, X, Plus, Settings2, Maximize2, Minimize2, Circle, Square, Camera, Trash2, Grid2x2, PictureInPicture2, Expand, Play, Loader2, RefreshCw } from 'lucide-react'
import { Button, Modal, Select, Toggle, Empty, ErrorState, Progress, cls } from '../components/ui'
import { useApp, toast, gcs } from '../state/app'
import { useSettings, type VideoFeedConfig } from '../state/settings'
import { ipc, isDesktop, files, paths, saveAs } from '../platform/bridge'
import { useV } from '../hooks/useVehicle'
import { alpha, token } from '../theme/themes'
import { backoffMs, nextAttempt, ipcError, endedMessage, stampName, INIT_CAP, concat, initEnd, codecFrom, liveEdge, trimRange } from './videoLogic'
import './video.css'

const MAX_FEEDS = 5
const PALETTES: Record<string, string> = { none: 'none', white: 'grayscale(1) contrast(1.2)', black: 'grayscale(1) invert(1) contrast(1.2)', ironbow: 'grayscale(1) sepia(1) saturate(5) hue-rotate(-30deg) contrast(1.3)', rainbow: 'grayscale(1) sepia(1) saturate(8) hue-rotate(180deg)', night: 'grayscale(1) sepia(1) hue-rotate(60deg) saturate(4) brightness(1.2)' }

/** Tiles that failed because FFmpeg was missing restart through this after a successful install. */
const ffmpegInstalled = new Set<() => void>()
export const notifyFfmpegInstalled = () => ffmpegInstalled.forEach((f) => f())
let seq = 0

/** One playback attempt. `fail` ends it (once): retry=false shows an error instead of reconnecting. */
interface Session { say: (msg: string) => void; fail: (msg: string, retry?: boolean, code?: 'noff' | 'codec') => void }

/** FFmpeg → fragmented MP4 → Media Source Extensions. Returns the cleanup. */
function playMse(v: HTMLVideoElement, feed: VideoFeedConfig, s: Session) {
  if (!isDesktop) { s.fail('RTSP, UDP, and SRT streams are available on the Skynox GCS Desktop App only. Use USB camera, WebRTC (WHEP), or MJPEG on the web.', false); return () => {} }
  const id = `${feed.id}-${Date.now()}-${++seq}`, ms = new MediaSource(), url = URL.createObjectURL(ms)
  const queue: Uint8Array[] = []
  let sb: SourceBuffer | null = null, head: Uint8Array | null = null, quotaRetried = false
  const stopFf = () => { ipc.invoke('video:stop', id).catch(() => {}) }
  const codecFail = (codec: string | null) => { stopFf(); s.fail(`This PC can't decode ${codec ?? 'this video codec'}. Turn on "Transcode" for this feed.`, false, 'codec') }
  // Called whenever the SourceBuffer is idle: trim first (its updateend pumps again), then append the next chunk.
  const pump = () => {
    if (!sb || sb.updating || ms.readyState !== 'open') return
    const b = v.buffered, start = b.length ? b.start(0) : 0
    try {
      const cut = b.length ? trimRange(start, v.currentTime) : null
      if (cut) return sb.remove(...cut)
      if (queue.length) { sb.appendBuffer(queue[0] as BufferSource); queue.shift(); quotaRetried = false }
    } catch (e) {
      const cut = (e as DOMException).name === 'QuotaExceededError' && !quotaRetried && b.length ? trimRange(start, v.currentTime, true) : null
      if (!cut) return s.fail(`Video decoder: ${(e as Error).message}`)
      quotaRetried = true // the chunk stays queued and is retried once after this removal
      try { sb.remove(...cut) } catch (e2) { s.fail(`Video decoder: ${(e2 as Error).message}`) }
    }
  }
  const onUpdated = () => { const b = v.buffered, seek = b.length ? liveEdge(b.end(b.length - 1), v.currentTime) : null; if (seek !== null) v.currentTime = seek; pump() }
  const offData = ipc.on('video:data', (fid: string, d: Uint8Array) => {
    if (fid !== id) return
    const chunk = new Uint8Array(d)
    if (sb) { queue.push(chunk); return pump() }
    head = head ? concat([head, chunk]) : chunk
    const end = initEnd(head)
    if (end < 0 && head.length < INIT_CAP) return
    if (end <= 0) return s.fail('FFmpeg sent no playable video header.')
    const codec = codecFrom(head.subarray(0, end)), mime = `video/mp4; codecs="${codec}"`
    if (!codec || !MediaSource.isTypeSupported(mime)) return codecFail(codec)
    try { sb = ms.addSourceBuffer(mime) } catch (e) { return (e as DOMException).name === 'NotSupportedError' ? codecFail(codec) : s.fail(`Video decoder: ${(e as Error).message}`) }
    sb.mode = 'sequence'
    sb.addEventListener('updateend', onUpdated)
    sb.addEventListener('error', () => s.fail('The video decoder rejected the stream.'))
    queue.push(head); head = null
    pump()
    v.play().catch(() => {})
  })
  const offEnd = ipc.on('video:ended', (fid: string, code: number | null, tail: string) => { if (fid === id) s.fail(endedMessage(code, tail)) })
  const onOpen = () => {
    s.say('Starting FFmpeg…')
    ipc.invoke('video:start', id, { url: feed.url, transcode: feed.transcode, ffmpeg: useSettings.getState().video.ffmpegPath || undefined })
      .then(() => s.say('Waiting for video…'), (e) => { const m = ipcError(e), noff = /FFmpeg not found/i.test(m); s.fail(m, !noff, noff ? 'noff' : undefined) })
  }
  ms.addEventListener('sourceopen', onOpen, { once: true })
  v.src = url
  return () => { offData(); offEnd(); ms.removeEventListener('sourceopen', onOpen); stopFf(); URL.revokeObjectURL(url); v.removeAttribute('src'); v.load() }
}

function playWhep(v: HTMLVideoElement, feed: VideoFeedConfig, s: Session) {
  const pc = new RTCPeerConnection(), media = new MediaStream(), ac = new AbortController()
  let location: string | null = null, grace: ReturnType<typeof setTimeout> | undefined
  pc.addTransceiver('video', { direction: 'recvonly' }); pc.addTransceiver('audio', { direction: 'recvonly' })
  // own MediaStream: e.streams[0] is undefined when the server sends tracks without an msid
  pc.ontrack = (e) => { media.addTrack(e.track); if (v.srcObject !== media) v.srcObject = media; v.play().catch(() => {}) }
  pc.onconnectionstatechange = () => {
    clearTimeout(grace)
    if (pc.connectionState === 'failed') s.fail('WebRTC connection failed.')
    else if (pc.connectionState === 'disconnected') grace = setTimeout(() => s.fail('WebRTC connection lost.'), 5000)
  }
  const del = () => { if (location) fetch(new URL(location, feed.url), { method: 'DELETE' }).catch(() => {}) }
  ;(async () => {
    s.say('Negotiating…')
    await pc.setLocalDescription(await pc.createOffer())
    await new Promise<void>((r) => { if (pc.iceGatheringState === 'complete') r(); else { pc.onicegatheringstatechange = () => pc.iceGatheringState === 'complete' && r(); setTimeout(r, 2000) } })
    const res = await fetch(feed.url, { method: 'POST', headers: { 'Content-Type': 'application/sdp' }, body: pc.localDescription!.sdp, signal: ac.signal })
    if (!res.ok) throw new Error(`server answered HTTP ${res.status}`)
    location = res.headers.get('location')
    if (ac.signal.aborted) return del()
    await pc.setRemoteDescription({ type: 'answer', sdp: await res.text() })
  })().catch((e) => { if (!ac.signal.aborted) s.fail(`WebRTC: ${(e as Error).message}`) })
  return () => { ac.abort(); clearTimeout(grace); pc.onconnectionstatechange = null; pc.close(); media.getTracks().forEach((t) => t.stop()); v.srcObject = null; del() }
}

function playUvc(v: HTMLVideoElement, feed: VideoFeedConfig, s: Session) {
  let stream: MediaStream | null = null, gone = false
  navigator.mediaDevices.getUserMedia({ video: feed.deviceId ? { deviceId: { exact: feed.deviceId }, width: 1920, height: 1080 } : true, audio: false })
    .then((m) => {
      if (gone) return m.getTracks().forEach((t) => t.stop()) // cleaned up while the camera was opening
      stream = m
      m.getVideoTracks().forEach((t) => t.addEventListener('ended', () => s.fail('Camera disconnected.')))
      v.srcObject = m; v.play().catch(() => {})
    })
    .catch((e: DOMException) => s.fail(`Camera: ${e.message}`, e.name !== 'NotAllowedError'))
  return () => { gone = true; stream?.getTracks().forEach((t) => t.stop()); v.srcObject = null }
}

function Osd() {
  const d = useV((s) => ({ mode: s.mode, armed: s.armed, alt: s.pos.relAlt, gs: s.vfr.groundspeed, bat: s.battery[0]?.voltage, pct: s.battery[0]?.remaining, hdg: s.vfr.heading }), { hz: 5 })
  if (!d) return null
  return (
    <div className="vid-osd">
      <span>{d.armed ? 'ARMED' : 'DISARMED'} · {d.mode}</span>
      <span>ALT {Number.isFinite(d.alt) ? d.alt.toFixed(1) : '—'} m · GS {d.gs.toFixed(1)} m/s · HDG {Math.round(d.hdg)}°</span>
      <span>{d.bat ? `${d.bat.toFixed(1)} V${d.pct >= 0 ? ` ${d.pct}%` : ''}` : ''}</span>
      <div className="vid-cross" />
    </div>
  )
}

function osdText() {
  const v = gcs.active
  if (!v) return []
  const s = v.state
  return [`${s.armed ? 'ARMED' : 'DISARMED'}  ${s.mode}`, `ALT ${Number.isFinite(s.pos.relAlt) ? s.pos.relAlt.toFixed(1) : '-'} m  GS ${s.vfr.groundspeed.toFixed(1)} m/s  HDG ${Math.round(s.vfr.heading)}`, s.battery[0] ? `BAT ${s.battery[0].voltage.toFixed(1)} V` : '', s.pos.valid ? `${s.pos.lat.toFixed(6)}, ${s.pos.lon.toFixed(6)}` : '', new Date().toLocaleString()]
}

type TileState = { k: 'connecting' | 'live' | 'retry' | 'error' | 'stopped'; msg?: string; attempt?: number; at?: number; code?: 'noff' | 'codec' }

export function FeedTile({ feed, big, onBig }: { feed: VideoFeedConfig; big: boolean; onBig: () => void }) {
  const video = useRef<HTMLVideoElement>(null), img = useRef<HTMLImageElement>(null)
  const [st, setSt] = useState<TileState>({ k: 'connecting' })
  const [gen, setGen] = useState(0)
  const [, tick] = useState(0)
  const [rec, setRec] = useState<MediaRecorder | null>(null)
  const [osd, setOsd] = useState(true)
  const stRef = useRef(st); stRef.current = st
  const r = useRef({ attempt: 0, liveAt: 0, timer: undefined as ReturnType<typeof setTimeout> | undefined, first: true, gone: false })
  const active = st.k === 'connecting' || st.k === 'live'
  // Reconnect state machine: every failure while the feed is on schedules a retry with backoff; only Stop (or
  // disabling / removing the feed) ends it. Errors a retry can't fix (codec, FFmpeg missing) wait for the user.
  const restart = (reset = false) => { clearTimeout(r.current.timer); if (reset) r.current.attempt = 0; r.current.liveAt = 0; setSt({ k: 'connecting' }); setGen((g) => g + 1) }
  const fail = (msg: string, retry = true, code?: TileState['code']) => {
    const x = r.current
    clearTimeout(x.timer)
    if (!retry) return setSt({ k: 'error', msg, code })
    x.attempt = nextAttempt(x.attempt, x.liveAt ? Date.now() - x.liveAt : 0); x.liveAt = 0
    const ms = backoffMs(x.attempt)
    setSt({ k: 'retry', msg, attempt: x.attempt, at: Date.now() + ms })
    x.timer = setTimeout(restart, ms)
  }
  const stop = () => { clearTimeout(r.current.timer); setSt({ k: 'stopped' }) }
  /** "Live" only once a frame has actually decoded. */
  const live = () => { if (stRef.current.k === 'connecting') { r.current.liveAt = Date.now(); setSt({ k: 'live' }) } }
  useEffect(() => {
    const v = video.current
    if (!active || !v || feed.kind === 'http-mjpeg') return // MJPEG: the <img> below is the whole player
    let alive = true
    const s: Session = { say: (msg) => { if (alive) setSt((p) => (p.k === 'connecting' ? { k: 'connecting', msg } : p)) }, fail: (msg, retry, code) => { if (alive) { alive = false; fail(msg, retry, code) } } }
    // decode / unsupported-source errors on an FFmpeg copy feed won't fix themselves: offer Transcode instead of retrying
    const onErr = () => {
      const why = v.error?.message ? `: ${v.error.message}` : '.'
      if ((v.error?.code === 3 || v.error?.code === 4) && !feed.transcode && feed.kind !== 'webrtc-whep' && feed.kind !== 'uvc') s.fail(`This PC can't decode this stream${why} Turn on "Transcode" for this feed.`, false, 'codec')
      else s.fail(`Video playback error${why}`)
    }
    v.addEventListener('error', onErr)
    const end = feed.kind === 'webrtc-whep' ? playWhep(v, feed, s) : feed.kind === 'uvc' ? playUvc(v, feed, s) : playMse(v, feed, s)
    return () => { alive = false; v.removeEventListener('error', onErr); end() }
  }, [active, gen])
  // a changed source (URL applied, kind, transcode, camera) starts over with a fresh backoff
  const cfg = `${feed.kind}|${feed.url}|${!!feed.transcode}|${feed.deviceId ?? ''}`
  useEffect(() => { if (r.current.first) r.current.first = false; else if (stRef.current.k !== 'stopped') restart(true) }, [cfg])
  useEffect(() => { if (st.k !== 'retry') return; const t = setInterval(() => tick((n) => n + 1), 500); return () => clearInterval(t) }, [st.k])
  useEffect(() => { const f = () => { if (stRef.current.code === 'noff') restart(true) }; ffmpegInstalled.add(f); r.current.gone = false; return () => { ffmpegInstalled.delete(f); clearTimeout(r.current.timer); r.current.gone = true } }, [])

  const filter = PALETTES[feed.palette ?? 'none'] ?? 'none'
  const look = useRef({ osd, filter }); look.current = { osd, filter } // read per frame, so toggles apply to a running recording
  const starting = useRef(false)
  const fileName = (ext: string) => stampName(feed.name, ext)
  const frameCanvas = () => {
    const src = () => (feed.kind === 'http-mjpeg' ? img.current : video.current) as (HTMLVideoElement & HTMLImageElement) | null
    const el = src()
    const w = el?.videoWidth || el?.naturalWidth || 1280, h = el?.videoHeight || el?.naturalHeight || 720
    const c = document.createElement('canvas'); c.width = w; c.height = h
    const ctx = c.getContext('2d')!
    /** Draws the current frame + OSD; false (canvas keeps the last frame) while the source has no frame. */
    const draw = () => {
      const e = src()
      if (!e || !(e.readyState >= 2 || (e.complete && e.naturalWidth > 0))) return false
      ctx.filter = look.current.filter; ctx.drawImage(e, 0, 0, w, h); ctx.filter = 'none'
      if (look.current.osd) { ctx.font = `${Math.round(h / 32)}px ${token('mono')}`; ctx.fillStyle = token('osd-text'); ctx.shadowColor = alpha(token('osd-shadow'), 0.9); ctx.shadowBlur = 4; osdText().forEach((l, i) => ctx.fillText(l, 16, 16 + (i + 1) * (h / 28))); ctx.shadowBlur = 0 }
      return true
    }
    return { c, draw }
  }
  const snapshot = async () => {
    try {
      const { c, draw } = frameCanvas()
      if (!draw()) { toast('warn', 'No video frame yet', 'Take the snapshot once the feed is live.'); return }
      const blob = await new Promise<Blob | null>((res) => { try { c.toBlob(res, 'image/png') } catch { res(null) } })
      if (!blob) { toast('warn', 'Snapshot not possible', 'This stream does not allow frame capture (cross-origin MJPEG without CORS).'); return }
      const data = new Uint8Array(await blob.arrayBuffer()), name = fileName('png')
      if (isDesktop) { const p = `${(await paths()).recordings}/${name}`; await files.write(p, data); toast('ok', 'Snapshot saved', p) } else await saveAs(name, data)
    } catch (e) { toast('crit', 'Snapshot failed', ipcError(e)) }
  }
  // Recording streams 1 s MediaRecorder chunks to disk through the main-process writer (stream:open/write/close),
  // so a long recording never sits in RAM. The browser preview has no disk access and downloads at the end.
  // Frames are drawn on a ~30 fps interval, not rAF: rAF pauses while the window is minimised (the main window has
  // backgroundThrottling off, so timers keep running).
  const toggleRec = async () => {
    if (rec) { if (rec.state !== 'inactive') rec.stop(); return }
    if (starting.current) return // a second click while the file is being opened
    starting.current = true
    let timer: ReturnType<typeof setInterval> | undefined, path: string | null = null, offErr = () => {}
    try {
      const { c, draw } = frameCanvas()
      const mr = new MediaRecorder(c.captureStream(30), { mimeType: MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm', videoBitsPerSecond: 8_000_000 })
      if (isDesktop) { path = `${(await paths()).recordings}/${fileName('webm')}`; await ipc.invoke('stream:open', path) }
      if (r.current.gone) { if (path) ipc.invoke('stream:close', path).catch(() => {}); return } // tile closed meanwhile
      const out = path, chunks: Blob[] = []
      let writes = Promise.resolve(), diskError = ''
      // main closed the file after a failed write (disk full, permission, disk too slow): stop here too
      offErr = ipc.on('stream:error', (e: { path: string; message: string }) => { if (out && e?.path === out) { diskError = e.message; if (mr.state !== 'inactive') mr.stop() } })
      mr.ondataavailable = (e) => { if (!e.data.size || diskError) return; if (out) writes = writes.then(async () => ipc.send('stream:write', out, new Uint8Array(await e.data.arrayBuffer()))); else chunks.push(e.data) }
      mr.onerror = () => toast('crit', 'Recording error', 'The recorder stopped; what was recorded so far is kept.')
      mr.onstop = async () => {
        clearInterval(timer); offErr(); setRec(null)
        try {
          if (diskError) toast('crit', `Recording stopped: ${diskError}`, out ?? undefined)
          else if (out) { await writes.finally(() => ipc.invoke('stream:close', out)); toast('ok', 'Recording saved (with OSD)', out) }
          else await saveAs(fileName('webm'), new Uint8Array(await new Blob(chunks).arrayBuffer()))
        } catch (e) { toast('crit', 'Recording not saved', ipcError(e)) }
      }
      mr.start(1000); draw(); timer = setInterval(draw, 33); setRec(mr)
    } catch (e) {
      clearInterval(timer); offErr()
      if (path) ipc.invoke('stream:close', path).catch(() => {})
      toast('crit', 'Could not start recording', ipcError(e))
    } finally { starting.current = false }
  }
  useEffect(() => () => { if (rec && rec.state !== 'inactive') rec.stop() }, [rec])
  const transcodeOn = () => useSettings.getState().setPath('video.feeds', useSettings.getState().video.feeds.map((f) => (f.id === feed.id ? { ...f, transcode: true } : f)))
  const left = st.k === 'retry' ? Math.max(0, Math.ceil((st.at! - Date.now()) / 1000)) : 0
  return (
    <div className={cls('vid-tile', big && 'big')}>
      {feed.kind === 'http-mjpeg' ? active && <img key={gen} ref={img} src={feed.url} style={{ filter }} onLoad={live} onError={() => fail('MJPEG stream unreachable.')} alt={feed.name} />
        : <video ref={video} muted playsInline autoPlay style={{ filter }} onLoadedData={live} onPlaying={live} />}
      {osd && st.k === 'live' && <Osd />}
      {rec && <span className="vid-rec badge crit"><Circle size={8} fill="currentColor" className="pulse" />REC</span>}
      {st.k !== 'live' && (
        <div className="vid-state">
          {st.k === 'connecting' && <div className="vid-chip row" role="status"><Loader2 size={14} className="vid-spin" /><span>{st.msg ?? 'Connecting…'}</span><Button size="xs" variant="ghost" onClick={stop}>Stop</Button></div>}
          {st.k === 'retry' && (
            <div className="vid-chip col">
              {/* live region holds only what changes per attempt; the ticking seconds are hidden from screen readers */}
              <div className="col vid-chip-text" role="status">
                <div className="row"><RefreshCw size={14} className="warn" /><b>Reconnecting<span aria-hidden="true"> in {left} s</span>… (attempt {st.attempt})</b></div>
                {st.msg && <div className="tiny dim vid-msg">{st.msg}</div>}
              </div>
              <div className="row"><Button size="xs" onClick={() => restart()}>Retry now</Button><Button size="xs" variant="ghost" onClick={stop}>Stop</Button></div>
            </div>
          )}
          {st.k === 'error' && (
            <ErrorState title={st.code === 'noff' ? 'FFmpeg not found' : st.code === 'codec' ? 'Video codec not supported' : `${feed.name} unavailable`} onRetry={() => restart(true)}>
              <div className="vid-msg">{st.msg}</div>
              {st.code === 'codec' && !feed.transcode && <Button size="xs" variant="primary" style={{ marginTop: 6 }} onClick={transcodeOn}>Turn on Transcode</Button>}
            </ErrorState>
          )}
          {st.k === 'stopped' && <div className="vid-chip row"><span className="dim">Feed stopped</span><Button size="xs" icon={<Play size={12} />} onClick={() => restart(true)}>Start</Button></div>}
        </div>
      )}
      <div className="vid-bar">
        <b className="small grow ellipsis">{feed.name}</b>
        <Button size="xs" variant="ghost" tip="OSD overlay" aria-pressed={osd} onClick={() => setOsd(!osd)}>OSD</Button>
        <Button size="xs" variant="ghost" tip="Snapshot" aria-label="Snapshot" icon={<Camera size={12} />} onClick={snapshot} />
        <Button size="xs" variant="ghost" tip={rec ? 'Stop recording' : 'Record (with OSD)'} aria-label={rec ? 'Stop recording' : 'Record'} icon={rec ? <Square size={12} /> : <Circle size={12} color="var(--crit)" />} onClick={toggleRec} />
        <Button size="xs" variant="ghost" tip={big ? 'Restore' : 'Enlarge'} aria-label={big ? 'Restore' : 'Enlarge'} icon={big ? <Minimize2 size={12} /> : <Maximize2 size={12} />} onClick={onBig} />
      </div>
    </div>
  )
}

/** URL field that applies on Enter, on blur or when the editor closes (Esc reverts), so typing never restarts FFmpeg
 * per keystroke. */
function UrlInput({ value, placeholder, onApply }: { value: string; placeholder: string; onApply: (v: string) => void }) {
  const [draft, setDraft] = useState(value)
  useEffect(() => setDraft(value), [value])
  const apply = () => { const v = draft.trim(); if (v !== value) onApply(v) }
  const last = useRef(apply); last.current = apply
  useEffect(() => () => last.current(), []) // closing the modal (backdrop, Esc elsewhere) can unmount before blur
  return <input className="input sm mono grow" aria-label="Stream URL" value={draft} placeholder={placeholder} onChange={(e) => setDraft(e.target.value)} onBlur={apply}
    onKeyDown={(e) => { if (e.key === 'Enter') apply(); else if (e.key === 'Escape' && draft !== value) { e.preventDefault(); setDraft(value) } }} />
}

function FeedEditor({ onClose }: { onClose: () => void }) {
  const feeds = useSettings((s) => s.video.feeds)
  const [cams, setCams] = useState<MediaDeviceInfo[]>([])
  useEffect(() => { navigator.mediaDevices?.enumerateDevices().then((d) => setCams(d.filter((x) => x.kind === 'videoinput'))).catch(() => {}) }, [])
  const save = (f: VideoFeedConfig[]) => useSettings.getState().setPath('video.feeds', f)
  // reads the store, not this render's list: a URL applied while its feed is being removed must not bring it back
  const upd = (id: string, p: Partial<VideoFeedConfig>) => save(useSettings.getState().video.feeds.map((f) => (f.id === id ? { ...f, ...p } : f)))
  const EXAMPLE: Record<string, string> = { rtsp: 'rtsp://192.168.144.25:8554/main.264', udp: 'udp://:5600', srt: 'srt://host:port', 'http-mjpeg': 'http://192.168.1.10:8080/stream.mjpg', 'webrtc-whep': 'https://host/whep/stream', ffmpeg: 'any FFmpeg input URL', uvc: 'USB capture card / webcam' }
  const UDP_HINT = 'udp://:5600 = RTP H.264 (QGC / SIYI / Herelink). For raw MPEG-TS add any option, e.g. udp://0.0.0.0:5600?overrun_nonfatal=1.'
  return (
    <Modal title="Video feeds" icon={<Settings2 size={18} />} width={860} onClose={onClose} footer={<><Button icon={<Plus size={14} />} disabled={feeds.length >= MAX_FEEDS} onClick={() => save([...feeds, { id: Date.now().toString(36), name: `Camera ${feeds.length + 1}`, kind: isDesktop ? 'udp' : 'uvc', url: isDesktop ? 'udp://:5600' : '', enabled: true }])}>Add feed ({feeds.length}/{MAX_FEEDS})</Button><div className="grow" /><Button variant="primary" onClick={onClose}>Done</Button></>}>
      <div className="col" style={{ gap: 10 }}>
        {!feeds.length && <div className="dim small">No feeds yet. On the web, add a <b>USB camera / capture card</b>, <b>HTTP MJPEG</b>, or <b>WebRTC (WHEP)</b> feed. RTSP / UDP / SRT feeds are available on the Skynox GCS Desktop App.</div>}
        {feeds.map((f) => (
          <div key={f.id} className="card col" style={{ gap: 6 }}>
            <div className="row wrap"><input className="input sm" value={f.name} onChange={(e) => upd(f.id, { name: e.target.value })} style={{ width: 160 }} />
              <Select value={f.kind} onChange={(k) => upd(f.id, { kind: k })} options={[{ value: 'uvc', label: 'USB camera / capture' }, { value: 'http-mjpeg', label: 'HTTP MJPEG' }, { value: 'webrtc-whep', label: 'WebRTC (WHEP)' }, { value: 'udp', label: 'UDP / RTP H.264 (App only)' }, { value: 'rtsp', label: 'RTSP (App only)' }, { value: 'srt', label: 'SRT (App only)' }, { value: 'ffmpeg', label: 'Custom FFmpeg input (App only)' }]} />
              {f.kind === 'uvc' ? <Select value={f.deviceId ?? ''} onChange={(d) => upd(f.id, { deviceId: d })} options={[{ value: '', label: 'Default camera' }, ...cams.map((c) => ({ value: c.deviceId, label: c.label || 'Camera' }))]} />
                : <UrlInput value={f.url} placeholder={EXAMPLE[f.kind]} onApply={(url) => upd(f.id, { url })} />}
            </div>
            {f.kind !== 'uvc' && <div className="tiny dim">{f.kind === 'udp' ? UDP_HINT : `e.g. ${EXAMPLE[f.kind]}`} · The URL applies on Enter or when you leave the field.</div>}
            <div className="row wrap"><Toggle on={f.enabled} onChange={(x) => upd(f.id, { enabled: x })} label="Enabled" />{['rtsp', 'udp', 'srt', 'ffmpeg'].includes(f.kind) && <Toggle on={!!f.transcode} onChange={(x) => upd(f.id, { transcode: x })} label="Transcode (H.265/odd codecs)" />}
              <span className="small dim">Thermal palette</span><Select value={f.palette ?? 'none'} onChange={(p) => upd(f.id, { palette: p })} options={Object.keys(PALETTES)} />
              <div className="grow" /><Button size="xs" variant="ghost" tip="Remove feed" aria-label="Remove feed" icon={<Trash2 size={12} />} onClick={() => save(feeds.filter((x) => x.id !== f.id))} /></div>
          </div>
        ))}
        {isDesktop ? null : <div className="tiny warn">Available on Web Beta: <b>USB / capture cards, HTTP MJPEG, and WebRTC (WHEP)</b>. <b>RTSP, UDP, SRT, and FFmpeg</b> are available on the Skynox GCS Desktop App only.</div>}
      </div>
    </Modal>
  )
}

export default function VideoPanel() {
  const allFeeds = useSettings((s) => s.video.feeds)
  const feeds = useMemo(() => allFeeds.filter((f) => f.enabled).slice(0, MAX_FEEDS), [allFeeds])
  const layout = useSettings((s) => s.video.layout)
  const [edit, setEdit] = useState(false)
  const [big, setBig] = useState<string | null>(null)
  const [ff, setFf] = useState<{ bin: string | null; version?: string | null } | null>(null)
  const [inst, setInst] = useState<number | null>(null)
  const ffStatus = () => ipc.invoke<{ bin: string | null; version: string | null }>('video:status', useSettings.getState().video.ffmpegPath || undefined)
  useEffect(() => { if (isDesktop) ffStatus().then(setFf).catch(() => {}) }, [])
  const needsFf = feeds.some((f) => ['rtsp', 'udp', 'srt', 'ffmpeg'].includes(f.kind)) && ff && !ff.bin
  const install = async () => {
    setInst(0)
    const off = ipc.on('video:installProgress', (p: number) => setInst(p))
    try {
      await ipc.invoke('video:installFfmpeg')
      const s = await ffStatus()
      setFf(s)
      if (!s.bin) throw new Error('FFmpeg was downloaded but does not start.')
      toast('ok', 'FFmpeg installed', s.version ?? s.bin)
      notifyFfmpegInstalled()
    } catch (e) { toast('crit', 'FFmpeg install failed', ipcError(e)) } finally { off(); setInst(null) }
  }
  const setLayout = (l: 'pip' | 'grid' | 'full') => useSettings.getState().setPath('video.layout', l)
  return (
    <>
      <motion.div className={cls('vid-dock', layout)} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 20 }}>
        <div className="vid-head glass">
          <Video size={15} color="var(--accent)" /><b className="small grow">Video · {feeds.length} feed(s)</b>
          <Button size="xs" variant="ghost" active={layout === 'pip'} aria-pressed={layout === 'pip'} tip="Picture-in-picture" aria-label="Picture-in-picture layout" icon={<PictureInPicture2 size={13} />} onClick={() => setLayout('pip')} />
          <Button size="xs" variant="ghost" active={layout === 'grid'} aria-pressed={layout === 'grid'} tip="Grid" aria-label="Grid layout" icon={<Grid2x2 size={13} />} onClick={() => setLayout('grid')} />
          <Button size="xs" variant="ghost" active={layout === 'full'} aria-pressed={layout === 'full'} tip="Full screen (map in corner)" aria-label="Full screen layout" icon={<Expand size={13} />} onClick={() => setLayout('full')} />
          <Button size="xs" variant="ghost" tip="Manage feeds" aria-label="Manage feeds" icon={<Settings2 size={13} />} onClick={() => setEdit(true)} />
          <Button size="xs" variant="ghost" tip="Close video" aria-label="Close video" icon={<X size={13} />} onClick={() => useApp.getState().open('video', false)} />
        </div>
        {needsFf && (
          <div className="glass small vid-ff">
            {inst === null ? <><span className="grow">FFmpeg is needed for RTSP / UDP / SRT feeds.</span><Button size="xs" variant="primary" onClick={install}>Install FFmpeg</Button></>
              : <><span>{inst >= 100 ? 'Unpacking FFmpeg…' : 'Downloading FFmpeg…'}</span><div className="grow"><Progress value={inst} indet={!inst || inst >= 100} /></div>{inst > 0 && inst < 100 && <span className="mono">{Math.round(inst)}%</span>}</>}
          </div>
        )}
        {!feeds.length ? <div className="glass" style={{ padding: 6 }}><Empty icon={<Video size={26} />} title="No video feeds"><Button size="sm" variant="primary" icon={<Play size={13} />} onClick={() => setEdit(true)}>Add a feed</Button></Empty></div>
          : <div className="vid-grid">{feeds.map((f) => <FeedTile key={f.id} feed={f} big={big === f.id} onBig={() => setBig(big === f.id ? null : f.id)} />)}</div>}
      </motion.div>
      {edit && <FeedEditor onClose={() => setEdit(false)} />}
    </>
  )
}
