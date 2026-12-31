import { useEffect, type ReactNode } from 'react'
import { AnimatePresence } from 'framer-motion'
import { initAuth, useAuth } from './authStore'
import markUrl from '../assets/skynox-mark.png'
import LoginPage from './LoginPage'
import BetaWelcomeTrailer from './BetaWelcomeTrailer'
import './auth.css'

/** Gates the GCS behind Firebase Email/Password authentication and plays a blurred Liquid Glass welcome overlay on every login. */
export default function AuthGate({ children }: { children: ReactNode }) {
  const { user, ready, showWelcome, dismissWelcome } = useAuth()

  useEffect(() => { initAuth() }, [])

  if (!ready) {
    return (
      <div className="sx-auth-root" role="status" aria-label="Loading Skynox GCS">
        <div className="sx-liquid-bg" aria-hidden>
          <div className="sx-orb sx-orb-1" />
          <div className="sx-orb sx-orb-2" />
        </div>
        <div className="sx-glass-panel" style={{ position: 'relative', zIndex: 2, display: 'grid', justifyItems: 'center', gap: 14, padding: '32px 38px 28px', borderRadius: 28 }}>
          <div className="sx-logo-tile"><img src={markUrl} alt="Skynox GCS" /></div>
          <div style={{ fontSize: 13.5, fontWeight: 600, letterSpacing: '0.03em', color: 'rgba(248, 250, 252, 0.92)' }}>Skynox GCS (Beta Version)</div>
          <div className="boot-bar" style={{ width: 148 }}><i /></div>
        </div>
      </div>
    )
  }

  if (!user) return <LoginPage />
  return (
    <>
      <div className={showWelcome ? 'sx-app-under blurred' : 'sx-app-under'} inert={showWelcome}>
        {children}
      </div>
      <AnimatePresence>
        {showWelcome && (
          <BetaWelcomeTrailer
            key="beta-welcome"
            email={user.email ?? 'pilot@skynox.gcs'}
            onDone={dismissWelcome}
          />
        )}
      </AnimatePresence>
    </>
  )
}
