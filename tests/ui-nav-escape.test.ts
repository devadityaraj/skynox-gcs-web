import { describe, it, expect, vi } from 'vitest'
import { popoverEscape } from '../src/ui/flight/nav'
import { pushDialog, escapeTop } from '../src/ui/components/dialogStack'

describe('top-bar popover Escape', () => {
  it('closes the popover, refocuses its trigger and leaves the Control Center open', () => {
    const closeCC = vi.fn(), closePop = vi.fn(), refocus = vi.fn()
    const off = pushDialog(closeCC) // the Control Center is the topmost dialog
    const e = { key: 'Escape', defaultPrevented: false, preventDefault() { this.defaultPrevented = true } }
    popoverEscape(e, closePop, refocus) // document listener runs first…
    expect(escapeTop(e)).toBe(false) // …then the dialog stack's window listener sees it handled
    expect([closePop.mock.calls.length, refocus.mock.calls.length, closeCC.mock.calls.length]).toEqual([1, 1, 0])
    popoverEscape({ key: 'Enter', preventDefault: () => {} }, closePop, refocus)
    expect(closePop).toHaveBeenCalledTimes(1)
    off()
  })
})
