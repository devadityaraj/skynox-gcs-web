// Message console: vehicle STATUSTEXT + GCS events (links, modes, arming, commands).
import { create } from 'zustand'
import { gcs } from './app'
import { bus } from './commands'

export interface ConsoleLine { id: number; time: number; sev: number; src: string; text: string; count?: number; hint?: string }
let id = 1
export const useConsole = create<{ lines: ConsoleLine[]; filter: number; add: (sev: number, src: string, text: string) => void; clear: () => void }>((set, get) => ({
  lines: [],
  filter: 7,
  add: (sev, src, text) => {
    const lines = get().lines
    // collapse repeats (same source and text within 2 minutes, or within the last 3 lines) into one line with a counter
    for (let i = lines.length - 1; i >= Math.max(0, lines.length - 3); i--) {
      const l = lines[i]
      if (l.src === src && l.text === text && Date.now() - l.time < 120000) {
        const upd = { ...l, time: Date.now(), count: (l.count ?? 1) + 1, sev: Math.min(l.sev, sev) }
        set({ lines: [...lines.slice(0, i), ...lines.slice(i + 1), upd] })
        return
      }
    }
    set({ lines: [...lines.slice(-1500), { id: id++, time: Date.now(), sev, src, text }] })
  },
  clear: () => set({ lines: [] }),
}))
export const logLine = (sev: number, src: string, text: string) => useConsole.getState().add(sev, src, text)

gcs.on('statustext', ({ vehicle, text }) => logLine(text.severity, gcs.vehicles.size > 1 ? `V${vehicle.sysid}` : text.compid === 1 ? 'FC' : `c${text.compid}`, text.text))
/** Turn OS/serial errors into something an operator can act on. */
export function explainLinkError(msg: string) {
  if (/access denied|access is denied|resource busy|EBUSY|in use/i.test(msg)) return 'port is in use by another program (Mission Planner, QGroundControl, another Skynox window?)'
  if (/file not found|cannot find|no such file|ENOENT|not found/i.test(msg)) return 'device is unplugged or the COM port changed'
  if (/ECONNREFUSED|refused/i.test(msg)) return 'nothing is listening at that address (is the simulator / companion running?)'
  if (/timed? ?out|ETIMEDOUT/i.test(msg)) return 'no response — check cable, baud rate and radio'
  if (/permission/i.test(msg)) return 'permission denied for this port'
  return msg
}
gcs.on('linkState', ({ link, state }) => {
  // connecting/error pairs during auto-reconnect are folded into one "reconnecting" line
  if (state === 'connecting' && link.attempts > 0) return
  const why = link.lastError ? ` — ${explainLinkError(link.lastError)}` : ''
  if (state === 'error') logLine(3, 'GCS', `Link ${link.label}: cannot open${why}. Retrying automatically.`)
  else if (state === 'lost') logLine(3, 'GCS', `Link ${link.label}: lost${why}. Reconnecting…`)
  else logLine(state === 'connected' ? 6 : 5, 'GCS', `Link ${link.label}: ${state}`)
})
gcs.on('vehicleAdded', (v) => {
  logLine(5, 'GCS', `Vehicle ${v.sysid} detected`)
  v.on('mode', ({ to }) => logLine(5, 'GCS', `Mode → ${to}`))
  v.on('armed', (a) => logLine(a ? 4 : 5, 'GCS', a ? 'ARMED' : 'Disarmed'))
  v.on('linkLost', () => logLine(2, 'GCS', `Vehicle ${v.sysid} heartbeat lost`))
  v.on('linkRegained', () => logLine(5, 'GCS', `Vehicle ${v.sysid} link regained`))
  v.on('ready', () => logLine(6, 'GCS', `${v.state.firmware} ${v.state.vclass} ready`))
})
bus.on('run', (r) => logLine(r.ok ? 6 : 3, r.actor === 'ai' ? 'AI' : 'CMD', `${r.title}${r.ok ? ' ✓' : `: ${r.error}`}`))
