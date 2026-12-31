// Browser-native platform bridge for Skynox GCS Web App.
// Uses IndexedDB (with localStorage fallback) for persistence, File API for import/export,
// Print-to-PDF for reports, Fullscreen API, and direct fetch for external APIs.
import pkg from '../../../package.json'

type Fn = (...a: any[]) => void

export const isDesktop = false
export const isWeb = true

// ---------------- Browser capabilities ----------------
export function getCapabilities() {
  const nav = typeof navigator !== 'undefined' ? (navigator as any) : {}
  const win = typeof window !== 'undefined' ? (window as any) : {}
  return {
    protocol: typeof window !== 'undefined' ? window.location.protocol : '',
    secureContext: typeof window !== 'undefined' ? !!window.isSecureContext : false,
    webSerial: !!nav.serial,
    webUsb: !!nav.usb,
    webBluetooth: !!nav.bluetooth,
    geolocation: !!nav.geolocation,
    mediaDevices: !!nav.mediaDevices?.getUserMedia,
    displayCapture: !!nav.mediaDevices?.getDisplayMedia,
    speechRecognition: !!(win.SpeechRecognition || win.webkitSpeechRecognition),
    speechSynthesis: 'speechSynthesis' in win,
    indexedDb: typeof indexedDB !== 'undefined',
    cacheApi: typeof caches !== 'undefined',
    fullscreen: typeof document !== 'undefined' && !!document.documentElement?.requestFullscreen,
  }
}

export function getBrowserLabel(): string {
  if (typeof navigator === 'undefined') return 'Unknown browser'
  const ua = navigator.userAgent
  const m =
    ua.match(/Edg\/([\d.]+)/) ? ['Edge', RegExp.$1] :
    ua.match(/OPR\/([\d.]+)/) ? ['Opera', RegExp.$1] :
    ua.match(/Chrome\/([\d.]+)/) ? ['Chrome', RegExp.$1] :
    ua.match(/Firefox\/([\d.]+)/) ? ['Firefox', RegExp.$1] :
    ua.match(/Version\/([\d.]+).*Safari/) ? ['Safari', RegExp.$1] :
    null
  return m ? `${m[0]} ${m[1]}` : ua.slice(0, 48)
}

export function getAppInfo() {
  return {
    version: pkg.version,
    mode: 'web',
    isPackaged: true,
    platform: typeof navigator !== 'undefined' ? (navigator.platform || 'Web') : 'Web',
    arch: '',
    browser: getBrowserLabel(),
    electron: '',
    chrome: typeof navigator !== 'undefined' ? (navigator.userAgent.match(/Chrome\/([\d.]+)/)?.[1] ?? '') : '',
    capabilities: getCapabilities(),
  }
}

// ---------------- Fullscreen ----------------
export async function toggleFullscreen() {
  if (typeof document === 'undefined') return
  if (document.fullscreenElement) await document.exitFullscreen().catch(() => {})
  else await document.documentElement.requestFullscreen?.().catch(() => {})
}

// ---------------- HTTP helper (browser fetch) ----------------
export interface HttpInit { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }
export async function webHttp(url: string, init?: HttpInit): Promise<{ ok: boolean; status: number; text: string }> {
  const headers: Record<string, string> = { ...(init?.headers ?? {}) }
  if (init?.body && !Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) {
    headers['Content-Type'] = 'application/json'
  }
  const res = await fetch(url, {
    method: init?.method ?? 'GET',
    headers,
    body: init?.body,
    signal: init?.signal,
  })
  const text = await res.text()
  return { ok: res.ok, status: res.status, text }
}

// ---------------- Storage (IndexedDB + localStorage fallback) ----------------
const DB_NAME = 'skynox-gcs-web'
const DB_VERSION = 1
const memKv = new Map<string, { value: any; updated: number }>()
const memFiles = new Map<string, Uint8Array>()
const memEvents: { kind: string; actor: string; data: unknown; t: number }[] = []

