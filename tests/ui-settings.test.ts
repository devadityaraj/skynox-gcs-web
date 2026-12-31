import { describe, it, expect } from 'vitest'
import { strToU8, zipSync } from 'fflate'
import { readBackup, BACKUP_NAMESPACES, MAX_BACKUP_BYTES, MAX_BACKUP_ENTRY_BYTES, SECRET_SETTINGS, settingsForBackup, settingsFromBackup, maskToken, isPackagedBuild, sshProblem, ipcMessage } from '../src/ui/settings/settingsLogic'

const zip = (files: Record<string, string | Uint8Array>) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, typeof v === 'string' ? strToU8(v) : v])))
const manifest = JSON.stringify({ app: 'Skynox GCS' })

describe('U7b: backup restore accepts only the namespaces a backup exports', () => {
  it('restores allow-listed namespaces with their rows', () => {
    const r = readBackup(zip({ 'manifest.json': manifest, 'settings.json': JSON.stringify([{ key: 'app', value: { units: 'metric' } }]), 'macros.json': JSON.stringify([{ key: 'all', value: [] }]) }))
    expect(r).toEqual({ entries: [{ ns: 'settings', rows: [{ key: 'app', value: { units: 'metric' } }] }, { ns: 'macros', rows: [{ key: 'all', value: [] }] }], skipped: [] })
  })
  it('skips unknown namespaces, an old themes entry, bad JSON and bad rows, and reports each', () => {
    const r = readBackup(zip({ 'manifest.json': manifest, 'themes.json': '[]', 'secrets.json': '[{"key":"x","value":1}]', 'pro.json': '{not json', 'ai.json': '[{"value":1}]', '../settings.json': '[]', 'screens.json': '[{"key":"s1","value":2}]' }))
    if ('error' in r) throw new Error(r.error)
    expect(r.entries).toEqual([{ ns: 'screens', rows: [{ key: 's1', value: 2 }] }])
    expect(r.skipped).toEqual(['themes.json (no longer used)', 'secrets.json (not part of a Skynox backup)', 'pro.json (invalid JSON)', 'ai.json (unexpected content)', '../settings.json (not part of a Skynox backup)'])
  })
  it('never throws on a damaged file or a zip without manifest', () => {
    expect(readBackup(new Uint8Array([1, 2, 3, 4]))).toHaveProperty('error')
    expect(readBackup(zip({ 'settings.json': '[]' }))).toEqual({ error: 'Not a Skynox backup (manifest.json is missing).' })
  })
  it('refuses a file over 50 MB and skips entries over 5 MB uncompressed', () => {
    expect(readBackup(new Uint8Array(MAX_BACKUP_BYTES + 1))).toEqual({ error: 'The file is larger than 50 MB; a Skynox backup is much smaller.' })
    const big = new Uint8Array(MAX_BACKUP_ENTRY_BYTES + 1) // compresses to a few KB
    const r = readBackup(zip({ 'manifest.json': manifest, 'pro.json': big, 'macros.json': '[{"key":"all","value":[]}]' }))
    if ('error' in r) throw new Error(r.error)
    expect(r.entries.map((e) => e.ns)).toEqual(['macros'])
    expect(r.skipped).toEqual(['pro.json (larger than 5 MB)'])
  })
  it('export leaves out every secret setting, restore keeps the local secrets and switches the API off', () => {
    const app = { units: 'metric', api: { enabled: true, port: 56781, token: 'SECRET-API', lan: true }, connection: { baud: 57600, signingKey: 'SECRET-SIGN' }, ai: { model: 'm', cloud: { url: 'u', key: 'SECRET-AI' } }, cloud: { url: 'c', key: 'SECRET-CLOUD' } }
    const out = settingsForBackup(app)
    expect(JSON.stringify(out)).not.toMatch(/SECRET/)
    expect(out).toEqual({ units: 'metric', api: { enabled: true, port: 56781, lan: true }, connection: { baud: 57600 }, ai: { model: 'm', cloud: { url: 'u' } }, cloud: { url: 'c' } })
    expect(app.api.token).toBe('SECRET-API') // the live settings object is not modified
    expect([...SECRET_SETTINGS]).toEqual(['api.token', 'connection.signingKey', 'ai.cloud.key', 'cloud.key'])
    // an old backup that still carries secrets: none are taken, this installation's own are kept, the API is off
    const current = { api: { enabled: false, port: 1, token: 'LOCAL-API', lan: false }, connection: { signingKey: 'LOCAL-SIGN' }, ai: { cloud: { key: '' } } }
    expect(settingsFromBackup(app, current)).toEqual({ units: 'metric', api: { enabled: false, port: 56781, token: 'LOCAL-API', lan: true }, connection: { baud: 57600, signingKey: 'LOCAL-SIGN' }, ai: { model: 'm', cloud: { url: 'u', key: '' } }, cloud: { url: 'c' } })
    // a backup without the parent objects (`cloud`, `ai.cloud`) still keeps the local secrets
    expect(settingsFromBackup({ units: 'imperial' }, { cloud: { key: 'LOCAL-CLOUD' }, ai: { cloud: { key: 'LOCAL-AI' } } })).toEqual({ units: 'imperial', cloud: { key: 'LOCAL-CLOUD' }, ai: { cloud: { key: 'LOCAL-AI' } }, api: { enabled: false } })
    // nothing stored locally yet: no token at all, API still off
    expect(settingsFromBackup(out, undefined)).toMatchObject({ api: { enabled: false, port: 56781, lan: true } })
    expect((settingsFromBackup(out, undefined) as any).api).not.toHaveProperty('token')
  })
  it('the allow-list is exactly what export writes', () => {
    expect([...BACKUP_NAMESPACES]).toEqual(['settings', 'screens', 'params', 'paramSnapshots', 'missionTemplates', 'calReports', 'pro', 'maintenance', 'ai', 'dialects', 'checklists', 'macros'])
  })
})

