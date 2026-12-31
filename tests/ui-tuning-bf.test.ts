import { describe, it, expect } from 'vitest'
import { bfRead, bfSwitch, bfRun, bfSave, guardCli, holdsCli } from '../src/ui/tuning/bfSession'
import { BF_PID_NAMES, BF_SLIDER_NAMES, bfNaming, bfSaveCommands, bfNumber, bfCliValue } from '../src/ui/tuning/model'

/** A tiny in-memory Betaflight 4.5 CLI: per-profile settings, `get` / `set` / `profile`. */
function fakeBoard(opts: { naming: '4.4' | '2025'; profileReply?: string }) {
  const pid = (k: number) => ({ p_roll: 45 + k, i_roll: 80, f_roll: 120, p_pitch: 47, i_pitch: 84, f_pitch: 125, p_yaw: 45, i_yaw: 80, f_yaw: 120,
    ...(opts.naming === '4.4' ? { d_roll: 40, d_min_roll: 30, d_pitch: 46, d_min_pitch: 34, d_yaw: 0, d_min_yaw: 0 } : { d_roll: 30, d_max_roll: 40, d_pitch: 34, d_max_pitch: 46, d_yaw: 0, d_max_yaw: 0 }),
    simplified_pids_mode: 'RPY', simplified_master_multiplier: 100 } as Record<string, number | string>)
  const profiles = [pid(0), pid(1), pid(2), pid(3)]
  let cur = 0
  const log: string[] = []
  const cli = async (cmd: string) => {
    log.push(cmd)
    let m
    if ((m = /^get (\w+)$/.exec(cmd))) return m[1] in profiles[cur] ? `${m[1]} = ${profiles[cur][m[1]]}\nAllowed range: 0 - 250` : `Invalid name`
    if ((m = /^set (\w+) = (\S+)$/.exec(cmd))) { if (!(m[1] in profiles[cur])) return 'Invalid name'; profiles[cur][m[1]] = isNaN(+m[2]) ? m[2] : +m[2]; return `${m[1]} set to ${m[2]}` }
    if (cmd === 'profile') return opts.profileReply ?? `profile ${cur}`
    if (cmd === 'rateprofile') return 'rateprofile 0'
    if ((m = /^profile (\d)$/.exec(cmd))) { if (+m[1] > 3) return 'Invalid profile'; cur = +m[1]; return `profile ${cur}` }
    return 'Unknown command'
  }
  return { cli, log, profiles, cur: () => cur }
}

describe('Betaflight CLI flows (fake board)', () => {
  it('reads values, enum names and profiles; detects the D naming from what exists', async () => {
    for (const naming of ['4.4', '2025'] as const) {
      const b = fakeBoard({ naming })
      const r = await bfRead(b.cli, [...BF_PID_NAMES, ...BF_SLIDER_NAMES])
      expect(bfNaming(r.present)).toBe(naming)
      expect(r.values.simplified_pids_mode).toBe(2) // 'RPY' → option index
      expect(r.values).not.toHaveProperty(naming === '4.4' ? 'd_max_roll' : 'd_min_roll')
      expect([r.profile, r.rateProfile]).toEqual([0, 0])
    }
  })
  it('switches profile and re-reads that profile', async () => {
    const b = fakeBoard({ naming: '4.4' })
    await bfSwitch(b.cli, 'profile', 2)
    expect((await bfRead(b.cli, ['p_roll'])).values.p_roll).toBe(47)
    await expect(bfSwitch(b.cli, 'profile', 7)).rejects.toThrow(/Invalid/)
  })
  it('saves only `set` lines (enums by name) and aborts on a rejected set', async () => {
    const b = fakeBoard({ naming: '4.4' })
    const cmds = bfSaveCommands({ p_roll: 52, simplified_pids_mode: 1 })
    expect(cmds).toEqual(['set p_roll = 52', 'set simplified_pids_mode = RP'])
    await bfRun(b.cli, cmds)
    expect(b.profiles[0].simplified_pids_mode).toBe('RP')
    expect(b.log).not.toContain('simplified_tuning apply')
    await expect(bfRun(b.cli, ['set nope_x = 1', 'set p_roll = 1'])).rejects.toThrow(/nope_x/)
    expect(b.profiles[0].p_roll).toBe(52) // the batch stopped at the rejected line
  })
  it('sends nothing more and never saves once the page is closed mid-save', async () => {
    const b = fakeBoard({ naming: '4.4' })
    let alive = true, saved = false
    // the page closes while the second `set` is on the wire
    const cli = guardCli(async (c, ms) => { const out = await b.cli(c); if (c === 'set i_roll = 90') alive = false; return out }, () => alive)
    await expect(bfSave(cli, ['set p_roll = 50', 'set i_roll = 90', 'set f_roll = 130', 'set p_pitch = 50'], () => alive, async () => { saved = true })).rejects.toThrow(/closed/)
    expect(b.log).toEqual(['set p_roll = 50', 'set i_roll = 90']) // nothing after the close re-enters the CLI
    expect(saved).toBe(false)
    // and a save that finishes its `set` lines while still open does save
    alive = true
    await bfSave(guardCli(b.cli, () => alive), ['set f_roll = 130'], () => alive, async () => { saved = true })
    expect(saved).toBe(true)
  })
  it('Disconnect / Reboot FC mid-save (CLI exited, page still mounted): no further set, no save', async () => {
    const b = fakeBoard({ naming: '4.4' })
    const client = { cliMode: true }
    let saved = false
    const live = holdsCli(() => true, client) // the page stays mounted ~150 ms after the exit
    // Disconnect sends `exit` (cliMode off) while the second `set` is on the wire
    const cli = guardCli(async (c) => { const out = await b.cli(c); if (c === 'set i_roll = 90') client.cliMode = false; return out }, live)
    await expect(bfSave(cli, ['set p_roll = 50', 'set i_roll = 90', 'set f_roll = 130'], live, async () => { saved = true })).rejects.toThrow(/closed/)
    expect(b.log).toEqual(['set p_roll = 50', 'set i_roll = 90'])
    expect(saved).toBe(false)
    // the last `set` succeeded but the exit came before `save`: still no save
    const c2 = { cliMode: true }, live2 = holdsCli(() => true, c2)
    await expect(bfSave(guardCli(async (c) => { const out = await b.cli(c); c2.cliMode = false; return out }, live2), ['set f_roll = 130'], live2, async () => { saved = true })).rejects.toThrow(/nothing was saved/)
    expect(saved).toBe(false)
  })
  it('refuses an unreadable profile reply instead of assuming profile 1', async () => {
    await expect(bfRead(fakeBoard({ naming: '4.4', profileReply: '###ERROR###' }).cli, ['p_roll'])).rejects.toThrow(/active profile/)
  })
  it('converts between CLI text and numbers', () => {
    expect([bfNumber('rates_type', 'ACTUAL'), bfNumber('p_roll', '45'), bfNumber('p_roll', 'x')]).toEqual([3, 45, undefined])
    expect([bfCliValue('rates_type', 3), bfCliValue('p_roll', 45)]).toEqual(['ACTUAL', '45'])
  })
})