let idbPromise: Promise<IDBDatabase | null> | null = null
function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  if (!idbPromise) {
    idbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION)
        req.onupgradeneeded = () => {
          const d = req.result
          if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv', { keyPath: 'id' })
          if (!d.objectStoreNames.contains('files')) d.createObjectStore('files', { keyPath: 'path' })
          if (!d.objectStoreNames.contains('events')) {
            const ev = d.createObjectStore('events', { keyPath: 'id', autoIncrement: true })
            ev.createIndex('kind', 'kind', { unique: false })
          }
        }
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => resolve(null)
      } catch {
        resolve(null)
      }
    })
  }
  return idbPromise
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  })
}

function reqResult<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function lsGet(k: string) {
  try {
    const v = localStorage.getItem(k)
    return v ? JSON.parse(v) : undefined
  } catch { return undefined }
}

function lsSet(k: string, v: unknown) {
  try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* quota exceeded or unavailable */ }
}

function lsRemove(k: string) {
  try { localStorage.removeItem(k) } catch { /* ignore */ }
}

export const db = {
  async get<T = any>(ns: string, key: string): Promise<T | undefined> {
    const id = `${ns}/${key}`
    const idb = await openIdb()
    if (idb) {
      try {
        const tx = idb.transaction('kv', 'readonly')
        const row = await reqResult<{ id: string; ns: string; key: string; value: T; updated: number } | undefined>(tx.objectStore('kv').get(id))
        if (row) return row.value
      } catch { /* fall through */ }
    }
    if (memKv.has(id)) return memKv.get(id)!.value as T
    return lsGet(id) as T | undefined
  },
  async set(ns: string, key: string, value: unknown) {
    const id = `${ns}/${key}`
    const updated = Date.now()
    memKv.set(id, { value, updated })
    const idb = await openIdb()
    if (idb) {
      try {
        const tx = idb.transaction('kv', 'readwrite')
        tx.objectStore('kv').put({ id, ns, key, value, updated })
        await txDone(tx)
        return
      } catch { /* fall through */ }
    }
    lsSet(id, value)
  },
  async delete(ns: string, key: string) {
    const id = `${ns}/${key}`
    memKv.delete(id)
    lsRemove(id)
    const idb = await openIdb()
    if (idb) {
      try {
        const tx = idb.transaction('kv', 'readwrite')
        tx.objectStore('kv').delete(id)
        await txDone(tx)
      } catch { /* ignore */ }
    }
  },
  async list<T = any>(ns: string): Promise<{ key: string; value: T; updated: number }[]> {
    const map = new Map<string, { key: string; value: T; updated: number }>()
    // Include any legacy localStorage items first
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i)
        if (k && k.startsWith(ns + '/')) {
          const v = lsGet(k)
          if (v !== undefined) map.set(k.slice(ns.length + 1), { key: k.slice(ns.length + 1), value: v, updated: 0 })
        }
      }
    } catch { /* ignore */ }
    for (const [id, entry] of memKv) {
      if (id.startsWith(ns + '/')) map.set(id.slice(ns.length + 1), { key: id.slice(ns.length + 1), value: entry.value, updated: entry.updated })
    }
    const idb = await openIdb()
    if (idb) {
      try {
        const tx = idb.transaction('kv', 'readonly')
        const rows = await reqResult<{ id: string; ns: string; key: string; value: T; updated: number }[]>(tx.objectStore('kv').getAll())
        for (const row of rows) {
          if (row.ns === ns) map.set(row.key, { key: row.key, value: row.value, updated: row.updated })
        }
      } catch { /* ignore */ }
    }
    return [...map.values()]
  },
  event(kind: string, actor: string, data: unknown) {
    const entry = { kind, actor, data, t: Date.now() }
    memEvents.push(entry)
    if (memEvents.length > 1000) memEvents.splice(0, memEvents.length - 1000)
    openIdb().then((idb) => {
      if (!idb) return
      try {
        const tx = idb.transaction('events', 'readwrite')
        tx.objectStore('events').add(entry)
      } catch { /* ignore */ }
    })
  },
  async events(kind: string | null, limit = 500): Promise<any[]> {
    const idb = await openIdb()
    if (idb) {
      try {
        const tx = idb.transaction('events', 'readonly')
        const rows = await reqResult<any[]>(tx.objectStore('events').getAll())
        const filtered = kind ? rows.filter((r) => r.kind === kind) : rows
        return filtered.sort((a, b) => b.t - a.t).slice(0, limit)
      } catch { /* fall through */ }
    }
    const filtered = kind ? memEvents.filter((r) => r.kind === kind) : memEvents
    return [...filtered].sort((a, b) => b.t - a.t).slice(0, limit)
  },
}

