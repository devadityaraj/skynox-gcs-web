import { create } from 'zustand'
import { db } from '../platform/bridge'
import { isThemeId, type ThemeId } from '../theme/themes'
import { clampGlass, GLASS, OLD_DEFAULT } from '../theme/glass'
import { normExtra, pickerCount } from '../cc/radio/rcLogic'
import type { LinkConfig } from '../../core/link/Connection'
import type { CoordFormat } from '../../core/util/geo'

export type Units = 'metric' | 'imperial' | 'nautical' | 'aviation'
export type AnimQuality = 'high' | 'balanced' | 'low' | 'off'
export type AnimPreset = 'cinematic' | 'pro' | 'racing' | 'minimal' | 'night'
export type UiMode = 'beginner' | 'standard' | 'expert'
export type Role = 'admin' | 'pilot' | 'observer'

export interface VideoFeedConfig { id: string; name: string; kind: 'rtsp' | 'udp' | 'http-mjpeg' | 'webrtc-whep' | 'uvc' | 'ffmpeg' | 'srt'; url: string; deviceId?: string; transcode?: boolean; enabled: boolean; palette?: string }

/** Base maps a launch can start on (Settings → Map at startup). */
export const START_PROVIDERS = ['satellite', 'light', 'osm', 'topo', 'hybrid'] as const
export type StartProvider = (typeof START_PROVIDERS)[number]

export interface Settings {
  units: Units
  coordFormat: CoordFormat
  language: string
  timeFormat: '24h' | '12h'
  animQuality: AnimQuality
  animPreset: AnimPreset
  reduceMotion: boolean
  uiMode: UiMode
  textScale: number
  role: Role
  /** provider / labels: the current base map (the layer switcher changes it during a session); startProvider: the base
   *  map every launch starts on, whatever was used last time ('hybrid' = satellite + labels) */
  map: { provider: string; labels: boolean; startProvider: StartProvider; terrain3d: boolean; hillshade: boolean; follow: boolean; offline: boolean; customProviders: { id: string; name: string; url: string; ext: string; maxZoom: number; attribution: string }[]; noFlyGeojson: string[]; showAdsb: boolean; trailLength: number }
  connection: { auto: boolean; baud: number; recent: LinkConfig[]; gcsSysid: number; signingKey: string; requireSigned: boolean; autoParams: boolean; autoMission: boolean; tlog: boolean; streamRates: Record<string, number> }
  gcsLocation: { source: 'device' | 'nmea' | 'manual'; lat: number; lon: number; alt: number; nmeaPort: string; nmeaBaud: number }
  safety: { confirmRisky: boolean; holdMs: number; typedConfirmForErase: boolean }
  ai: {
    enabled: boolean; provider: 'ollama' | 'llamacpp' | 'openai'; endpoint: string; model: string; lang: string; tts: boolean; wakeWord: boolean; voice: string
    /** KeyboardEvent.code held for push-to-talk ('' = off) */
    pttKey: string
    whisperModel: string; permissions: { read: boolean; edit: boolean; control: boolean }; cloud: { enabled: boolean; url: string; key: string; model: string }
  }
  video: { feeds: VideoFeedConfig[]; ffmpegPath: string; layout: 'pip' | 'grid' | 'full' }
  logs: { folder: string; autoAfterDisarm: boolean; autoOnConnect: boolean; autoNewOnly: boolean; retentionDays: number; allowArmedDownload: boolean }
  alerts: { voice: boolean; sound: boolean; minSeverity: number; phrases: Record<string, string>; batteryWarnPct: number; batteryCritPct: number }
  payload: { lightsRelay: number; payloadServo: number; payloadOpenPwm: number; payloadClosePwm: number; winchInstance: number }
  joystick: { enabled: boolean; deadzone: number; expo: number; mapping: { roll: number; pitch: number; throttle: number; yaw: number }; invert: { roll: boolean; pitch: boolean; throttle: boolean; yaw: boolean }; buttons: Record<number, string> }
  /** Radio tab transmitter graphic: stick mode and the channel shown by each switch / knob / slider (0 = none) */
  /** controls: transmitter control → channel (0 = none); extraChannels: channels the user added beyond the adapter's (1…32) */
  radio: { stickMode: 1 | 2; controls: Record<string, number>; extraChannels: number[] }
  region: string
  api: { enabled: boolean; port: number; token: string; lan: boolean }
  cloud: { enabled: boolean; url: string; key: string }
  training: { done: string[]; showOnStart: boolean }
  updates: { channel: 'latest' | 'beta'; auto: boolean }
  telemetryOptIn: boolean
  /** Light / Night theme (themes.ts), applied live; reduceTransparency: solid top bar and flight panels instead of glass */
  /** glassAlpha: panel opacity %; glassV: 2 once the see-through default (35 %) replaced the old 85 % default;
   *  glassNotice: the migration moved a saved 85 to 35 and the one-time notice (GLASS_NOTICE) is still due */
  ui: { theme: ThemeId; reduceTransparency: boolean; glassAlpha: number; glassV: number; glassNotice: boolean }
}

