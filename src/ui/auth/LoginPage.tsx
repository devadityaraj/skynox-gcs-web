import { useState, type FormEvent } from 'react'
import { motion } from 'framer-motion'
import { Mail, Lock, Eye, EyeOff, ArrowRight, AlertCircle, Loader2 } from 'lucide-react'
import markUrl from '../assets/skynox-mark.png'
import { useAuth } from './authStore'
import './auth.css'

/** Minimal Liquid Glass login screen: Email ID & Password only. */
export default function LoginPage() {
  const { signIn, signingIn, error, clearError } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPw, setShowPw] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!email.trim() || !password) return
    await signIn(email, password)
  }

  return (
    <div className="sx-auth-root">
      <div className="sx-liquid-bg" aria-hidden>
        <div className="sx-orb sx-orb-1" />
        <div className="sx-orb sx-orb-2" />
        <div className="sx-orb sx-orb-3" />
      </div>
      <div className="sx-vignette" aria-hidden />

      <div className="sx-login-wrap">
        <motion.section
          className="sx-glass-panel sx-login-card"
          aria-label="Skynox GCS (Beta Version) Sign In"
          initial={{ opacity: 0, y: 18, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
        >
          <div className="sx-logo-tile">
            <img src={markUrl} alt="Skynox GCS" />
          </div>

          <div className="sx-login-head">
            <div className="sx-login-title-row">
              <h1 className="sx-login-title">Skynox GCS</h1>
              <span className="sx-beta-chip">Beta</span>
            </div>
            <p className="sx-login-sub">Beta Version</p>
          </div>

          <form onSubmit={submit} noValidate>
            <div className="sx-field">
              <div className="sx-input-wrap">
                <span className="sx-input-ico" aria-hidden><Mail size={16} /></span>
                <input
                  id="sx-email"
                  className="sx-input"
                  type="email"
                  aria-label="Email ID"
                  autoComplete="email"
                  autoFocus
                  required
                  placeholder="Email ID"
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); if (error) clearError() }}
                />
              </div>
            </div>

            <div className="sx-field">
              <div className="sx-input-wrap">
                <span className="sx-input-ico" aria-hidden><Lock size={16} /></span>
                <input
                  id="sx-password"
                  className="sx-input"
                  type={showPw ? 'text' : 'password'}
                  aria-label="Password"
                  autoComplete="current-password"
                  required
                  placeholder="Password"
                  value={password}
                  onChange={(e) => { setPassword(e.target.value); if (error) clearError() }}
                />
                <button
                  type="button"
                  className="sx-eye-btn"
                  aria-label={showPw ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPw((v) => !v)}
                >
                  {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            {error && (
              <motion.div
                className="sx-error"
                role="alert"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
              >
                <AlertCircle size={15} style={{ flex: 'none', marginTop: 1 }} aria-hidden />
                <span>{error}</span>
              </motion.div>
            )}

            <button
              type="submit"
              className="sx-submit"
              disabled={signingIn || !email.trim() || !password}
            >
              {signingIn ? (
                <><Loader2 size={16} className="sx-spin" />Signing in…</>
              ) : (
                <>Sign In<ArrowRight size={16} /></>
              )}
            </button>
          </form>
        </motion.section>

        <div className="sx-login-foot">Skynox Sentinals · Beta Version</div>
      </div>
    </div>
  )
}
