// Official parameter metadata (ArduPilot apm.pdef.json, fetched directly & cached in IndexedDB).
import { db } from '../platform/bridge'

export interface ParamMeta {
  name: string
  group: string
  DisplayName?: string
  Description?: string
  Units?: string
  Range?: { low: string | number; high: string | number }
  Values?: Record<string, string>
  Bitmask?: Record<string, string>
  Increment?: string | number
  User?: string
  RebootRequired?: string
  ReadOnly?: string
}

const META_URL: Record<string, string> = {
  copter: 'https://autotest.ardupilot.org/Parameters/ArduCopter/apm.pdef.json',
  heli: 'https://autotest.ardupilot.org/Parameters/ArduCopter/apm.pdef.json',
  plane: 'https://autotest.ardupilot.org/Parameters/ArduPlane/apm.pdef.json',
  rover: 'https://autotest.ardupilot.org/Parameters/APMrover2/apm.pdef.json',
  sub: 'https://autotest.ardupilot.org/Parameters/ArduSub/apm.pdef.json',
  tracker: 'https://autotest.ardupilot.org/Parameters/AntennaTracker/apm.pdef.json',
  blimp: 'https://autotest.ardupilot.org/Parameters/Blimp/apm.pdef.json',
}

const cache = new Map<string, Promise<Map<string, ParamMeta>>>()

export function loadMeta(vclass = 'copter'): Promise<Map<string, ParamMeta>> {
  const key = ['plane', 'vtol'].includes(vclass) ? 'plane' : ['rover', 'boat'].includes(vclass) ? 'rover' : vclass
  let p = cache.get(key)
  if (!p) {
    p = (async () => {
      const map = new Map<string, ParamMeta>()
      let j: Record<string, any> | undefined
      const cached = await db.get<{ at: number; data: Record<string, any> }>('paramMeta', key).catch(() => undefined)
      if (cached && Date.now() - cached.at < 7 * 86400_000) j = cached.data
      if (!j && META_URL[key]) {
        try {
          const res = await fetch(META_URL[key])
          if (res.ok) {
            j = await res.json()
            db.set('paramMeta', key, { at: Date.now(), data: j }).catch(() => {})
          }
        } catch {
          j = cached?.data // offline or CORS blocked: use stale cache if any
        }
      }
      if (j) {
        for (const [group, params] of Object.entries<any>(j)) {
          if (!params || typeof params !== 'object') continue
          for (const [name, m] of Object.entries<any>(params)) map.set(name, { name, group: group || name.split('_')[0] + '_', ...m })
        }
      }
      return map
    })()
    cache.set(key, p)
  }
  return p
}

export async function paramMeta(name: string, vclass?: string): Promise<ParamMeta | undefined> {
  return (await loadMeta(vclass ?? 'copter')).get(name)
}

/** Validate a value against metadata range / enum. Returns an error message or null. */
export function validate(meta: ParamMeta | undefined, v: number): string | null {
  if (!meta) return null
  if (meta.ReadOnly === 'True') return 'Read-only parameter'
  if (meta.Range) {
    const lo = Number(meta.Range.low), hi = Number(meta.Range.high)
    if (Number.isFinite(lo) && v < lo) return `Below minimum ${lo}`
    if (Number.isFinite(hi) && v > hi) return `Above maximum ${hi}`
  }
  if (meta.Values && !meta.Bitmask && !(String(v) in meta.Values) && Object.keys(meta.Values).every((k) => Number.isFinite(Number(k)))) return `Not one of the listed values`
  return null
}