export const DEFAULT_SETTINGS: Settings = {
  units: 'metric',
  coordFormat: 'decimal',
  language: 'en',
  timeFormat: '24h',
  animQuality: 'high',
  animPreset: 'pro',
  reduceMotion: false,
  uiMode: 'standard',
  textScale: 1,
  role: 'admin',
  // every launch starts on map.startProvider (satellite unless changed in Settings); normalizeSettings applies it
  map: { provider: 'satellite', labels: false, startProvider: 'satellite', terrain3d: false, hillshade: false, follow: false, offline: false, customProviders: [], noFlyGeojson: [], showAdsb: true, trailLength: 2000 },
  connection: { auto: true, baud: 115200, recent: [], gcsSysid: 255, signingKey: '', requireSigned: false, autoParams: true, autoMission: true, tlog: true, streamRates: { RAW_SENSORS: 2, EXTENDED_STATUS: 2, RC_CHANNELS: 2, RAW_CONTROLLER: 2, POSITION: 5, EXTRA1: 10, EXTRA2: 5, EXTRA3: 2 } },
  gcsLocation: { source: 'device', lat: NaN, lon: NaN, alt: 0, nmeaPort: '', nmeaBaud: 4800 },
  safety: { confirmRisky: true, holdMs: 1500, typedConfirmForErase: true },
  ai: {
    enabled: true, provider: 'ollama', endpoint: 'http://127.0.0.1:11434', model: 'qwen2.5:3b', lang: 'auto', tts: true, wakeWord: false, voice: '', pttKey: 'KeyS',
    whisperModel: '', permissions: { read: true, edit: true, control: true }, cloud: { enabled: false, url: '', key: '', model: '' },
  },
  video: { feeds: [], ffmpegPath: '', layout: 'pip' },
  logs: { folder: '', autoAfterDisarm: false, autoOnConnect: false, autoNewOnly: true, retentionDays: 365, allowArmedDownload: false },
  alerts: { voice: true, sound: true, minSeverity: 4, phrases: {}, batteryWarnPct: 30, batteryCritPct: 15 },
  payload: { lightsRelay: 1, payloadServo: 9, payloadOpenPwm: 1900, payloadClosePwm: 1100, winchInstance: 1 },
  joystick: { enabled: false, deadzone: 0.05, expo: 0.2, mapping: { roll: 0, pitch: 1, throttle: 3, yaw: 2 }, invert: { roll: false, pitch: true, throttle: true, yaw: false }, buttons: {} },
  radio: { stickMode: 2, controls: { SA: 5, SB: 6, SC: 7, SD: 8, S1: 9, S2: 10, LS: 11, RS: 12 }, extraChannels: [] },
  region: 'IN',
  api: { enabled: false, port: 56781, token: '', lan: false },
  cloud: { enabled: false, url: '', key: '' },
  training: { done: [], showOnStart: true },
  updates: { channel: 'latest', auto: true },
  telemetryOptIn: false,
  ui: { theme: 'light', reduceTransparency: false, glassAlpha: GLASS.default, glassV: 2, glassNotice: false },
}

/** Saved settings (any older shape) → the current shape: defaults under the saved values, removed fields dropped,
 *  invalid values reset. */
export const GLASS_NOTICE = 'Panels are now see-through. Settings → Panel transparency → Solid restores the previous look.'
/** The one-time notice after the see-through migration: the text to show, or null. Taking it clears the flag (and saves
 *  the settings, so the migration and the notice never repeat). */
export function takeGlassNotice(): string | null {
  const s = useSettings.getState()
  if (!s.ui.glassNotice) return null
  s.setPath('ui.glassNotice', false)
  return GLASS_NOTICE
}