// ---------------- Virtual files & browser IO ----------------
export interface AppPaths {
  userData: string; documents: string; logs: string; tlogs: string; missions: string; params: string
  reports: string; recordings: string; screens: string; firmware: string; temp: string
}

const VIRTUAL_PATHS: AppPaths = {
  userData: 'web://data',
  documents: 'web://documents',
  logs: 'web://logs',
  tlogs: 'web://tlogs',
  missions: 'web://missions',
  params: 'web://params',
  reports: 'web://reports',
  recordings: 'web://recordings',
  screens: 'web://screens',
  firmware: 'web://firmware',
  temp: 'web://temp',
}

export async function paths(): Promise<AppPaths> {
  return VIRTUAL_PATHS
}

async function putVirtualFile(path: string, data: Uint8Array) {
  memFiles.set(path, data)
  const idb = await openIdb()
  if (idb) {
    try {
      const tx = idb.transaction('files', 'readwrite')
      tx.objectStore('files').put({ path, name: path.split('/').pop() ?? path, data, size: data.byteLength, mtime: Date.now() })
      await txDone(tx)
    } catch { /* keep in memory */ }
  }
}

async function getVirtualFile(path: string): Promise<Uint8Array | null> {
  if (memFiles.has(path)) return memFiles.get(path)!
  const idb = await openIdb()
  if (idb) {
    try {
      const tx = idb.transaction('files', 'readonly')
      const row = await reqResult<{ data: Uint8Array } | undefined>(tx.objectStore('files').get(path))
      if (row?.data) {
        const u8 = row.data instanceof Uint8Array ? row.data : new Uint8Array(row.data as ArrayBuffer)
        memFiles.set(path, u8)
        return u8
      }
    } catch { /* ignore */ }
  }
  return null
}

/** Opens a printable HTML report in a new tab/iframe and invokes the browser print dialog (Save as PDF). */
function printHtmlReport(html: string, title = 'Skynox GCS Report'): Promise<string> {
  return new Promise((resolve, reject) => {
    try {
      const iframe = document.createElement('iframe')
      iframe.setAttribute('sandbox', 'allow-modals allow-same-origin')
      iframe.style.position = 'fixed'
      iframe.style.right = '0'
      iframe.style.bottom = '0'
      iframe.style.width = '0'
      iframe.style.height = '0'
      iframe.style.border = '0'
      iframe.setAttribute('aria-hidden', 'true')
      document.body.appendChild(iframe)
      const doc = iframe.contentDocument ?? iframe.contentWindow?.document
      if (!doc || !iframe.contentWindow) {
        iframe.remove()
        return reject(new Error('Could not open print preview'))
      }
      doc.open()
      doc.write(html)
      doc.close()
      setTimeout(() => {
        try {
          iframe.contentWindow?.focus()
          iframe.contentWindow?.print()
        } catch (e) {
          iframe.remove()
          return reject(e)
        }
        setTimeout(() => iframe.remove(), 60_000)
        resolve(title)
      }, 250)
    } catch (e) {
      reject(e)
    }
  })
}

