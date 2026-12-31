import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowRight, RotateCcw, Volume2, VolumeX } from 'lucide-react'
import markUrl from '../assets/skynox-mark.png'
import './auth.css'

const SCENE_MS = [2800, 3400, 3200] // Scenes 0..2 auto-advance; Scene 3 is the calm finale

/** Gentle ambient pad via Web Audio API (no external files, muted until toggled). */
function createAmbientAudio() {
  const ctx = new (window.AudioContext || (window as any).webkitAudioContext)()
  const master = ctx.createGain()
  master.gain.value = 0.055
  master.connect(ctx.destination)

  const notes = [110, 164.81, 220] // soft A major-open pad
  const filter = ctx.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.value = 340
  filter.connect(master)

  notes.forEach((f, i) => {
    const o = ctx.createOscillator()
    o.type = i === 0 ? 'sine' : 'triangle'
    o.frequency.value = f
    const g = ctx.createGain()
    g.gain.value = i === 0 ? 0.55 : 0.22
    o.connect(g).connect(filter)
    o.start()
  })

  const chime = (freq = 440) => {
    const now = ctx.currentTime
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.type = 'sine'
    o.frequency.value = freq
    g.gain.setValueAtTime(0.0001, now)
    g.gain.exponentialRampToValueAtTime(0.14, now + 0.08)
    g.gain.exponentialRampToValueAtTime(0.0001, now + 1.2)
    o.connect(g).connect(master)
    o.start(now)
    o.stop(now + 1.25)
  }

  return {
    chime,
    close: () => {
      try {
        master.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35)
        setTimeout(() => { ctx.close().catch(() => {}) }, 380)
      } catch { /* ignore */ }
    },
  }
}