export function normalizeSettings(saved: unknown): Settings {
  // a copy of the defaults: the fixes below must never write into DEFAULT_SETTINGS itself
  const s: any = deepMerge(structuredClone(DEFAULT_SETTINGS), saved ?? {})
  delete s.theme // an earlier build's top-level theme id (single-theme era); the Light / Night choice is ui.theme
  // the session starts on the start base map, not the one used last (older settings have no key: satellite); this
  // also retires any removed base map (the old 'dark') saved as the last provider
  if (!START_PROVIDERS.includes(s.map.startProvider)) s.map.startProvider = 'satellite'
  s.map.provider = s.map.startProvider === 'hybrid' ? 'satellite' : s.map.startProvider
  s.map.labels = s.map.startProvider === 'hybrid'
  if (!s.ui || typeof s.ui !== 'object' || !isThemeId(s.ui.theme)) s.ui = { ...(s.ui && typeof s.ui === 'object' ? s.ui : {}), theme: 'light' }
  s.ui.reduceTransparency = s.ui.reduceTransparency === true
  // 25…100 on a 5 % grid, missing → the see-through default. A saved 85 from before the see-through default (no glassV 2)
  // was the old default, not a choice: it moves to the new default once
  s.ui.glassNotice = s.ui.glassNotice === true
  if ((saved as any)?.ui?.glassV !== 2 && s.ui.glassAlpha === OLD_DEFAULT) { s.ui.glassAlpha = GLASS.default; s.ui.glassNotice = true } // (s.ui.glassV comes from the defaults)
  s.ui.glassAlpha = clampGlass(s.ui.glassAlpha)
  s.ui.glassV = 2
  s.radio.extraChannels = normExtra(s.radio.extraChannels) // older settings → []; only 1…32, unique, ascending
  // a control on a channel no picker offers (above CH18 and every added channel) is unassigned
  const top = pickerCount(true, s.radio.extraChannels)
  s.radio.controls = Object.fromEntries(Object.entries(s.radio.controls ?? {}).map(([id, c]) => [id, typeof c === 'number' && Number.isInteger(c) && c >= 0 && c <= top ? c : 0]))
  return s
}

const plainObject = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)
/** Saved values over the defaults, at every level. Shape guard: where the default is a plain object (or an array), a saved
 *  value of another shape (null, a string, a number, an array for an object…) is ignored and the default kept, so a damaged
 *  or hand-edited settings row / backup can never stop the app from starting. */
function deepMerge<T>(base: T, over: any): T {
  if (plainObject(base)) {
    if (!plainObject(over)) return base
    const out: any = { ...base }
    for (const [k, v] of Object.entries(over)) out[k] = Object.hasOwn(base, k) ? deepMerge((base as any)[k], v) : v
    return out
  }
  if (Array.isArray(base)) return (Array.isArray(over) ? over : base) as T
  return (over ?? base) as T
}

interface SettingsStore extends Settings {
  loaded: boolean
  set: (patch: Partial<Settings> | ((s: Settings) => Partial<Settings>)) => void
  setPath: (path: string, value: unknown) => void
  load: () => Promise<void>
}

let saveTimer: ReturnType<typeof setTimeout> | null = null
const persist = (s: Settings) => {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    const { ...plain } = s as any
    delete plain.set; delete plain.setPath; delete plain.load; delete plain.loaded
    db.set('settings', 'app', plain)
  }, 300)
}

export const useSettings = create<SettingsStore>((set, get) => ({
  ...DEFAULT_SETTINGS,
  loaded: false,
  set: (patch) => {
    const p = typeof patch === 'function' ? patch(get()) : patch
    set(p as any)
    persist(get())
  },
  setPath: (path, value) => {
    const keys = path.split('.')
    const s: any = structuredClone(Object.fromEntries(Object.entries(get()).filter(([, v]) => typeof v !== 'function')))
    let o = s
    for (let i = 0; i < keys.length - 1; i++) o = o[keys[i]] = { ...(o[keys[i]] ?? {}) }
    o[keys[keys.length - 1]] = value
    set(s)
    persist(get())
  },
  load: async () => {
    const saved = await db.get('settings', 'app').catch(() => undefined)
    set({ ...normalizeSettings(saved), loaded: true })
  },
}))

export const settings = () => useSettings.getState()
/** Light / Night: saved in ui.theme and applied live by main.tsx's settings subscription. */
export const setTheme = (t: ThemeId) => useSettings.getState().setPath('ui.theme', t)
export const toggleTheme = () => setTheme(useSettings.getState().ui.theme === 'night' ? 'light' : 'night')
