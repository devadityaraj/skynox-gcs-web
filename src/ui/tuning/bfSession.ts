// Betaflight PID-tuning CLI flows over any `cli(cmd) → output` function (MspClient.cli in the app, a fake board in
// tests/ui-tuning-bf.test.ts): read the tuning settings of the current profile, switch profile, run a save batch.
import { parseCliGet } from '../../core/msp/msp'
import { bfCliError, bfNumber } from './model'

export type Cli = (cmd: string, ms?: number) => Promise<string>

export interface BfRead { values: Record<string, number>; present: string[]; profile: number; rateProfile: number }

/** `get` each name (the board answers "Invalid name" for ones it lacks), plus the current PID / rate profile. */
export async function bfRead(cli: Cli, names: string[]): Promise<BfRead> {
  const values: Record<string, number> = {}
  for (const n of names) {
    const r = parseCliGet(await cli(`get ${n}`, 1500))[n]
    const v = r ? bfNumber(n, r.value) : undefined
    if (v !== undefined) values[n] = v
  }
  // an unreadable reply must not silently become "profile 1": a later Save would write into the wrong profile
  const idx = (out: string, word: string) => {
    const m = new RegExp(`${word}\\s+(\\d+)`).exec(out)
    if (!m) throw new Error(`Couldn't read the active ${word}: "${out.trim().split('\n').pop()}"`)
    return Number(m[1])
  }
  return { values, present: Object.keys(values), profile: idx(await cli('profile'), 'profile'), rateProfile: idx(await cli('rateprofile'), 'rateprofile') }
}

/** A Cli that refuses once the page has gone: after leaving the CLI, no queued command may re-enter it (a `set` on a
 *  freshly rebooted board followed by `save` would store a partial PID set). */
export const guardCli = (cli: Cli, alive: () => boolean): Cli => (c, ms) => (alive() ? cli(c, ms) : Promise.reject(new Error('PID tuning closed')))

/** "Still ours" for a save batch: the page is open AND the board is still in the CLI this page opened. Disconnect /
 *  Reboot FC leave the CLI (exit) while the page is still mounted for a moment; a queued `set` would then re-enter the
 *  CLI on its own (MspClient.cli) and `save` could follow the exit. */
export const holdsCli = (alive: () => boolean, client: { cliMode: boolean }) => () => alive() && client.cliMode

/** Switch the CLI's active PID ("profile") or rate ("rateprofile") profile. Throws when the board refuses. */
export async function bfSwitch(cli: Cli, kind: 'profile' | 'rateprofile', index: number) {
  const out = await cli(`${kind} ${index}`)
  if (bfCliError(out)) throw new Error(`${kind} ${index}: ${out.trim().split('\n').pop()}`)
}

/** Run commands in order. A failing one aborts (nothing is saved: the caller leaves the CLI without `save`). */
export async function bfRun(cli: Cli, commands: string[]) {
  for (const c of commands) {
    const out = await cli(c, 2000)
    if (bfCliError(out)) throw new Error(`${c}: ${out.trim().split('\n').pop()}`)
  }
}

/** Run the `set` lines, then `save` (which reboots the board) only if the page is still open after the last line. */
export async function bfSave(cli: Cli, commands: string[], alive: () => boolean, save: () => Promise<void>) {
  await bfRun(cli, commands)
  if (!alive()) throw new Error('PID tuning closed before saving: nothing was saved')
  await save()
}