export default function BetaWelcomeTrailer({ email, onDone }: { email: string; onDone: () => void }) {
  const [scene, setScene] = useState(0)
  const [pct, setPct] = useState(0)
  const [soundOn, setSoundOn] = useState(false)
  const audioRef = useRef<ReturnType<typeof createAmbientAudio> | null>(null)
  const rawName = email.split('@')[0]?.replace(/[._-]+/g, ' ').trim() || 'there'
  const displayName = rawName.charAt(0).toUpperCase() + rawName.slice(1)

  const toggleSound = () => {
    if (soundOn) {
      audioRef.current?.close()
      audioRef.current = null
      setSoundOn(false)
    } else {
      try {
        const a = createAmbientAudio()
        a.chime(329.63)
        audioRef.current = a
        setSoundOn(true)
      } catch { /* ignore */ }
    }
  }

  useEffect(() => () => { audioRef.current?.close(); audioRef.current = null }, [])

  useEffect(() => {
    const freqs = [261.63, 329.63, 392.0, 523.25]
    audioRef.current?.chime(freqs[scene] ?? 440)
  }, [scene])

  useEffect(() => {
    if (scene >= 3) { setPct(100); return }
    const dur = SCENE_MS[scene]
    const start = performance.now()
    setPct(0)
    const id = setInterval(() => {
      const p = Math.min(100, ((performance.now() - start) / dur) * 100)
      setPct(p)
      if (p >= 100) {
        clearInterval(id)
        setScene((s) => Math.min(3, s + 1))
      }
    }, 40)
    return () => clearInterval(id)
  }, [scene])

  const goNext = () => {
    if (scene < 3) {
      setScene((s) => Math.min(3, s + 1))
      setPct(0)
    } else {
      onDone()
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDone()
      else if (e.key === 'ArrowRight') goNext()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [scene, onDone])

  const handleBackdropClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return
    goNext()
  }

  return (
    <motion.div
      className="sx-welcome"
      role="dialog"
      aria-modal="true"
      aria-label="Welcome to Skynox GCS"
      onClick={handleBackdropClick}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, filter: 'blur(12px)', scale: 1.02 }}
      transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="sx-welcome-glow" aria-hidden>
        <div className="sx-orb sx-orb-1" />
        <div className="sx-orb sx-orb-2" />
        <div className="sx-orb sx-orb-3" />
      </div>
      <div className="sx-vignette" aria-hidden />

      <div className="sx-welcome-top" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="sx-ghost-pill" onClick={toggleSound} aria-label={soundOn ? 'Mute ambient sound' : 'Enable ambient sound'}>
          {soundOn ? <Volume2 size={13} /> : <VolumeX size={13} />}
        </button>
        <button type="button" className="sx-ghost-pill" onClick={onDone}>
          Skip
        </button>
      </div>

      <div className="sx-welcome-stage">
        <AnimatePresence mode="wait">
          {scene === 0 && (
            <motion.div
              key="s0"
              initial={{ opacity: 0, y: 14, filter: 'blur(8px)' }}
              animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
              exit={{ opacity: 0, y: -12, filter: 'blur(8px)' }}
              transition={{ duration: 0.75, ease: [0.22, 1, 0.36, 1] }}
            >
              <div className="sx-w-eyebrow">Private Beta Invitation</div>
              <h1 className="sx-w-display">Hello, {displayName}.</h1>
            </motion.div>
          )}

          {scene === 1 && (
            <motion.div
              key="s1"
              initial={{ opacity: 0, y: 16, filter: 'blur(8px)' }}
              animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
              exit={{ opacity: 0, y: -12, filter: 'blur(8px)' }}
              transition={{ duration: 0.75, ease: [0.22, 1, 0.36, 1] }}
            >
              <h1 className="sx-w-display">You were selected.</h1>
              <p className="sx-w-sub">
                Your account has been chosen for early access to our Ground Control Station.
              </p>
              <motion.div
                className="sx-w-pill"
                initial={{ opacity: 0, scale: 0.94 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: 0.35, duration: 0.55 }}
              >
                Special Guest Beta Tester
              </motion.div>
            </motion.div>
          )}

          {scene === 2 && (
            <motion.div
              key="s2"
              initial={{ opacity: 0, scale: 0.94, filter: 'blur(10px)' }}
              animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
              exit={{ opacity: 0, scale: 1.04, filter: 'blur(8px)' }}
              transition={{ duration: 0.85, ease: [0.16, 1, 0.3, 1] }}
            >
              <div className="sx-w-emblem">
                <img src={markUrl} alt="Skynox GCS" />
              </div>
              <div className="sx-w-eyebrow">Skynox Sentinals</div>
              <h1 className="sx-w-display">Skynox GCS</h1>
              <p className="sx-w-sub">Beta Version</p>
            </motion.div>
          )}

          {scene === 3 && (
            <motion.div
              key="s3"
              className="sx-glass-panel sx-w-card"
              initial={{ opacity: 0, y: 18, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
            >
              <div className="sx-logo-tile" style={{ marginBottom: 22 }}>
                <img src={markUrl} alt="Skynox GCS" />
              </div>
              <div className="sx-w-eyebrow" style={{ marginBottom: 10 }}>Special Guest Beta Tester</div>
              <h1 className="sx-w-display" style={{ fontSize: 'clamp(28px, 4.5vw, 38px)' }}>
                Welcome to Skynox GCS
              </h1>
              <p className="sx-w-sub" style={{ fontSize: 14.5, marginTop: 14 }}>
                You’re exploring <strong>Skynox GCS (Beta Version)</strong>. Thank you for helping us shape the future of flight control.
              </p>
              <div className="sx-w-actions">
                <button type="button" className="sx-w-cta" onClick={onDone}>
                  Enter Skynox GCS <ArrowRight size={16} />
                </button>
                <button type="button" className="sx-w-link" onClick={() => { setScene(0); setPct(0) }}>
                  <RotateCcw size={12} /> Replay intro
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="sx-w-bottom" onClick={(e) => e.stopPropagation()}>
        <div className="sx-w-skip-hint">{scene < 3 ? 'Click anywhere for next' : 'Click anywhere to enter'}</div>
        <div className="sx-w-timeline" role="tablist" aria-label="Intro progress">
          {[0, 1, 2, 3].map((i) => (
            <button
              key={i}
              type="button"
              className="sx-w-dot"
              aria-label={`Scene ${i + 1}`}
              onClick={() => { setScene(i); setPct(0) }}
            >
              <i style={{ width: i < scene ? '100%' : i === scene ? `${pct}%` : '0%' }} />
            </button>
          ))}
        </div>
      </div>
    </motion.div>
  )
}
