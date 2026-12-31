import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { activeNav, navTab, shortLink, CC_TABS } from '../src/ui/flight/nav'

const TABS = [{ id: 'setup', group: 'setup' }, { id: 'radio', group: 'setup' }, { id: 'mission', group: 'plan' }, { id: 'tuning', group: 'analyse' }, { id: 'parameters', group: 'expert' }]

describe('top-bar navigation', () => {
  it('is Fly while the Control Center is closed, else the open tab\'s group', () => {
    expect(activeNav(false, 'radio', TABS)).toBe('fly')
    expect(activeNav(true, 'radio', TABS)).toBe('setup')
    expect(activeNav(true, 'tuning', TABS)).toBe('analyse')
    expect(activeNav(true, 'gone', TABS)).toBe('setup')
  })
  it('keeps the open tab when it is in the group, else opens the group\'s first tab', () => {
    expect(navTab('setup', 'radio', TABS)).toBe('radio')
    expect(navTab('plan', 'radio', TABS)).toBe('mission')
    expect(navTab('expert', 'tuning', TABS)).toBe('parameters')
  })
  it('mirrors the Control Center tab groups (read from its source, which lazy-loads pages missing in tests)', () => {
    const cc = readFileSync('src/ui/cc/ControlCenter.tsx', 'utf8')
    const tabs = [...cc.matchAll(/\{ id: '(\w+)', group: '(\w+)', label: '([^']+)'/g)].map((m) => ({ id: m[1], group: m[2], title: m[3] }))
    expect(tabs.length).toBe(18)
    expect([...CC_TABS]).toEqual(tabs) // ids, groups and titles (the command palette shows these titles)
    expect(CC_TABS.find((t) => t.id === 'autopid')?.title).toBe('Auto PID')
    expect(CC_TABS.find((t) => t.id === 'pro')?.title).toBe('Skynox Pro Tools')
    expect(CC_TABS.find((t) => t.id === 'radio')?.title).toBe('Radio / RC')
    expect(navTab('analyse', 'setup')).toBe('tuning')
  })
  it('names links compactly', () => {
    expect(shortLink({ type: 'serial', path: 'COM5', baud: 57600, label: 'CubeOrange (COM5)' }, 'CubeOrange (COM5)')).toBe('COM5 · 57600')
    expect(shortLink({ type: 'udp', mode: 'server', port: 14550 }, 'UDP server 0.0.0.0:14550')).toBe('UDP 14550')
    expect(shortLink({ type: 'tcp', host: '127.0.0.1', port: 5760, label: 'SITL Copter' }, 'SITL Copter')).toBe('SITL Copter')
  })
})
