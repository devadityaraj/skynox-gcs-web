import { useEffect, type ReactNode } from 'react'
import { AnimatePresence } from 'framer-motion'
import { Loader2 } from 'lucide-react'
import { initAuth, useAuth } from './authStore'
import LoginPage from './LoginPage'
import BetaWelcomeTrailer from './BetaWelcomeTrailer'
import './auth.css'

/** Gates the GCS behind Firebase Email/Password authentication and plays a blurred Liquid Glass welcome overlay on every login. */
export default function AuthGate({ children }: { children: ReactNode }) {
  const { user, ready, showWelcome, dismissWelcome } = useAuth()

  useEffect(() => { initAuth() }, [])

  if (!ready) {
    return (
      <div className="sx-auth-root">
        <div className="sx-liquid-bg" aria-hidden>
          <div className="sx-orb sx-orb-1" />
          <div className="sx-orb sx-orb-2" />
        </div>
        <div style={{ position: 'relative', zIndex: 2, display: 'flex', alignItems: 'center', gap: 10, color: 'rgba(226,232,240,0.72)', fontSize: 13 }}>
          <Loader2 size={16} className="sx-spin" />
          <span>Loading…</span>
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