describe('U7b: API token, packaged build, SSH errors', () => {
  it('masks the token down to its last 4 characters', () => {
    const t = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde'
    expect(maskToken(t)).toBe('•'.repeat(12) + 'bcde')
    expect(maskToken(t)).not.toContain(t.slice(0, 8))
    expect(maskToken('short')).toBe('•'.repeat(12))
    expect(maskToken('')).toBe('')
  })
  it('packaged = app:info isPackaged when present, otherwise the production bundle', () => {
    expect(isPackagedBuild(null, true)).toBe(true)
    expect(isPackagedBuild({ version: '1.0.0' } as any, false)).toBe(false)
    expect(isPackagedBuild({ isPackaged: false }, true)).toBe(false)
    expect(isPackagedBuild({ isPackaged: true }, false)).toBe(true)
    expect(isPackagedBuild(undefined)).toBe(false) // vitest runs the dev (non-production) build
  })
  it('classifies the main process SSH refusals and strips the IPC prefix', () => {
    const changed = "Error invoking remote method 'ssh:connect': Error: The SSH host key of 10.0.0.2:22 has changed (stored SHA256:aaa, now SHA256:bbb). Someone may be intercepting the connection."
    expect(sshProblem(changed)).toEqual({ kind: 'hostKeyChanged', text: changed.replace("Error invoking remote method 'ssh:connect': Error: ", '') })
    const damaged = "Error invoking remote method 'ssh:connect': Error: The SSH known-hosts file C:\\x\\ssh-known-hosts.json is damaged, so host keys can't be checked."
    expect(sshProblem(damaged)).toMatchObject({ kind: 'knownHostsDamaged', text: expect.stringMatching(/^The SSH known-hosts file C:\\x\\ssh-known-hosts\.json/) })
    expect(sshProblem('All configured authentication methods failed')).toEqual({ kind: 'other', text: 'All configured authentication methods failed' })
    expect(ipcMessage("Error invoking remote method 'app:relaunch': Error: Wait for the firmware flash to finish before restarting")).toBe('Wait for the firmware flash to finish before restarting')
  })
})

describe('a damaged settings row never stops the app from starting', () => {
  it('a sub-object saved as null, a string, an array or a number falls back to its default, at every level', async () => {
    const { normalizeSettings, DEFAULT_SETTINGS } = await import('../src/ui/state/settings')
    const objects = Object.entries(DEFAULT_SETTINGS).filter(([, v]) => v && typeof v === 'object' && !Array.isArray(v)).map(([k]) => k)
    expect(objects).toEqual(expect.arrayContaining(['map', 'radio', 'ui', 'ai']))
    const before = JSON.stringify(DEFAULT_SETTINGS)
    for (const key of objects) for (const bad of [null, 'x', [1, 2], 42]) {
      const s = normalizeSettings({ [key]: bad }) as any
      expect(s[key] && typeof s[key] === 'object' && !Array.isArray(s[key]), `${key} = ${JSON.stringify(bad)}`).toBe(true)
    }
    for (const bad of [null, 'x', [1], 7]) expect(() => normalizeSettings(bad)).not.toThrow() // the whole row
    // nested: ai.cloud and radio.controls damaged, the rest kept
    const n = normalizeSettings({ ai: { model: 'm', cloud: 'oops' }, radio: { controls: null, stickMode: 1 } }) as any
    expect(n.ai.model).toBe('m'); expect(n.ai.cloud).toEqual(DEFAULT_SETTINGS.ai.cloud)
    expect(n.radio.stickMode).toBe(1); expect(n.radio.controls).toEqual(DEFAULT_SETTINGS.radio.controls)
    expect(JSON.stringify(DEFAULT_SETTINGS)).toBe(before) // the defaults themselves are never modified
  })
  it('a normal saved profile is unchanged (and the migrations still run)', async () => {
    const { normalizeSettings } = await import('../src/ui/state/settings')
    const saved = { units: (await import('../src/ui/state/settings')).DEFAULT_SETTINGS.units, ui: { theme: 'night', glassAlpha: 60, glassV: 2 }, map: { startProvider: 'light', follow: true }, radio: { stickMode: 1, controls: { SA: 7 }, extraChannels: [24] } }
    const s = normalizeSettings(saved) as any
    expect(s.ui).toMatchObject({ theme: 'night', glassAlpha: 60, glassV: 2 })
    expect(s.map).toMatchObject({ startProvider: 'light', provider: 'light', follow: true })
    expect(s.radio).toMatchObject({ stickMode: 1, extraChannels: [24] })
    expect(s.radio.controls.SA).toBe(7)
    expect(normalizeSettings({ ui: { glassAlpha: 85 } }).ui).toMatchObject({ glassAlpha: 35, glassNotice: true }) // migration intact
  })
})
