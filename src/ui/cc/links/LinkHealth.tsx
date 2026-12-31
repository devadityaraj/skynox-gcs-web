// Live link health, one card per open link (primary first): signal, quality, loss, latency, data in/out and
// messages/s, each with a value, an eased bar and a 60 s sparkline from Connection.history. Values and sparklines
// re-render twice a second (the stats tick is 1 Hz); the bars ease at 30 fps by writing to the DOM (useEased).
import { useEffect, useRef, useState } from 'react'
import { Antenna, ArrowDown, ArrowUp, Bluetooth, History, Network, Radio, Usb, Wifi, Link2, Clock } from 'lucide-react'
import { Button, Empty, Kv, Section, cls } from '../../components/ui'
import { gcs, useApp } from '../../state/app'
import { useEased } from '../../hooks/useEased'
import { shortLink } from '../../flight/nav'
import type { Connection } from '../../../core/link/Connection'
import { LEVEL_WORD, METRICS, SPARK_H, SPARK_W, fmtValue, fraction, level, scaleHi, sikDbm, sparkPath, staleSec } from './linkModel'
import './links.css'

const STATE_TONE: Record<string, string> = { connected: 'ok', connecting: 'warn', lost: 'crit', error: 'crit', closed: '' }
const ICON_IN: Record<string, React.ReactNode> = { in: <ArrowDown size={12} aria-hidden />, out: <ArrowUp size={12} aria-hidden /> }

function linkIcon(c: Connection) {
  const t = c.config.type
  // a serial link that reports RADIO_STATUS is a telemetry radio (SiK); otherwise a USB cable to the autopilot
  const I = t === 'serial' ? (c.stats.radio ? Radio : Usb) : t === 'udp' ? Wifi : t === 'ble' ? Bluetooth : t === 'replay' ? History : Network
  return <I size={16} aria-hidden />
}

function LinkCard({ conn, primary, now }: { conn: Connection; primary: boolean; now: number }) {
  const bars = useRef<(HTMLSpanElement | null)[]>([])
  useEased(
    () => METRICS.map((m) => fraction(m.value(conn.stats), m.lo, scaleHi(m, conn.history))),
    (v) => v.forEach((f, i) => { const el = bars.current[i]; if (el) el.style.transform = `scaleX(${f})` }),
    [conn],
  )
  const s = conn.stats, r = s.radio, hist = conn.history
  const stale = staleSec(s.lastRx, now)
  const name = shortLink(conn.config, conn.label)
  return (
    <article className={cls('lk-card', stale !== null && 'stale')} aria-label={`Link ${name}${primary ? ', primary' : ''}: ${conn.state}${stale !== null ? ', stale' : ''}`}>
      <header className="lk-head">
        <span className="lk-icon">{linkIcon(conn)}</span>
        <b className="mono ellipsis grow" title={conn.label}>{name}</b>
        {primary && <span className="badge info" data-tip="The active vehicle's link">Primary</span>}
        <span className={cls('badge', STATE_TONE[conn.state])}>{conn.state}</span>
        {stale !== null && <span className="badge warn"><Clock size={12} aria-hidden />{s.lastRx ? `Stale · ${stale} s` : 'No data yet'}</span>}
      </header>
      <div className="lk-metrics">
        {METRICS.map((m, i) => {
          const v = m.value(s), lvl = m.graded ? level(m.graded, v) : null
          const vals = hist.map(m.sample), hi = scaleHi(m, hist)
          const seen = vals.filter((x): x is number => x !== null)
          const shown = fmtValue(v, m.digits)
          const spark = seen.length ? `${m.label}, last ${hist.length} s: ${fmtValue(Math.min(...seen), m.digits)} to ${fmtValue(Math.max(...seen), m.digits)} ${m.unit}` : `${m.label}: no history yet`
          return (
            <div key={m.id} className={cls('lk-metric', lvl)}>
              <span className="lk-label" role="note" tabIndex={0} data-tip={m.tip} data-tip-pos="right" aria-label={`${m.label}. ${m.tip.replace(/\n/g, ' ')}`}>{ICON_IN[m.id]}{m.label}</span>
              <span className="lk-value"><b className={cls('mono', lvl)}>{shown}</b> <span className="dim tiny">{m.unit}</span>{lvl && <span className={cls('tiny lk-word', lvl)}>{LEVEL_WORD[lvl]}</span>}</span>
              <span className="lk-bar" aria-hidden><span ref={(el) => { bars.current[i] = el }} /></span>
              <svg className="lk-spark" viewBox={`0 0 ${SPARK_W} ${SPARK_H}`} preserveAspectRatio="none" role="img" aria-label={spark}>
                <path d={sparkPath(vals, m.lo, hi)} vectorEffect="non-scaling-stroke" />
              </svg>
              {m.id === 'signal' && r && v !== null && <span className="lk-sub tiny dim mono">local {sikDbm(r.rssi).toFixed(0)} · remote {r.remrssi > 0 ? `${sikDbm(r.remrssi).toFixed(0)} dBm` : '—'}</span>}
            </div>
          )
        })}
      </div>
      <div className="lk-foot row wrap">
        <Kv k="CRC errors" v={s.crcErrors} />
        {r && <><Kv k="Noise local / remote" v={`${sikDbm(r.noise).toFixed(0)} / ${r.remnoise > 0 ? sikDbm(r.remnoise).toFixed(0) : '—'} dBm`} /><Kv k="RX errors / fixed" v={`${r.rxerrors} / ${r.fixed}`} /><Kv k="TX buffer" v={`${r.txbuf}%`} /></>}
      </div>
    </article>
  )
}

export function LinkHealth() {
  useApp((s) => s.links) // re-render when links open, close or change state
  useApp((s) => s.activeId)
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t) }, [])
  const primary = gcs.active?.conn
  const links = [...gcs.links].sort((a, b) => Number(b === primary) - Number(a === primary))
  return (
    <Section title={<><Antenna size={16} />Links</>} sub="live per-link health · sparklines show the last 60 s">
      {!links.length
        ? <Empty icon={<Link2 size={24} />} title="No links — connect a vehicle to see link health" action={<Button variant="primary" onClick={() => useApp.getState().open('connect')}>Connect</Button>} />
        : <div className="lk-grid">{links.map((l) => <LinkCard key={l.id} conn={l} primary={l === primary} now={now} />)}</div>}
    </Section>
  )
}
