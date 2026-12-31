// Esc closes only the topmost open dialog (docs/UI_DESIGN_SYSTEM.md §5). Modal (so Confirm/Prompt), the command
// palette, the shortcuts overlay and the Control Center register while open; one window listener closes the newest.
import { useEffect, useRef } from 'react'

const stack: { close: () => void }[] = []

/** Registers an open dialog; returns the function that unregisters it. */
export function pushDialog(close: () => void) {
  const e = { close }
  stack.push(e)
  return () => { const i = stack.indexOf(e); if (i >= 0) stack.splice(i, 1) }
}

/** Esc → close the topmost dialog. A widget that handles Esc itself can call preventDefault() to keep dialogs open. */
export function escapeTop(e: Pick<KeyboardEvent, 'key' | 'defaultPrevented'>) {
  if (e.key !== 'Escape' || e.defaultPrevented || !stack.length) return false
  stack[stack.length - 1].close()
  return true
}

/** True while any dialog is open (e.g. so the flight map underneath ignores Esc). */
export const hasOpenDialog = () => stack.length > 0

if (typeof window !== 'undefined') window.addEventListener('keydown', escapeTop)

/** Keeps a dialog on the stack while mounted (and `open`); always calls the latest `onClose`. */
export function useDialog(onClose: () => void, open = true) {
  const ref = useRef(onClose)
  useEffect(() => { ref.current = onClose })
  useEffect(() => (open ? pushDialog(() => ref.current()) : undefined), [open])
}
