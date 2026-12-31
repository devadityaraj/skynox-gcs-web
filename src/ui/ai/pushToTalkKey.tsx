// Keyboard push-to-talk for Skynox AI: hold the key (default S) to record, release to send.
// The recording is transcribed locally (Whisper) and answered by Skynox AI, which can run
// Command Bus actions with the usual permissions and confirmations.
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { Mic, Loader2 } from 'lucide-react'
import { startPushToTalk, stopPushToTalk, useAi } from './assistant'
import { useSettings } from '../state/settings'

/** Human label for a KeyboardEvent.code such as "KeyS" or "F2". */
export const keyLabel = (code: string) => code.replace(/^Key/, '').replace(/^Digit/, '')

const isTyping = (t: EventTarget | null) => {
  const el = t as HTMLElement | null
  if (!el) return false
  const tag = el.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable
}

let held = false
let starting: Promise<void> = Promise.resolve()

function release() {
  if (!held) return
  held = false
  // wait until the microphone has actually opened, otherwise a fast release would leave it recording;
  // very short taps produce too little audio and are discarded by stopPushToTalk
  starting.then(() => stopPushToTalk()).catch(() => {})
}

export function startPushToTalkKey() {
  const down = (e: KeyboardEvent) => {
    const ai = useSettings.getState().ai
    if (!ai.enabled || !ai.pttKey || e.code !== ai.pttKey) return
    if (e.repeat || held || e.ctrlKey || e.altKey || e.metaKey || isTyping(e.target)) return
    e.preventDefault()
    held = true
    starting = startPushToTalk()
  }
  const up = (e: KeyboardEvent) => { if (held && e.code === useSettings.getState().ai.pttKey) { e.preventDefault(); release() } }
  // never leave the microphone on if focus moves away while the key is held
  const lost = () => release()
  const vis = () => { if (document.hidden) release() }
  window.addEventListener('keydown', down, true)
  window.addEventListener('keyup', up, true)
  window.addEventListener('blur', lost)
  document.addEventListener('visibilitychange', vis)
  return () => {
    window.removeEventListener('keydown', down, true)
    window.removeEventListener('keyup', up, true)
    window.removeEventListener('blur', lost)
    document.removeEventListener('visibilitychange', vis)
  }
}

/** Floating "listening / understanding" pill shown while push-to-talk is active. */
export function PushToTalkIndicator() {
  const listening = useAi((s) => s.listening)
  const busy = useAi((s) => s.busy)
  const partial = useAi((s) => s.partial)
  const key = useSettings((s) => s.ai.pttKey)
  const show = listening || (busy && !!partial)
  // portalled so it stays above dialogs, which are also portalled to body
  return createPortal(
    <AnimatePresence>
      {show && (
        <motion.div className="ptt-pill glass" initial={{ y: 24, opacity: 0, scale: 0.96 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ y: 24, opacity: 0 }} role="status" aria-live="polite">
          {listening ? <><span className="ptt-dot"><Mic size={16} /></span><b>Listening…</b><span className="dim small">{key ? `release ${keyLabel(key)} to send to Skynox AI` : 'release to send'}</span></>
            : <><Loader2 size={16} className="ptt-spin" /><b>{partial || 'Thinking…'}</b></>}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  )
}
