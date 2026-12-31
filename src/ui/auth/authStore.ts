// Authentication state (Zustand) backed by Firebase Email/Password Auth.
import { create } from 'zustand'
import { onAuthStateChanged, signInWithEmailAndPassword, signOut as fbSignOut, type User } from 'firebase/auth'
import { getFirebaseAuth, isFirebaseConfigured } from './firebase'

const welcomeKey = (uid: string) => `skynox_beta_welcomed_${uid}`

function hasSeenWelcome(uid: string): boolean {
  try { return localStorage.getItem(welcomeKey(uid)) === '1' } catch { return false }
}

function markWelcomeSeen(uid: string) {
  try { localStorage.setItem(welcomeKey(uid), '1') } catch { /* ignore */ }
}

function friendlyAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code ?? ''
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid Email ID or Password. Access is restricted to invited beta testers.'
    case 'auth/invalid-email':
      return 'Please enter a valid Email ID.'
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a moment and try again.'
    case 'auth/user-disabled':
      return 'This beta tester account has been disabled.'
    case 'auth/network-request-failed':
      return 'Network error. Check your internet connection and try again.'
    case 'auth/configuration-not-found':
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled yet in Firebase Console → Authentication → Sign-in method.'
    default:
      return (err as Error)?.message || 'Sign-in failed. Please try again.'
  }
}

interface AuthStore {
  user: User | null
  ready: boolean
  signingIn: boolean
  showWelcome: boolean
  error: string
  signIn: (email: string, password: string) => Promise<boolean>
  signOut: () => Promise<void>
  dismissWelcome: () => void
  replayWelcome: () => void
  clearError: () => void
}

let initialized = false

export const useAuth = create<AuthStore>((set, get) => ({
  user: null,
  ready: false,
  signingIn: false,
  showWelcome: false,
  error: '',
  clearError: () => set({ error: '' }),
  signIn: async (email, password) => {
    set({ signingIn: true, error: '' })
    try {
      const auth = getFirebaseAuth()
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password)
      const u = cred.user
      const isFreshAccount = !!u.metadata.creationTime && u.metadata.creationTime === u.metadata.lastSignInTime
      const firstInApp = !hasSeenWelcome(u.uid)
      set({
        user: u,
        ready: true,
        signingIn: false,
        showWelcome: isFreshAccount || firstInApp,
        error: '',
      })
      return true
    } catch (e) {
      set({ signingIn: false, error: friendlyAuthError(e) })
      return false
    }
  },
  signOut: async () => {
    try {
      if (isFirebaseConfigured) await fbSignOut(getFirebaseAuth())
    } catch { /* ignore */ }
    set({ user: null, showWelcome: false, error: '' })
  },
  dismissWelcome: () => {
    const u = get().user
    if (u) markWelcomeSeen(u.uid)
    set({ showWelcome: false })
  },
  replayWelcome: () => set({ showWelcome: true }),
}))

export function initAuth() {
  if (initialized) return
  initialized = true
  if (!isFirebaseConfigured) {
    useAuth.setState({ ready: true, error: 'Firebase configuration missing (.env).' })
    return
  }
  try {
    const auth = getFirebaseAuth()
    onAuthStateChanged(auth, (u) => {
      if (!u) {
        useAuth.setState({ user: null, ready: true, showWelcome: false })
        return
      }
      // Keep welcome state if already showing; otherwise show on first login in this browser
      const current = useAuth.getState()
      const shouldShow = current.showWelcome || (!current.user && !hasSeenWelcome(u.uid))
      useAuth.setState({ user: u, ready: true, showWelcome: shouldShow })
    })
  } catch (e) {
    useAuth.setState({ ready: true, error: (e as Error).message })
  }
}
