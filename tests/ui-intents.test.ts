import { describe, it, expect } from 'vitest'
import { parseIntent } from '../src/ui/ai/intents'

const cmds = (t: string) => parseIntent(t)?.intents.map((i) => [i.command, i.args ?? {}])

describe('offline intents: units vs flight modes', () => {
  it('routes unit phrases to ui.setUnits, not vehicle.setMode', () => {
    expect(cmds('switch to metric units')).toEqual([['ui.setUnits', { units: 'metric' }]])
    expect(cmds('change to imperial units')).toEqual([['ui.setUnits', { units: 'imperial' }]])
    expect(cmds('set units to aviation')).toEqual([['ui.setUnits', { units: 'aviation' }]])
    expect(cmds('switch the units to nautical')).toEqual([['ui.setUnits', { units: 'nautical' }]])
    expect(cmds('Skynox, switch to aviation units')).toEqual([['ui.setUnits', { units: 'aviation' }]])
  })
  it('still parses real mode phrases', () => {
    expect(cmds('switch to loiter mode')).toEqual([['vehicle.setMode', { mode: 'loiter' }]])
    expect(cmds('alt hold mode')).toEqual([['vehicle.setMode', { mode: 'alt hold' }]])
    expect(cmds('change to guided')).toEqual([['vehicle.setMode', { mode: 'guided' }]])
    expect(cmds('switch to metric units and switch to loiter mode')).toEqual([['ui.setUnits', { units: 'metric' }], ['vehicle.setMode', { mode: 'loiter' }]])
  })
})
