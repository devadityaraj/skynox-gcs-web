import { describe, it, expect } from 'vitest'
import { pushDialog, escapeTop, hasOpenDialog } from '../src/ui/components/dialogStack'

const esc = { key: 'Escape', defaultPrevented: false }

describe('dialog stack', () => {
  it('Esc closes only the topmost dialog, then the next one down', () => {
    const closed: string[] = []
    const popCc = pushDialog(() => closed.push('cc'))
    const popModal = pushDialog(() => closed.push('modal'))
    expect(escapeTop(esc)).toBe(true)
    expect(closed).toEqual(['modal'])
    popModal()
    escapeTop(esc)
    expect(closed).toEqual(['modal', 'cc'])
    popCc()
    expect(escapeTop(esc)).toBe(false)
  })
  it('ignores other keys and Esc already handled by a widget', () => {
    const closed: string[] = []
    const pop = pushDialog(() => closed.push('a'))
    expect(escapeTop({ key: 'Enter', defaultPrevented: false })).toBe(false)
    expect(escapeTop({ key: 'Escape', defaultPrevented: true })).toBe(false)
    expect(closed).toEqual([])
    pop()
  })
  it('unregistering a lower dialog keeps the top one on top', () => {
    const closed: string[] = []
    const popA = pushDialog(() => closed.push('a'))
    const popB = pushDialog(() => closed.push('b'))
    popA(); popA()
    escapeTop(esc)
    expect(closed).toEqual(['b'])
    popB()
  })
  it('hasOpenDialog is true only while a dialog is registered (the flight map ignores Esc then)', () => {
    expect(hasOpenDialog()).toBe(false)
    const popA = pushDialog(() => {}), popB = pushDialog(() => {})
    expect(hasOpenDialog()).toBe(true)
    popB(); expect(hasOpenDialog()).toBe(true)
    popA(); expect(hasOpenDialog()).toBe(false)
  })
})
