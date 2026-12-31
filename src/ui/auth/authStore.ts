// Authentication state (Zustand) backed by Firebase Email/Password Auth.
import { create } from 'zustand'
import { onAuthStateChanged, signInWithEmailAndPassword, signOut as fbSignOut, type User } from 'firebase/auth'
import { getFirebaseAuth, isFirebaseConfigured } from './firebase'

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

export const useAuth = create<AuthStore>((set) => ({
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
      set({
        user: cred.user,
        ready: true,
        signingIn: false,
        showWelcome: true,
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
  dismissWelcome: () => set({ showWelcome: false }),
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
      // Show the special guest beta tester welcome screen on every login / new session
      const current = useAuth.getState()
      const shouldShow = current.showWelcome || !current.user
      useAuth.setState({ user: u, ready: true, showWelcome: shouldShow })
    })
  } catch (e) {
    useAuth.setState({ ready: true, error: (e as Error).message })
  }
}
