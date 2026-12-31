import { describe, it, expect } from 'vitest'
import { useSidePanels, armBadge, modeBadge } from '../src/ui/flight/panelState'

describe('flight-screen side panels', () => {
  it('start open and toggle per panel (session only)', () => {
    expect(useSidePanels.getState().closed.vehicle).toBeFalsy()
    useSidePanels.getState().toggle('vehicle')
    expect(useSidePanels.getState().closed).toEqual({ vehicle: true })
    useSidePanels.getState().toggle('modes')
    useSidePanels.getState().toggle('vehicle')
    expect(useSidePanels.getState().closed).toEqual({ vehicle: false, modes: true })
  })
  it('summarise the arm state and flight mode for the collapsed header', () => {
    expect(armBadge(true)).toEqual({ text: 'ARMED', tone: 'armed' })
    expect(armBadge(false)).toEqual({ text: 'DISARMED', tone: 'neutral' })
    expect(armBadge(undefined)).toEqual({ text: 'No vehicle', tone: 'neutral' })
    expect(modeBadge('LOITER')).toBe('LOITER')
    expect(modeBadge(undefined)).toBe('—')
    expect(modeBadge('')).toBe('—')
  })
})