export const files = {
  async saveDialog(opts: { title?: string; defaultPath?: string; filters?: { name: string; extensions: string[] }[] }): Promise<string | null> {
    return opts.defaultPath ?? null
  },
  async openDialog(opts: { title?: string; filters?: { name: string; extensions: string[] }[]; properties?: string[] }): Promise<string[] | null> {
    const f = await openFile(opts.filters)
    if (!f) return null
    const path = f.path ?? `webfile:${Date.now().toString(36)}-${f.name}`
    await putVirtualFile(path, f.data)
    return [path]
  },
  async read(p: string): Promise<Uint8Array> {
    const d = await getVirtualFile(p)
    if (!d) throw new Error(`File not found in browser storage: ${p}`)
    return d
  },
  async readText(p: string): Promise<string> {
    return text.decode(await files.read(p))
  },
  async write(p: string, d: Uint8Array | string): Promise<string> {
    const u8 = typeof d === 'string' ? text.encode(d) : d
    await putVirtualFile(p, u8)
    return p
  },
  async exists(p: string): Promise<boolean> {
    return (await getVirtualFile(p)) !== null
  },
  async list(d: string): Promise<{ name: string; path: string; dir: boolean; size: number; mtime: number }[]> {
    const prefix = d.replace(/\/$/, '')
    const out: { name: string; path: string; dir: boolean; size: number; mtime: number }[] = []
    const idb = await openIdb()
    if (idb) {
      try {
        const tx = idb.transaction('files', 'readonly')
        const rows = await reqResult<{ path: string; name: string; size: number; mtime: number }[]>(tx.objectStore('files').getAll())
        for (const r of rows) {
          if (!prefix || r.path.startsWith(prefix)) {
            out.push({ name: r.name, path: r.path, dir: false, size: r.size, mtime: r.mtime })
          }
        }
      } catch { /* ignore */ }
    }
    return out
  },
  async remove(p: string) {
    memFiles.delete(p)
    const idb = await openIdb()
    if (idb) {
      try {
        const tx = idb.transaction('files', 'readwrite')
        tx.objectStore('files').delete(p)
        await txDone(tx)
      } catch { /* ignore */ }
    }
  },
  async open(p: string) {
    const d = await getVirtualFile(p)
    if (d) await saveAs(p.split('/').pop() ?? 'file', d)
  },
  async show(_p: string) {
    /* browsers manage downloaded files via the download shelf */
  },
  async external(url: string) {
    if (/^https?:\/\//i.test(url)) window.open(url, '_blank', 'noopener,noreferrer')
  },
  async pdf(html: string, out: string, _landscape = false): Promise<string> {
    return printHtmlReport(html, out)
  },
}

/** Download content directly in the browser. */
export async function saveAs(name: string, data: Uint8Array | string, _filters?: { name: string; extensions: string[] }[]): Promise<string | null> {
  const blob = new Blob([typeof data === 'string' ? data : (data as BlobPart)])
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return name
}

/** Pick and read a file using the browser file picker, and store it in virtual browser storage. */
export async function openFile(filters?: { name: string; extensions: string[] }[]): Promise<{ name: string; path?: string; data: Uint8Array } | null> {
  return new Promise((resolve) => {
    const i = document.createElement('input')
    i.type = 'file'
    if (filters?.length) i.accept = filters.flatMap((f) => f.extensions.map((e) => '.' + e)).join(',')
    let settled = false
    const finish = (v: { name: string; path?: string; data: Uint8Array } | null) => {
      if (settled) return
      settled = true
      resolve(v)
    }
    i.onchange = async () => {
      const f = i.files?.[0]
      if (!f) return finish(null)
      const data = new Uint8Array(await f.arrayBuffer())
      const path = `webfile:${Date.now().toString(36)}-${f.name}`
      await putVirtualFile(path, data)
      finish({ name: f.name, path, data })
    }
    i.oncancel = () => finish(null)
    i.click()
  })
}

export const text = { decode: (d: Uint8Array) => new TextDecoder().decode(d), encode: (s: string) => new TextEncoder().encode(s) }

// ---------------- IPC compatibility shim (web-only handlers) ----------------
const listeners = new Map<string, Set<Fn>>()
export function emitBridgeEvent(ch: string, ...args: unknown[]) {
  listeners.get(ch)?.forEach((fn) => fn(...args))
}

export const ipc = {
  async invoke<T = any>(ch: string, ...a: unknown[]): Promise<T> {
    if (ch === 'app:info') return getAppInfo() as T
    if (ch === 'app:fullscreen') { await toggleFullscreen(); return undefined as T }
    if (ch === 'app:relaunch') { location.reload(); return undefined as T }
    if (ch === 'files:paths') return VIRTUAL_PATHS as T
    if (ch === 'ai:http') return (await webHttp(String(a[0]), a[1] as HttpInit)) as T
    throw new Error(`Feature "${ch}" is not available in a browser sandbox.`)
  },
  send(_ch: string, ..._a: unknown[]) { /* no-op in pure web app */ },
  on(ch: string, fn: Fn): () => void {
    let set = listeners.get(ch)
    if (!set) { set = new Set(); listeners.set(ch, set) }
    set.add(fn)
    return () => { set!.delete(fn) }
  },
}
