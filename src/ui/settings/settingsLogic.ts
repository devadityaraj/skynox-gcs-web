// Pure helpers for Settings and Pro Tools (no React, no IPC) so they can be unit-tested.
import { unzipSync } from 'fflate'

/** Every DB namespace a Skynox backup exports; restore accepts only these. */
export const BACKUP_NAMESPACES = ['settings', 'screens', 'params', 'paramSnapshots', 'missionTemplates', 'calReports', 'pro', 'maintenance', 'ai', 'dialects', 'checklists', 'macros'] as const
/** Namespaces older backups may carry that are no longer used: skipped quietly. */
const RETIRED_NAMESPACES = ['themes']

export const MAX_BACKUP_BYTES = 50 * 1024 * 1024
export const MAX_BACKUP_ENTRY_BYTES = 5 * 1024 * 1024

/** Secret settings (dot paths in the settings 'app' row): never written into a backup, never taken from one. */
export const SECRET_SETTINGS = ['api.token', 'connection.signingKey', 'ai.cloud.key', 'cloud.key'] as const

const pathOf = (o: any, p: string) => p.split('.').slice(0, -1).reduce((x, k) => (x && typeof x === 'object' ? x[k] : undefined), o)
const leaf = (p: string) => p.slice(p.lastIndexOf('.') + 1)

/** The settings row as exported: a copy without the secrets. */
export function settingsForBackup(app: unknown): unknown {
  if (!app || typeof app !== 'object') return app
  const c = structuredClone(app) as any
  for (const p of SECRET_SETTINGS) { const o = pathOf(c, p); if (o && typeof o === 'object') delete o[leaf(p)] }
  return c
}

/** The settings row to write on restore: the backup's settings without secrets (older backups may carry them), this
 * installation's own secrets kept, and the local API switched off so the user re-enables it deliberately. */
export function settingsFromBackup(app: unknown, current: unknown): unknown {
  if (!app || typeof app !== 'object') return app
  const c = settingsForBackup(app) as any
  for (const p of SECRET_SETTINGS) {
    const v = pathOf(current, p)?.[leaf(p)]
    if (v === undefined) continue
    // create parents the backup lacks (e.g. no `cloud`), so the local secret is not lost
    const o = p.split('.').slice(0, -1).reduce((x, k) => (x[k] = x[k] && typeof x[k] === 'object' ? x[k] : {}), c)
    o[leaf(p)] = v
  }
  c.api = { ...(c.api && typeof c.api === 'object' ? c.api : {}), enabled: false }
  return c
}

export interface BackupRow { key: string; value: unknown }
export type BackupRead = { error: string } | { entries: { ns: string; rows: BackupRow[] }[]; skipped: string[] }

/** Reads a .skynoxbackup zip. Never throws: a damaged or oversized file returns `{ error }`; unknown, retired,
 * oversized or malformed entries are left out and listed in `skipped` with the reason. */
export function readBackup(data: Uint8Array): BackupRead {
  if (data.length > MAX_BACKUP_BYTES) return { error: `The file is larger than ${MAX_BACKUP_BYTES / 1048576} MB; a Skynox backup is much smaller.` }
  const skipped: string[] = []
  let z: Record<string, Uint8Array>
  try {
    z = unzipSync(data, { filter: (f) => f.originalSize <= MAX_BACKUP_ENTRY_BYTES || (skipped.push(`${f.name} (larger than ${MAX_BACKUP_ENTRY_BYTES / 1048576} MB)`), false) })
  } catch (e) { return { error: `The file is not a readable backup (${(e as Error).message || 'damaged zip'}).` } }
  if (!z['manifest.json']) return { error: 'Not a Skynox backup (manifest.json is missing).' }
  const entries: { ns: string; rows: BackupRow[] }[] = []
  for (const [name, bytes] of Object.entries(z)) {
    if (name === 'manifest.json' || name.endsWith('/')) continue
    const ns = name.replace(/\.json$/, '')
    if (RETIRED_NAMESPACES.includes(ns)) { skipped.push(`${name} (no longer used)`); continue }
    if (!name.endsWith('.json') || !(BACKUP_NAMESPACES as readonly string[]).includes(ns)) { skipped.push(`${name} (not part of a Skynox backup)`); continue }
    let rows: unknown
    try { rows = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) } catch { skipped.push(`${name} (invalid JSON)`); continue }
    if (!Array.isArray(rows) || !rows.every((r) => r && typeof r === 'object' && typeof r.key === 'string')) { skipped.push(`${name} (unexpected content)`); continue }
    entries.push({ ns, rows: rows.map((r) => ({ key: r.key, value: r.value })) })
  }
  return { entries, skipped }
}

/** API token for display: only the last 4 characters are shown. */
export const maskToken = (t: string) => (t ? '•'.repeat(12) + (t.length > 12 ? t.slice(-4) : '') : '')

/** True in a packaged (installed) build, where DevTools are disabled. app:info's `isPackaged` is the signal; the
 * production renderer bundle is only the fallback until app:info has answered (or outside the desktop app). */
export const isPackagedBuild = (info: { isPackaged?: unknown } | null | undefined, prod: boolean = import.meta.env.PROD) =>
  typeof info?.isPackaged === 'boolean' ? info.isPackaged : prod

/** An IPC error's own message, without Electron's "Error invoking remote method 'x': Error: " prefix. */
export const ipcMessage = (message: string) => message.replace(/^Error invoking remote method '[^']*': (?:Error: )?/, '')

export type SshProblem ={ kind: 'hostKeyChanged' | 'knownHostsDamaged' | 'other'; text: string }
/** Classifies an ssh:connect failure (the main process's wording) and strips Electron's IPC prefix. */
export function sshProblem(message: string): SshProblem {
  const text = ipcMessage(message)
  // the damaged-file message also mentions host keys, so test it first
  if (/known-hosts file .* is damaged/i.test(text)) return { kind: 'knownHostsDamaged', text }
  if (/host key/i.test(text)) return { kind: 'hostKeyChanged', text }
  return { kind: 'other', text }
}
